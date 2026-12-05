-- Sync versioning, soft deletes, composite unique index on memories(user_id, key),
-- and durable extension_scoped_state table for multi-instance Cloud Run persistence.

-- 1. Enforce unique (user_id, key) for atomic memory upserts (deduplicating any historical rows first)
WITH ranked_memories AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY user_id, key
      ORDER BY updated_at DESC NULLS LAST, created_at DESC NULLS LAST, id DESC
    ) AS rn
  FROM public.memories
)
DELETE FROM public.memories m
USING ranked_memories r
WHERE m.id = r.id AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS memories_user_id_key_uidx
  ON public.memories (user_id, key);

-- 2. Optimistic sync version + tombstone soft-delete columns
ALTER TABLE public.memories
  ADD COLUMN IF NOT EXISTS version BIGINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS version BIGINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

ALTER TABLE public.custom_buddies
  ADD COLUMN IF NOT EXISTS version BIGINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.bump_sync_version()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.version = COALESCE(OLD.version, 0) + 1;
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS memories_bump_version ON public.memories;
CREATE TRIGGER memories_bump_version
  BEFORE UPDATE ON public.memories
  FOR EACH ROW EXECUTE FUNCTION public.bump_sync_version();

DROP TRIGGER IF EXISTS tasks_bump_version ON public.tasks;
CREATE TRIGGER tasks_bump_version
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.bump_sync_version();

DROP TRIGGER IF EXISTS custom_buddies_bump_version ON public.custom_buddies;
CREATE TRIGGER custom_buddies_bump_version
  BEFORE UPDATE ON public.custom_buddies
  FOR EACH ROW EXECUTE FUNCTION public.bump_sync_version();

-- 3. Multi-instance Cloud Run scoped state persistence (guest & temporary task/file collections)
CREATE TABLE IF NOT EXISTS public.extension_scoped_state (
  scope_id TEXT NOT NULL,
  collection TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '[]'::jsonb,
  version BIGINT NOT NULL DEFAULT 1,
  expires_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (scope_id, collection)
);

CREATE INDEX IF NOT EXISTS extension_scoped_state_expires_idx
  ON public.extension_scoped_state (expires_at)
  WHERE expires_at IS NOT NULL;

REVOKE ALL ON public.extension_scoped_state FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.extension_scoped_state TO service_role;
ALTER TABLE public.extension_scoped_state ENABLE ROW LEVEL SECURITY;

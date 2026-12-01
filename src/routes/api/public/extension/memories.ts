/**
 * Public extension endpoint to fetch, add, and delete memories & user preferences.
 */

import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  extensionJsonResponse,
  handleExtensionOptions,
} from "@/lib/extension-cors.server";
import {
  getGuestHeaders,
  resolveExtensionScope,
} from "@/lib/guest-session.server";
import {
  readScopedCollection,
  updateScopedCollection,
} from "@/lib/persistence/store.server";
import { checkApiRateLimit, extractCallerKey } from "@/lib/security/guardrails.server";
import { recordTelemetry } from "@/lib/telemetry/observability.server";

const memorySchema = z.object({
  id: z.string().optional(),
  key: z.string().min(1).max(100),
  value: z.string().min(1).max(2000),
  kind: z.string().default("user_preference"),
  source: z.string().default("extension"),
  scope: z.enum(["short_term", "long_term"]).default("long_term"),
  instructionContext: z.string().max(500).optional(),
});

interface StoredGuestMemory {
  id: string;
  key: string;
  value: string;
  kind: string;
  source: string;
  scope?: "short_term" | "long_term";
  outdated?: boolean;
  created_at: string;
}

function getDefaultGuestMemories(): StoredGuestMemory[] {
  const now = new Date().toISOString();
  return [
    {
      id: "guest_mem_1",
      key: "preferred_language",
      value: "Hinglish / English friendly mix",
      kind: "communication_preference",
      source: "default",
      scope: "long_term",
      created_at: now,
    },
    {
      id: "guest_mem_2",
      key: "assistant_mode",
      value: "Universal browser companion (works on any webpage)",
      kind: "communication_preference",
      source: "default",
      scope: "long_term",
      created_at: now,
    },
  ];
}

function checkMemoriesRateLimit(request: Request, scopeId: string): Response | null {
  const callerKey = extractCallerKey(request, scopeId);
  const rate = checkApiRateLimit("extension_memories", callerKey, {
    maxRequests: 60,
    windowMs: 60_000,
  });
  if (rate.allowed) return null;
  recordTelemetry({
    type: "security.block",
    outcome: "blocked",
    userId: scopeId,
    detail: `Rate limit exceeded on /api/public/extension/memories (${callerKey})`,
  });
  return extensionJsonResponse(
    request,
    {
      ok: false,
      error: "rate_limited",
      message: `Too many memory requests. Retry after ${rate.retryAfterSeconds}s.`,
      retryAfterSeconds: rate.retryAfterSeconds,
    },
    429,
  );
}

export const Route = createFileRoute("/api/public/extension/memories")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => handleExtensionOptions(request),
      GET: async ({ request }) => {
        const scope = await resolveExtensionScope(request);
        const limited = checkMemoriesRateLimit(request, scope.scopeId);
        if (limited) return limited;

        const auth = scope.auth;
        if (auth) {
          const { data, error } = await auth.db
            .from("memories")
            .select("id, key, value, kind, source, created_at, updated_at")
            .eq("user_id", auth.userId)
            .order("updated_at", { ascending: false });

          if (error) {
            return extensionJsonResponse(
              request,
              { ok: false, error: "Failed to fetch memories", memories: [] },
              500,
            );
          }

          return extensionJsonResponse(request, { ok: true, memories: data || [], isGuest: false });
        }

        const guestHeaders = getGuestHeaders(scope);
        const guestPayload = scope.guestSessionId ? { guestSessionId: scope.guestSessionId } : {};

        const stored = await readScopedCollection<StoredGuestMemory[]>(
          scope.scopeId,
          "memories",
          getDefaultGuestMemories(),
        );
        return extensionJsonResponse(
          request,
          {
            ok: true,
            memories: stored.filter((m) => !m.outdated),
            isGuest: true,
            ...guestPayload,
          },
          200,
          guestHeaders,
        );
      },

      POST: async ({ request }) => {
        const scope = await resolveExtensionScope(request);
        const limited = checkMemoriesRateLimit(request, scope.scopeId);
        if (limited) return limited;

        const {
          detectDoNotRememberCommand,
          validateMemoryEntry,
        } = await import("@/lib/engines/memory-engine");

        const auth = scope.auth;
        const guestHeaders = getGuestHeaders(scope);
        const guestPayload = scope.guestSessionId ? { guestSessionId: scope.guestSessionId } : {};

        let body: z.infer<typeof memorySchema>;
        try {
          body = memorySchema.parse(await request.json());
        } catch {
          return extensionJsonResponse(
            request,
            { ok: false, message: "Invalid memory payload", ...guestPayload },
            400,
            guestHeaders,
          );
        }

        if (body.instructionContext && detectDoNotRememberCommand(body.instructionContext)) {
          return extensionJsonResponse(
            request,
            {
              ok: false,
              message: "Not saved: respected your 'do not remember' instruction.",
              ...guestPayload,
            },
            400,
            guestHeaders,
          );
        }

        const validation = validateMemoryEntry(body.key, body.value);
        if (!validation.valid) {
          return extensionJsonResponse(
            request,
            {
              ok: false,
              message: validation.reason || "Memory rejected by security policy.",
              ...guestPayload,
            },
            400,
            guestHeaders,
          );
        }

        const id = body.id || globalThis.crypto.randomUUID();

        if (auth) {
          const { data, error } = await auth.db
            .from("memories")
            .upsert(
              {
                id,
                user_id: auth.userId,
                key: body.key.trim(),
                value: body.value.trim(),
                kind: body.kind,
                source: body.source,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "user_id,key" },
            )
            .select()
            .single();

          if (error) {
            return extensionJsonResponse(request, { ok: false, error: error.message }, 500);
          }

          return extensionJsonResponse(request, { ok: true, memory: data });
        }

        const memItem: StoredGuestMemory = {
          id,
          key: body.key.trim(),
          value: body.value.trim(),
          kind: body.kind,
          source: body.source,
          scope: body.scope,
          created_at: new Date().toISOString(),
        };

        let deduplicated = false;
        let replacedOutdated = false;
        let resolvedMemory: StoredGuestMemory = memItem;

        await updateScopedCollection<StoredGuestMemory[]>(
          scope.scopeId,
          "memories",
          getDefaultGuestMemories(),
          (current) => {
            const active = current.filter((m) => !m.outdated);
            const existingIdx = active.findIndex(
              (m) => m.key.toLowerCase() === memItem.key.toLowerCase(),
            );
            if (existingIdx >= 0) {
              const existing = active[existingIdx]!;
              if (existing.value.toLowerCase() === memItem.value.toLowerCase()) {
                deduplicated = true;
                resolvedMemory = existing;
                return active;
              }
              replacedOutdated = true;
              const remaining = active.filter((_, idx) => idx !== existingIdx);
              return [memItem, ...remaining].slice(0, 100);
            }
            return [memItem, ...active].slice(0, 100);
          },
        );

        if (deduplicated) {
          return extensionJsonResponse(
            request,
            {
              ok: true,
              memory: resolvedMemory,
              deduplicated: true,
              isGuest: true,
              ...guestPayload,
            },
            200,
            guestHeaders,
          );
        }

        return extensionJsonResponse(
          request,
          {
            ok: true,
            memory: resolvedMemory,
            replacedOutdated,
            isGuest: true,
            ...guestPayload,
          },
          200,
          guestHeaders,
        );
      },

      DELETE: async ({ request }) => {
        const scope = await resolveExtensionScope(request);
        const limited = checkMemoriesRateLimit(request, scope.scopeId);
        if (limited) return limited;

        const auth = scope.auth;
        const guestHeaders = getGuestHeaders(scope);
        const guestPayload = scope.guestSessionId ? { guestSessionId: scope.guestSessionId } : {};

        const url = new URL(request.url);
        const id = url.searchParams.get("id");
        const key = url.searchParams.get("key");

        if (!id && !key) {
          return extensionJsonResponse(
            request,
            { ok: false, message: "Must provide memory id or key to delete", ...guestPayload },
            400,
            guestHeaders,
          );
        }

        if (auth) {
          let query = auth.db.from("memories").delete().eq("user_id", auth.userId);
          if (id) {
            query = query.eq("id", id);
          } else if (key) {
            query = query.eq("key", key);
          }

          const { data, error } = await query.select("id");
          if (error) {
            return extensionJsonResponse(request, { ok: false, error: error.message }, 500);
          }
          if (!data || data.length === 0) {
            return extensionJsonResponse(
              request,
              { ok: false, deleted: false, message: "Memory not found." },
              404,
            );
          }
          return extensionJsonResponse(request, { ok: true, deleted: true });
        }

        let removed = false;
        await updateScopedCollection<StoredGuestMemory[]>(
          scope.scopeId,
          "memories",
          getDefaultGuestMemories(),
          (current) => {
            const idx = current.findIndex((m) => (id && m.id === id) || (key && m.key === key));
            if (idx < 0) return current;
            removed = true;
            return current.filter((_, i) => i !== idx);
          },
        );

        if (!removed) {
          return extensionJsonResponse(
            request,
            {
              ok: false,
              deleted: false,
              message: "Memory not found.",
              isGuest: true,
              ...guestPayload,
            },
            404,
            guestHeaders,
          );
        }

        return extensionJsonResponse(
          request,
          { ok: true, deleted: true, isGuest: true, ...guestPayload },
          200,
          guestHeaders,
        );
      },
    },
  },
});

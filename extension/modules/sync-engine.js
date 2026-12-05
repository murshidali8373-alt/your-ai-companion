/**
 * AI Buddy Hybrid Sync Engine (Chrome Local Storage <-> Supabase Cloud Sync)
 *
 * Conflict-Resolution Strategy:
 * 1. Pull before push. Never silently overwrite newer cloud data with older local data.
 * 2. Cloud wins whenever cloud.version > local.version OR (equal version and cloud.updatedAt >= local.updatedAt).
 * 3. Tombstones (`deletedAt`) prevent deleted memories/tasks from silently coming back during merge.
 * 4. Strict per-user isolation: authenticated data uses `user:<userId>`; guests use `guest`.
 *    Guest -> user migration happens ONLY when the user opts in explicitly.
 * 5. Offline writes buffer in `syncOutboxV1` and flush with exponential backoff + jitter when reachable.
 * 6. API keys are NEVER placed in sync payloads.
 */
(function initSyncEngine(globalScope) {
  "use strict";

  const OUTBOX_STORAGE_KEY = "syncOutboxV1";
  const SYNC_META_KEY = "syncStateMetaV1";

  function getScopeKey(session) {
    if (!session || session.isGuest) return "guest";
    const raw = session.userId || session.email;
    if (!raw || String(raw).toLowerCase() === "guest user") return "guest";
    return `user:${String(raw).toLowerCase().replace(/[^a-z0-9._@-]/g, "_")}`;
  }

  function toTimestampMs(isoOrMs) {
    if (typeof isoOrMs === "number" && Number.isFinite(isoOrMs)) return isoOrMs;
    if (typeof isoOrMs === "string" && isoOrMs) {
      const parsed = Date.parse(isoOrMs);
      if (Number.isFinite(parsed)) return parsed;
    }
    return 0;
  }

  /**
   * Resolves a local vs cloud record conflict deterministically without losing newer cloud updates.
   * Returns `"cloud" | "local" | "identical"`.
   */
  function resolveRecordConflict(localRec, cloudRec) {
    if (!localRec && !cloudRec) return "identical";
    if (!localRec) return "cloud";
    if (!cloudRec) return "local";

    const localVer = Number(localRec.version || 1);
    const cloudVer = Number(cloudRec.version || 1);
    if (cloudVer > localVer) return "cloud";
    if (localVer > cloudVer) return "local";

    const localTs = toTimestampMs(localRec.updatedAt || localRec.updated_at);
    const cloudTs = toTimestampMs(cloudRec.updatedAt || cloudRec.updated_at);
    if (cloudTs > localTs) return "cloud";
    if (localTs > cloudTs) return "local";

    if (Boolean(cloudRec.deletedAt || cloudRec.deleted_at) && !Boolean(localRec.deletedAt || localRec.deleted_at)) {
      return "cloud";
    }
    return "identical";
  }

  /**
   * Merges two arrays of versioned memory/item records keyed by `key || id`.
   * Respects cloud-wins for equal/newer cloud timestamps and preserves tombstones.
   */
  function mergeVersionedCollection(localItems, cloudItems, idField = "key") {
    const map = new Map();
    const listLocal = Array.isArray(localItems) ? localItems : [];
    const listCloud = Array.isArray(cloudItems) ? cloudItems : [];

    for (const item of listLocal) {
      const k = item?.[idField] || item?.id;
      if (!k) continue;
      map.set(String(k), item);
    }

    const toPush = [];
    for (const cItem of listCloud) {
      const k = cItem?.[idField] || cItem?.id;
      if (!k) continue;
      const keyStr = String(k);
      const lItem = map.get(keyStr);
      if (!lItem) {
        map.set(keyStr, cItem);
      } else {
        const winner = resolveRecordConflict(lItem, cItem);
        if (winner === "cloud") {
          map.set(keyStr, cItem);
        } else if (winner === "local") {
          toPush.push(lItem);
        }
      }
    }

    for (const [keyStr, lItem] of map.entries()) {
      const inCloud = listCloud.some((c) => String(c?.[idField] || c?.id || "") === keyStr);
      if (!inCloud) {
        toPush.push(lItem);
      }
    }

    const mergedActive = Array.from(map.values()).filter(
      (item) => !(item?.deletedAt || item?.deleted_at),
    );
    return {
      mergedActive,
      mergedAll: Array.from(map.values()),
      localToPush: toPush,
    };
  }

  function sanitizeSyncPayload(payload) {
    if (!payload || typeof payload !== "object") return payload;
    const forbiddenKeyRe = /^(?:userApiKey|apiKey|geminiApiKey|groqApiKey|openrouterApiKey|encryptedProviderVaultV1|accessToken|refreshToken)$/i;
    if (Array.isArray(payload)) {
      return payload.map(sanitizeSyncPayload);
    }
    const clean = {};
    for (const [k, v] of Object.entries(payload)) {
      if (forbiddenKeyRe.test(k)) continue;
      clean[k] = typeof v === "object" && v !== null ? sanitizeSyncPayload(v) : v;
    }
    return clean;
  }

  async function enqueueOutboxMutation(mutation, storageOverride) {
    const storageLocal = storageOverride || (typeof chrome !== "undefined" ? chrome.storage?.local : null);
    if (!storageLocal?.get || !storageLocal?.set) return false;
    const res = await storageLocal.get(OUTBOX_STORAGE_KEY).catch(() => ({}));
    const list = Array.isArray(res[OUTBOX_STORAGE_KEY]) ? res[OUTBOX_STORAGE_KEY] : [];
    const safeMutation = {
      id: mutation.id || `mut_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      scope: mutation.scope || "guest",
      kind: mutation.kind || "memory",
      op: mutation.op || "upsert",
      payload: sanitizeSyncPayload(mutation.payload),
      attempts: Number(mutation.attempts || 0),
      nextRetryAtMs: Number(mutation.nextRetryAtMs || 0),
      createdAt: mutation.createdAt || new Date().toISOString(),
    };
    list.push(safeMutation);
    await storageLocal.set({ [OUTBOX_STORAGE_KEY]: list.slice(-50) });
    return true;
  }

  async function flushOutbox(pushFn, scope, storageOverride) {
    const storageLocal = storageOverride || (typeof chrome !== "undefined" ? chrome.storage?.local : null);
    if (!storageLocal?.get || typeof pushFn !== "function") {
      return { flushed: 0, remaining: 0 };
    }
    const res = await storageLocal.get(OUTBOX_STORAGE_KEY).catch(() => ({}));
    const list = Array.isArray(res[OUTBOX_STORAGE_KEY]) ? res[OUTBOX_STORAGE_KEY] : [];
    if (list.length === 0) return { flushed: 0, remaining: 0 };

    const now = Date.now();
    const kept = [];
    let flushed = 0;

    for (const item of list) {
      if (scope && item.scope !== scope) {
        kept.push(item);
        continue;
      }
      if (item.nextRetryAtMs && now < item.nextRetryAtMs) {
        kept.push(item);
        continue;
      }
      try {
        const ok = await pushFn(item);
        if (ok) {
          flushed += 1;
        } else {
          throw new Error("Push rejected");
        }
      } catch {
        const attempts = Number(item.attempts || 0) + 1;
        const backoff = Math.min(60000, 1000 * Math.pow(2, attempts)) + Math.round(Math.random() * 400);
        if (attempts <= 6) {
          kept.push({ ...item, attempts, nextRetryAtMs: now + backoff });
        }
      }
    }

    await storageLocal.set({ [OUTBOX_STORAGE_KEY]: kept });
    return { flushed, remaining: kept.length };
  }

  async function clearSensitiveStateOnSignOut(storageOverride) {
    const storageLocal = storageOverride || (typeof chrome !== "undefined" ? chrome.storage?.local : null);
    if (!storageLocal?.remove) return false;
    await storageLocal
      .remove([
        "session",
        "conversationBuffer",
        "savedCheckpoint",
        "ai_buddy_active_plan",
        SYNC_META_KEY,
      ])
      .catch(() => {});
    return true;
  }

  async function updateSyncStatus(statusUpdate, storageOverride) {
    const storageLocal = storageOverride || (typeof chrome !== "undefined" ? chrome.storage?.local : null);
    if (!storageLocal?.set) return;
    await storageLocal
      .set({
        [SYNC_META_KEY]: {
          ...statusUpdate,
          updatedAt: new Date().toISOString(),
        },
      })
      .catch(() => {});
  }

  async function mergeGuestMemoriesOnOptIn(session, storageOverride) {
    const storageLocal = storageOverride || (typeof chrome !== "undefined" ? chrome.storage?.local : null);
    const scope = getScopeKey(session);
    if (!storageLocal || scope === "guest") return { merged: 0 };

    const data = await storageLocal
      .get(["localMemories", "scopedLocalMemories"])
      .catch(() => ({}));
    const guestList = Array.isArray(data.localMemories) ? data.localMemories : [];
    const scopedAll =
      data.scopedLocalMemories && typeof data.scopedLocalMemories === "object"
        ? { ...data.scopedLocalMemories }
        : {};
    const userScopeRaw = scope.replace(/^user:/, "");
    const existingUser = Array.isArray(scopedAll[userScopeRaw]) ? scopedAll[userScopeRaw] : [];
    const { mergedActive } = mergeVersionedCollection(guestList, existingUser, "key");
    scopedAll[userScopeRaw] = mergedActive;
    await storageLocal.set({ scopedLocalMemories: scopedAll });
    return { merged: guestList.length, total: mergedActive.length };
  }

  globalScope.AiBuddySyncEngine = {
    OUTBOX_STORAGE_KEY,
    SYNC_META_KEY,
    getScopeKey,
    resolveRecordConflict,
    mergeVersionedCollection,
    sanitizeSyncPayload,
    enqueueOutboxMutation,
    flushOutbox,
    clearSensitiveStateOnSignOut,
    updateSyncStatus,
    mergeGuestMemoriesOnOptIn,
  };
})(typeof globalThis !== "undefined" ? globalThis : self);

# AI Buddy 2.0 — Hybrid Persistence & Sync Conflict-Resolution Strategy

## Overview
AI Buddy 2.0 combines fast offline-capable `chrome.storage.local` persistence with optional Supabase cloud synchronization (`supabase/migrations/20261204225000_sync_and_scoped_state.sql` and `extension/modules/sync-engine.js`).

## Conflict-Resolution Rules (Pull Before Push)
1. **Cloud-Wins on Equal or Newer State**:
   - Every synced record carries an integer `version`, an ISO timestamp `updated_at`, and an optional tombstone `deleted_at`.
   - When merging local and cloud records, if `cloud.version > local.version`, or `cloud.version === local.version && cloud.updated_at >= local.updated_at`, **cloud wins**.
   - Local changes only overwrite cloud when `local.version > cloud.version` (or same version with strictly newer `updated_at`), preventing stale local caches from silently clobbering newer cloud edits.
2. **Tombstone Preservation**:
   - Deletions record `deleted_at` rather than dropping keys prematurely, so offline caches cannot resurrect deleted items on reconnect.
3. **Offline Outbox with Exponential Backoff + Jitter**:
   - Offline writes enqueue into `syncOutboxV1` and retry with exponential backoff + random jitter up to 6 attempts once backend connectivity returns.
4. **Strict Per-User & Guest Isolation**:
   - Authenticated users store records under `user:<userId>`; guests store under `guest`.
   - Sign-out clears active `session`, `conversationBuffer`, `savedCheckpoint`, `ai_buddy_active_plan`, and sync cursors while leaving isolated account namespaces intact.
   - Guest-to-user data merge (`mergeGuestMemoriesOnOptIn`) only runs when explicitly confirmed by the user.
5. **No Secrets Synced**:
   - `sanitizeSyncPayload` strips `userApiKey`, `apiKey`, `encryptedProviderVaultV1`, `accessToken`, and `refreshToken` before any cloud write or outbox entry.

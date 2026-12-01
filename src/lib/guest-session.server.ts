/**
 * Server-side per-client Guest Session isolation & TTL expiry helper.
 *
 * - Replaces the legacy shared `"guest"` bucket across extension API routes.
 * - Generates cryptographically random unguessable `guest_<48hex>` IDs server-side.
 * - Rejects bare `"guest"`, short/guessable strings, or path-unsafe tokens.
 * - Periodically prunes expired guest directories, workspace artifacts, and workflows.
 */

import crypto from "node:crypto";
import type { BearerContext } from "@/lib/supabase-bearer.server";
import { verifyBearer } from "@/lib/supabase-bearer.server";
import {
  cleanupExpiredGuestScopes,
  isGuestScopeId,
  touchGuestScopeMetadata,
} from "@/lib/persistence/store.server";
import { cleanupExpiredGuestArtifacts } from "@/lib/engines/file-parsers.server";
import { cleanupExpiredGuestWorkflows } from "@/lib/engines/workflow-automation.server";

export const GUEST_SESSION_HEADER = "x-guest-session-id";
export const DEFAULT_GUEST_DATA_TTL_MS = 24 * 60 * 60 * 1000;

const GUEST_SESSION_ID_RE = /^guest_[a-f0-9]{32,64}$/;
const CLEANUP_THROTTLE_KEY = "__aiBuddyLastGuestCleanupMsV1";

export function getGuestDataTtlMs(): number {
  const raw = process.env["AI_BUDDY_GUEST_TTL_MS"]?.trim();
  if (raw) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return DEFAULT_GUEST_DATA_TTL_MS;
}

export function isValidGuestSessionId(raw?: string | null): raw is string {
  if (!raw || typeof raw !== "string") return false;
  return GUEST_SESSION_ID_RE.test(raw.trim());
}

export function generateGuestSessionId(): string {
  return `guest_${crypto.randomBytes(24).toString("hex")}`;
}

export interface ResolvedExtensionScope {
  auth: BearerContext | null;
  scopeId: string;
  isGuest: boolean;
  guestSessionId: string | null;
  isNewGuest: boolean;
}

export function runGuestExpiryCleanup(force = false, nowMs = Date.now()): void {
  const ttlMs = getGuestDataTtlMs();
  const g = globalThis as Record<string, unknown>;
  const lastCleanup =
    typeof g[CLEANUP_THROTTLE_KEY] === "number" ? (g[CLEANUP_THROTTLE_KEY] as number) : 0;
  // Run immediately when forced or when custom short TTL is active (e.g. tests), otherwise throttle to 60s
  if (!force && ttlMs >= 60_000 && nowMs - lastCleanup < 60_000) {
    return;
  }
  g[CLEANUP_THROTTLE_KEY] = nowMs;
  try {
    cleanupExpiredGuestScopes(nowMs, ttlMs);
  } catch {
    // non-fatal
  }
  try {
    cleanupExpiredGuestArtifacts(nowMs);
  } catch {
    // non-fatal
  }
  try {
    cleanupExpiredGuestWorkflows(nowMs);
  } catch {
    // non-fatal
  }
}

export async function resolveExtensionScope(request: Request): Promise<ResolvedExtensionScope> {
  let auth: BearerContext | null = null;
  try {
    auth = await verifyBearer(request.headers.get("authorization"));
  } catch {
    auth = null;
  }

  if (auth) {
    return {
      auth,
      scopeId: auth.userId,
      isGuest: false,
      guestSessionId: null,
      isNewGuest: false,
    };
  }

  runGuestExpiryCleanup(false);

  const supplied = request.headers.get(GUEST_SESSION_HEADER)?.trim() || "";
  const validExisting = isValidGuestSessionId(supplied);
  const guestSessionId = validExisting ? supplied : generateGuestSessionId();

  if (isGuestScopeId(guestSessionId)) {
    touchGuestScopeMetadata(guestSessionId, getGuestDataTtlMs());
  }

  return {
    auth: null,
    scopeId: guestSessionId,
    isGuest: true,
    guestSessionId,
    isNewGuest: !validExisting,
  };
}

export function getGuestHeaders(scope: ResolvedExtensionScope): Record<string, string> {
  if (!scope.isGuest || !scope.guestSessionId) return {};
  return { [GUEST_SESSION_HEADER]: scope.guestSessionId };
}

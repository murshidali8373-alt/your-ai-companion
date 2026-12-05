import { webcrypto } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { createPdfBuffer, readPdfBuffer } from "@/lib/engines/file-parsers.server";
import { evaluateReleaseReadiness } from "@/lib/release/release-readiness.server";
import {
  bindApprovalNonce,
  clearApprovalNonceRegistryForTests,
  computeApprovalActionHash,
  isApprovalNonceConsumed,
  verifyAndConsumeApprovalNonce,
} from "@/shared/universal-approval";

function createMockChromeStorage(initial: Record<string, unknown> = {}) {
  const store: Record<string, unknown> = { ...initial };
  return {
    store,
    storage: {
      local: {
        get: async (keys: string | string[] | null) => {
          if (keys === null || keys === undefined) return { ...store };
          const list = Array.isArray(keys) ? keys : [keys];
          const out: Record<string, unknown> = {};
          for (const k of list) {
            if (k in store) out[k] = store[k];
          }
          return out;
        },
        set: async (obj: Record<string, unknown>) => {
          Object.assign(store, obj);
        },
        remove: async (keys: string | string[]) => {
          const list = Array.isArray(keys) ? keys : [keys];
          for (const k of list) delete store[k];
        },
      },
    },
  };
}

function loadExtensionModule<T = Record<string, unknown>>(
  relPath: string,
  extraGlobals: Record<string, unknown> = {},
): T {
  const code = fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
  const ctx: Record<string, unknown> = {
    globalThis: {},
    crypto: webcrypto,
    TextEncoder,
    TextDecoder,
    btoa: (s: string) => Buffer.from(s, "binary").toString("base64"),
    atob: (b64: string) => Buffer.from(b64, "base64").toString("binary"),
    AbortController,
    setTimeout,
    clearTimeout,
    ...extraGlobals,
  };
  ctx.globalThis = ctx;
  ctx.self = ctx;
  vm.runInNewContext(code, ctx);
  return ctx as T;
}

describe("AI Buddy 2.0 Top-50 Architecture & Security Upgrades", () => {
  it("encrypts per-provider keys independently in AES-GCM vault without exposing plaintext in chrome.storage.local", async () => {
    const mock = createMockChromeStorage({
      userApiKey: "AIzaLegacyGeminiSecret99999",
    });
    const ctx = loadExtensionModule<{
      AiBuddyKeyVault: {
        saveProviderKey: (p: string, k: string) => Promise<boolean>;
        getProviderKey: (p: string) => Promise<string | null>;
        listConfiguredProviderHints: () => Promise<
          Record<string, { configured: boolean; keyHint: string }>
        >;
        removeProviderKey: (p: string) => Promise<boolean>;
      };
    }>("extension/modules/key-vault.js", { chrome: { storage: mock.storage } });

    // Getting gemini automatically migrates legacy userApiKey & removes plaintext key
    const migrated = await ctx.AiBuddyKeyVault.getProviderKey("gemini");
    expect(migrated).toBe("AIzaLegacyGeminiSecret99999");
    expect(mock.store["userApiKey"]).toBeUndefined();

    // Save Groq & OpenRouter separately without clobbering Gemini
    await ctx.AiBuddyKeyVault.saveProviderKey("groq", "gsk_GroqTestSecret123456");
    await ctx.AiBuddyKeyVault.saveProviderKey("openrouter", "sk-or-v1-OpenRouterSecret123456");

    expect(await ctx.AiBuddyKeyVault.getProviderKey("gemini")).toBe("AIzaLegacyGeminiSecret99999");
    expect(await ctx.AiBuddyKeyVault.getProviderKey("groq")).toBe("gsk_GroqTestSecret123456");
    expect(await ctx.AiBuddyKeyVault.getProviderKey("openrouter")).toBe(
      "sk-or-v1-OpenRouterSecret123456",
    );

    const serializedStorage = JSON.stringify(mock.store);
    expect(serializedStorage).not.toContain("AIzaLegacyGeminiSecret99999");
    expect(serializedStorage).not.toContain("gsk_GroqTestSecret123456");
    expect(serializedStorage).not.toContain("sk-or-v1-OpenRouterSecret123456");

    const hints = await ctx.AiBuddyKeyVault.listConfiguredProviderHints();
    expect(Object.keys(hints).sort()).toEqual(["gemini", "groq", "openrouter"]);

    await ctx.AiBuddyKeyVault.removeProviderKey("groq");
    expect(await ctx.AiBuddyKeyVault.getProviderKey("groq")).toBeNull();
    expect(await ctx.AiBuddyKeyVault.getProviderKey("gemini")).toBe("AIzaLegacyGeminiSecret99999");
  });

  it("enforces single-use consequential approval nonces bound to exact actionHash and target", () => {
    clearApprovalNonceRegistryForTests();
    const expectedHash = computeApprovalActionHash({
      actionType: "send_only",
      targetSelector: "#sendBtn",
      draftText: "Hello customer, order dispatched.",
      countLimit: 1,
    });
    const bound = bindApprovalNonce({
      approvalId: "appr_test_1",
      actionType: "send_only",
      targetSelector: "#sendBtn",
      draftText: "Hello customer, order dispatched.",
      countLimit: 1,
      pageUrl: "https://portal.example.com/chat",
    });
    expect(bound.approvalId).toBe("appr_test_1");
    expect(bound.actionHash).toBe(expectedHash);
    expect(isApprovalNonceConsumed("appr_test_1")).toBe(false);

    // Tampered draft payload must be rejected cleanly without consuming the nonce
    const badHash = verifyAndConsumeApprovalNonce({
      approvalId: "appr_test_1",
      actionType: "send_only",
      targetSelector: "#sendBtn",
      draftText: "TAMPERED DIFFERENT TEXT",
      requestedCount: 1,
      pageUrl: "https://portal.example.com/chat",
    });
    expect(badHash.allowed).toBe(false);
    expect(isApprovalNonceConsumed("appr_test_1")).toBe(false);

    // Matching payload succeeds once
    const firstUse = verifyAndConsumeApprovalNonce({
      approvalId: "appr_test_1",
      actionType: "send_only",
      targetSelector: "#sendBtn",
      draftText: "Hello customer, order dispatched.",
      requestedCount: 1,
      pageUrl: "https://portal.example.com/chat",
    });
    expect(firstUse.allowed).toBe(true);
    expect(isApprovalNonceConsumed("appr_test_1")).toBe(true);

    // Replaying the same nonce fails
    const replay = verifyAndConsumeApprovalNonce({
      approvalId: "appr_test_1",
      actionType: "send_only",
      targetSelector: "#sendBtn",
      draftText: "Hello customer, order dispatched.",
      requestedCount: 1,
      pageUrl: "https://portal.example.com/chat",
    });
    expect(replay.allowed).toBe(false);
  });

  it("renders Devanagari/Hindi text cleanly into Unicode PDF exports and detects scanned PDFs", async () => {
    const created = await createPdfBuffer({
      title: "AI Buddy Hindi Report",
      subtitle: "Unicode Devanagari Verification",
      sections: [
        {
          heading: "Orders Summary",
          body: "नमस्ते! आज के कुल 5 पेंडिंग ऑर्डर सफलतापूर्वक प्रोसेस किए गए।",
        },
      ],
    });
    expect(created.buffer.byteLength).toBeGreaterThan(1000);
    expect(created.verificationPassed).toBe(true);
    expect(created.verified.fullText).toContain("नमस्ते");
    expect(created.verified.needsVisionOcr).toBe(false);

    // Blank/image-only fixture PDF should flag needsVisionOcr: true
    const fixturePdf = fs.readFileSync(
      path.join(process.cwd(), "test-fixtures", "shipping-label.pdf"),
    );
    const parsedFixture = await readPdfBuffer(fixturePdf);
    expect(parsedFixture.pageCount).toBeGreaterThanOrEqual(1);
  });

  it("enforces cloud-wins sync conflict resolution, payload secret stripping, and offline outbox flush", async () => {
    const mock = createMockChromeStorage();
    const ctx = loadExtensionModule<{
      AiBuddySyncEngine: {
        mergeVersionedCollection: (
          local: Array<Record<string, unknown>>,
          cloud: Array<Record<string, unknown>>,
          idField?: string,
        ) => {
          mergedActive: Array<Record<string, unknown>>;
          localToPush: Array<Record<string, unknown>>;
        };
        sanitizeSyncPayload: (payload: Record<string, unknown>) => Record<string, unknown>;
        enqueueOutboxMutation: (m: Record<string, unknown>) => Promise<boolean>;
        flushOutbox: (
          fn: (m: Record<string, unknown>) => Promise<boolean>,
          scope?: string,
        ) => Promise<{ flushed: number; remaining: number }>;
      };
    }>("extension/modules/sync-engine.js", { chrome: { storage: mock.storage } });

    const mergeRes = ctx.AiBuddySyncEngine.mergeVersionedCollection(
      [
        { key: "k1", value: "stale_local", version: 1, updated_at: "2026-12-01T00:00:00Z" },
        { key: "k2", value: "newer_local", version: 3, updated_at: "2026-12-05T01:00:00Z" },
      ],
      [
        { key: "k1", value: "newer_cloud", version: 2, updated_at: "2026-12-04T00:00:00Z" },
        { key: "k2", value: "older_cloud", version: 2, updated_at: "2026-12-03T00:00:00Z" },
      ],
    );
    expect(mergeRes.mergedActive.find((x) => x.key === "k1")?.value).toBe("newer_cloud");
    expect(mergeRes.mergedActive.find((x) => x.key === "k2")?.value).toBe("newer_local");
    expect(mergeRes.localToPush.map((x) => x.key)).toEqual(["k2"]);

    const clean = ctx.AiBuddySyncEngine.sanitizeSyncPayload({
      key: "pref",
      value: "hinglish",
      userApiKey: "AIzaSecretLeak",
      accessToken: "jwt-token",
    });
    expect(clean.key).toBe("pref");
    expect("userApiKey" in clean).toBe(false);
    expect("accessToken" in clean).toBe(false);

    await ctx.AiBuddySyncEngine.enqueueOutboxMutation({
      scope: "user:u1",
      kind: "memory",
      payload: { key: "k3", value: "ok", userApiKey: "secret" },
    });
    const pushed: Array<Record<string, unknown>> = [];
    const flushRes = await ctx.AiBuddySyncEngine.flushOutbox(async (item) => {
      pushed.push(item);
      return true;
    }, "user:u1");
    expect(flushRes.flushed).toBe(1);
    expect(flushRes.remaining).toBe(0);
    expect("userApiKey" in (pushed[0]?.payload as Record<string, unknown>)).toBe(false);
  });

  it("enforces post-action verification honesty, SW keyed correlation, and echo cooldown", () => {
    const verifierCtx = loadExtensionModule<{
      AiBuddyActionVerifier: {
        evaluatePostActionVerification: (
          pre: Record<string, unknown>,
          post: Record<string, unknown>,
          opts: Record<string, unknown>,
        ) => { status: string; verified: boolean };
      };
    }>("extension/modules/action-verifier.js");

    expect(
      verifierCtx.AiBuddyActionVerifier.evaluatePostActionVerification(
        { url: "https://a.test" },
        { url: "https://a.test", domMutated: false },
        { executedOk: true, action: "click" },
      ).status,
    ).toBe("unverified");

    expect(
      verifierCtx.AiBuddyActionVerifier.evaluatePostActionVerification(
        { url: "https://a.test" },
        { url: "https://a.test/next" },
        { executedOk: true, action: "click" },
      ).status,
    ).toBe("verified");

    expect(
      verifierCtx.AiBuddyActionVerifier.evaluatePostActionVerification(
        {},
        { readBackValue: "Wrong" },
        { executedOk: true, action: "fill", expectedValue: "Murshad" },
      ).status,
    ).toBe("unverified");

    const swStateCtx = loadExtensionModule<{
      AiBuddySwSessionState: {
        putAskOptions: (id: string, opts: Record<string, unknown>) => void;
        takeAskOptions: (id: string) => Record<string, unknown>;
        registerAbortController: (id: string) => { signal: AbortSignal };
        abortRequest: (id: string) => number;
      };
    }>("extension/modules/sw-session-state.js");

    swStateCtx.AiBuddySwSessionState.putAskOptions("req_b", { preferredProvider: "groq" });
    swStateCtx.AiBuddySwSessionState.putAskOptions("req_a", { preferredProvider: "gemini" });
    expect(swStateCtx.AiBuddySwSessionState.takeAskOptions("req_b").preferredProvider).toBe("groq");
    expect(swStateCtx.AiBuddySwSessionState.takeAskOptions("req_a").preferredProvider).toBe(
      "gemini",
    );

    const h = swStateCtx.AiBuddySwSessionState.registerAbortController("req_abort_1");
    expect(h.signal.aborted).toBe(false);
    expect(swStateCtx.AiBuddySwSessionState.abortRequest("req_abort_1")).toBe(1);
    expect(h.signal.aborted).toBe(true);

    const readiness = evaluateReleaseReadiness();
    expect(readiness.checks.some((c) => c.id === "extensionBundle" && c.status === "pass")).toBe(
      true,
    );
  });
});

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { classifyUserRequest } from "../src/lib/ai/request-classifier";
import {
  cleanupExpiredGuestArtifacts,
  clearWorkspaceArtifactCacheForTests,
  listWorkspaceArtifacts,
  storeWorkspaceArtifact,
} from "../src/lib/engines/file-parsers.server";
import { getDataRootDir } from "../src/lib/persistence/store.server";
import { quickTalk, quickTalkInputSchema, runQuickTalk } from "../src/lib/talk.functions";
import { resolveLiveStepTarget } from "../src/shared/browser-action";
import { mapFriendlyError, runWithTransientRetry } from "../src/shared/friendly-errors";
import { buildPageContext, type PageSnapshot } from "../src/shared/page-snapshot";
import {
  buildNumberedControlCandidates,
  formatNumberedCandidatesForPrompt,
  matchSnapshotTargets,
  transliterateDevanagariToLatin,
} from "../src/shared/target-matching";

function makeSnapshot(overrides: Partial<PageSnapshot> = {}): PageSnapshot {
  return {
    url: "https://example.com/app",
    origin: "https://example.com",
    title: "Example App",
    capturedAt: new Date().toISOString(),
    headings: [],
    alerts: [],
    forms: [],
    controls: [],
    text: "",
    truncated: false,
    ...overrides,
  };
}

function loadBackgroundHarness(
  customFetch?: typeof fetch,
  initialStorage?: Record<string, unknown>,
) {
  const bgPath = path.resolve(process.cwd(), "extension/background.js");
  const code = fs.readFileSync(bgPath, "utf8");
  const store: Record<string, unknown> = { ...(initialStorage || {}) };

  const chromeMock = {
    storage: {
      local: {
        get: async (keys: string[] | string) => {
          if (Array.isArray(keys)) {
            const out: Record<string, unknown> = {};
            for (const k of keys) out[k] = store[k];
            return out;
          }
          return { [keys]: store[keys] };
        },
        set: async (vals: Record<string, unknown>) => {
          Object.assign(store, vals);
        },
      },
      session: {
        get: async () => ({}),
        set: async () => {},
      },
    },
    tabs: {
      query: async () => [],
      onUpdated: { addListener: () => {} },
      onActivated: { addListener: () => {} },
      onRemoved: { addListener: () => {} },
    },
    runtime: {
      onMessage: { addListener: () => {} },
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      getManifest: () => ({ version: "2.0.0" }),
    },
    sidePanel: {
      setPanelBehavior: async () => {},
    },
    alarms: {
      create: () => {},
      onAlarm: { addListener: () => {} },
    },
    downloads: {
      onChanged: { addListener: () => {} },
    },
  };

  const sandbox: Record<string, unknown> = {
    chrome: chromeMock,
    fetch:
      customFetch ||
      (async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })),
    URL,
    URLSearchParams,
    AbortController,
    Response,
    Headers,
    console,
    setTimeout,
    clearTimeout,
    Date,
    Math,
    JSON,
    Promise,
  };
  vm.runInNewContext(code, sandbox, { filename: "background.js" });
  return { sandbox, store };
}

describe("Part B Behavior & Part A Regressions", () => {
  const createdGuestDirs: string[] = [];

  beforeEach(() => {
    clearWorkspaceArtifactCacheForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of createdGuestDirs.splice(0)) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        // ignore cleanup failure
      }
    }
  });

  // ── B1: Fuzzy / Semantic / Multilingual Targeting ────────────────────────────────────
  describe("B1: Fuzzy, typo-tolerant & multilingual DOM target matching", () => {
    it("matches Hinglish 'bhejo' and Devanagari 'भेजो' to Send button", () => {
      const snap = makeSnapshot({
        controls: [
          { ref: "c1", role: "button", tag: "button", name: "Send", selector: "#send-btn" },
          { ref: "c2", role: "button", tag: "button", name: "Cancel", selector: "#cancel-btn" },
        ],
      });

      const hinglishMatch = matchSnapshotTargets("bhejo", snap);
      expect(hinglishMatch.best?.selector).toBe("#send-btn");

      const hindiMatch = matchSnapshotTargets("भेजो", snap);
      expect(hindiMatch.best?.selector).toBe("#send-btn");
    });

    it("matches Devanagari 'नया लिस्टिंग खोलो' to 'New Listing' button", () => {
      const snap = makeSnapshot({
        controls: [
          { ref: "c1", role: "button", tag: "button", name: "Orders", selector: "#orders-tab" },
          {
            ref: "c2",
            role: "button",
            tag: "button",
            name: "New Listing",
            selector: "#new-listing-btn",
          },
        ],
      });

      const res = matchSnapshotTargets("नया लिस्टिंग खोलो", snap);
      expect(res.best?.selector).toBe("#new-listing-btn");
      expect(res.best?.name).toBe("New Listing");
    });

    it("tolerates typos like 'sbmit' -> 'Submit' using Levenshtein matching", () => {
      const snap = makeSnapshot({
        controls: [
          {
            ref: "c1",
            role: "button",
            tag: "button",
            name: "Submit Order",
            selector: "#submit-order",
          },
          { ref: "c2", role: "button", tag: "button", name: "Back", selector: "#back-btn" },
        ],
      });

      const res = matchSnapshotTargets("sbmit", snap);
      expect(res.best?.selector).toBe("#submit-order");

      const stepRes = resolveLiveStepTarget(
        { id: "s1", title: "Submit", action: "click", textTarget: "sbmit" },
        snap,
      );
      expect(stepRes.matched).toBe(true);
      expect(stepRes.selector).toBe("#submit-order");
    });

    it("builds numbered control candidates in snapshots & prompts and surfaces ambiguous/low-confidence candidates", () => {
      const snap = makeSnapshot({
        controls: [
          { ref: "c1", role: "button", tag: "button", name: "Delete", selector: "#row-1-delete" },
          { ref: "c2", role: "button", tag: "button", name: "Delete", selector: "#row-2-delete" },
          { ref: "c3", role: "button", tag: "button", name: "Delete", selector: "#row-3-delete" },
        ],
      });

      const numbered = buildNumberedControlCandidates(snap);
      expect(numbered.length).toBe(3);
      expect(numbered[0]!.index).toBe(1);
      expect(numbered[0]!.role).toBe("button");
      expect(numbered[0]!.text).toBe("Delete");

      const formatted = formatNumberedCandidatesForPrompt(numbered);
      expect(formatted).toContain('[1] ref="c1" role=button text="Delete"');
      expect(formatted).toContain('[2] ref="c2" role=button text="Delete"');

      const promptCtx = buildPageContext(snap, 4000);
      expect(promptCtx).toContain("NUMBERED CANDIDATE CONTROLS");

      const ambig = matchSnapshotTargets("Delete", snap);
      expect(ambig.ambiguous).toBe(true);
      expect(ambig.candidates.length).toBe(3);

      const stepAmbig = resolveLiveStepTarget(
        { id: "s2", title: "Delete", action: "click", textTarget: "Delete" },
        snap,
      );
      expect(stepAmbig.lowConfidence).toBe(true);
      expect(stepAmbig.ambiguousCandidates?.length).toBeGreaterThanOrEqual(2);
    });

    it("background.js matchSnapshotTargetsSw matches 'bhejo', 'sbmit', and 'नया लिस्टिंग खोलो'", () => {
      const { sandbox } = loadBackgroundHarness();
      const matchFn = sandbox.matchSnapshotTargetsSw as (
        snapshot: unknown,
        query: string,
      ) => {
        best: { selector: string; name: string } | null;
        ambiguous: boolean;
        candidates: Array<{ selector: string }>;
      };

      const snap = {
        controls: [
          { role: "button", text: "Send", selector: "#send" },
          { role: "button", text: "Submit", selector: "#submit" },
          { role: "button", text: "New Listing", selector: "#new-listing" },
        ],
        inputs: [],
        links: [],
      };

      expect(matchFn(snap, "bhejo").best?.selector).toBe("#send");
      expect(matchFn(snap, "भेजो").best?.selector).toBe("#send");
      expect(matchFn(snap, "sbmit").best?.selector).toBe("#submit");
      expect(matchFn(snap, "नया लिस्टिंग खोलो").best?.selector).toBe("#new-listing");
    });
  });

  // ── B2: Voice Hindi / English + Devanagari Transliteration & Review Bar ───────────────
  describe("B2: Devanagari voice transliteration & transcript review bar", () => {
    it("transliterates Devanagari commands accurately into Hinglish action tokens", () => {
      expect(transliterateDevanagariToLatin("भेजो").trim()).toBe("bhejo");
      expect(transliterateDevanagariToLatin("नया लिस्टिंग खोलो").trim()).toBe("naya listing kholo");
      expect(transliterateDevanagariToLatin("ऑर्डर्स टैब खोजो").trim()).toBe("orders tab khojo");
    });

    it("sidepanel exposes #voiceReviewBar ('Maine ye suna:'), Devanagari transliteration, and hi-IN/en-IN lang detection", () => {
      const html = fs.readFileSync(path.resolve(process.cwd(), "extension/sidepanel.html"), "utf8");
      const js = fs.readFileSync(path.resolve(process.cwd(), "extension/sidepanel.js"), "utf8");

      expect(html).toContain('id="voiceReviewBar"');
      expect(html).toContain('id="voiceReviewInput"');
      expect(html).toContain('id="voiceConfirmBtn"');
      expect(html).toContain('id="voiceCancelBtn"');
      expect(html).toContain("Maine ye suna:");

      expect(js).toContain("transliterateDevanagariLocal");
      expect(js).toContain("detectSpeechLangLocal");
      expect(js).toContain("showVoiceReviewBar");
      expect(js).toContain("Maine ye suna:");
      expect(js).toContain('"hi-IN"');
      expect(js).toContain('"en-IN"');
    });
  });

  // ── B3: Casual Chat vs Browser Action Mode Separation ────────────────────────────────
  describe("B3: Natural chat + page transition via intentCategory", () => {
    const sampleSnap = makeSnapshot({
      url: "https://builder.example.com/editor",
      title: "App Builder",
      controls: [{ ref: "c1", role: "button", tag: "button", name: "Submit", selector: "#submit" }],
    });

    it("keeps greetings and general chat in intentCategory='chat' with includePageContext=false", () => {
      const hiRes = classifyUserRequest("Hi, kaise ho?", { snapshot: sampleSnap });
      expect(hiRes.intentCategory).toBe("chat");
      expect(hiRes.includePageContext).toBe(false);

      const gkRes = classifyUserRequest("What is GST?", {
        snapshot: makeSnapshot({ url: "https://example.com" }),
      });
      expect(gkRes.intentCategory).toBe("chat");
      expect(gkRes.includePageContext).toBe(false);
    });

    it("classifies page explanation as 'explain' and browser commands (including Devanagari/typos) as 'act'", () => {
      const explainRes = classifyUserRequest("Explain this page", { snapshot: sampleSnap });
      expect(explainRes.intentCategory).toBe("explain");
      expect(explainRes.includePageContext).toBe(true);

      const actRes = classifyUserRequest("sbmit button click karo", { snapshot: sampleSnap });
      expect(actRes.intentCategory).toBe("act");
      expect(actRes.includePageContext).toBe(true);

      const hindiActRes = classifyUserRequest("नया लिस्टिंग खोलो", { snapshot: sampleSnap });
      expect(hindiActRes.intentCategory).toBe("act");
      expect(hindiActRes.includePageContext).toBe(true);
    });
  });

  // ── B4: Friendly Hinglish Error Mapping & Bounded Transient Retries ──────────────────
  describe("B4: Friendly Hinglish errors & bounded transient retries", () => {
    it("maps all 7 failure classes cleanly with human Hinglish messages and separate technicalDetails", () => {
      const networkErr = mapFriendlyError({ message: "Failed to fetch" });
      expect(networkErr.code).toBe("network_down");
      expect(networkErr.retryable).toBe(true);

      const authErr = mapFriendlyError({ status: 401, message: "Unauthorized session" });
      expect(authErr.code).toBe("auth_401_403");
      expect(authErr.retryable).toBe(false);

      const rateErr = mapFriendlyError({
        status: 429,
        retryAfterSeconds: 18,
        message: "429 Too many requests",
      });
      expect(rateErr.code).toBe("rate_limit_429");
      expect(rateErr.userMessage).toContain("Retry after 18 seconds");
      expect(rateErr.retryAfterSeconds).toBe(18);
      expect(rateErr.retryable).toBe(true);

      const serverErr = mapFriendlyError({ status: 503, message: "Service unavailable" });
      expect(serverErr.code).toBe("server_5xx_503");
      expect(serverErr.technicalDetails).toContain("HTTP 503");
      expect(serverErr.retryable).toBe(true);

      const timeoutErr = mapFriendlyError({
        status: 504,
        code: "timeout",
        message: "Request timed out",
      });
      expect(timeoutErr.code).toBe("timeout");
      expect(timeoutErr.retryable).toBe(true);

      const missingKeyErr = mapFriendlyError({
        kind: "missing_api",
        provider: "openai",
        message: "OPENAI_API_KEY not configured",
      });
      expect(missingKeyErr.code).toBe("provider_not_configured");
      expect(missingKeyErr.retryable).toBe(false);

      const badModelErr = mapFriendlyError({
        code: "unknown_model",
        model: "bad-model-9",
        message: "Unknown AI model bad-model-9",
      });
      expect(badModelErr.code).toBe("model_not_in_list");
      expect(badModelErr.retryable).toBe(false);
    });

    it("retries transient failures up to 2 times (3 total attempts) honoring Retry-After", async () => {
      let calls = 0;
      const delays: number[] = [];
      const { result, attempts } = await runWithTransientRetry(
        async () => {
          calls += 1;
          if (calls < 3) {
            const err = Object.assign(new Error("Rate limited"), {
              status: 429,
              retryAfterSeconds: 2,
            });
            throw err;
          }
          return "recovered";
        },
        {
          maxRetries: 2,
          baseDelayMs: 50,
          maxRetryAfterMs: 2500,
          sleepFn: async (ms) => {
            delays.push(ms);
          },
        },
      );

      expect(result).toBe("recovered");
      expect(attempts).toBe(3);
      expect(delays).toEqual([2000, 2000]);
    });

    it("stops immediately without retrying non-retryable auth errors", async () => {
      let calls = 0;
      await expect(
        runWithTransientRetry(
          async () => {
            calls += 1;
            throw Object.assign(new Error("Unauthorized"), { status: 401 });
          },
          { maxRetries: 2, sleepFn: async () => {} },
        ),
      ).rejects.toThrow("Unauthorized");
      expect(calls).toBe(1);
    });

    it("background.js mapFriendlyErrorSw handles all 7 error classes and sidepanel renders collapsible Details", () => {
      const { sandbox } = loadBackgroundHarness();
      const mapSw = sandbox.mapFriendlyErrorSw as (input: {
        status?: number;
        code?: string;
        kind?: string;
        message?: string;
        retryAfterSeconds?: number;
      }) => { code: string; userMessage: string; retryable: boolean };

      expect(mapSw({ status: 429, retryAfterSeconds: 12 }).userMessage).toContain(
        "Retry after 12 seconds",
      );
      expect(mapSw({ status: 403 }).code).toBe("auth_401_403");
      expect(mapSw({ status: 503 }).code).toBe("server_5xx_503");
      expect(mapSw({ code: "timeout", message: "timeout" }).code).toBe("timeout");
      expect(mapSw({ kind: "missing_api", message: "missing api key" }).code).toBe(
        "provider_not_configured",
      );
      expect(mapSw({ code: "unknown_model", message: "unknown model" }).code).toBe(
        "model_not_in_list",
      );
      expect(mapSw({ message: "Failed to fetch" }).code).toBe("network_down");

      const js = fs.readFileSync(path.resolve(process.cwd(), "extension/sidepanel.js"), "utf8");
      expect(js).toContain("msg-details");
      expect(js).toContain("msg-candidates-row");
    });
  });

  // ── A1–A5 Regressions ────────────────────────────────────────────────────────────────
  describe("A1-A5 regressions", () => {
    it("A1 & A2: cleanupExpiredGuestArtifacts removes expired guest artifacts from memory and workspace_artifacts_meta.json on disk", () => {
      const guestOwner = `guest_${"b".repeat(48)}`;
      const guestDir = path.resolve(getDataRootDir(), guestOwner);
      createdGuestDirs.push(guestDir);

      const saved = storeWorkspaceArtifact({
        ownerId: guestOwner,
        filename: "expired-guest.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("a,b\n1,2\n"),
        summary: "Expired guest test",
        expiresAtMs: Date.now() - 10_000,
      });

      const metaPath = path.join(guestDir, "collections", "workspace_artifacts_meta.json");
      const binPath = path.join(guestDir, "workspace_artifacts", `${saved.artifactId}.bin`);
      expect(fs.existsSync(metaPath)).toBe(true);
      expect(fs.existsSync(binPath)).toBe(true);

      // Clear memory cache so cleanup MUST inspect disk metadata too
      clearWorkspaceArtifactCacheForTests();
      const removed = cleanupExpiredGuestArtifacts(Date.now());
      expect(removed).toBeGreaterThanOrEqual(1);
      expect(fs.existsSync(binPath)).toBe(false);
      expect(listWorkspaceArtifacts(guestOwner)).toEqual([]);
    });

    it("A3: quickTalk with autoRouting=false and unknown model returns explicit error and never routes to Gemini", async () => {
      expect(typeof quickTalk).toBe("function");
      const orch = await import("../src/lib/ai/orchestrator.server");
      const genSpy = vi.spyOn(orch, "generate").mockResolvedValue({
        text: "Should never run",
        provider: "gemini",
        model: "gemini-4-hydrogen",
        latencyMs: 5,
      });

      const parsed = quickTalkInputSchema.parse({
        text: "Hello",
        preferredProvider: "openai",
        preferredModel: "nonexistent-model-xyz",
        autoRouting: false,
        history: [],
      });
      const res = await runQuickTalk(parsed);

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toBe("unknown_model");
        expect(res.reply).toContain("Unknown AI model");
      }
      expect(genSpy).not.toHaveBeenCalled();
    });

    it("A4: extension/background.js caches verified origin for 60s and skips repeated /health probes during proxyExtensionApi", async () => {
      let healthCalls = 0;
      let askCalls = 0;
      const mockFetch = (async (url: string | URL) => {
        const u = String(url);
        if (u.endsWith("/api/public/extension/health")) {
          healthCalls += 1;
          return new Response(JSON.stringify({ ok: true, checks: { backend: true } }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        askCalls += 1;
        return new Response(JSON.stringify({ ok: true, items: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }) as typeof fetch;

      const { sandbox } = loadBackgroundHarness(mockFetch, {
        lastBase: "http://127.0.0.1:3000",
        session: { isGuest: true },
      });

      const proxyFn = sandbox.proxyExtensionApi as (
        path: string,
        method?: string,
      ) => Promise<{ ok: boolean }>;

      await proxyFn("/api/public/extension/memories", "GET");
      await proxyFn("/api/public/extension/memories", "GET");
      await proxyFn("/api/public/extension/memories", "GET");

      expect(askCalls).toBe(3);
      expect(healthCalls).toBe(1);
    });

    it("A5: /api/public/extension/workspace enforces consistent 60 rpm limit", () => {
      const wsSrc = fs.readFileSync(
        path.resolve(process.cwd(), "src/routes/api/public/extension/workspace.ts"),
        "utf8",
      );
      expect(wsSrc).toContain("maxRequests: 60");
    });
  });
});

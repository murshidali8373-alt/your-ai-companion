import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { inferProviderFromApiKey } from "../src/lib/ai/provider-keys.server";
import { normalizeProviderError } from "../src/lib/ai/errors";
import { MODELS } from "../src/lib/ai/registry";
import { resolveProviderRouting } from "../src/lib/buddy-service.server";
import { mapFriendlyError } from "../src/shared/friendly-errors";

const ROOT = path.resolve(__dirname, "..");

function createBgSandbox(options: {
  customFetch: typeof fetch;
  initialStorage?: Record<string, unknown>;
  tabs?: Array<{ id: number; url: string; title?: string; windowId?: number }>;
  framesByTabId?: Record<
    number,
    Array<{
      frameId: number;
      origin: string;
      hostname: string;
      hasBridge?: boolean;
      title?: string;
    }>
  >;
  onBridgeFetch?: (
    tabId: number,
    frameId: number,
    msg: {
      type: string;
      url: string;
      method?: string;
      headers?: Record<string, string>;
      body?: string;
    },
  ) => { ok: boolean; status: number; contentType?: string; json?: unknown; text?: string };
}) {
  const store: Record<string, unknown> = { ...(options.initialStorage || {}) };
  const listeners: Array<
    (
      msg: Record<string, unknown>,
      sender: { url?: string; tab?: { id?: number } },
      sendResponse: (resp: unknown) => void,
    ) => unknown
  > = [];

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
        remove: async (keys: string | string[]) => {
          for (const k of Array.isArray(keys) ? keys : [keys]) {
            delete store[k];
          }
        },
      },
      session: {
        get: async () => ({}),
        set: async () => {},
      },
    },
    tabs: {
      query: async (q: { active?: boolean }) => {
        const list = options.tabs || [];
        return q?.active ? list.slice(0, 1) : list;
      },
      sendMessage: (
        tabId: number,
        msg: {
          type: string;
          url: string;
          method?: string;
          headers?: Record<string, string>;
          body?: string;
        },
        opts: { frameId?: number },
        cb: (resp: unknown) => void,
      ) => {
        const frameId = opts?.frameId ?? 0;
        if (options.onBridgeFetch && msg.type === "AI_BUDDY_PAGE_FETCH") {
          cb(options.onBridgeFetch(tabId, frameId, msg));
          return;
        }
        cb(null);
      },
      onUpdated: { addListener: () => {} },
      onActivated: { addListener: () => {} },
      onRemoved: { addListener: () => {} },
    },
    scripting: {
      executeScript: async (args: { target: { tabId: number } }) => {
        const frames = options.framesByTabId?.[args.target.tabId] || [];
        return frames.map((f) => ({
          frameId: f.frameId,
          result: {
            origin: f.origin,
            hostname: f.hostname,
            hasBridge: f.hasBridge ?? true,
            title: f.title ?? "AI Buddy",
          },
        }));
      },
    },
    runtime: {
      onMessage: {
        addListener: (
          fn: (
            msg: Record<string, unknown>,
            sender: { url?: string; tab?: { id?: number } },
            sendResponse: (resp: unknown) => void,
          ) => unknown,
        ) => {
          listeners.push(fn);
        },
      },
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      sendMessage: async () => ({ ok: true }),
      getManifest: () => ({ version: "2.0.0" }),
    },
    sidePanel: { setPanelBehavior: async () => {} },
    alarms: { create: () => {}, onAlarm: { addListener: () => {} } },
    downloads: { onChanged: { addListener: () => {} } },
  };

  const bgCode = fs.readFileSync(path.join(ROOT, "extension/background.js"), "utf8");
  const sandbox: Record<string, unknown> = {
    chrome: chromeMock,
    fetch: options.customFetch,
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
    Set,
  };
  vm.runInNewContext(bgCode, sandbox, { filename: "background.js" });
  return { sandbox, store, listeners };
}

describe("Gemini config loop & HTTP 403 root-cause fixes", () => {
  it("infers provider IDs accurately from API key prefixes and ignores placeholders", () => {
    expect(inferProviderFromApiKey("AIzaSyRealKey123456")).toBe("gemini");
    expect(inferProviderFromApiKey("AQ.RealGeminiKey123456")).toBe("gemini");
    expect(inferProviderFromApiKey("gsk_test_groq_key")).toBe("groq");
    expect(inferProviderFromApiKey("sk-or-v1-test")).toBe("openrouter");
    expect(inferProviderFromApiKey("hf_test_token")).toBe("huggingface");
    expect(inferProviderFromApiKey("ghp_test_token")).toBe("github");
    expect(inferProviderFromApiKey("github_pat_test")).toBe("github");
    expect(inferProviderFromApiKey("sk-proj-test")).toBe("openai");
    expect(inferProviderFromApiKey("MY_GEMINI_KEY")).toBeUndefined();
    expect(inferProviderFromApiKey("")).toBeUndefined();
  });

  it("handles Auto-mode missing-key guidance cleanly and honors inferred Groq keys in Auto mode", () => {
    const savedEnv = { ...process.env };
    try {
      delete process.env.GEMINI_API_KEY;
      delete process.env.GOOGLE_API_KEY;
      delete process.env.GROQ_API_KEY;
      delete process.env.OPENAI_API_KEY;

      const groqAuto = resolveProviderRouting({
        preferredProvider: "auto",
        autoRouting: true,
        userApiKey: "gsk_live_user_groq_key",
        defaultCandidates: MODELS,
        language: "hinglish",
      });
      expect(groqAuto.effectiveProvider).toBe("groq");
      expect(groqAuto.candidates[0]?.provider).toBe("groq");

      const emptyAuto = resolveProviderRouting({
        preferredProvider: "auto",
        autoRouting: true,
        userApiKey: null,
        defaultCandidates: MODELS,
        language: "hinglish",
      });
      expect(emptyAuto.effectiveProvider).toBe("auto");

      const autoMapped = mapFriendlyError({
        code: "provider_not_configured",
        provider: "auto",
        autoRouting: true,
        message: "No AI provider is configured on the server.",
      });
      expect(autoMapped.code).toBe("provider_not_configured");
      expect(autoMapped.userMessage).toContain("pehle Settings mein provider chuno");
      expect(autoMapped.userMessage).toContain("Auto mode already ON hai");
      expect(autoMapped.userMessage.toLowerCase()).not.toContain("gemini abhi configured nahi hai");
    } finally {
      process.env = savedEnv;
    }
  });

  it("classifies HTTP 403 / referrer / service_disabled provider failures as auth (never network or session expired)", () => {
    const refErr = normalizeProviderError(
      new Error(
        "Requests from referer chrome-extension://abc are blocked. API_KEY_HTTP_REFERRER_BLOCKED (403)",
      ),
      "gemini",
    );
    expect(refErr.kind).toBe("auth");
    expect(refErr.userMessage).toContain("403");
    expect(refErr.resolution).toContain("referrer");

    const friendlyApi403 = mapFriendlyError({
      status: 403,
      code: "auth_error",
      provider: "gemini_direct",
      message: "Google Gemini API rejected your key (403): API_KEY_HTTP_REFERRER_BLOCKED",
    });
    expect(friendlyApi403.code).toBe("auth_401_403");
    expect(friendlyApi403.userMessage).toContain("HTTP 403");
    expect(friendlyApi403.userMessage).not.toContain("Session expire");

    const friendlySession401 = mapFriendlyError({
      status: 401,
      message: "Unauthorized session",
    });
    expect(friendlySession401.code).toBe("auth_401_403");
    expect(friendlySession401.userMessage).toContain("Sign In");
  });

  it("never spams /api/public/extension/self-heal with 403 requests in Guest mode or after initial 403", async () => {
    const calledUrls: string[] = [];
    const mockFetch = (async (url: string | URL) => {
      const u = String(url);
      calledUrls.push(u);
      if (u.endsWith("/api/public/extension/self-heal")) {
        return new Response(JSON.stringify({ ok: false, error: "forbidden" }), {
          status: 403,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true, backendReachable: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const { sandbox, store } = createBgSandbox({
      customFetch: mockFetch,
      initialStorage: {
        session: { isGuest: true, apiBase: "http://localhost:3000" },
      },
    });

    const reportErr = sandbox.reportSwRuntimeError as (
      comp: string,
      err: unknown,
    ) => Promise<{ ok: boolean; localOnly?: boolean }>;
    const guestRes = await reportErr("side_panel", "Boom in guest mode");
    expect(guestRes.localOnly).toBe(true);
    expect(calledUrls.filter((u) => u.includes("/self-heal"))).toHaveLength(0);

    // Non-admin signed-in session hits 403 once, then caches selfHealRemoteForbidden
    store.session = {
      accessToken: "non-admin-jwt",
      isGuest: false,
      apiBase: "http://localhost:3000",
    };
    await reportErr("side_panel", "First auth error");
    await reportErr("side_panel", "Second auth error");
    expect(calledUrls.filter((u) => u.includes("/self-heal"))).toHaveLength(1);
  });

  it("recovers from gateway HTTP 403 via live AI Studio subframe bridge and returns friendlyError for Gemini 403 key rejection", async () => {
    const LIVE_FRAME_ORIGIN = "https://live-buddy-app-999.asia-southeast1.run.app";

    const mockFetch = (async (url: string | URL) => {
      const u = String(url);
      if (u.startsWith("https://generativelanguage.googleapis.com/")) {
        return new Response(
          JSON.stringify({
            error: {
              code: 403,
              message: "Requests from referer chrome-extension://id are blocked.",
            },
          }),
          { status: 403, headers: { "content-type": "application/json" } },
        );
      }
      if (u.includes("ais-pre-") || u.includes("localhost") || u.includes("127.0.0.1")) {
        return new Response(JSON.stringify({ message: "Forbidden by upstream gateway" }), {
          status: 403,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("Forbidden", { status: 403 });
    }) as typeof fetch;

    const { sandbox } = createBgSandbox({
      customFetch: mockFetch,
      initialStorage: {
        session: {
          isGuest: true,
          apiBase: "https://ais-pre-asfavkynho62d5znlmqa5n-711254288483.asia-southeast1.run.app",
        },
      },
      tabs: [
        { id: 12, url: "https://aistudio.google.com/apps/drive/xyz", title: "Google AI Studio" },
      ],
      framesByTabId: {
        12: [
          {
            frameId: 5,
            origin: LIVE_FRAME_ORIGIN,
            hostname: "live-buddy-app-999.asia-southeast1.run.app",
            hasBridge: true,
          },
        ],
      },
      onBridgeFetch: (_tabId, frameId, msg) => {
        if (frameId === 5 && msg.url === `${LIVE_FRAME_ORIGIN}/api/public/extension/health`) {
          return {
            ok: true,
            status: 200,
            contentType: "application/json",
            json: {
              ok: true,
              backendReachable: true,
              checks: { backend: true },
            },
          };
        }
        if (frameId === 5 && msg.url === `${LIVE_FRAME_ORIGIN}/api/public/extension/ask`) {
          return {
            ok: true,
            status: 200,
            contentType: "application/json",
            json: {
              ok: true,
              activeProvider: "gemini",
              reply: { answer: "Recovered cleanly from upstream 403!" },
            },
          };
        }
        return { ok: false, status: 404 };
      },
    });

    const askFn = sandbox.ask as (
      q: string,
      intent?: string,
    ) => Promise<{ reply?: { answer?: string }; activeProvider?: string }>;
    const askRes = await askFn("hello buddy", "general");
    expect(askRes.reply?.answer).toContain("Recovered cleanly from upstream 403");
    expect(askRes.activeProvider).toBe("gemini");

    // Also verify generateAutonomousCompanionReply returns API-key 403 friendlyError when Gemini rejects a key directly
    const genAuto = sandbox.generateAutonomousCompanionReply as (opts: {
      question: string;
      intent: string;
      userApiKey: string;
      preferredProvider: string;
    }) => Promise<{ friendlyError?: { code: string; userMessage: string } }>;
    const direct403 = await genAuto({
      question: "hi",
      intent: "general",
      userApiKey: "AIzaSyRestrictedKey123456",
      preferredProvider: "gemini",
    });
    expect(direct403.friendlyError?.code).toBe("auth_401_403");
    expect(direct403.friendlyError?.userMessage).toContain("HTTP 403");
    expect(direct403.friendlyError?.userMessage).not.toContain("Session expire");
  });

  it("provides inline API key controls directly in AI Models tab without ever populating raw userApiKey", () => {
    const spHtml = fs.readFileSync(path.join(ROOT, "extension/sidepanel.html"), "utf8");
    const spJs = fs.readFileSync(path.join(ROOT, "extension/sidepanel.js"), "utf8");
    expect(spHtml).toContain('id="modelHubApiKeyInput"');
    expect(spHtml).toContain('id="modelHubSaveApiKeyBtn"');
    expect(spHtml).toContain('id="settingsApiKeyInput"');
    expect(spJs).not.toContain('modelHubApiKeyInput").value = userApiKey');
    expect(spJs).not.toContain('settingsApiKeyInput").value = userApiKey');
  });
});

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "..");

function createExtensionHarness(options: {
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
  const sentMessages: unknown[] = [];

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
      query: async (q: { active?: boolean; currentWindow?: boolean }) => {
        const list = options.tabs || [];
        if (q?.active) return list.slice(0, 1);
        return list;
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
      executeScript: async (args: {
        target: { tabId: number; allFrames?: boolean; frameIds?: number[] };
      }) => {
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
      onMessage: { addListener: () => {} },
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      sendMessage: async (m: unknown) => {
        sentMessages.push(m);
        return { ok: true };
      },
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
  return { sandbox, store, sentMessages };
}

describe("Backend HTTP 404 & AI Studio subframe recovery", () => {
  it("recovers health, workspace/memories proxy, and ask replies from a live AI Studio subframe when DEFAULT_BASE returns HTTP 404 HTML", async () => {
    const LIVE_FRAME_ORIGIN = "https://live-buddy-app-12345.asia-southeast1.run.app";

    const mockFetch = (async (url: string | URL) => {
      const u = String(url);
      if (u.includes("ais-pre-")) {
        return new Response("<html><title>404 Page not found</title>404 Page not found</html>", {
          status: 404,
          headers: { "content-type": "text/html; charset=UTF-8" },
        });
      }
      if (u.startsWith(LIVE_FRAME_ORIGIN)) {
        // Direct service worker fetch gets Cloud Run cookie redirect
        return new Response("302 Found __cookie_check", {
          status: 200,
          headers: { "content-type": "text/html; charset=UTF-8" },
        });
      }
      throw new Error("ECONNREFUSED localhost");
    }) as typeof fetch;

    const { sandbox, store } = createExtensionHarness({
      customFetch: mockFetch,
      initialStorage: {
        session: {
          isGuest: true,
          apiBase: "https://ais-pre-eeu52wqogcw5tcptsmhvmw-968370072222.asia-southeast1.run.app",
        },
      },
      tabs: [
        {
          id: 42,
          url: "https://aistudio.google.com/apps/drive/abc",
          title: "Google AI Studio",
          windowId: 1,
        },
      ],
      framesByTabId: {
        42: [
          {
            frameId: 0,
            origin: "https://aistudio.google.com",
            hostname: "aistudio.google.com",
            hasBridge: false,
            title: "Google AI Studio",
          },
          {
            frameId: 7,
            origin: LIVE_FRAME_ORIGIN,
            hostname: "live-buddy-app-12345.asia-southeast1.run.app",
            hasBridge: true,
            title: "AI Buddy",
          },
        ],
      },
      onBridgeFetch: (_tabId, frameId, msg) => {
        if (frameId !== 7) {
          return { ok: false, status: 404, text: "wrong frame" };
        }
        if (msg.url === `${LIVE_FRAME_ORIGIN}/api/public/extension/health`) {
          return {
            ok: true,
            status: 200,
            contentType: "application/json",
            json: {
              ok: true,
              backendReachable: true,
              checks: { backend: { ok: true }, ai: { ok: true } },
              providers: { geminiConfigured: true, configuredProviders: ["gemini"] },
            },
          };
        }
        if (msg.url === `${LIVE_FRAME_ORIGIN}/api/public/extension/memories`) {
          return {
            ok: true,
            status: 200,
            contentType: "application/json",
            json: { ok: true, items: [{ id: "m1", title: "Saved note" }] },
          };
        }
        if (msg.url === `${LIVE_FRAME_ORIGIN}/api/public/extension/ask`) {
          return {
            ok: true,
            status: 200,
            contentType: "application/json",
            json: {
              ok: true,
              activeProvider: "gemini",
              buddyName: "General Buddy",
              reply: { answer: "Sab ready hai! Live subframe se jawab aa raha hai." },
            },
          };
        }
        return { ok: false, status: 404, json: { error: "Not found" } };
      },
    });

    const getHealth = sandbox.getExtensionHealthReport as () => Promise<{
      backendReachable: boolean;
      apiBase: string;
      aiOperational: boolean;
    }>;
    const health = await getHealth();
    expect(health.backendReachable).toBe(true);
    expect(health.aiOperational).toBe(true);
    expect(health.apiBase).toBe(LIVE_FRAME_ORIGIN);
    expect(store.lastBase).toBe(LIVE_FRAME_ORIGIN);
    expect((store.session as { apiBase: string }).apiBase).toBe(LIVE_FRAME_ORIGIN);

    const proxyFn = sandbox.proxyExtensionApi as (
      path: string,
      method?: string,
    ) => Promise<{ ok: boolean; items?: unknown[]; apiBase?: string }>;
    const memRes = await proxyFn("/api/public/extension/memories", "GET");
    expect(memRes.ok).toBe(true);
    expect(memRes.apiBase).toBe(LIVE_FRAME_ORIGIN);
    expect(memRes.items).toHaveLength(1);

    const askFn = sandbox.ask as (
      question: string,
      intent?: string,
    ) => Promise<{ reply?: { answer?: string }; activeProvider?: string }>;
    const askRes = await askFn("hello buddy", "general");
    expect(askRes.reply?.answer).toContain("Live subframe");
    expect(askRes.activeProvider).toBe("gemini");
  });

  it("explains unpublished DEFAULT_BASE HTTP 404 cleanly instead of returning raw 'Backend HTTP 404'", async () => {
    const mockFetch = (async () =>
      new Response("<html><body>404 Page not found</body></html>", {
        status: 404,
        headers: { "content-type": "text/html; charset=UTF-8" },
      })) as typeof fetch;

    const { sandbox } = createExtensionHarness({ customFetch: mockFetch });
    const askFn = sandbox.ask as (
      question: string,
      intent?: string,
    ) => Promise<{ reply?: { answer?: string }; providerFailure?: { message?: string } }>;
    const res = await askFn("hi", "general");
    const msg = res.reply?.answer || res.providerFailure?.message || "";
    expect(msg).toContain("HTTP 404");
    expect(msg).toContain("not published yet");
    expect(msg).not.toBe("Backend HTTP 404");
  });

  it("updates session.apiBase and invalidates background origin cache when Settings Save is clicked", async () => {
    const spCode = fs.readFileSync(path.join(ROOT, "extension/sidepanel.js"), "utf8");
    const saveStart = spCode.indexOf('if ($("settingsSaveApiBaseBtn"))');
    const detectEnd = spCode.indexOf('if ($("settingsConnectWebBtn"))');
    expect(saveStart).toBeGreaterThan(0);
    expect(detectEnd).toBeGreaterThan(saveStart);

    const store: Record<string, unknown> = {
      lastBase: "https://ais-pre-eeu52wqogcw5tcptsmhvmw-968370072222.asia-southeast1.run.app",
      session: {
        isGuest: true,
        apiBase: "https://ais-pre-eeu52wqogcw5tcptsmhvmw-968370072222.asia-southeast1.run.app",
      },
    };
    const runtimeMessages: unknown[] = [];
    const elements: Record<string, Record<string, unknown>> = {
      settingsSaveApiBaseBtn: {},
      settingsDetectHostBtn: {},
      settingsApiBaseInput: { value: "http://127.0.0.1:3000/custom" },
      settingsHostFeedback: { textContent: "", style: { display: "none" } },
    };

    const sandbox: Record<string, unknown> = {
      URL,
      Set,
      setTimeout,
      clearTimeout,
      DEFAULT_BASE: "https://ais-pre-eeu52wqogcw5tcptsmhvmw-968370072222.asia-southeast1.run.app",
      RESTRICTED: /^(chrome|edge):/,
      verifiedBackendBaseCache:
        "https://ais-pre-eeu52wqogcw5tcptsmhvmw-968370072222.asia-southeast1.run.app",
      probeBuddyHealthOrigin: async () => true,
      $: (id: string) => elements[id] || null,
      chrome: {
        tabs: { query: async () => [] },
        storage: {
          local: {
            get: async (keys: string | string[]) => {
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
        },
        runtime: {
          sendMessage: async (msg: unknown) => {
            runtimeMessages.push(msg);
            return { ok: true };
          },
        },
      },
    };

    vm.runInNewContext(spCode.slice(saveStart, detectEnd), sandbox);
    const onclick = elements.settingsSaveApiBaseBtn.onclick as () => Promise<void>;
    await onclick();

    expect(store.lastBase).toBe("http://127.0.0.1:3000");
    expect(store.buddyApiBaseUrl).toBe("http://127.0.0.1:3000");
    expect((store.session as { apiBase: string }).apiBase).toBe("http://127.0.0.1:3000");
    expect(runtimeMessages).toContainEqual({ type: "INVALIDATE_API_BASE_CACHE" });
  });
});

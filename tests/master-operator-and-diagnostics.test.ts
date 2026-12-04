import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PROVIDERS } from "../src/lib/ai/model-hub";
import { buildExtensionCorsHeaders, extensionJsonResponse } from "../src/lib/extension-cors.server";
import { Route as askRoute } from "../src/routes/api/public/extension/ask";
import { Route as healthRoute } from "../src/routes/api/public/extension/health";
import { Route as modelsRoute } from "../src/routes/api/public/extension/models";
import { Route as testModelRoute } from "../src/routes/api/public/extension/test-model";
import { mapFriendlyError } from "../src/shared/friendly-errors";

const ROOT = path.resolve(__dirname, "..");

interface SimpleDomNode {
  tagName?: string;
  textContent: string;
  hidden?: boolean;
  disabled?: boolean;
  value?: string;
  children: SimpleDomNode[];
  style: Record<string, string>;
  onclick?: (() => Promise<void>) | null;
  replaceChildren: () => void;
  appendChild: (child: SimpleDomNode) => void;
}

function makeSimpleNode(tagName = "div"): SimpleDomNode {
  const node: SimpleDomNode = {
    tagName,
    textContent: "",
    hidden: false,
    disabled: false,
    value: "",
    children: [],
    style: {},
    onclick: null,
    replaceChildren: () => {
      node.children = [];
      node.textContent = "";
    },
    appendChild: (child: SimpleDomNode) => {
      node.children.push(child);
    },
  };
  return node;
}

describe("AI Buddy 2.0 — Diagnostics, Correlation Tracing, Music Assistant & Contextual Operator", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("1. Maps 400, 404, 401/403, 429, 500/502/503, 408/504, network/CORS, and provider/model errors cleanly across shared, background, and sidepanel mappers", () => {
    // Shared TS mapper
    expect(mapFriendlyError({ status: 400, message: "Bad request" })).toMatchObject({
      code: "bad_request_400",
      retryable: false,
    });
    expect(mapFriendlyError({ status: 404, message: "Not published" })).toMatchObject({
      code: "not_found_404",
      retryable: false,
    });
    expect(
      mapFriendlyError({ status: 401, provider: "openai", message: "Invalid key" }),
    ).toMatchObject({
      code: "auth_401_403",
      retryable: false,
    });
    expect(
      mapFriendlyError({ status: 403, provider: "gemini", message: "PERMISSION_DENIED" }),
    ).toMatchObject({
      code: "auth_401_403",
      retryable: false,
    });
    expect(mapFriendlyError({ status: 429, retryAfterSeconds: 22 })).toMatchObject({
      code: "rate_limit_429",
      retryAfterSeconds: 22,
      retryable: true,
    });
    expect(mapFriendlyError({ status: 500, message: "Internal Server Error" })).toMatchObject({
      code: "server_5xx_503",
      retryable: true,
    });
    expect(mapFriendlyError({ status: 503, message: "Service Unavailable" })).toMatchObject({
      code: "server_5xx_503",
      retryable: true,
    });
    expect(mapFriendlyError({ status: 504, message: "Gateway Timeout" })).toMatchObject({
      code: "timeout",
      retryable: true,
    });
    expect(mapFriendlyError({ message: "Failed to fetch (CORS)" })).toMatchObject({
      code: "network_down",
      retryable: true,
    });
    expect(mapFriendlyError({ code: "missing_api", provider: "anthropic" })).toMatchObject({
      code: "provider_not_configured",
      retryable: false,
    });
    expect(mapFriendlyError({ code: "unknown_model", model: "bad-model-id" })).toMatchObject({
      code: "model_not_in_list",
      retryable: false,
    });

    // Background service worker mapper
    const bgCode = fs.readFileSync(path.join(ROOT, "extension/background.js"), "utf8");
    const bgStart = bgCode.indexOf("function mapFriendlyErrorSw(");
    const bgEnd = bgCode.indexOf("function classifySnapshotContextSw(", bgStart);
    expect(bgStart).toBeGreaterThan(0);
    expect(bgEnd).toBeGreaterThan(bgStart);
    const bgSandbox: Record<string, unknown> = {};
    vm.runInNewContext(bgCode.slice(bgStart, bgEnd), bgSandbox);
    const mapSw = bgSandbox.mapFriendlyErrorSw as (input: Record<string, unknown>) => {
      code: string;
      retryable: boolean;
    };
    expect(mapSw({ status: 400, message: "Bad request" })).toMatchObject({
      code: "bad_request_400",
      retryable: false,
    });
    expect(mapSw({ status: 404, message: "HTTP 404" })).toMatchObject({
      code: "not_found_404",
      retryable: false,
    });
    expect(mapSw({ status: 502, message: "Bad gateway" })).toMatchObject({
      code: "server_5xx_503",
      retryable: true,
    });

    // Sidepanel mapper
    const spCode = fs.readFileSync(path.join(ROOT, "extension/sidepanel.js"), "utf8");
    const spStart = spCode.indexOf("function mapFriendlyErrorLocal(");
    const spEnd = spCode.indexOf("function appendProviderWarningNotice(", spStart);
    expect(spStart).toBeGreaterThan(0);
    expect(spEnd).toBeGreaterThan(spStart);
    const spSandbox: Record<string, unknown> = {};
    vm.runInNewContext(spCode.slice(spStart, spEnd), spSandbox);
    const mapLocal = spSandbox.mapFriendlyErrorLocal as (res: Record<string, unknown>) => {
      code: string;
      retryable: boolean;
    };
    expect(mapLocal({ status: 400, error: "bad_request", message: "Invalid JSON" })).toMatchObject({
      code: "bad_request_400",
      retryable: false,
    });
    expect(mapLocal({ status: 404, message: "HTTP 404 not published" })).toMatchObject({
      code: "not_found_404",
      retryable: false,
    });
    expect(mapLocal({ status: 503, message: "Service unavailable" })).toMatchObject({
      code: "server_5xx_503",
      retryable: true,
    });
    expect(mapLocal({ message: "Failed to fetch" })).toMatchObject({
      code: "network_down",
      retryable: true,
    });
  });

  it("2. Emits correlationId/requestId & x-request-id headers across CORS, /health, /models, /test-model, and /ask (and exposes all 10 providers)", async () => {
    const cors = buildExtensionCorsHeaders(
      new Request("http://localhost:3000/api/public/extension/health", {
        headers: { origin: "chrome-extension://abcdefghijklmnop" },
      }),
    );
    expect(cors["access-control-allow-headers"]).toContain("x-request-id");
    expect(cors["access-control-allow-headers"]).toContain("x-correlation-id");
    expect(cors["access-control-expose-headers"]).toContain("x-request-id");
    expect(cors["access-control-expose-headers"]).toContain("x-correlation-id");

    const sampleJsonRes = extensionJsonResponse(
      new Request("http://localhost:3000/api/public/extension/health"),
      { ok: true, correlationId: "cid_demo_123" },
      200,
    );
    expect(sampleJsonRes.headers.get("x-request-id")).toBe("cid_demo_123");

    // /health
    const getHealth = (
      healthRoute.options.server as {
        handlers: { GET: (args: { request: Request }) => Promise<Response> };
      }
    ).handlers.GET;
    const healthRes = await getHealth({
      request: new Request("http://localhost:3000/api/public/extension/health", {
        headers: { "x-request-id": "req_health_trace_1" },
      }),
    });
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("x-request-id")).toBe("req_health_trace_1");
    const healthJson = (await healthRes.json()) as { correlationId: string; requestId: string };
    expect(healthJson.correlationId).toBe("req_health_trace_1");
    expect(healthJson.requestId).toBe("req_health_trace_1");

    // /models (10 providers + correlationId)
    const getModels = (
      modelsRoute.options.server as {
        handlers: { GET: (args: { request: Request }) => Promise<Response> };
      }
    ).handlers.GET;
    const modelsRes = await getModels({
      request: new Request("http://localhost:3000/api/public/extension/models", {
        headers: { "x-request-id": "req_models_trace_2" },
      }),
    });
    expect(modelsRes.status).toBe(200);
    expect(modelsRes.headers.get("x-request-id")).toBe("req_models_trace_2");
    const modelsJson = (await modelsRes.json()) as {
      correlationId: string;
      providers: Array<{ id: string }>;
    };
    expect(modelsJson.correlationId).toBe("req_models_trace_2");
    const providerIds = new Set(modelsJson.providers.map((p) => p.id));
    for (const expectedProvider of [
      "gemini",
      "anthropic",
      "openai",
      "groq",
      "openrouter",
      "huggingface",
      "cloudflare",
      "github",
      "ollama",
    ]) {
      expect(providerIds.has(expectedProvider)).toBe(true);
    }
    expect("lovable-gateway" in PROVIDERS).toBe(true);

    // /test-model (400 validation + x-request-id)
    const postTestModel = (
      testModelRoute.options.server as {
        handlers: { POST: (args: { request: Request }) => Promise<Response> };
      }
    ).handlers.POST;
    const badTestRes = await postTestModel({
      request: new Request("http://localhost:3000/api/public/extension/test-model", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-request-id": "req_tm_trace_3" },
        body: JSON.stringify({ provider: "" }),
      }),
    });
    expect(badTestRes.status).toBe(400);
    expect(badTestRes.headers.get("x-request-id")).toBe("req_tm_trace_3");
    const badTestJson = (await badTestRes.json()) as { correlationId: string };
    expect(badTestJson.correlationId).toBe("req_tm_trace_3");

    // /ask (400 empty prompt -> friendlyError + correlationId)
    const postAsk = (
      askRoute.options.server as {
        handlers: { POST: (args: { request: Request }) => Promise<Response> };
      }
    ).handlers.POST;
    const askBadRes = await postAsk({
      request: new Request("http://localhost:3000/api/public/extension/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-request-id": "req_ask_trace_4" },
        body: JSON.stringify({ prompt: "   " }),
      }),
    });
    expect(askBadRes.status).toBe(400);
    expect(askBadRes.headers.get("x-request-id")).toBe("req_ask_trace_4");
    const askBadJson = (await askBadRes.json()) as {
      correlationId: string;
      friendlyError?: { code: string };
    };
    expect(askBadJson.correlationId).toBe("req_ask_trace_4");
    expect(askBadJson.friendlyError?.code).toBe("bad_request_400");
  });

  it("3. Background fetchWithBoundedGetRetrySw retries GET 503->200 once and NEVER retries POST, while getExtensionHealthReport exposes status & requestId", async () => {
    const bgCode = fs.readFileSync(path.join(ROOT, "extension/background.js"), "utf8");
    const retryStart = bgCode.indexOf("function generateExtensionRequestIdSw(");
    const retryEnd = bgCode.indexOf("async function proxyExtensionApi(", retryStart);
    const healthStart = bgCode.indexOf("async function getExtensionHealthReport()");
    const healthEnd = bgCode.indexOf("async function executePlanStepInTab(", healthStart);

    expect(retryStart).toBeGreaterThan(0);
    expect(retryEnd).toBeGreaterThan(retryStart);
    expect(healthStart).toBeGreaterThan(0);
    expect(healthEnd).toBeGreaterThan(healthStart);

    let getCount = 0;
    let postCount = 0;
    const mockFetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const m = String(init?.method || "GET").toUpperCase();
      if (String(url).includes("/api/public/extension/health")) {
        getCount += 1;
        if (getCount === 1) {
          return new Response("Temporarily Unavailable", { status: 503 });
        }
        return new Response(
          JSON.stringify({
            ok: true,
            backendReachable: true,
            aiConfigured: true,
            authValid: false,
            correlationId: "cid_health_retry_ok",
            providers: { configuredProviders: ["gemini"] },
          }),
          {
            status: 200,
            headers: {
              "content-type": "application/json",
              "x-request-id": "cid_health_retry_ok",
            },
          },
        );
      }
      if (m === "POST") {
        postCount += 1;
        return new Response("Unavailable", { status: 503 });
      }
      return new Response("OK", { status: 200 });
    });

    const sandbox: Record<string, unknown> = {
      fetch: mockFetch,
      crypto: { randomUUID: () => "uuid-1234" },
      chrome: {
        storage: {
          local: {
            get: async () => ({
              session: { isGuest: true, apiBase: "http://localhost:3000" },
              lastBase: "http://localhost:3000",
              selectedProvider: "gemini",
              autoRoutingEnabled: false,
            }),
          },
        },
      },
      resolveExtensionApiBase: async () => "http://localhost:3000",
      buildExtensionAuthHeaders: async (h: Record<string, string>) => h,
      invalidateExtensionOriginCache: () => {},
      clearTimeout,
      setTimeout,
      Date,
      Math,
    };

    vm.runInNewContext(bgCode.slice(retryStart, retryEnd), sandbox);
    vm.runInNewContext(bgCode.slice(healthStart, healthEnd), sandbox);

    const retryFn = sandbox.fetchWithBoundedGetRetrySw as (
      url: string,
      opts: RequestInit,
      max?: number,
    ) => Promise<Response>;

    // POST must never retry even on 503
    const postRes = await retryFn(
      "http://localhost:3000/api/public/extension/ask",
      { method: "POST" },
      2,
    );
    expect(postRes.status).toBe(503);
    expect(postCount).toBe(1);

    // Health report exercises bounded GET retry (503 -> 200) and captures requestId + httpStatus
    const getReport = sandbox.getExtensionHealthReport as () => Promise<{
      backendReachable: boolean;
      httpStatus: number;
      requestId: string;
      aiConfigured: boolean;
    }>;
    const report = await getReport();
    expect(getCount).toBe(2);
    expect(report.backendReachable).toBe(true);
    expect(report.httpStatus).toBe(200);
    expect(report.requestId).toBe("cid_health_retry_ok");
    expect(report.aiConfigured).toBe(true);
  });

  it("4. Settings Test Backend Connection button (#settingsTestConnectionBtn) renders structured DOM-safe diagnostics into #settingsConnectionDiag", async () => {
    const html = fs.readFileSync(path.join(ROOT, "extension/sidepanel.html"), "utf8");
    expect(html).toContain('id="settingsTestConnectionBtn"');
    expect(html).toContain('id="settingsConnectionDiag"');

    const spCode = fs.readFileSync(path.join(ROOT, "extension/sidepanel.js"), "utf8");
    const btnStart = spCode.indexOf('if ($("settingsTestConnectionBtn"))');
    const btnEnd = spCode.indexOf('if ($("settingsConnectWebBtn"))', btnStart);
    expect(btnStart).toBeGreaterThan(0);
    expect(btnEnd).toBeGreaterThan(btnStart);

    const elements: Record<string, SimpleDomNode> = {
      settingsTestConnectionBtn: makeSimpleNode("button"),
      settingsConnectionDiag: makeSimpleNode("div"),
    };
    const sandbox: Record<string, unknown> = {
      DEFAULT_BASE: "https://ais-pre-asfavkynho62d5znlmqa5n-711254288483.asia-southeast1.run.app",
      $: (id: string) => elements[id] || null,
      document: {
        createElement: (tag: string) => makeSimpleNode(tag),
      },
      chrome: {
        runtime: {
          sendMessage: async (msg: { type: string }) => {
            if (msg.type === "GET_HEALTH") {
              return {
                backendReachable: true,
                apiBase: "http://localhost:3000",
                httpStatus: 200,
                authValid: false,
                requestId: "cid_diag_999",
                configuredProviders: { configuredProviders: ["gemini", "anthropic"] },
              };
            }
            return { ok: true, providers: [], requestId: "cid_diag_999" };
          },
        },
      },
    };

    vm.runInNewContext(spCode.slice(btnStart, btnEnd), sandbox);
    await elements.settingsTestConnectionBtn.onclick!();

    const diagLines = elements.settingsConnectionDiag.children.map(
      (line) => `${line.children[0]?.textContent || ""}${line.children[1]?.textContent || ""}`,
    );
    expect(diagLines.join("\n")).toContain("Backend: Reachable ✅ (http://localhost:3000)");
    expect(diagLines.join("\n")).toContain("HTTP Status: HTTP 200");
    expect(diagLines.join("\n")).toContain("Auth Session: Guest Mode");
    expect(diagLines.join("\n")).toContain("AI Providers: gemini, anthropic");
    expect(diagLines.join("\n")).toContain("Request ID: cid_diag_999");
  });

  it("5. Music Assistant handles generic, fallback-bypass ('koee achchha sa seksee gana chalao'), old Bollywood, and verified vs unverified YouTube playback honestly", async () => {
    const spCode = fs.readFileSync(path.join(ROOT, "extension/sidepanel.js"), "utf8");
    const helperStart = spCode.indexOf("function extractRequestedDocFieldKeys(");
    const helperEnd = spCode.indexOf("async function sendQuery(", helperStart);
    expect(helperStart).toBeGreaterThan(0);
    expect(helperEnd).toBeGreaterThan(helperStart);

    const historyLog: Array<{ role: string; text: string }> = [];
    const speakCalls: Array<{ text: string; opts?: Record<string, unknown> }> = [];
    const runtimeMessages: Array<Record<string, unknown>> = [];
    let mockPlayResult: Record<string, unknown> = {
      ok: true,
      verified: true,
      playing: true,
      title: "Lag Ja Gale - Old Classic",
      url: "https://www.youtube.com/watch?v=classic001",
    };

    const elements: Record<string, SimpleDomNode> = {
      statusText: makeSimpleNode("span"),
      promptInput: makeSimpleNode("textarea"),
    };

    const sandbox: Record<string, unknown> = {
      $: (id: string) => elements[id] || null,
      activeFormSession: null,
      pendingSlot: null,
      pendingAction: null,
      pendingDisambiguation: null,
      lastHighlightSelector: null,
      lastExecutionAttempt: null,
      currentExecutionId: null,
      sessionTaskContext: {
        lastActionType: null,
        lastTargetField: null,
        lastTargetSelector: null,
        lastTargetRef: null,
        lastOptions: null,
        lastItems: null,
        lastPlatform: null,
        lastUrl: null,
        lastSearchQuery: null,
        lastMusicPreference: null,
        recentFields: [],
        undoStack: [],
        openTabs: [],
      },
      recordTaskContext: (opts: Record<string, unknown>) => {
        const ctx = sandbox.sessionTaskContext as Record<string, unknown>;
        if (opts.actionType) ctx.lastActionType = opts.actionType;
        if (opts.platform !== undefined) ctx.lastPlatform = opts.platform;
        if (opts.url !== undefined) ctx.lastUrl = opts.url;
        if (opts.searchQuery !== undefined) ctx.lastSearchQuery = opts.searchQuery;
        if (opts.musicPreference !== undefined) ctx.lastMusicPreference = opts.musicPreference;
        if (opts.items !== undefined) ctx.lastItems = opts.items;
      },
      getActiveBuddy: () => ({ slug: "friendly", defaultLanguage: "hinglish" }),
      setRigEmotion: () => {},
      appendHistory: (role: string, text: string) => {
        historyLog.push({ role, text });
      },
      recordSessionAction: () => {},
      recordConversationTurn: () => {},
      speakResponse: (text: string, _emo?: string, opts?: Record<string, unknown>) => {
        speakCalls.push({ text, opts });
      },
      maybeAutoActivateMic: () => true,
      renderActionButtons: () => {},
      getPermissionSettings: async () => ({ level: "balanced", requireConsent: true }),
      sanitizeLogSummary: (s: string) => s,
      isSensitiveFieldLabel: (label: string) => /otp|password|pin|cvv/i.test(label || ""),
      sendRuntimeMessage: async (msg: Record<string, unknown>) => {
        runtimeMessages.push(msg);
        if (msg.type === "NAVIGATE_TAB") {
          return { ok: true, url: msg.url };
        }
        if (msg.type === "GET_PAGE_SNAPSHOT") {
          const ctx = sandbox.sessionTaskContext as Record<string, unknown>;
          return { ok: true, snapshot: { url: ctx.lastUrl || "https://example.com" } };
        }
        if (msg.type === "EXECUTE_ACTION") {
          if (msg.action === "extract_youtube_results") {
            return {
              ok: true,
              verified: true,
              url: "https://www.youtube.com/results?search_query=test",
              items: [
                {
                  index: 1,
                  title: "Lag Ja Gale - Old Classic",
                  url: "https://www.youtube.com/watch?v=classic001",
                },
                {
                  index: 2,
                  title: "Mere Sapno Ki Rani - Kishore Kumar",
                  url: "https://www.youtube.com/watch?v=classic002",
                },
              ],
            };
          }
          if (msg.action === "search_submit") {
            return {
              ok: true,
              urlAfter: `https://www.youtube.com/results?search_query=${encodeURIComponent(String(msg.value || ""))}`,
            };
          }
          if (msg.action === "play_and_verify_media") {
            return mockPlayResult;
          }
        }
        return { ok: true };
      },
    };

    vm.runInNewContext(spCode.slice(helperStart, helperEnd), sandbox);
    const fillFnStart = spCode.indexOf("async function startSmartFormFill(");
    const fillFnEnd = spCode.indexOf("// --- MULTI-ACTION TASK OPERATOR ENGINE ---", fillFnStart);
    expect(fillFnStart).toBeGreaterThan(0);
    expect(fillFnEnd).toBeGreaterThan(fillFnStart);
    vm.runInNewContext(spCode.slice(fillFnStart, fillFnEnd), sandbox);

    const parseIntent = sandbox.parseActionIntent as (
      text: string,
      ctx?: Record<string, unknown>,
    ) => Record<string, unknown>;
    const executeAction = sandbox.executeNaturalBrowserAction as (
      intent: Record<string, unknown>,
      trimmed: string,
    ) => Promise<boolean>;

    // 5a. Ambiguous request asks preference and triggers mic auto-listen
    const needPref = parseIntent("Koi achha song chalao");
    expect(needPref.type).toBe("MUSIC_NEED_PREFERENCE");
    await executeAction(needPref, "Koi achha song chalao");
    expect((sandbox.pendingSlot as { type?: string })?.type).toBe("music_preference");
    expect(speakCalls.at(-1)?.opts).toMatchObject({
      autoListenOnFinish: true,
      autoListenReason: "music_preference",
    });

    // 5b. "koee achchha sa seksee gana chalao" / "Koi bhi achha sa" bypasses endless loop & chooses tasteful query
    const bypassIntent = parseIntent("koee achchha sa seksee gana chalao");
    expect(bypassIntent.type).toBe("PLAY_MUSIC");
    expect(String(bypassIntent.query)).toBe("evergreen bollywood romantic hits");

    // 5c. "Koi achha purana Bollywood song chalao" parses cleanly & plays verified track
    const oldBolly = parseIntent("Koi achha purana Bollywood song chalao");
    expect(oldBolly.type).toBe("PLAY_MUSIC");
    expect(String(oldBolly.query).toLowerCase()).toContain("old classic bollywood");

    await executeAction(oldBolly, "Koi achha purana Bollywood song chalao");
    expect(historyLog.at(-1)?.text).toContain("Lag Ja Gale - Old Classic");
    expect(historyLog.at(-1)?.text).toContain("https://www.youtube.com/watch?v=classic001");
    expect(historyLog.at(-1)?.text).not.toContain("unverified");

    // 5d. Autoplay blocked / unverified playback reports honestly as "unverified"
    mockPlayResult = {
      ok: true,
      verified: false,
      unverified: true,
      playing: false,
      autoplayBlocked: true,
      title: "Lag Ja Gale - Old Classic",
      url: "https://www.youtube.com/watch?v=classic001",
    };
    await executeAction(oldBolly, "Koi achha purana Bollywood song chalao");
    expect(historyLog.at(-1)?.text.toLowerCase()).toContain("unverified");
    expect(historyLog.at(-1)?.text).toContain("Play");

    // 5e. Cross-turn YouTube context: "YouTube kholo" -> "Ab old Bollywood search karo" -> "Pehla wala chala do"
    mockPlayResult = {
      ok: true,
      verified: true,
      playing: true,
      title: "Lag Ja Gale - Old Classic",
      url: "https://www.youtube.com/watch?v=classic001",
    };
    const ytOpen = parseIntent("YouTube kholo");
    expect(ytOpen).toMatchObject({ type: "OPEN_WEBSITE", query: "YouTube" });
    await executeAction(ytOpen, "YouTube kholo");
    expect((sandbox.sessionTaskContext as { lastPlatform?: string }).lastPlatform).toBe("youtube");

    const ytFollowSearch = parseIntent("Ab old Bollywood search karo");
    expect(ytFollowSearch).toMatchObject({ type: "SEARCH_SUBMIT", query: "old Bollywood" });
    await executeAction(ytFollowSearch, "Ab old Bollywood search karo");
    expect(historyLog.at(-1)?.text).toContain("Lag Ja Gale - Old Classic");

    const pickFirst = parseIntent("Pehla wala chala do", {
      session: sandbox.sessionTaskContext,
    });
    expect(pickFirst.type).toBe("PLAY_ORDINAL_MEDIA");
    expect(pickFirst.index).toBe(1);
    await executeAction(pickFirst, "Pehla wala chala do");
    expect(historyLog.at(-1)?.text).toContain("Lag Ja Gale - Old Classic");
    expect(historyLog.at(-1)?.text).toContain("YouTube");

    // 5f. Official website navigation & Safety checks
    const resolveUrl = sandbox.resolveWebsiteDestination as (q: string) => { url: string };
    expect(resolveUrl("Aadhaar official website").url).toBe("https://uidai.gov.in");
    expect(resolveUrl("Meesho seller panel").url).toBe("https://supplier.meesho.com");

    const submitIntent = parseIntent("Submit karo");
    expect(submitIntent).toMatchObject({ type: "CLICK", target: "submit", isConsequential: true });

    const otpFill = parseIntent("OTP field mein 123456 daal do");
    expect(otpFill.type).toBe("FILL_NEED_VALUE");
    const runSmartFill = sandbox.startSmartFormFill as (
      sampleData: Record<string, string> | null,
      extraOpts?: Record<string, unknown>,
    ) => Promise<void>;
    await runSmartFill(null, { explicitPairs: [{ target: "OTP", value: "123456" }] });
    expect(historyLog.at(-1)?.text).toContain("Ye field aap khud page par bharo");
  });

  it("6. Handles Priority 4/5 punctuated commands, enforces unified Shared App URL across docs/code, and forwards safe headers in proxy fallback", async () => {
    const spCode = fs.readFileSync(path.join(ROOT, "extension/sidepanel.js"), "utf8");
    const helperStart = spCode.indexOf("function extractRequestedDocFieldKeys(");
    const helperEnd = spCode.indexOf("async function executeNaturalBrowserAction(", helperStart);
    const sandbox: Record<string, unknown> = {
      $: () => null,
      activeFormSession: null,
      pendingSlot: null,
      pendingAction: null,
      pendingDisambiguation: null,
      lastHighlightSelector: null,
      lastExecutionAttempt: null,
      sessionTaskContext: {
        lastItems: [
          { index: 1, title: "Item 1", url: "https://example.com/1" },
          { index: 2, title: "Item 2", url: "https://example.com/2" },
        ],
        lastPlatform: "google",
      },
      isSensitiveFieldLabel: () => false,
    };
    vm.runInNewContext(spCode.slice(helperStart, helperEnd), sandbox);
    const parseIntent = sandbox.parseActionIntent as (
      t: string,
      c?: Record<string, unknown>,
    ) => Record<string, unknown>;

    expect(parseIntent("Koi achha song chalao.").type).toBe("MUSIC_NEED_PREFERENCE");
    expect(
      parseIntent("Old Bollywood.", { pendingSlot: { type: "music_preference" } }),
    ).toMatchObject({
      type: "PLAY_MUSIC",
      query: "Old Bollywood songs",
    });
    expect(parseIntent("Kishore Kumar ka song chalao.")).toMatchObject({
      type: "PLAY_MUSIC",
      query: "Kishore Kumar song",
    });
    expect(parseIntent("Google par car cover search karo.")).toMatchObject({
      type: "WEB_SEARCH",
      query: "car cover",
    });
    expect(
      parseIntent("Pehle wale result ko kholo.", { session: sandbox.sessionTaskContext }),
    ).toMatchObject({
      type: "OPEN_URL",
      url: "https://example.com/1",
    });
    expect(
      parseIntent("Ab next result dikhao.", { session: sandbox.sessionTaskContext }),
    ).toMatchObject({
      type: "FIND",
      target: "next result",
    });
    expect(parseIntent("Is field mein product SKU fill karo.")).toMatchObject({
      type: "FORM_FILL",
      explicitPairs: [{ target: "__CURRENT__", value: "product SKU", overwrite: false }],
    });
    expect(parseIntent("Is page ka summary do.").type).toBe("ASK");
    expect(parseIntent("Is table ko Excel mein banao.").type).toBe("ASK");
    expect(parseIntent("Is form ko review karo, submit mat karna.").type).toBe("ASK");

    // Verify authoritative Shared App URL across docs & extension & download page
    const PROD_URL = "https://ais-pre-asfavkynho62d5znlmqa5n-711254288483.asia-southeast1.run.app";
    for (const rel of [
      "extension/background.js",
      "extension/sidepanel.js",
      "extension/popup.js",
      "src/routes/download.tsx",
      "LAUNCH_CHECKLIST.md",
    ]) {
      const txt = fs.readFileSync(path.join(ROOT, rel), "utf8");
      expect(txt).toContain(PROD_URL);
      expect(txt).not.toContain("eeu52wqogcw5tcptsmhvmw");
    }

    // Verify fetchExtensionApiWithProxy forwards safe x-user-* headers to PROXY_EXTENSION_API
    const proxyStart = spCode.indexOf("async function fetchExtensionApiWithProxy(");
    const proxyEnd = spCode.indexOf("const GUEST_SESSION_HEADER =", proxyStart);
    expect(proxyStart).toBeGreaterThan(0);
    expect(proxyEnd).toBeGreaterThan(proxyStart);

    const sentMsgs: Array<Record<string, unknown>> = [];
    const proxySandbox: Record<string, unknown> = {
      URL,
      Headers,
      getResolvedBackendBase: async () => PROD_URL,
      fetchWithTimeout: async () => new Response("Not Found", { status: 404 }),
      chrome: {
        runtime: {
          sendMessage: async (msg: Record<string, unknown>) => {
            sentMsgs.push(msg);
            return { ok: true, status: 200, providers: [] };
          },
        },
      },
      verifiedBackendBaseCache: null,
    };
    vm.runInNewContext(spCode.slice(proxyStart, proxyEnd), proxySandbox);
    const fetchProxy = proxySandbox.fetchExtensionApiWithProxy as (
      p: string,
      o: RequestInit,
    ) => Promise<Response>;
    await fetchProxy("/api/public/extension/test-model", {
      method: "POST",
      headers: {
        "x-user-api-key": "test-placeholder-only",
        "x-user-provider": "anthropic",
        "x-request-id": "req_hdr_fwd_1",
      },
      body: JSON.stringify({ provider: "anthropic" }),
    });
    expect(sentMsgs).toHaveLength(1);
    expect(sentMsgs[0].extraHeaders).toEqual({
      "x-user-api-key": "test-placeholder-only",
      "x-user-provider": "anthropic",
      "x-request-id": "req_hdr_fwd_1",
    });
  });
});

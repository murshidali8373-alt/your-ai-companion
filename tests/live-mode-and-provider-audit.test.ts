import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MODEL_CATALOG, type ModelEntry as HubModelEntry } from "../src/lib/ai/model-hub";
import { generate } from "../src/lib/ai/orchestrator.server";
import {
  dispatchModelCall,
  listProviderModels,
  verifyProviderConnection,
} from "../src/lib/ai/provider-adapters.server";
import {
  inferProviderFromApiKey,
  isProviderConfigured,
  isRealKey,
} from "../src/lib/ai/provider-keys.server";
import { MODELS } from "../src/lib/ai/registry";
import { resolveProviderRouting } from "../src/lib/buddy-service.server";
import { Route as modelsRoute } from "../src/routes/api/public/extension/models";
import { Route as testModelRoute } from "../src/routes/api/public/extension/test-model";

const ROOT = path.resolve(__dirname, "..");

interface MockNode {
  tag?: string;
  children?: unknown[];
  style: Record<string, string>;
  textContent: string;
  className?: string;
  hidden?: boolean;
  checked?: boolean;
  disabled?: boolean;
  value?: string;
  selectedIndex?: number;
  options?: Array<{ text: string; value: string }>;
  classList?: { toggle: () => void; remove?: () => void };
  setAttribute?: () => void;
  getAttribute?: () => string;
  append?: (...args: unknown[]) => void;
  appendChild?: (node: unknown) => void;
}

describe("AI Buddy 2.0 — API Integration Audit, Provider Modes & Live Mode Automation", () => {
  const originalFetch = globalThis.fetch;
  let savedEnv: Record<string, string | undefined>;

  beforeEach(() => {
    savedEnv = {
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      GOOGLE_API_KEY: process.env.GOOGLE_API_KEY,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
      ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
      GROQ_API_KEY: process.env.GROQ_API_KEY,
      OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
      HUGGINGFACE_API_KEY: process.env.HUGGINGFACE_API_KEY,
      CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
      CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
      GITHUB_TOKEN: process.env.GITHUB_TOKEN,
      OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL,
      LOVABLE_API_KEY: process.env.LOVABLE_API_KEY,
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("1. Rejects missing keys and __sentinel placeholder tokens honestly across key helpers and verify", async () => {
    expect(isRealKey(undefined)).toBe(false);
    expect(isRealKey("")).toBe(false);
    expect(isRealKey("__AI_STUDIO_PLACEHOLDER_TOKEN__")).toBe(false);
    expect(isRealKey("MY_GEMINI_KEY")).toBe(false);
    expect(isRealKey("your-api-key-here")).toBe(false);
    expect(isRealKey("AIzaSyValidRealKey123456")).toBe(true);

    process.env.GEMINI_API_KEY = "__AI_STUDIO_SANDBOX_PLACEHOLDER__";
    delete process.env.GOOGLE_API_KEY;

    expect(isProviderConfigured("gemini")).toBe(false);
    const verify = await verifyProviderConnection("gemini");
    expect(verify.ok).toBe(false);
    expect(verify.status).toBe("needs_key");
    expect(verify.message.toLowerCase()).toContain("placeholder");
  });

  it("2. Reports HTTP 401/403 invalid API keys explicitly without silent fallback or fake success", async () => {
    globalThis.fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { message: "API key not valid." } }), {
          status: 401,
          headers: { "content-type": "application/json" },
        }),
    ) as unknown as typeof fetch;

    const geminiVerify = await verifyProviderConnection("gemini", "AIzaSyBadKey123");
    expect(geminiVerify.ok).toBe(false);
    expect(geminiVerify.message).toMatch(/authentication failed|401|API key/i);

    const anthropicVerify = await verifyProviderConnection("anthropic", "sk-ant-bad-key");
    expect(anthropicVerify.ok).toBe(false);
    expect(anthropicVerify.message).toMatch(/authentication failed|401|API key/i);
  });

  it("3. Sidepanel loadModelHubStatus reports 'Backend Offline' (never false 'Missing API') when /models returns 404 or network failure", async () => {
    const spCode = fs.readFileSync(path.join(ROOT, "extension/sidepanel.js"), "utf8");
    const startIdx = spCode.indexOf("function isRealKeyLocal(");
    const endIdx = spCode.indexOf('\nif ($("autoRoutingToggle"))', startIdx);
    expect(startIdx).toBeGreaterThan(0);
    expect(endIdx).toBeGreaterThan(startIdx);

    const statusListChildren: Array<{ textContent: string; tagText: string }> = [];
    const elements: Record<string, MockNode> = {
      providerStatusList: {
        style: {},
        textContent: "",
        children: statusListChildren,
        appendChild: (el: unknown) => {
          const item = el as { textContent?: string; children?: Array<{ textContent?: string }> };
          statusListChildren.push({
            textContent: item?.textContent || "",
            tagText: item?.children?.[1]?.textContent || "",
          });
        },
      },
      activeProviderStatusBadge: { style: {}, textContent: "", className: "" },
      providerSelectionNotice: { textContent: "", style: {} },
      routingModeTag: { style: {}, textContent: "" },
      autoRoutingToggle: { style: {}, textContent: "", checked: false },
      modelSelector: {
        style: {},
        value: "gemini-3.8-flash",
        textContent: "",
        options: [{ value: "gemini-3.8-flash", text: "Gemini 3.8 Flash" }],
        selectedIndex: 0,
        appendChild: (opt: unknown) => {
          elements.modelSelector.options?.push(opt as { text: string; value: string });
        },
      },
      modelDiscoveryStatus: { style: {}, textContent: "" },
      modelDiscoveryError: { style: {}, hidden: true, textContent: "" },
      headerModelLabel: { style: {}, textContent: "" },
      firstRunProviderBanner: { style: {}, textContent: "", hidden: true },
      firstRunProviderBannerText: { style: {}, textContent: "" },
    };

    const makeEl = (tag: string): MockNode => {
      const node: MockNode = {
        tag,
        children: [],
        style: {},
        textContent: "",
        className: "",
        setAttribute: () => {},
        getAttribute: () => "",
        append: (...args: unknown[]) => {
          node.children?.push(...args);
        },
      };
      return node;
    };

    const sandbox: Record<string, unknown> = {
      DEFAULT_PROVIDER_META: {
        auto: { id: "auto", name: "Auto", status: "connected", statusLabel: "Auto" },
        gemini: {
          id: "gemini",
          name: "Google Gemini",
          status: "missing_api",
          statusLabel: "Missing API",
          missingKeyName: "GEMINI_API_KEY",
        },
        anthropic: {
          id: "anthropic",
          name: "Anthropic Claude",
          status: "missing_api",
          statusLabel: "Missing API",
          missingKeyName: "ANTHROPIC_API_KEY",
        },
        openai: {
          id: "openai",
          name: "OpenAI",
          status: "missing_api",
          statusLabel: "Missing API",
          missingKeyName: "OPENAI_API_KEY",
        },
      },
      cachedProviderStatuses: {},
      cachedModelDiscovery: {},
      selectedProvider: "gemini",
      autoRoutingEnabled: false,
      currentActiveMode: "auto",
      $: (id: string) => elements[id] || null,
      document: {
        createElement: makeEl,
        querySelectorAll: () => [],
      },
      Option: function (text: string, value: string) {
        return { text, value };
      },
      chrome: {
        storage: {
          local: {
            get: async () => ({ selectedProvider: "gemini", preferredModel: "gemini-3.8-flash" }),
            set: async () => {},
          },
        },
      },
      syncSettingsApiKeyUi: () => {},
      buildSidepanelAuthHeaders: async (h: Record<string, string>) => h,
      fetchExtensionApiWithProxy: async () => new Response("Not Found", { status: 404 }),
      fetchWithTimeout: async () => new Response("Offline", { status: 503 }),
    };

    vm.runInNewContext(spCode.slice(startIdx, endIdx), sandbox);
    const loadHub = sandbox.loadModelHubStatus as () => Promise<void>;
    await loadHub();

    expect(elements.activeProviderStatusBadge.textContent).toBe("Backend Offline");
    expect(elements.providerSelectionNotice.textContent).toContain("Backend server offline");
    expect(elements.providerSelectionNotice.textContent).toContain("HTTP 404");
    const cached = sandbox.cachedProviderStatuses as Record<
      string,
      { status?: string; statusLabel?: string }
    >;
    expect(cached.gemini.status).toBe("offline");
    expect(cached.gemini.statusLabel).toBe("Backend Offline");
    expect(cached.anthropic.statusLabel).toBe("Backend Offline");
  });

  it("4. Connects Gemini strictly when selected without calling any other provider", async () => {
    process.env.GEMINI_API_KEY = "AIzaSyGeminiLiveTest123";
    process.env.OPENAI_API_KEY = "sk-openai-should-not-be-called";

    const calledUrls: string[] = [];
    globalThis.fetch = vi.fn(async (url: string | URL) => {
      calledUrls.push(String(url));
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "Gemini strict reply OK" }] } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const geminiEntry = MODELS.find((m) => m.provider === "gemini")!;
    const result = await generate({
      system: "You are AI Buddy.",
      user: "Say hello",
      routing: { mode: "chat", modelId: geminiEntry.id, hasImage: false, promptLength: 10 },
      candidates: [geminiEntry],
      userProvider: "gemini",
      allowProviderFallback: false,
      allowModelFailover: false,
    });

    expect(result.provider).toBe("gemini");
    expect(result.text).toBe("Gemini strict reply OK");
    expect(calledUrls).toHaveLength(1);
    expect(calledUrls[0]).toContain("generativelanguage.googleapis.com");
    expect(calledUrls[0]).not.toContain("api.openai.com");
  });

  it("5. Connects OpenAI via /v1/chat/completions with strict provider mode", async () => {
    process.env.OPENAI_API_KEY = "sk-openai-valid-test-key";
    let capturedAuth = "";
    let capturedUrl = "";

    globalThis.fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedAuth = String((init?.headers as Record<string, string>)?.Authorization || "");
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "OpenAI strict reply OK" } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const openaiModel: HubModelEntry = {
      ...MODEL_CATALOG.find((m) => m.provider === "openai")!,
      providerModelId: "gpt-4o",
    };
    const text = await dispatchModelCall(openaiModel, {
      systemPrompt: "System",
      userPrompt: "User ping",
      userApiKey: "sk-openai-valid-test-key",
    });

    expect(capturedUrl).toBe("https://api.openai.com/v1/chat/completions");
    expect(capturedAuth).toBe("Bearer sk-openai-valid-test-key");
    expect(text).toBe("OpenAI strict reply OK");
  });

  it("6. Adds direct Anthropic Claude (sk-ant-, /v1/messages, x-api-key, /v1/models) while keeping openrouter Claude disambiguated", async () => {
    expect(inferProviderFromApiKey("sk-ant-api03-real-token-123")).toBe("anthropic");
    expect(inferProviderFromApiKey("sk-proj-openai-token-123")).toBe("openai");

    const anthropicRequests: Array<{
      url: string;
      headers: Record<string, string>;
      body?: string;
    }> = [];
    globalThis.fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      const headers = (init?.headers as Record<string, string>) || {};
      anthropicRequests.push({
        url: u,
        headers,
        body: typeof init?.body === "string" ? init.body : undefined,
      });
      if (u === "https://api.anthropic.com/v1/messages") {
        return new Response(
          JSON.stringify({ content: [{ type: "text", text: "Claude direct reply OK" }] }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (u === "https://api.anthropic.com/v1/models") {
        return new Response(
          JSON.stringify({
            data: [{ id: "claude-3-7-sonnet-20250219", display_name: "Claude 3.7 Sonnet" }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("Unexpected URL", { status: 500 });
    }) as unknown as typeof fetch;

    const claudeEntry = MODEL_CATALOG.find((m) => m.provider === "anthropic")!;
    expect(claudeEntry).toBeDefined();

    const text = await dispatchModelCall(claudeEntry, {
      systemPrompt: "System prompt",
      userPrompt: "Hello Claude",
      userApiKey: "sk-ant-api03-test-123",
    });

    expect(text).toBe("Claude direct reply OK");
    expect(anthropicRequests[0].url).toBe("https://api.anthropic.com/v1/messages");
    expect(anthropicRequests[0].headers["x-api-key"]).toBe("sk-ant-api03-test-123");
    expect(anthropicRequests[0].headers["anthropic-version"]).toBe("2023-06-01");

    const listed = await listProviderModels("anthropic", "sk-ant-api03-test-123");
    expect(listed.ok).toBe(true);
    expect(listed.models[0].id).toBe("claude-3-7-sonnet-20250219");
    expect(listed.models[0].provider).toBe("anthropic");

    // Ensure /api/public/extension/models includes anthropic provider cleanly
    const getModels = (modelsRoute.options.server as { handlers: { GET: () => Promise<Response> } })
      .handlers.GET;
    const modelsJson = (await (await getModels()).json()) as {
      providers: Array<{ id: string }>;
      models: Array<{ id: string }>;
    };
    expect(modelsJson.providers.some((p) => p.id === "anthropic")).toBe(true);
    expect(modelsJson.models.some((m) => m.id === "anthropic-claude-3-7-sonnet")).toBe(true);
  });

  it("7. Enforces Mode A (strict manual, zero fallback) and Mode B (Auto-Routing picks configured provider with routingReason)", async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    delete process.env.OPENAI_API_KEY;
    process.env.ANTHROPIC_API_KEY = "sk-ant-api03-configured-provider";
    process.env.GROQ_API_KEY = "gsk_configured_groq_key";

    // Mode A: OpenAI manually selected without key -> stays strictly openai, no silent fallback
    const modeA = resolveProviderRouting({
      preferredProvider: "openai",
      preferredModel: "openai-gpt-4o",
      autoRouting: false,
      userApiKey: null,
      defaultCandidates: MODELS,
      language: "hinglish",
    });
    expect(modeA.strictSelection).toBe(true);
    expect(modeA.autoRoutingUsed).toBe(false);
    expect(modeA.effectiveProvider).toBe("openai");
    expect(modeA.providerWarning?.fallbackUsed).toBe("None (Strict selection)");

    // Verify orchestrator rejects Mode A call honestly rather than silently switching to Anthropic/Groq
    await expect(
      generate({
        system: "Sys",
        user: "Hi",
        routing: { mode: "chat", modelId: "openai-gpt-4o", hasImage: false, promptLength: 5 },
        candidates: modeA.candidates,
        userProvider: "openai",
        allowProviderFallback: false,
      }),
    ).rejects.toThrow(/openai/i);

    // Mode B: Auto-Routing ON, user chose Auto or unconfigured OpenAI -> picks configured Anthropic/Groq with routingReason
    const modeB = resolveProviderRouting({
      preferredProvider: "auto",
      preferredModel: null,
      autoRouting: true,
      userApiKey: null,
      defaultCandidates: MODELS,
      language: "hinglish",
    });
    expect(modeB.strictSelection).toBe(false);
    expect(modeB.autoRoutingUsed).toBe(true);
    expect(["anthropic", "groq"]).toContain(modeB.effectiveProvider);
    expect(modeB.routingReason).toBeTruthy();
    expect(modeB.routingReason).toMatch(/Auto-Routing selected/i);
  });

  it("8. Supports Ollama customBaseUrl end-to-end across isProviderConfigured, routing, and /test-model", async () => {
    delete process.env.OLLAMA_BASE_URL;
    expect(isProviderConfigured("ollama")).toBe(false);
    expect(isProviderConfigured("ollama", undefined, "http://127.0.0.1:11434")).toBe(true);

    globalThis.fetch = vi.fn(async (url: string | URL) => {
      if (String(url) === "http://127.0.0.1:11434/api/tags") {
        return new Response(JSON.stringify({ models: [{ name: "llama3.2:3b" }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("Not Found", { status: 404 });
    }) as unknown as typeof fetch;

    const postTest = (
      testModelRoute.options.server as {
        handlers: { POST: (args: { request: Request }) => Promise<Response> };
      }
    ).handlers.POST;
    const res = await postTest({
      request: new Request("http://localhost:3000/api/public/extension/test-model", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "ollama", customBaseUrl: "http://127.0.0.1:11434/" }),
      }),
    });
    const data = (await res.json()) as { ok: boolean; providerId: string; message: string };
    expect(data.ok).toBe(true);
    expect(data.providerId).toBe("ollama");
    expect(data.message).toContain("1 installed model");
  });

  it("9. Persists selectedProvider, preferredModel, and autoRoutingEnabled across reload (render) and sign-out", async () => {
    const spCode = fs.readFileSync(path.join(ROOT, "extension/sidepanel.js"), "utf8");
    const store: Record<string, unknown> = {
      session: { email: "user@example.com", isGuest: false, apiBase: "http://localhost:3000" },
      selectedProvider: "anthropic",
      preferredModel: "anthropic-claude-3-7-sonnet",
      autoRoutingEnabled: true,
    };

    const elements: Record<string, MockNode> = {
      autoRoutingToggle: { style: {}, textContent: "", checked: false },
      providerSelector: { style: {}, textContent: "", value: "gemini" },
      modelSelector: { style: {}, textContent: "", value: "gemini-3.8-flash" },
      activeProviderStatusBadge: { style: {}, textContent: "", className: "" },
      providerSelectionNotice: { textContent: "", style: {} },
      routingModeTag: { style: {}, textContent: "" },
      signoutBtn: { style: {}, textContent: "", hidden: false, disabled: false },
      settingsSignOutBtn: { style: {}, textContent: "", disabled: false },
      connectBtn: { style: {}, textContent: "", hidden: true },
      userAccount: { style: {}, textContent: "" },
      statusText: { style: {}, textContent: "" },
      historyBox: { style: {}, textContent: "" },
    };

    const signOutStart = spCode.indexOf("async function performSignOut()");
    const signOutEnd = spCode.indexOf('if ($("signoutBtn"))', signOutStart);
    const renderStart = spCode.indexOf("async function render()");
    const renderEnd = spCode.indexOf("const isAuth = Boolean(session", renderStart);
    expect(signOutStart).toBeGreaterThan(0);
    expect(signOutEnd).toBeGreaterThan(signOutStart);
    expect(renderStart).toBeGreaterThan(0);
    expect(renderEnd).toBeGreaterThan(renderStart);

    const sandbox: Record<string, unknown> = {
      selectedBuddySlug: "friendly",
      selectedCustomBuddyId: null,
      currentRenderMode: "3d",
      autoRoutingEnabled: false,
      selectedProvider: "gemini",
      isMuted: false,
      hasBootHydrated: true,
      conversationBuffer: [{ user: "hi", assistant: "hello" }],
      MAX_CONVERSATION_TURNS: 12,
      activeFormSession: null,
      pendingSlot: null,
      pendingAction: null,
      pendingDisambiguation: null,
      lastExecutionAttempt: null,
      activePlan: null,
      isPlanPaused: false,
      pendingApprovalStep: null,
      sessionTaskContext: { recentFields: [], undoStack: [] },
      $: (id: string) => elements[id] || null,
      chrome: {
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
            remove: async (k: string) => {
              delete store[k];
            },
          },
        },
      },
      hideChatLoadingSpinner: () => {},
      clearActiveUploadedDocument: () => {},
      BuddyChatScroll: { reset: () => {} },
      sendRuntimeMessage: async () => {
        delete store.session;
        return { ok: true };
      },
      loadSettingsTab: async () => {},
      updateProviderNoticeUI: () => {},
    };

    const renderBlock =
      spCode.slice(renderStart, renderEnd) +
      "\nreturn { selectedProvider, preferredModel, autoRoutingEnabled };\n}";
    vm.runInNewContext(renderBlock, sandbox);
    vm.runInNewContext(spCode.slice(signOutStart, signOutEnd), sandbox);

    const beforeSignOut = await (
      sandbox.render as () => Promise<{
        selectedProvider: string;
        preferredModel: string;
        autoRoutingEnabled: boolean;
      }>
    )();
    expect(beforeSignOut.selectedProvider).toBe("anthropic");
    expect(beforeSignOut.preferredModel).toBe("anthropic-claude-3-7-sonnet");
    expect(beforeSignOut.autoRoutingEnabled).toBe(true);

    await (sandbox.performSignOut as () => Promise<void>)();

    expect(store.session).toBeUndefined();
    expect(store.selectedProvider).toBe("anthropic");
    expect(store.preferredModel).toBe("anthropic-claude-3-7-sonnet");
    expect(store.autoRoutingEnabled).toBe(true);
    expect(elements.providerSelector.value).toBe("anthropic");
    expect(elements.modelSelector.value).toBe("anthropic-claude-3-7-sonnet");
    expect(elements.autoRoutingToggle.checked).toBe(true);
  });

  it("10 & 11 & 12 & 13 & 14. Live Mode automates voice & debounced text, prevents duplicates, respects IME, and cancels stale mid-flight ASK turns", () => {
    vi.useFakeTimers();
    const spCode = fs.readFileSync(path.join(ROOT, "extension/sidepanel.js"), "utf8");
    const voiceStart = spCode.indexOf("function updateVoiceUiState(state, statusMsg)");
    const voiceEnd = spCode.indexOf("function stopVoice()");
    expect(voiceStart).toBeGreaterThan(0);
    expect(voiceEnd).toBeGreaterThan(voiceStart);

    const submittedQueries: Array<{ text: string; options: Record<string, unknown> }> = [];
    let voiceReviewShownCount = 0;

    interface MockRecInstance {
      continuous: boolean;
      interimResults: boolean;
      lang: string;
      onstart: (() => void) | null;
      onresult:
        ((ev: { results: Array<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
      onerror: ((ev: { error: string }) => void) | null;
      onend: (() => void) | null;
    }

    let fakeRecognitionInstance: MockRecInstance | null = null;
    class RawSpeechRecognition implements MockRecInstance {
      continuous = false;
      interimResults = false;
      lang = "hi-IN";
      onstart: (() => void) | null = null;
      onresult:
        ((ev: { results: Array<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null =
        null;
      onerror: ((ev: { error: string }) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        this.onstart?.();
      }
      stop() {
        this.onend?.();
      }
    }
    function MockSpeechRecognition() {
      const inst = new RawSpeechRecognition();
      fakeRecognitionInstance = inst;
      return inst;
    }

    const elements: Record<string, MockNode> = {
      voiceBtn: {
        style: {},
        classList: { toggle: () => {} },
        setAttribute: () => {},
        textContent: "",
      },
      liveVoiceBtn: {
        style: {},
        classList: { toggle: () => {} },
        setAttribute: () => {},
        textContent: "",
      },
      liveModeBar: { style: {}, textContent: "", hidden: true, classList: { toggle: () => {} } },
      liveModeStateBadge: { style: {}, textContent: "" },
      liveModeStateText: { style: {}, textContent: "" },
      liveInterruptBtn: { style: {}, textContent: "", hidden: true },
      statusText: { style: {}, textContent: "" },
      promptInput: { value: "", style: { height: "" }, textContent: "" },
      sendBtn: {
        style: {},
        disabled: false,
        classList: { toggle: () => {}, remove: () => {} },
        textContent: "Send ↵",
      },
    };

    const windowObj: {
      SpeechRecognition: typeof MockSpeechRecognition;
      speechSynthesis: { cancel: () => void };
      __buddyLiveController?: {
        getState: () => {
          enabled: boolean;
          busy: boolean;
          cancelledAskSeq: number;
        };
        setEnabled: (val: boolean) => boolean;
        submitLiveTurn: (text: string, opts?: Record<string, unknown>) => boolean;
        scheduleLiveTextAutoSubmit: () => void;
        cancelActiveLiveTurn: (opts?: Record<string, unknown>) => void;
      };
    } = {
      SpeechRecognition: MockSpeechRecognition,
      speechSynthesis: { cancel: () => {} },
    };

    const sandbox: Record<string, unknown> = {
      isLiveVoiceMode: false,
      isBuddySpeaking: false,
      isRecognizing: false,
      liveVoiceState: "idle",
      liveVoiceRestartTimer: null,
      activeAskSeq: 0,
      cancelledAskSeq: 0,
      liveTextDebounceTimer: null,
      isComposingPromptInput: false,
      lastLiveSubmittedSig: "",
      lastLiveSubmittedAt: 0,
      busy: false,
      currentEmotion: "idle",
      pendingAction: null,
      pendingAutoMicRequest: null,
      pendingAutoListenAfterSpeech: false,
      pendingVoiceTranscript: null,
      window: windowObj,
      setTimeout,
      clearTimeout,
      Date,
      Math,
      $: (id: string) => elements[id] || null,
      getActiveBuddy: () => ({ slug: "friendly", defaultLanguage: "hinglish" }),
      detectSpeechLangLocal: () => "hi-IN",
      transliterateDevanagariLocal: (s: string) => s,
      stopSpeechMouthCycle: () => {},
      buddy3dViewer: { setSpeaking: () => {} },
      setRigEmotion: () => {},
      appendHistory: () => {},
      hideChatLoadingSpinner: () => {},
      hideVoiceReviewBar: () => {},
      showVoiceReviewBar: () => {
        voiceReviewShownCount++;
      },
      confirmVoiceReview: () => {},
      maybeAutoActivateMic: () => {},
      stopVoice: () => {},
      sendQuery: (q: string, _intent: string, opts: Record<string, unknown>) => {
        submittedQueries.push({ text: q, options: opts });
      },
    };

    vm.runInNewContext(spCode.slice(voiceStart, voiceEnd), sandbox);
    const liveCtrl = windowObj.__buddyLiveController!;

    // 10. Push-to-Talk (Live OFF) uses #voiceReviewBar
    fakeRecognitionInstance!.onresult!({
      results: [{ isFinal: true, 0: { transcript: "Orders tab kholo" } }],
    });
    expect(voiceReviewShownCount).toBe(1);
    expect(submittedQueries).toHaveLength(0);

    // 11. Live ON -> voice automatically bypasses #voiceReviewBar and submits
    liveCtrl.setEnabled(true);
    expect(liveCtrl.getState().enabled).toBe(true);
    expect(elements.liveModeBar.hidden).toBe(false);
    expect(elements.liveModeStateBadge.textContent).toBe("LISTENING");

    fakeRecognitionInstance!.onresult!({
      results: [{ isFinal: true, 0: { transcript: "Meesho orders check karo" } }],
    });
    expect(voiceReviewShownCount).toBe(1);
    expect(submittedQueries).toHaveLength(1);
    expect(submittedQueries[0].text).toBe("Meesho orders check karo");
    expect(submittedQueries[0].options.fromVoice).toBe(true);

    // 12. Duplicate submission prevented within 2.8s window
    const dupAccepted = liveCtrl.submitLiveTurn("meesho   orders check karo");
    expect(dupAccepted).toBe(false);
    expect(submittedQueries).toHaveLength(1);

    // 13. Intelligent debounced text auto-submission:
    sandbox.isComposingPromptInput = true;
    elements.promptInput.value = "Google par search karo";
    liveCtrl.scheduleLiveTextAutoSubmit();
    vi.advanceTimersByTime(3000);
    expect(submittedQueries).toHaveLength(1);

    // Incomplete trailing connector waits longer (2200ms), does NOT fire at 1500ms
    sandbox.isComposingPromptInput = false;
    elements.promptInput.value = "Check orders and";
    liveCtrl.scheduleLiveTextAutoSubmit();
    vi.advanceTimersByTime(1550);
    expect(submittedQueries).toHaveLength(1);

    // User finishes typing full sentence -> previous timer cancelled, fires cleanly after pause
    elements.promptInput.value = "Check orders and summarize.";
    liveCtrl.scheduleLiveTextAutoSubmit();
    vi.advanceTimersByTime(600);
    expect(submittedQueries).toHaveLength(1);
    vi.advanceTimersByTime(500);
    expect(submittedQueries).toHaveLength(2);
    expect(submittedQueries[1].text).toBe("Check orders and summarize.");
    expect(submittedQueries[1].options.fromTextDebounce).toBe(true);

    // 14. Mid-flight cancellation increments cancelledAskSeq and exits busy cleanly
    sandbox.activeAskSeq = 5;
    sandbox.busy = true;
    (sandbox.updateVoiceUiState as (s: string, m: string) => void)("processing", "Thinking...");
    expect(elements.liveInterruptBtn.hidden).toBe(false);
    liveCtrl.cancelActiveLiveTurn({ resumeListening: true, reason: "user_interrupt" });
    expect(liveCtrl.getState().cancelledAskSeq).toBe(5);
    expect(liveCtrl.getState().busy).toBe(false);
    expect(elements.liveModeStateBadge.textContent).toBe("LISTENING");
  });

  it("14b. Provider timeout triggers graceful recovery and activeAskSeq guard rejects stale replies in sidepanel.js", () => {
    const spCode = fs.readFileSync(path.join(ROOT, "extension/sidepanel.js"), "utf8");
    expect(spCode).toContain("const myAskSeq = ++activeAskSeq;");
    expect(spCode).toContain("if (myAskSeq <= cancelledAskSeq || myAskSeq !== activeAskSeq)");
    expect(spCode).toContain("if (myAskSeq === activeAskSeq)");

    const adapterCode = fs.readFileSync(
      path.join(ROOT, "src/lib/ai/provider-adapters.server.ts"),
      "utf8",
    );
    expect(adapterCode).toContain("AbortSignal.timeout(");
  });
});

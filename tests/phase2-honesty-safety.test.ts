import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  SAFE_SENSITIVE_HANDOFF_MSG,
  containsSensitiveOutputRequest,
  isSensitiveField,
  sanitizeSensitiveModelReply,
} from "../src/shared/sensitive";
import { buildCoreIdentityPrompt } from "../src/lib/ai/core-identity";
import { buildSystemPrompt, parseBuddyReply } from "../src/lib/ai/prompt";
import {
  executeFormFill,
  isSensitiveField as isHookSensitiveField,
  validateFieldInteractability,
} from "../src/hooks/use-form-filler";
import {
  callGemini,
  discoverAllConfiguredProviderModels,
  dispatchModelCall,
  listProviderModels,
} from "../src/lib/ai/provider-adapters.server";
import { MODELS } from "../src/lib/ai/registry";
import { askGuest, resolveProviderRouting } from "../src/lib/buddy-service.server";
import { Route as extractDocumentRoute } from "../src/routes/api/public/extension/extract-document";
import { Route as modelsRoute } from "../src/routes/api/public/extension/models";
import { Route as workflowsRoute } from "../src/routes/api/public/extension/workflows";
import { analyzeCommunicationThread } from "../src/lib/engines/communication-proactive.server";
import {
  enableApprovedWorkflow,
  executeWorkflowRun,
  runDueWorkflows,
  saveWorkflow,
  deleteWorkflow,
} from "../src/lib/engines/workflow-automation.server";
import { parseNaturalLanguageWorkflow } from "../src/lib/engines/workflow-recipe-engine";
import {
  deletePersistedWorkflow,
  runPersistedWorkflowNow,
  savePersistedWorkflow,
} from "../src/lib/workflows/scheduler.server";
import {
  getModularConnectorHealthSnapshot,
  testModularConnectorConnection,
} from "../src/lib/integrations/connectors";
import { getConnectorStatus } from "../src/lib/integrations/service-registry";

const ROOT = path.resolve(__dirname, "..");
const sidepanelJs = fs.readFileSync(path.join(ROOT, "extension/sidepanel.js"), "utf-8");
const sidepanelHtml = fs.readFileSync(path.join(ROOT, "extension/sidepanel.html"), "utf-8");
const backgroundJs = fs.readFileSync(path.join(ROOT, "extension/background.js"), "utf-8");
const modelHubTsx = fs.readFileSync(path.join(ROOT, "src/components/ai-model-hub.tsx"), "utf-8");

function extractJsSlice(source: string, startMarker: string, endMarker: string): string {
  const start = source.indexOf(startMarker);
  if (start === -1) throw new Error(`Missing start marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start);
  if (end === -1) throw new Error(`Missing end marker: ${endMarker}`);
  return source.slice(start, end);
}

function loadSidepanelFillParser() {
  const snippet = extractJsSlice(
    sidepanelJs,
    "function normalizeHinglishCommand(",
    "function extractFieldsFromMessage(",
  );
  const stripFn = extractJsSlice(
    sidepanelJs,
    "function stripBuddyPrefix(",
    "function normalizeHinglishCommand(",
  );
  const context: Record<string, unknown> = {
    URL,
    RegExp,
    Set,
    Map,
  };
  vm.runInNewContext(`${stripFn}\n${snippet}`, context);
  return context["extractFillDetails"] as (text: string) => {
    fields: Record<string, string> | null;
    explicitPairs: Array<{ target: string; value: string; overwrite: boolean }> | null;
    explicitUserProvided: boolean;
  };
}

describe("Phase 2 — Honesty and Safety Fixes (12 Required Items)", () => {
  let savedEnv: Record<string, string | undefined>;
  const createdWorkflowIds: Array<{ userId: string; id: string }> = [];
  const createdPersistedIds: Array<{ userId: string; id: string }> = [];

  beforeEach(() => {
    savedEnv = {
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      GOOGLE_API_KEY: process.env.GOOGLE_API_KEY,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
      GROQ_API_KEY: process.env.GROQ_API_KEY,
      OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
      OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL,
      CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
      CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
      HUGGINGFACE_API_KEY: process.env.HUGGINGFACE_API_KEY,
      GITHUB_TOKEN: process.env.GITHUB_TOKEN,
      LOVABLE_API_KEY: process.env.LOVABLE_API_KEY,
      WORKFLOW_CRON_SECRET: process.env.WORKFLOW_CRON_SECRET,
    };
  });

  afterEach(async () => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    while (createdWorkflowIds.length > 0) {
      const item = createdWorkflowIds.pop()!;
      try {
        deleteWorkflow(item.userId, item.id);
      } catch {
        // ignore cleanup error
      }
    }
    while (createdPersistedIds.length > 0) {
      const item = createdPersistedIds.pop()!;
      try {
        await deletePersistedWorkflow(item.userId, item.id);
      } catch {
        // ignore cleanup error
      }
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  // ── A1: Remove password/otp/pin/cvv from keyValRegex and KNOWN_FIELD_ALIASES ──────────
  it("Item 1: extension/sidepanel.js rejects password/otp/pin/cvv in keyValRegex & KNOWN_FIELD_ALIASES while keeping postal pincode", () => {
    const extractFillDetails = loadSidepanelFillParser();

    // Verify keyValRegex and KNOWN_FIELD_ALIASES source definitions exclude credential keywords
    const keyValSection = extractJsSlice(sidepanelJs, "const keyValRegex =", "const kvNormMap =");
    expect(keyValSection).not.toMatch(/\bpassword\b/i);
    expect(keyValSection).not.toMatch(/\botp\b/i);
    expect(keyValSection).not.toMatch(/\bcvv\b/i);
    expect(keyValSection).toContain("pincode|pin[\\s_]*code");

    const aliasesSection = extractJsSlice(
      sidepanelJs,
      "const KNOWN_FIELD_ALIASES =",
      "const patternARegex =",
    );
    expect(aliasesSection).not.toMatch(/\bpassword\b/i);
    expect(aliasesSection).not.toMatch(/\botp\b/i);
    expect(aliasesSection).not.toMatch(/\bcvv\b/i);
    expect(aliasesSection).toContain("pin\\\\s*code");
    expect(aliasesSection).toContain("pincode");

    // Runtime behavior: credential key:value / known-field inputs must NOT extract credential pairs
    for (const cmd of [
      "password: MySecret123",
      "otp: 456789",
      "cvv: 987",
      "pin: 4321",
      "password mein Secret123 daal do",
      "456789 ko otp mein daal do",
      "fill 987 in cvv",
    ]) {
      const parsed = extractFillDetails(cmd);
      const keys = Object.keys(parsed.fields || {});
      expect(keys, `should not extract credential field from "${cmd}"`).toEqual([]);
      const targets = (parsed.explicitPairs || []).map((p) => p.target);
      expect(targets.some((t) => /password|otp|cvv|^pin$/i.test(t))).toBe(false);
    }

    // Postal pincode / pin code must still work cleanly
    const pincodeKv = extractFillDetails("pincode: 110001");
    expect(pincodeKv.fields?.pincode).toBe("110001");
    const pinCodePhrase = extractFillDetails("pin code mein 400001 daal do");
    expect(pinCodePhrase.fields?.pincode).toBe("400001");
  });

  // ── A2: emptyFormFields skips sensitive/password fields with safe handoff ─────────────
  it("Item 2: emptyFormFields filters out sensitive/password fields and instructs 'Ye field aap khud page par bharo.'", () => {
    const helperBlock = extractJsSlice(
      sidepanelJs,
      "const isSensitiveSnapshotField = (f) => {",
      'if (intent.type === "NEXT_FORM_FIELD")',
    );
    const context: Record<string, unknown> = {};
    vm.runInNewContext(`${helperBlock}\nthis.__isSens = isSensitiveSnapshotField;`, context);
    const isSensitiveSnapshotField = context["__isSens"] as (f: Record<string, unknown>) => boolean;

    expect(isSensitiveSnapshotField({ type: "password", name: "pass", label: "Password" })).toBe(
      true,
    );
    expect(isSensitiveSnapshotField({ type: "text", name: "otp_code", label: "Enter OTP" })).toBe(
      true,
    );
    expect(isSensitiveSnapshotField({ type: "text", name: "cvv", placeholder: "CVV" })).toBe(true);
    expect(isSensitiveSnapshotField({ type: "text", name: "atm_pin", label: "ATM PIN" })).toBe(
      true,
    );
    expect(
      isSensitiveSnapshotField({ type: "text", name: "pincode", label: "Postal PIN Code" }),
    ).toBe(false);
    expect(
      isSensitiveSnapshotField({ type: "text", name: "first_name", label: "First Name" }),
    ).toBe(false);

    // Sidepanel guided form session skips sensitive fields and outputs the exact required handoff message
    expect(sidepanelJs).toContain(
      "const emptyFormFields = emptyRaw.filter((f) => !isSensitiveSnapshotField(f));",
    );
    expect(sidepanelJs).toContain("Ye field aap khud page par bharo.");
    expect(backgroundJs).toContain("Ye field aap khud page par bharo.");
  });

  // ── A3: Block typing into sensitive fields even if explicitUserProvided is true ───────
  it("Item 3: blocks typing into sensitive fields even when explicitUserProvided is true", async () => {
    // 1) Shared & hook-level DOM interactability + execution blocks
    expect(isSensitiveField({ type: "password", name: "pwd" })).toBe(true);
    expect(isSensitiveField({ type: "text", name: "otp" })).toBe(true);
    expect(isSensitiveField({ type: "text", name: "card_cvv" })).toBe(true);
    expect(isSensitiveField({ type: "text", name: "upi_pin" })).toBe(true);
    expect(isSensitiveField({ type: "text", name: "pincode", label: "Delivery Pin Code" })).toBe(
      false,
    );

    const mockPasswordEl = {
      isConnected: true,
      tagName: "INPUT",
      type: "password",
      name: "password",
      id: "user_password",
      value: "",
      disabled: false,
      readOnly: false,
      getAttribute: (attr: string) => (attr === "autocomplete" ? "current-password" : null),
      closest: () => null,
      getRootNode: () => null,
    } as unknown as HTMLElement;

    expect(isHookSensitiveField(mockPasswordEl)).toBe(true);
    const status = validateFieldInteractability(mockPasswordEl);
    expect(status.interactable).toBe(false);
    expect(status.details.isSensitive).toBe(true);

    // executeFormFill with mock container skips sensitive fields and never sets .value
    const mockContainer = {
      querySelectorAll: () => [mockPasswordEl],
    } as unknown as HTMLElement;
    const formRes = await executeFormFill(
      { password: "MySecretPassword" },
      { eventDelayMs: 0, scrollDelayMs: 0, focusDelayMs: 0 },
      mockContainer,
    );
    expect(formRes.filled).toHaveLength(0);
    expect(formRes.skipped).toHaveLength(1);
    expect(formRes.skipped[0]?.reason).toMatch(/security block|sensitive|password/i);
    expect((mockPasswordEl as HTMLInputElement).value).toBe("");

    // 2) Verify extension/background.js & extension/sidepanel.js do NOT allow explicitUserProvided bypass
    expect(backgroundJs).not.toMatch(
      /if\s*\([^)]*explicitUserProvided[^)]*\)\s*[^}]*allowSensitive/i,
    );
    const fillFrameSection = extractJsSlice(
      backgroundJs,
      "const validateInteractability = (el) => {",
      "const successfullyFilled = [];",
    );
    expect(fillFrameSection).toContain("if (isSensitive) {");
    expect(fillFrameSection).toContain("Ye field aap khud page par bharo.");
    // Verify sidepanel fill executor refuses sensitive keys even when explicitUserProvided is true
    const sidepanelFillGuard = extractJsSlice(
      sidepanelJs,
      "const SENSITIVE_FIELD_RE =",
      "const res = await sendRuntimeMessage({",
    );
    expect(sidepanelFillGuard).toContain("CREDENTIAL_BLOCK_RE");
    expect(sidepanelFillGuard).toContain("Ye field aap khud page par bharo.");
  });

  // ── A4: Core identity / system prompt rule against asking for OTP/password/PIN/CVV ────
  it("Item 4: core-identity and system prompts include strict rule never to ask for OTP, password, PIN, CVV in chat", () => {
    const core = buildCoreIdentityPrompt({
      specialistName: "Friendly Buddy",
      specialistInstructions: "Be helpful.",
      providerDisclosure: "Google Gemini",
    });
    expect(core).toContain("SENSITIVE CREDENTIAL RULE");
    expect(core).toMatch(/NEVER ask.*OTP.*password.*PIN.*CVV/i);
    expect(core).toContain("Ye field aap khud page par bharo.");

    for (const chatMode of ["general", "page"] as const) {
      const sys = buildSystemPrompt({
        persona: {
          name: "Friendly Buddy",
          personality: "Helpful",
          teachingStyle: "direct",
          humorLevel: 2,
          seriousness: 3,
          language: "hinglish",
          expertise: ["General"],
          systemPrompt: "Assist user.",
        },
        permission: "assist",
        memories: [],
        privacyMode: true,
        chatMode,
      });
      expect(sys).toMatch(/OTP,\s*password,.*PIN,?\s*(?:or|ya)\s*CVV/i);
      expect(sys).toContain("Ye field aap khud page par bharo.");
    }
  });

  // ── A5: Output filter on model replies replacing requests with safe handoff ───────────
  it("Item 5: output filter catches OTP/password/PIN/CVV solicitation and replaces with safe handoff", () => {
    expect(containsSensitiveOutputRequest("Please enter your 6-digit OTP to continue.")).toBe(true);
    expect(containsSensitiveOutputRequest("Apna password batao taaki main login kar doon.")).toBe(
      true,
    );
    expect(containsSensitiveOutputRequest("Kindly share your card CVV and ATM PIN.")).toBe(true);
    expect(containsSensitiveOutputRequest("Enter your 4-digit PIN.")).toBe(true);

    // Safe messages must NOT trigger false positives
    expect(containsSensitiveOutputRequest("Please enter your delivery pincode.")).toBe(false);
    expect(containsSensitiveOutputRequest("Aap apna postal pin code daal do.")).toBe(false);
    expect(containsSensitiveOutputRequest("Main chat mein kabhi OTP nahi poochta.")).toBe(false);

    const dirtyReply = sanitizeSensitiveModelReply({
      answer: "Please type your OTP here so I can submit the form.",
      highlight: "e2",
      actionType: "ask_clarification",
      clarificationQuestion: "What is your OTP?",
      targetField: "otp",
      targetValue: null,
      fields: null,
    });
    expect(dirtyReply.answer).toBe(SAFE_SENSITIVE_HANDOFF_MSG);
    expect(dirtyReply.actionType).toBeNull();
    expect(dirtyReply.targetField).toBeNull();
    expect(dirtyReply.clarificationQuestion).toBeNull();

    // parseBuddyReply applies sanitizeSensitiveModelReply automatically
    const parsedFromModel = parseBuddyReply(
      JSON.stringify({
        answer: "Apna password aur CVV yahan likh do.",
        highlight: "e5",
        confidence: "high",
        needs: null,
        emotion: "neutral",
        actionType: "type",
        targetField: "password",
        targetValue: "1234",
      }),
    );
    expect(parsedFromModel.answer).toBe(SAFE_SENSITIVE_HANDOFF_MSG);
    expect(parsedFromModel.actionType).toBeNull();
    expect(parsedFromModel.targetField).toBeNull();
    expect(parsedFromModel.targetValue).toBeNull();

    // Extension background output filter is also present
    expect(backgroundJs).toContain("blockedByOutputFilter");
    expect(backgroundJs).toContain("Ye field aap khud page par bharo.");
  });

  // ── B6: Remove every silent fallback to another provider ──────────────────────────────
  it("Item 6: eliminates silent cross-provider fallbacks in routing, askGuest, extract-document, communication engine, and background.js", async () => {
    process.env.GEMINI_API_KEY = "AIzaSyTestGeminiKeyValid123";
    delete process.env.OPENAI_API_KEY;
    delete process.env.GROQ_API_KEY;

    // 1) Central routing stays strictly on requested provider when autoRouting is not enabled
    const strictOpenai = resolveProviderRouting({
      preferredProvider: "openai",
      preferredModel: null,
      userApiKey: "AIzaSyUserGeminiKey",
      defaultCandidates: MODELS,
      language: "english",
    });
    expect(strictOpenai.strictSelection).toBe(true);
    expect(strictOpenai.effectiveProvider).toBe("openai");
    expect(strictOpenai.candidates.every((m) => m.provider === "openai")).toBe(true);

    // 2) askGuest with missing GEMINI_API_KEY never returns fake local_grounded; returns explicit error
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    const guestRes = await askGuest({
      question: "Explain this webpage",
      intent: "explain",
      snapshot: {
        url: "https://example.com",
        title: "Test",
        headings: [],
        forms: [],
        controls: [],
        alerts: [],
        text: "Hello world",
      },
      source: "extension",
      preferredProvider: "gemini",
      preferredModel: "gemini-3.8-flash",
      autoRouting: false,
    });
    expect(guestRes.activeProvider).toBe("error");
    expect(guestRes.aiFallbackUsed).toBe(false);
    expect(guestRes.fellBack).toBe(false);
    expect(guestRes.providerFailure?.provider).toBe("gemini");

    // 3) Screenshot call with missing Gemini key returns explicit auth error (not local fallback)
    const shotRes = await askGuest({
      question: "What is in this screenshot?",
      intent: "explain",
      snapshot: {
        url: "https://example.com",
        title: "Shot",
        headings: [],
        forms: [],
        controls: [],
        alerts: [],
        text: "Visible UI",
      },
      source: "extension",
      preferredProvider: "gemini",
      preferredModel: "gemini-3.8-flash",
      autoRouting: false,
      screenshotBase64: "data:image/jpeg;base64,AAAA",
    });
    expect(shotRes.activeProvider).toBe("error");
    expect(shotRes.aiFallbackUsed).toBe(false);
    expect(shotRes.providerFailure?.message).toMatch(/gemini/i);

    // 4) extract-document.ts refuses silent Gemini fallback when non-Gemini provider selected & autoRouting is OFF
    const postDoc = (
      extractDocumentRoute.options.server as {
        handlers: { POST: (ctx: { request: Request }) => Promise<Response> };
      }
    ).handlers.POST;
    const docResp = await postDoc({
      request: new Request("http://localhost/api/public/extension/extract-document", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: "pan.png",
          mimeType: "image/png",
          base64Data: "data:image/png;base64,iVBORw0KGgo=",
          preferredProvider: "openai",
          autoRouting: false,
        }),
      }),
    });
    expect(docResp.status).toBe(422);
    const docJson = await docResp.json();
    expect(docJson.ok).toBe(false);
    expect(docJson.provider).toBe("openai");
    expect(docJson.message).toMatch(/openai/i);

    // 5) communication-proactive.server.ts throws explicit provider error when preferredProvider="openai" & unconfigured
    process.env.GEMINI_API_KEY = "AIzaSyTestGeminiKeyValid123";
    await expect(
      analyzeCommunicationThread({
        userId: "user_phase2_comm_test",
        messages: [{ sender: "Buyer", text: "Please send invoice today." }],
        preferredProvider: "openai",
        autoRouting: false,
      }),
    ).rejects.toThrow(/openai/i);

    // 6) background.js has zero local_grounded fallback and returns explicit error naming provider
    expect(backgroundJs).not.toContain('activeProvider: "local_grounded"');
    expect(backgroundJs).toContain('activeProvider: "error"');
    expect(backgroundJs).toContain("aiFallbackUsed: false");
  });

  // ── B7: Do not rewrite user-selected model ID to a different one ───────────────────────
  it("Item 7: preserves user-selected model IDs verbatim without rewriting", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "Exact model reply" } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    // Custom / live model ID on OpenAI stays exact
    const reply = await dispatchModelCall(
      {
        id: "gpt-4.1-mini",
        provider: "openai",
        api: "openai",
        vision: false,
        contextTokens: 128_000,
        cost: 1,
        speed: 2,
        providerModelId: "gpt-4.1-mini",
      },
      {
        systemPrompt: "Test",
        userPrompt: "Hello",
        userApiKey: "sk-test-openai-key",
        allowModelFailover: false,
      },
    );
    expect(reply).toBe("Exact model reply");
    const sentBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(sentBody.model).toBe("gpt-4.1-mini");

    // Routing preserves custom/exact Gemini IDs verbatim (e.g. gemini-4-hydrogen, gemini-3.8-flash, custom ID)
    process.env.GEMINI_API_KEY = "AIzaSyTestGeminiKeyValid123";
    for (const modelId of [
      "gemini-4-hydrogen",
      "gemini-3.8-flash",
      "gemini-2.5-pro-preview-test",
    ]) {
      const routing = resolveProviderRouting({
        preferredProvider: "gemini",
        preferredModel: modelId,
        defaultCandidates: MODELS,
      });
      expect(routing.candidates).toHaveLength(1);
      expect(routing.candidates[0]?.id).toBe(modelId);
      expect(routing.candidates[0]?.providerModelId).toBe(modelId);
    }

    // callGemini rejects without key rather than falling back or substituting
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    await expect(
      callGemini(
        {
          id: "gemini-4-hydrogen",
          provider: "gemini",
          api: "gemini-flash-latest",
          vision: true,
          contextTokens: 1_000_000,
          cost: 1,
          speed: 3,
          providerModelId: "gemini-4-hydrogen",
        },
        { systemPrompt: "Sys", userPrompt: "Hi", allowModelFailover: false },
      ),
    ).rejects.toThrow(/Gemini API key/i);
  });

  // ── B8: Auto-routing is the default UX while explicit manual selection stays strict ─────
  it("Item 8: autoRouting defaults to ON when unspecified while explicit provider selection remains strict", async () => {
    const decisionAutoDefault = resolveProviderRouting({
      defaultCandidates: MODELS,
    });
    expect(decisionAutoDefault.strictSelection).toBe(false);
    expect(decisionAutoDefault.autoRoutingUsed).toBe(true);

    const decisionManualProvider = resolveProviderRouting({
      preferredProvider: "groq",
      preferredModel: null,
      defaultCandidates: MODELS,
    });
    expect(decisionManualProvider.strictSelection).toBe(true);

    const decisionOptIn = resolveProviderRouting({
      preferredProvider: "groq",
      preferredModel: null,
      autoRouting: true,
      defaultCandidates: MODELS,
    });
    expect(decisionOptIn.strictSelection).toBe(false);

    const getModels = (modelsRoute.options.server as { handlers: { GET: () => Promise<Response> } })
      .handlers.GET;
    const modelsJson = await (await getModels()).json();
    expect(modelsJson.autoRoutingDefault).toBe(true);
    expect(modelsJson.defaultProvider).toBe("gemini");

    expect(sidepanelHtml).toContain('<option value="auto" selected>');
    expect(sidepanelHtml).toContain('<input type="checkbox" id="autoRoutingToggle" checked />');
    expect(sidepanelJs).toContain('let selectedProvider = "auto"');
    expect(sidepanelJs).toContain("let autoRoutingEnabled = true");
  });

  // ── B9: Add missing dispatcher cases (cloudflare, lovable-gateway) ────────────────────
  it("Item 9: dispatchModelCall handles cloudflare, lovable-gateway, and unknown providers honestly", async () => {
    delete process.env.CLOUDFLARE_API_TOKEN;
    delete process.env.CLOUDFLARE_ACCOUNT_ID;
    delete process.env.LOVABLE_API_KEY;

    await expect(
      dispatchModelCall(
        {
          id: "@cf/meta/llama-3.1-8b-instruct",
          provider: "cloudflare",
          api: "custom_adapter",
          vision: false,
          contextTokens: 8192,
          cost: 1,
          speed: 2,
          providerModelId: "@cf/meta/llama-3.1-8b-instruct",
        },
        { systemPrompt: "Sys", userPrompt: "Hello" },
      ),
    ).rejects.toThrow(/cloudflare|not integrated/i);

    await expect(
      dispatchModelCall(
        {
          id: "lovable-gateway",
          provider: "lovable-gateway",
          api: "lovable",
          vision: true,
          contextTokens: 32_000,
          cost: 2,
          speed: 2,
          providerModelId: "google/gemini-2.5-flash",
        },
        { systemPrompt: "Sys", userPrompt: "Hello" },
      ),
    ).rejects.toThrow(/lovable-gateway|not integrated|LOVABLE_API_KEY/i);

    // Unknown provider returns explicit "not integrated" error
    await expect(
      dispatchModelCall(
        {
          id: "unknown-model",
          provider: "anthropic_unwired" as unknown as "openai",
          api: "custom_adapter",
          vision: false,
          contextTokens: 8192,
          cost: 2,
          speed: 2,
          providerModelId: "unknown-model",
        },
        { systemPrompt: "Sys", userPrompt: "Hello" },
      ),
    ).rejects.toThrow(/not integrated/i);

    // When configured & mocked, cloudflare and lovable-gateway dispatch cleanly
    process.env.CLOUDFLARE_API_TOKEN = "cf_test_token";
    process.env.CLOUDFLARE_ACCOUNT_ID = "cf_acct_123";
    const cfFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ success: true, result: { response: "Cloudflare OK" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", cfFetch);
    const cfOut = await dispatchModelCall(
      {
        id: "@cf/meta/llama-3.1-8b-instruct",
        provider: "cloudflare",
        api: "custom_adapter",
        vision: false,
        contextTokens: 8192,
        cost: 1,
        speed: 2,
        providerModelId: "@cf/meta/llama-3.1-8b-instruct",
      },
      { systemPrompt: "Sys", userPrompt: "Hello" },
    );
    expect(cfOut).toBe("Cloudflare OK");
    expect(String(cfFetch.mock.calls[0]?.[0])).toContain("cf_acct_123");
  });

  // ── C10: Workflows run_now / run_due with no runner return status "not_executed" ──────
  it("Item 10: workflow run_now and run_due return status 'not_executed' with reason when no runner is attached", async () => {
    const uid = `user_phase2_wf_${Date.now()}`;
    const draft = parseNaturalLanguageWorkflow("Every day at 9am check open orders", {});
    const saved = saveWorkflow(uid, draft.recipe);
    createdWorkflowIds.push({ userId: uid, id: saved.id });
    const approved = enableApprovedWorkflow(uid, saved.id);
    expect(approved.ok).toBe(true);

    // Direct engine run_now without runner
    const runRes = await executeWorkflowRun(uid, saved.id, undefined, "manual");
    expect(runRes.ok).toBe(false);
    expect(runRes.status).toBe("not_executed");
    expect(runRes.run?.status).toBe("not_executed");
    expect(runRes.reason).toMatch(/no browser\/action runner/i);

    // Direct engine runDueWorkflows without runner (set nextRunAtIso in past)
    saveWorkflow(uid, {
      ...approved.workflow!,
      schedule: {
        ...approved.workflow!.schedule,
        type: "recurring",
        nextRunAtIso: new Date(Date.now() - 60_000).toISOString(),
      },
    });
    const dueRes = await runDueWorkflows(new Date().toISOString());
    expect(dueRes.notExecutedCount).toBeGreaterThanOrEqual(1);
    expect(dueRes.status).toBe("not_executed");
    expect(dueRes.reason).toMatch(/no browser\/action runner/i);

    // Scheduler engine runPersistedWorkflowNow without stepExecutor
    const persisted = await savePersistedWorkflow(uid, {
      id: `wf_persisted_${Date.now()}`,
      name: "No-Runner Workflow",
      description: "Test",
      triggerType: "manual",
      steps: [],
      status: "active",
      approvedByUser: true,
      retryLimit: 0,
    });
    createdPersistedIds.push({ userId: uid, id: persisted.id });
    const log = await runPersistedWorkflowNow({
      userId: uid,
      workflowId: persisted.id,
      triggerSource: "manual",
    });
    expect(log.status).toBe("not_executed");
    expect(log.error).toMatch(/no stepExecutor runner/i);

    // API route /api/public/extension/workflows run_now returns HTTP 422 & status "not_executed"
    const postWorkflows = (
      workflowsRoute.options.server as {
        handlers: { POST: (ctx: { request: Request }) => Promise<Response> };
      }
    ).handlers.POST;
    const guestSessionId = `guest_${"b".repeat(48)}`;
    const guestWf = saveWorkflow(guestSessionId, {
      ...draft.recipe,
      id: `wf_guest_${Date.now()}`,
      approvedByUser: true,
      enabled: true,
    });
    createdWorkflowIds.push({ userId: guestSessionId, id: guestWf.id });
    const apiResp = await postWorkflows({
      request: new Request("http://localhost/api/public/extension/workflows", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-guest-session-id": guestSessionId,
        },
        body: JSON.stringify({ action: "run_now", workflowId: guestWf.id }),
      }),
    });
    expect(apiResp.status).toBe(422);
    const apiJson = await apiResp.json();
    expect(apiJson.ok).toBe(false);
    expect(apiJson.status).toBe("not_executed");
    expect(apiJson.reason).toMatch(/no browser\/action runner/i);
  });

  // ── C11: Mark meesho_supplier health as "unknown", not operational: true ──────────────
  it("Item 11: marks meesho_supplier health as 'unknown' and operational: false", async () => {
    const snap = getModularConnectorHealthSnapshot("meesho_supplier");
    expect(snap.operational).toBe(false);
    expect(snap.status).toBe("unknown");
    expect(snap.missingRequirements.length).toBeGreaterThan(0);

    const tested = await testModularConnectorConnection({ connectorId: "meesho_supplier" });
    expect(tested.operational).toBe(false);
    expect(tested.status).toBe("unknown");
    expect(tested.liveChecked).toBe(false);

    const regStatus = getConnectorStatus("meesho_supplier");
    expect(regStatus.found).toBe(true);
    expect(regStatus.operational).toBe(false);
    expect(regStatus.authState).toBe("unknown");
  });

  // ── D12: Real ListModels discovery per provider, shown in picker, errors if missing ──
  it("Item 12: executes real ListModels per configured provider, returns discovered models verbatim, and flags missing selected models", async () => {
    // 1) OpenAI ListModels HTTP call returns verbatim model IDs
    process.env.OPENAI_API_KEY = "sk-test-openai-key";
    process.env.GROQ_API_KEY = "gsk-test-groq-key";
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api.openai.com")) {
        return new Response(
          JSON.stringify({
            data: [{ id: "gpt-4o" }, { id: "gpt-4.1-mini" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("api.groq.com")) {
        return new Response(
          JSON.stringify({
            data: [{ id: "llama-3.3-70b-versatile" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const openaiDisc = await listProviderModels("openai");
    expect(openaiDisc.ok).toBe(true);
    expect(openaiDisc.models.map((m) => m.id)).toEqual(["gpt-4o", "gpt-4.1-mini"]);

    const allDisc = await discoverAllConfiguredProviderModels();
    expect(allDisc.openai?.ok).toBe(true);
    expect(allDisc.groq?.ok).toBe(true);
    expect(allDisc.gemini?.configured).toBe(false);

    // 2) POST /api/public/extension/models includes discovery + selectedModelValidation error when missing
    const postModels = (
      modelsRoute.options.server as {
        handlers: { POST: (ctx: { request: Request }) => Promise<Response> };
      }
    ).handlers.POST;

    const validResp = await postModels({
      request: new Request("http://localhost/api/public/extension/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selectedProvider: "openai",
          selectedModel: "gpt-4.1-mini",
        }),
      }),
    });
    const validJson = await validResp.json();
    expect(validJson.ok).toBe(true);
    expect(validJson.discoveredModels.some((m: { id: string }) => m.id === "gpt-4.1-mini")).toBe(
      true,
    );
    expect(validJson.selectedModelValidation?.valid).toBe(true);

    const invalidResp = await postModels({
      request: new Request("http://localhost/api/public/extension/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selectedProvider: "openai",
          selectedModel: "nonexistent-openai-model",
        }),
      }),
    });
    const invalidJson = await invalidResp.json();
    expect(invalidJson.selectedModelValidation?.valid).toBe(false);
    expect(invalidJson.selectedModelValidation?.error).toContain("nonexistent-openai-model");
    expect(invalidJson.selectedModelValidation?.error).toContain("ListModels");

    // 3) Sidepanel UI & web Model Hub wire live discovery + missing model error banner without rewriting IDs
    expect(sidepanelHtml).toContain('id="modelDiscoveryStatus"');
    expect(sidepanelHtml).toContain('id="modelDiscoveryError"');
    expect(sidepanelJs).toContain("populateModelSelectorWithDiscovery");
    expect(sidepanelJs).toContain("validateSelectedModelAgainstDiscovery");
    expect(modelHubTsx).toContain("missingActiveModelError");
    expect(modelHubTsx).toContain("ListModels");
  });
});

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { buildSystemPrompt, type BuddyPersona } from "../src/lib/ai/prompt";
import { classifyUserRequest } from "../src/lib/ai/request-classifier";
import {
  classifyServiceQueryMode,
  OFFICIAL_SERVICE_DIRECTORY,
  resolveOfficialService,
} from "../src/shared/service-directory";
import { classifyPageContext } from "../src/shared/page-context-classifier";

const root = path.resolve(__dirname, "..");
const sidepanelJsPath = path.join(root, "extension", "sidepanel.js");
const backgroundJsPath = path.join(root, "extension", "background.js");
const buddyServicePath = path.join(root, "src", "lib", "buddy-service.server.ts");

function loadSidepanelParser(activeUploadedDocument: Record<string, unknown> | null = null) {
  const js = fs.readFileSync(sidepanelJsPath, "utf-8");
  const helperStart = js.indexOf("function extractRequestedDocFieldKeys(");
  const helperEnd = js.indexOf("async function executeNaturalBrowserAction(");
  if (helperStart === -1 || helperEnd === -1) {
    throw new Error("Could not locate parser block in extension/sidepanel.js");
  }
  const sandbox: Record<string, unknown> = {
    activeUploadedDocument,
  };
  vm.runInNewContext(js.slice(helperStart, helperEnd), sandbox);
  return {
    parseActionIntent: sandbox.parseActionIntent as (
      text: string,
      ctx?: Record<string, unknown> | null,
    ) => Record<string, unknown>,
    resolveWebsiteDestination: sandbox.resolveWebsiteDestination as (
      q: string,
      forceSearchOnly?: boolean,
    ) => { url: string; isSearch: boolean; label: string; ambiguous?: boolean },
  };
}

function loadMultiActionBuilder() {
  const js = fs.readFileSync(sidepanelJsPath, "utf-8");
  const parserStart = js.indexOf("function extractRequestedDocFieldKeys(");
  const parserEnd = js.indexOf("async function executeNaturalBrowserAction(");
  const planStart = js.indexOf("function buildMultiActionPlan(");
  const planEnd = js.indexOf("async function startMultiActionPlan(");
  if (parserStart === -1 || parserEnd === -1 || planStart === -1 || planEnd === -1) {
    throw new Error("Could not locate buildMultiActionPlan block in extension/sidepanel.js");
  }
  const sandbox: Record<string, unknown> = {
    activeUploadedDocument: null,
  };
  vm.runInNewContext(js.slice(parserStart, parserEnd), sandbox);
  vm.runInNewContext(js.slice(planStart, planEnd), sandbox);
  return sandbox.buildMultiActionPlan as (instruction: string) => {
    steps: Array<{ action: string; value?: string; textTarget?: string }>;
  };
}

const samplePersona: BuddyPersona = {
  name: "General AI Buddy",
  personality: "warm and concise",
  teachingStyle: "step-by-step",
  humorLevel: 2,
  seriousness: 3,
  language: "hinglish",
  expertise: ["general assistance", "government portals"],
  systemPrompt: "Be genuinely helpful across any webpage.",
};

describe("Unified Natural Language Autonomous Assistant", () => {
  describe("Official Service Directory & Query Mode Classifier", () => {
    it("resolves verified Indian government and web portals accurately", () => {
      expect(OFFICIAL_SERVICE_DIRECTORY.length).toBeGreaterThanOrEqual(15);
      expect(resolveOfficialService("Sarathi portal")).toMatchObject({
        url: "https://sarathi.parivahan.gov.in",
        isSearch: false,
      });
      expect(resolveOfficialService("Aadhaar")).toMatchObject({
        url: "https://uidai.gov.in",
        isSearch: false,
      });
      expect(resolveOfficialService("GST portal")).toMatchObject({
        url: "https://www.gst.gov.in",
        isSearch: false,
      });
      expect(resolveOfficialService("Passport Seva")).toMatchObject({
        url: "https://www.passportindia.gov.in",
        isSearch: false,
      });
      expect(resolveOfficialService("YouTube")).toMatchObject({
        url: "https://www.youtube.com",
        isSearch: false,
      });
    });

    it("asks to disambiguate buyer vs seller portals and never invents unknown domains", () => {
      const amz = resolveOfficialService("Amazon");
      expect(amz.ambiguous).toBe(true);
      expect(amz.options?.length).toBe(2);

      const unknown = resolveOfficialService("obscure local coaching center portal");
      expect(unknown.isSearch).toBe(true);
      expect(unknown.url).toContain("https://www.google.com/search?q=");
    });

    it("distinguishes how-to, start-process, open-portal, research, and read-page modes", () => {
      expect(classifyServiceQueryMode("Delhi mein LL ki photo change kaise hogi?")).toBe(
        "how_to_process",
      );
      expect(classifyServiceQueryMode("Mera LL photo change karne ka process start karo")).toBe(
        "start_process",
      );
      expect(classifyServiceQueryMode("Sarathi portal kholo")).toBe("open_portal");
      expect(classifyServiceQueryMode("Google kholo, ek topic research karo aur summary do")).toBe(
        "research_workflow",
      );
      expect(classifyServiceQueryMode("Is page ko read karo aur important details batao")).toBe(
        "read_page_summary",
      );
    });
  });

  describe("Sidepanel Unified NL Intent Parser & Workflows", () => {
    it("handles YouTube launch -> music prompt -> search -> Ab play karo continuity", () => {
      const { parseActionIntent, resolveWebsiteDestination } = loadSidepanelParser();

      const ytOpen = parseActionIntent("YouTube kholo.");
      expect(ytOpen).toMatchObject({ type: "OPEN_WEBSITE" });
      expect(resolveWebsiteDestination(String(ytOpen.query))).toMatchObject({
        url: "https://www.youtube.com",
        isSearch: false,
      });

      expect(parseActionIntent("Koi achha song chalao")).toMatchObject({
        type: "MUSIC_NEED_PREFERENCE",
      });

      expect(parseActionIntent("Ab Bom Diggy Diggy search karo")).toMatchObject({
        type: "SEARCH_SUBMIT",
        target: "search",
        query: "Bom Diggy Diggy",
      });
    });

    it("handles government/official process, start workflow, and how-to prompts properly", () => {
      const { parseActionIntent, resolveWebsiteDestination } = loadSidepanelParser();

      // How-to question routes to ASK without getting stolen by FIND trailing `batao`
      expect(parseActionIntent("Delhi mein LL ki photo change kaise hogi?")).toMatchObject({
        type: "ASK",
      });
      expect(parseActionIntent("Delhi mein LL ki photo change kaise hogi batao")).toMatchObject({
        type: "ASK",
      });

      // Open Sarathi portal directly
      const sarathiOpen = parseActionIntent("Sarathi portal kholo");
      expect(sarathiOpen).toMatchObject({ type: "OPEN_WEBSITE" });
      expect(resolveWebsiteDestination(String(sarathiOpen.query))).toMatchObject({
        url: "https://sarathi.parivahan.gov.in",
        isSearch: false,
      });

      // Start LL photo change process
      expect(parseActionIntent("Mera LL photo change karne ka process start karo")).toMatchObject({
        type: "START_WORKFLOW",
        subtype: "process",
      });

      // Account creation & login onboarding
      expect(parseActionIntent("Mera naya account bana do")).toMatchObject({
        type: "START_WORKFLOW",
        subtype: "account",
      });
      expect(parseActionIntent("Is website par login karwa do")).toMatchObject({
        type: "START_WORKFLOW",
        subtype: "login",
      });
    });

    it("handles Google research summary workflows and page reading without misrouting", () => {
      const { parseActionIntent } = loadSidepanelParser();

      const needTopic = parseActionIntent("Google kholo, ek topic research karo aur summary do");
      expect(needTopic).toMatchObject({
        type: "RESEARCH_WORKFLOW",
        engine: "google",
        needsTopic: true,
      });

      const followTopic = parseActionIntent("GST registration rules", {
        pendingSlot: { type: "research_topic", engine: "google" },
      });
      expect(followTopic).toMatchObject({
        type: "RESEARCH_WORKFLOW",
        topic: "GST registration rules",
      });

      const directResearch = parseActionIntent("Google par GST cancellation research karo");
      expect(directResearch).toMatchObject({
        type: "RESEARCH_WORKFLOW",
        topic: "GST cancellation",
        needsTopic: false,
      });

      expect(parseActionIntent("Is page ko read karo aur important details batao")).toMatchObject({
        type: "EXPLAIN",
        summarizeImportant: true,
      });
      expect(parseActionIntent("Is page ko open karke important information batao")).toMatchObject({
        type: "EXPLAIN",
        summarizeImportant: true,
      });
    });

    it("routes 'Ab next step karo' to RESUME_PLAN, NEXT_FORM_FIELD, or NEXT_STEP_GUIDE by state", () => {
      const { parseActionIntent } = loadSidepanelParser();

      expect(parseActionIntent("Ab next step karo", { hasActivePlan: true })).toMatchObject({
        type: "RESUME_PLAN",
      });
      expect(
        parseActionIntent("Ab next step karo", {
          hasActivePlan: false,
          activeFormSession: { active: true },
        }),
      ).toMatchObject({ type: "NEXT_FORM_FIELD" });
      expect(parseActionIntent("Ab next step karo", { hasActivePlan: false })).toMatchObject({
        type: "NEXT_STEP_GUIDE",
      });
    });

    it("builds multi-action plans using navigate for portals like Google instead of invalid click", () => {
      const buildMultiActionPlan = loadMultiActionBuilder();
      const plan = buildMultiActionPlan("Google kholo, phir GST cancellation search karo");
      expect(plan.steps[0]).toMatchObject({
        action: "navigate",
        value: "https://www.google.com",
      });
      expect(plan.steps[1]).toMatchObject({
        action: "search_submit",
      });

      const histPlan = buildMultiActionPlan("Back jaao, phir forward aao");
      expect(histPlan.steps[0]).toMatchObject({ action: "history", value: "back" });
      expect(histPlan.steps[1]).toMatchObject({ action: "history", value: "forward" });
    });

    it("handles polite Hinglish prefixes, yt alias, and le chalo / pe jao portal phrasings", () => {
      const { parseActionIntent, resolveWebsiteDestination } = loadSidepanelParser();

      expect(resolveOfficialService("yt")).toMatchObject({
        url: "https://www.youtube.com",
        isSearch: false,
      });
      expect(resolveOfficialService("gst wali official site")).toMatchObject({
        url: "https://www.gst.gov.in",
        isSearch: false,
      });

      expect(parseActionIntent("Zara back jao")).toMatchObject({
        type: "HISTORY_NAV",
        direction: "back",
      });

      const sarathiLeJao = parseActionIntent("Ek kaam karo Sarathi par le jao");
      expect(sarathiLeJao).toMatchObject({ type: "OPEN_WEBSITE" });
      expect(resolveWebsiteDestination(String(sarathiLeJao.query))).toMatchObject({
        url: "https://sarathi.parivahan.gov.in",
        isSearch: false,
      });

      const gstLeChalo = parseActionIntent("GST wali official site par le chalo");
      expect(gstLeChalo).toMatchObject({ type: "OPEN_WEBSITE" });
      expect(resolveWebsiteDestination(String(gstLeChalo.query))).toMatchObject({
        url: "https://www.gst.gov.in",
        isSearch: false,
      });

      const ytOpen = parseActionIntent("YT kholo");
      expect(ytOpen).toMatchObject({ type: "OPEN_WEBSITE" });
      expect(resolveWebsiteDestination(String(ytOpen.query))).toMatchObject({
        url: "https://www.youtube.com",
        isSearch: false,
      });
    });
  });

  describe("Request Classifier, Prompts & MV3 Reliability Invariants", () => {
    it("classifies page reading as explain and includes official URL rules in prompts", () => {
      const readRes = classifyUserRequest("Is page ko read karo aur important details batao", {
        snapshot: { url: "https://www.gst.gov.in", title: "GST Portal" },
      });
      expect(readRes.intentCategory).toBe("explain");
      expect(readRes.includePageContext).toBe(true);

      const sysPromptGeneral = buildSystemPrompt({
        persona: samplePersona,
        permission: "assist",
        memories: [],
        privacyMode: false,
        chatMode: "general",
      });
      expect(sysPromptGeneral).toContain("NEVER invent or guess unverified URLs/domains");
      expect(sysPromptGeneral).toContain("Ye field aap khud page par bharo.");

      const sysPromptPage = buildSystemPrompt({
        persona: samplePersona,
        permission: "assist",
        memories: [],
        privacyMode: false,
        chatMode: "page",
      });
      expect(sysPromptPage).toContain("one step or one missing non-sensitive field at a time");
    });

    it("verifies zero Explain/Observe lockouts and MV3 keepalive/timeout protections", () => {
      const sidepanelJs = fs.readFileSync(sidepanelJsPath, "utf-8");
      const backgroundJs = fs.readFileSync(backgroundJsPath, "utf-8");
      const buddyServerTs = fs.readFileSync(buddyServicePath, "utf-8");

      // Legacy observe/explain normalized to assist on server & client
      expect(buddyServerTs).toContain(
        'rawLevel === "observe" || rawLevel === "explain" ? "assist" : rawLevel',
      );
      expect(sidepanelJs).toContain(
        '!permissionLevel || permissionLevel === "observe" || permissionLevel === "explain"',
      );
      expect(sidepanelJs).not.toContain("readOnlyMode");
      expect(sidepanelJs).not.toContain("Explain Only mode active");

      // MV3 worker PING + sidepanel keepalive & 45s/60s timeouts
      expect(backgroundJs).toContain('msg.type === "PING"');
      expect(sidepanelJs).toContain("isLongTask ? 60000 : isInteractiveTask ? 45000 : 25000");
      expect(sidepanelJs).toContain('{ type: "PING" }');

      // SPA YouTube search selectors & settle wait
      expect(backgroundJs).toContain("yt-searchbox input");
      expect(backgroundJs).toContain("1800");

      // Media continuity for Hinglish "Ab play karo"
      expect(sidepanelJs).toContain("lastYtItems.length > 0");
    });

    it("detects site_app_builder cleanly and handles Ready to Ship click, Order IDs extract, and RESUME_PLAN recovery", () => {
      const { parseActionIntent } = loadSidepanelParser();
      const sidepanelJs = fs.readFileSync(sidepanelJsPath, "utf-8");
      const backgroundJs = fs.readFileSync(backgroundJsPath, "utf-8");

      expect(parseActionIntent("Order IDs extract karo")).toMatchObject({
        type: "EXTRACT",
        target: "Order IDs",
      });
      expect(parseActionIntent("Order IDs extract kr do")).toMatchObject({
        type: "EXTRACT",
        target: "Order IDs",
      });
      expect(parseActionIntent("Ek kaam karo Ready to Ship dabao")).toMatchObject({
        type: "CLICK",
        target: "ready to ship",
      });
      expect(parseActionIntent("Continue from where you stopped")).toMatchObject({
        type: "RESUME_PLAN",
      });

      const builderCtx = classifyPageContext({
        url: "http://127.0.0.1:4123/fixtures/ai-builder.html",
        title: "WebCraft AI Website & App Builder",
        headings: [{ name: "AI Website Builder Studio" }],
        forms: [
          {
            tag: "textarea",
            name: "prompt",
            placeholder: "Ask anything to build your website or app...",
          },
        ],
        controls: [{ tag: "button", name: "Build / Send" }],
        text: "Preview Workspace Live Preview Generate App Publish",
      });
      expect(builderCtx.effectiveType).toBe("site_app_builder");

      // Direct terms must strictly outrank synonym expansion, and auto-mic denies cleanly without burying prompt
      expect(backgroundJs).toContain("directTerms");
      expect(backgroundJs).toContain("synonymTerms");
      expect(sidepanelJs).toContain("lastVoiceStartWasAuto");

      // Double Click Me postfix, missing-value phone slot, and AI prompt drafting should parse accurately
      expect(parseActionIntent("Double Click Me par double click karo")).toMatchObject({
        type: "DOUBLE_CLICK",
        target: "double click me",
      });
      expect(parseActionIntent("Mobile Number mein daal do")).toMatchObject({
        type: "FILL_NEED_VALUE",
        targetField: "mobile number",
      });
      expect(parseActionIntent("Bakery ki website banwani hai, iska prompt banao")).toMatchObject({
        type: "ASK",
      });
      expect(parseActionIntent("Thoda neeche le chalo")).toMatchObject({
        type: "SCROLL",
        direction: "down",
      });
      const unboundEmail = parseActionIntent("sahid@example.com fill karo");
      expect(unboundEmail).toMatchObject({
        type: "FORM_FILL",
      });
      expect(unboundEmail.explicitPairs?.[0]?.targetUnbound).toBe(true);
      expect(parseActionIntent('Billing Email mein "ops@shop.in" लिखो')).toMatchObject({
        type: "FORM_FILL",
        explicitPairs: [{ target: "billing email", value: "ops@shop.in" }],
      });
    });
  });
});

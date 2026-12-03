import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";
import {
  evaluateTargetSafetyGate,
  isConsequentialActionOrTarget,
} from "../src/shared/universal-approval";
import { mapFriendlyError, runWithTransientRetry } from "../src/shared/friendly-errors";
import { executeAgentDag, executeTaskDag } from "../src/lib/agents/dag-executor";
import { createTaskSessionContext } from "../src/shared/task-context";
import type { TaskNode, Subtask } from "../src/shared/task-context";
import type { AgentRuntimeEnv, AgentSubtaskSpec } from "../src/lib/agents/types";
import { resolveReplyTargetAndDisambiguation } from "../src/lib/buddy-service.server";
import type { PageSnapshot } from "../src/shared/page-snapshot";
import {
  HSN_GST_DISCLAIMER,
  classifyListingOrFormReview,
  enforceHsnGstUncertaintyAndDisclaimer,
  formatStructuredListingReview,
  isListingOrFormReviewRequest,
  parseReviewGroupsFromMarkdown,
} from "../src/shared/listing-review";
import {
  ASK_RATE_LIMIT_RPM,
  RateLimitPacer,
  runBulkPaginatedBatches,
} from "../src/shared/bulk-batch-runner";

const root = path.resolve(__dirname, "..");

function makeSubtask(overrides: Partial<Subtask> = {}): Subtask {
  return {
    taskId: overrides.taskId ?? `st_${Math.random().toString(36).slice(2, 7)}`,
    parentTaskId: overrides.parentTaskId ?? "t_parent",
    title: overrides.title ?? "Test Subtask",
    agentId: overrides.agentId ?? "browser",
    capabilityId: overrides.capabilityId ?? "click_element",
    status: overrides.status ?? "pending",
    priority: overrides.priority ?? 5,
    dependencies: overrides.dependencies ?? [],
    retryCount: overrides.retryCount ?? 0,
    retryLimit: overrides.retryLimit ?? 2,
    permissions: overrides.permissions ?? {
      requiredLevel: "act",
      isConsequential: false,
      approved: true,
    },
    ...overrides,
  };
}

describe("Launch Readiness Verification (Items 1-8)", () => {
  describe("1(a) Low-confidence or ambiguous targets NEVER auto-trigger consequential actions", () => {
    it("blocks low-confidence or ambiguous targets for send/submit/publish/pay/delete in evaluateTargetSafetyGate", () => {
      for (const act of ["send", "submit", "publish", "pay", "delete"]) {
        const lowConf = evaluateTargetSafetyGate({
          actionType: act,
          targetText: `${act} now`,
          confidence: "low",
          candidateCount: 1,
        });
        expect(lowConf.allowed).toBe(false);
        expect(lowConf.mustAsk).toBe(true);
        expect(lowConf.isConsequential).toBe(true);

        const ambiguous = evaluateTargetSafetyGate({
          actionType: act,
          targetText: `${act} now`,
          confidence: "high",
          ambiguous: true,
          candidateCount: 2,
        });
        expect(ambiguous.allowed).toBe(false);
        expect(ambiguous.mustAsk).toBe(true);
      }

      expect(
        isConsequentialActionOrTarget({
          actionType: "click",
          targetText: "Publish Listing",
        }),
      ).toBe(true);

      const safeHighConf = evaluateTargetSafetyGate({
        actionType: "submit",
        targetText: "Submit Form",
        confidence: "high",
        ambiguous: false,
        candidateCount: 1,
        topScore: 92,
        secondScore: 40,
      });
      expect(safeHighConf.allowed).toBe(true);
      expect(safeHighConf.mustAsk).toBe(false);
    });

    it("forces ask_clarification in resolveReplyTargetAndDisambiguation when multiple Submit/Delete buttons exist or confidence is low", () => {
      const snapshot: PageSnapshot = {
        url: "https://seller.example.com/catalog/edit",
        origin: "https://seller.example.com",
        title: "Catalog Editor",
        capturedAt: new Date().toISOString(),
        text: "Edit listing and submit",
        truncated: false,
        headings: [],
        forms: [],
        controls: [
          {
            ref: "btn_1",
            role: "button",
            tag: "button",
            name: "Submit Listing",
            selector: "button.submit-primary",
            rect: { x: 10, y: 10, top: 10, left: 10, width: 100, height: 32 },
          },
          {
            ref: "btn_2",
            role: "button",
            tag: "button",
            name: "Submit Draft",
            selector: "button.submit-draft",
            rect: { x: 10, y: 60, top: 60, left: 10, width: 100, height: 32 },
          },
        ],
        alerts: [],
      };

      const res = resolveReplyTargetAndDisambiguation({
        reply: {
          answer: "Submitting listing now.",
          actionType: "click",
          highlight: null,
          targetText: "Submit",
          confidence: "medium",
          steps: null,
          draftContent: null,
        } as unknown as Parameters<typeof resolveReplyTargetAndDisambiguation>[0]["reply"],
        snapshot,
        question: "Submit kar do",
        intent: "click",
        isGeneralChat: false,
        language: "hinglish",
      });

      expect(res.lowConfidenceTarget).toBe(true);
      expect(res.actionType).toBe("ask_clarification");
      expect(res.highlightSelector).toBeNull();
      expect(res.disambiguationCandidates?.length).toBeGreaterThanOrEqual(2);
    });

    it("enforces click confidence and consequential guards in extension background.js and sidepanel.js", () => {
      const bg = fs.readFileSync(path.join(root, "extension/background.js"), "utf-8");
      const sp = fs.readFileSync(path.join(root, "extension/sidepanel.js"), "utf-8");

      expect(bg).toContain("CONSEQUENTIAL_CLICK_RE");
      expect(bg).toContain("topScore < 65");
      expect(bg).toContain("topScore - secondScore < 15");
      expect(bg).toContain("requiresConfirmation: true");
      expect(sp).toContain("CONSEQUENTIAL_RE");
      expect(sp).toMatch(/\bpublish\|pay\b/);
    });
  });

  describe("1(b) Transient-error auto-retry applies ONLY to backend API calls, never browser click/fill/send", () => {
    it("retries backend_api calls on transient 503/429 but executes browser_action strictly once", async () => {
      let apiCalls = 0;
      const apiRes = await runWithTransientRetry(
        async () => {
          apiCalls += 1;
          if (apiCalls < 2) {
            const err = new Error("Service unavailable") as Error & { status?: number };
            err.status = 503;
            throw err;
          }
          return "ok";
        },
        { actionKind: "backend_api", baseDelayMs: 10, sleepFn: async () => {} },
      );
      expect(apiRes.result).toBe("ok");
      expect(apiRes.attempts).toBe(2);

      let browserCalls = 0;
      await expect(
        runWithTransientRetry(
          async () => {
            browserCalls += 1;
            const err = new Error("503 temporary glitch") as Error & { status?: number };
            err.status = 503;
            throw err;
          },
          {
            actionKind: "browser_action",
            maxRetries: 2,
            baseDelayMs: 10,
            sleepFn: async () => {},
          },
        ),
      ).rejects.toThrow("503 temporary glitch");
      expect(browserCalls).toBe(1);
    });

    it("never auto-retries click/fill/send/submit capabilities in executeTaskDag or executeAgentDag", async () => {
      let clickAttempts = 0;
      let researchAttempts = 0;
      const ctx = createTaskSessionContext();
      const env: AgentRuntimeEnv = {
        instruction: "Click submit and research",
        sessionContext: ctx,
        permissionLevel: "act",
        consentGranted: true,
      };
      const taskNode: TaskNode = {
        taskId: "t_no_retry_browser",
        goal: "Test safety retry rule",
        executionPath: "multi_agent_path",
        status: "executing",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        subtasks: [
          makeSubtask({
            taskId: "browser_click",
            agentId: "browser",
            capabilityId: "click_element",
            retryLimit: 2,
            dependencies: [],
          }),
          makeSubtask({
            taskId: "api_research",
            agentId: "research",
            capabilityId: "web_research",
            retryLimit: 2,
            dependencies: [],
          }),
        ],
      };

      await executeTaskDag(ctx, taskNode, env, {
        customExecutor: async (st) => {
          if (st.taskId === "browser_click") {
            clickAttempts += 1;
            return {
              ok: false,
              agentId: "browser",
              summary: "Timed out waiting for response",
              provenance: "unknown",
              verified: false,
              verificationDetail: "timeout",
              recoverable: true,
              error: "timeout",
            };
          }
          researchAttempts += 1;
          if (researchAttempts === 1) {
            return {
              ok: false,
              agentId: "research",
              summary: "503 backend glitch",
              provenance: "unknown",
              verified: false,
              verificationDetail: "503",
              recoverable: true,
              error: "503",
            };
          }
          return {
            ok: true,
            agentId: "research",
            summary: "Research succeeded",
            provenance: "extracted",
            verified: true,
            verificationDetail: "ok",
          };
        },
      });

      expect(clickAttempts).toBe(1);
      expect(researchAttempts).toBe(2);

      let agentBrowserAttempts = 0;
      const agentSubtask: AgentSubtaskSpec = {
        id: "ag_send_btn",
        title: "Click Send button",
        agentId: "browser",
        dependencies: [],
        priority: 5,
        requiresApproval: true,
        approved: true,
        retryLimit: 2,
        status: "pending",
        retryCount: 0,
      };
      const agentState = await executeAgentDag({
        runId: "run_no_browser_retry",
        goal: "Click Send",
        subtasks: [agentSubtask],
        retryDelayMs: 5,
        runner: async () => {
          agentBrowserAttempts += 1;
          throw new Error("503 temporary backend error");
        },
      });
      expect(agentBrowserAttempts).toBe(1);
      expect(agentState.subtasks[0]?.status).toBe("failed");
    });

    it("never auto-retries transient/fill/send errors in sidepanel.js runPlanLoop", async () => {
      const js = fs.readFileSync(path.join(root, "extension/sidepanel.js"), "utf-8");
      const helperStart = js.indexOf("function extractRequestedDocFieldKeys(");
      const helperEnd = js.indexOf("async function executeNaturalBrowserAction(");
      const planStart = js.indexOf("// --- MULTI-ACTION TASK OPERATOR ENGINE ---");
      const planEnd = js.indexOf("// Smart Mode & Placeholders Registry");

      let stepExecCount = 0;
      const elements = new Map<string, Record<string, unknown>>();
      const $: (id: string) => Record<string, unknown> = (id) => {
        if (!elements.has(id)) {
          elements.set(id, {
            id,
            hidden: false,
            textContent: "",
            innerHTML: "",
            style: {},
            className: "",
            onclick: null,
            appendChild: () => {},
          });
        }
        return elements.get(id)!;
      };

      const sandbox: Record<string, unknown> = {
        $,
        document: {
          createElement: () => ({
            className: "",
            innerHTML: "",
            style: {},
            textContent: "",
            appendChild: () => {},
          }),
        },
        chrome: {
          storage: {
            local: {
              get: async () => ({}),
              set: async () => {},
              remove: async () => {},
            },
          },
        },
        activeUploadedDocument: null,
        appendHistory: () => {},
        setRigEmotion: () => {},
        switchTab: () => {},
        recordTaskExecution: async () => {},
        sendRuntimeMessage: async (msg: { type: string }) => {
          if (msg.type === "GET_PAGE_SNAPSHOT") {
            return {
              ok: true,
              snapshot: {
                url: "https://example.com",
                controls: [],
                forms: [],
                headings: [],
                alerts: [],
              },
            };
          }
          if (msg.type === "EXECUTE_STEP") {
            stepExecCount += 1;
            return { ok: false, error: "Request timed out (503 Service Unavailable)" };
          }
          return { ok: true };
        },
        setTimeout,
        clearTimeout,
        Date,
        RegExp,
        Array,
        Object,
        JSON,
        Math,
        Promise,
      };

      vm.runInNewContext(
        [
          js.slice(helperStart, helperEnd),
          js.slice(planStart, planEnd),
          "this.__setActivePlan = (p) => { activePlan = p; };",
          "this.__runPlanLoop = runPlanLoop;",
        ].join("\n"),
        sandbox,
      );

      (sandbox.__setActivePlan as (p: unknown) => void)({
        id: "plan_transient",
        title: "Fill Name",
        status: "running",
        currentStepIndex: 0,
        steps: [
          {
            id: "s1",
            stepNumber: 1,
            title: "Fill Name",
            action: "fill",
            selector: "input[name='name']",
            textTarget: "Name",
            value: "Asha",
            status: "pending",
          },
        ],
      });

      await (sandbox.__runPlanLoop as () => Promise<void>)();
      expect(stepExecCount).toBe(1);
    });
  });

  describe("2. Unified production DEFAULT_BASE URL with Settings overrides preserved", () => {
    const PROD_URL = "https://ais-pre-eeu52wqogcw5tcptsmhvmw-968370072222.asia-southeast1.run.app";

    it("replaces ais-dev-... URLs with one DEFAULT_BASE constant in popup.js, sidepanel.js, background.js, and download.tsx", () => {
      for (const rel of [
        "extension/popup.js",
        "extension/sidepanel.js",
        "extension/background.js",
      ]) {
        const content = fs.readFileSync(path.join(root, rel), "utf-8");
        expect(content).toContain(`const DEFAULT_BASE = "${PROD_URL}";`);
        expect(content).not.toContain("ais-dev-");
        expect(content).not.toContain("FALLBACK_PRE_HOST");
      }
      const downloadSrc = fs.readFileSync(path.join(root, "src/routes/download.tsx"), "utf-8");
      expect(downloadSrc).toContain(PROD_URL);
      expect(downloadSrc).not.toContain("ais-dev-");
    });

    it("falls back to DEFAULT_BASE by default while preserving Settings custom URL overrides", async () => {
      const spJs = fs.readFileSync(path.join(root, "extension/sidepanel.js"), "utf-8");
      const start = spJs.indexOf('const DEFAULT_BASE = "https://');
      const end = spJs.indexOf("async function fetchWithTimeout");
      expect(start).toBeGreaterThanOrEqual(0);
      expect(end).toBeGreaterThan(start);

      const store: Record<string, unknown> = {};
      const sandbox: Record<string, unknown> = {
        URL,
        Set,
        AbortController,
        setTimeout,
        clearTimeout,
        document: { getElementById: () => null },
        fetchWithTimeout: async (url: string) => ({
          ok: true,
          json: async () => ({ ok: true, checks: { backend: true }, url }),
        }),
        chrome: {
          tabs: { query: async () => [] },
          storage: {
            local: {
              get: async (keys: string[]) => {
                const res: Record<string, unknown> = {};
                for (const k of keys) res[k] = store[k];
                return res;
              },
              set: async (obj: Record<string, unknown>) => {
                Object.assign(store, obj);
              },
            },
          },
        },
      };
      vm.runInNewContext(spJs.slice(start, end), sandbox);

      const getBase = sandbox.getResolvedBackendBase as () => Promise<string>;
      expect(await getBase()).toBe(PROD_URL);

      store.lastBase = "https://custom-buddy.example.com/api";
      expect(await getBase()).toBe("https://custom-buddy.example.com");

      store.session = { apiBase: "http://localhost:3000" };
      expect(await getBase()).toBe("http://localhost:3000");
    });
  });

  describe("3. Manifest V3 hygiene, LAUNCH_CHECKLIST.md, no remote code or eval", () => {
    it("documents every manifest.json permission & host_permission in LAUNCH_CHECKLIST.md and removes unused manifest fields", () => {
      const manifest = JSON.parse(
        fs.readFileSync(path.join(root, "extension/manifest.json"), "utf-8"),
      ) as {
        manifest_version: number;
        permissions: string[];
        host_permissions: string[];
        web_accessible_resources?: unknown;
      };
      const checklist = fs.readFileSync(path.join(root, "LAUNCH_CHECKLIST.md"), "utf-8");

      expect(manifest.manifest_version).toBe(3);
      expect(manifest.web_accessible_resources).toBeUndefined();

      for (const perm of manifest.permissions) {
        expect(checklist).toContain(`\`${perm}\``);
      }
      for (const host of manifest.host_permissions) {
        expect(checklist).toContain(`\`${host}\``);
      }
    });

    it("contains zero remote JS references and zero eval/new Function in extension/", () => {
      const extDir = path.join(root, "extension");
      const walk = (dir: string): string[] => {
        const out: string[] = [];
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) out.push(...walk(full));
          else if (/\.(js|html)$/i.test(entry.name)) out.push(full);
        }
        return out;
      };

      for (const file of walk(extDir)) {
        const text = fs.readFileSync(file, "utf-8");
        expect(text, `eval() found in ${file}`).not.toMatch(/\beval\s*\(/);
        expect(text, `new Function() found in ${file}`).not.toMatch(/\bnew\s+Function\s*\(/);
        if (file.endsWith(".html")) {
          expect(text, `remote script tag in ${file}`).not.toMatch(
            /<script[^>]+src=["']https?:\/\//i,
          );
        }
      }
    });
  });

  describe("4. No debug/test UI or console logging of page content, keys, or tokens", () => {
    it("removes all debug/test UI IDs and window.__aiBuddyGetCommLogs", () => {
      const html = fs.readFileSync(path.join(root, "extension/sidepanel.html"), "utf-8");
      const spJs = fs.readFileSync(path.join(root, "extension/sidepanel.js"), "utf-8");

      for (const removed of [
        "settingsSelfHealStatusBtn",
        "settingsSelfHealFeedback",
        "planInspectLogsBtn",
        "planLogsBox",
        "selfHealCard",
        "__aiBuddyGetCommLogs",
        "refreshPlanLogsBoxContent",
      ]) {
        expect(html).not.toContain(removed);
        expect(spJs).not.toContain(removed);
      }
    });

    it("removes console.log and console.debug calls across extension runtime scripts and use-buddy-health", () => {
      for (const rel of [
        "extension/popup.js",
        "extension/bridge.js",
        "extension/background.js",
        "extension/sidepanel.js",
        "src/hooks/use-buddy-health.ts",
      ]) {
        const content = fs.readFileSync(path.join(root, rel), "utf-8");
        expect(content, `Unexpected console.log/debug in ${rel}`).not.toMatch(
          /\bconsole\.(log|debug)\s*\(/,
        );
      }
    });
  });

  describe("5. Listing/Form Review Output in 3 strict groups", () => {
    it("separates VERIFIED ERRORS (DOM-observed only), PROBABLE RISKS (inference), and OPTIONAL IMPROVEMENTS", () => {
      expect(isListingOrFormReviewRequest("Is product listing ko review aur check karo")).toBe(
        true,
      );
      expect(isListingOrFormReviewRequest("Aaj ka weather kaisa hai")).toBe(false);

      const snapshot: PageSnapshot = {
        url: "https://seller.example.com/listing/new",
        origin: "https://seller.example.com",
        title: "Add Product Listing",
        capturedAt: new Date().toISOString(),
        text: "Add Product SKU Title Price Description",
        truncated: false,
        headings: [],
        alerts: [
          {
            ref: "alt_1",
            role: "alert",
            tag: "div",
            name: "Please enter a valid 10-digit SKU.",
            selector: ".error-banner",
          },
        ],
        forms: [
          {
            ref: "f_title",
            role: "textbox",
            tag: "input",
            name: "Product Title",
            required: true,
            value: "",
            invalid: true,
            errorMessage: "Title is required",
            selector: "input[name='title']",
          },
          {
            ref: "f_price",
            role: "textbox",
            tag: "input",
            name: "Selling Price",
            required: false,
            value: "",
            selector: "input[name='price']",
          },
          {
            ref: "f_desc",
            role: "textarea",
            tag: "textarea",
            name: "Product Description",
            required: false,
            value: "Short product text",
            selector: "textarea[name='description']",
          },
        ],
        controls: [],
      };

      const review = classifyListingOrFormReview(snapshot);
      expect(review.verifiedErrors.length).toBe(2);
      expect(review.verifiedErrors.every((item) => item.source === "dom")).toBe(true);
      expect(review.probableRisks.length).toBeGreaterThanOrEqual(1);
      expect(review.probableRisks.every((item) => item.source === "inference")).toBe(true);
      expect(review.optionalImprovements.length).toBeGreaterThanOrEqual(1);

      const formatted = formatStructuredListingReview(review);
      expect(formatted).toContain("VERIFIED ERRORS");
      expect(formatted).toContain("PROBABLE RISKS (Inference)");
      expect(formatted).toContain("OPTIONAL IMPROVEMENTS");

      const parsed = parseReviewGroupsFromMarkdown(formatted);
      expect(parsed.hasStructuredGroups).toBe(true);
      expect(parsed.verifiedErrors.length).toBe(2);
      expect(parsed.probableRisks.some((r) => /Inference/i.test(r))).toBe(true);
      expect(parsed.optionalImprovements.length).toBeGreaterThanOrEqual(1);
    });

    it("never fabricates DOM errors when no invalid/empty required controls or alerts exist", () => {
      const cleanSnap: PageSnapshot = {
        url: "https://example.com/form",
        origin: "https://example.com",
        title: "Clean Form",
        capturedAt: new Date().toISOString(),
        text: "All filled",
        truncated: false,
        headings: [],
        alerts: [],
        forms: [
          {
            ref: "f1",
            role: "textbox",
            tag: "input",
            name: "Product Title",
            required: true,
            value: "Premium Cotton T-Shirt for Daily Casual Wear",
            selector: "#title",
          },
        ],
        controls: [],
      };
      const review = classifyListingOrFormReview(cleanSnap);
      expect(review.verifiedErrors).toHaveLength(0);
    });
  });

  describe("6. HSN/GST never stated as certain and always appends verification disclaimer", () => {
    it("rewrites overclaimed certainty and guarantees the exact CA/GST portal disclaimer", () => {
      const input = "The HSN code is 6109 and the official GST rate is 5%. It is 100% certain.";
      const sanitized = enforceHsnGstUncertaintyAndDisclaimer(
        input,
        "Suggest HSN code for T-shirt",
      );

      expect(sanitized).not.toMatch(/\b100%\s*certain\b/i);
      expect(sanitized).not.toMatch(/\bofficial\s+GST\s+rate\s+is\b/i);
      expect(sanitized).toContain(HSN_GST_DISCLAIMER);
      expect(sanitized).toContain("suggestion - verify on the official GST portal or with your CA");

      const unrelated = enforceHsnGstUncertaintyAndDisclaimer("Your order count today is 12.");
      expect(unrelated).toBe("Your order count today is 12.");
    });

    it("wires the HSN/GST disclaimer across prompt.ts, buddy-service.server.ts, and sidepanel.js", () => {
      const promptSrc = fs.readFileSync(path.join(root, "src/lib/ai/prompt.ts"), "utf-8");
      const serviceSrc = fs.readFileSync(
        path.join(root, "src/lib/buddy-service.server.ts"),
        "utf-8",
      );
      const spSrc = fs.readFileSync(path.join(root, "extension/sidepanel.js"), "utf-8");

      expect(promptSrc).toContain(HSN_GST_DISCLAIMER);
      expect(serviceSrc).toContain("enforceHsnGstUncertaintyAndDisclaimer");
      expect(spSrc).toContain(HSN_GST_DISCLAIMER);
    });
  });

  describe("7. Bulk pages (e.g. 50 listings) paginate/batch with visible progress and clear early stops", () => {
    it("processes 50 items across 5 pages in batches of 10 with visible progress callbacks", async () => {
      const progressEvents: Array<{ percent: number; totalProcessed: number; phase: string }> = [];
      const pages = Array.from({ length: 5 }, (_, pIdx) =>
        Array.from({ length: 10 }, (__, iIdx) => ({
          id: `item_${pIdx * 10 + iIdx + 1}`,
          title: `Listing #${pIdx * 10 + iIdx + 1}`,
        })),
      );

      let now = 1_000_000;
      const result = await runBulkPaginatedBatches({
        batchSize: 10,
        fetchPage: async (pageNumber) => ({
          items: pages[pageNumber - 1] ?? [],
          hasNextPage: pageNumber < 5,
          pageFingerprint: `page-${pageNumber}`,
        }),
        advancePage: async () => ({ ok: true }),
        processBatch: async (items) => ({
          results: items.map((it) => ({ id: it.id, ok: true })),
        }),
        getItemKey: (it) => it.id,
        nowFn: () => {
          now += 50;
          return now;
        },
        onProgress: (p) => progressEvents.push(p),
      });

      expect(result.completedAll).toBe(true);
      expect(result.stopReason).toBe("completed_all");
      expect(result.pagesVisited).toBe(5);
      expect(result.batchesCompleted).toBe(5);
      expect(result.totalDiscovered).toBe(50);
      expect(result.totalProcessed).toBe(50);
      expect(progressEvents.length).toBeGreaterThan(5);
      expect(progressEvents[progressEvents.length - 1]?.percent).toBe(100);
    });

    it("stops early and reports honest reason on user stop, 429 rate limit, and unchanged page", async () => {
      // User Stop
      let batchesRun = 0;
      const userStopRes = await runBulkPaginatedBatches({
        batchSize: 10,
        fetchPage: async () => ({
          items: Array.from({ length: 30 }, (_, i) => ({ id: `i_${i}` })),
          hasNextPage: false,
        }),
        processBatch: async (items) => {
          batchesRun += 1;
          return { results: items };
        },
        isStopped: () => batchesRun >= 1,
      });
      expect(userStopRes.completedAll).toBe(false);
      expect(userStopRes.stopReason).toBe("stopped_by_user");
      expect(userStopRes.totalProcessed).toBe(10);

      // 429 Rate Limit
      const rateRes = await runBulkPaginatedBatches({
        batchSize: 10,
        fetchPage: async () => ({
          items: Array.from({ length: 20 }, (_, i) => ({ id: `r_${i}` })),
          hasNextPage: false,
        }),
        processBatch: async () => ({
          results: [],
          rateLimited: true,
          retryAfterSeconds: 20,
        }),
      });
      expect(rateRes.completedAll).toBe(false);
      expect(rateRes.stopReason).toBe("rate_limited");
      expect(rateRes.retryAfterSeconds).toBe(20);
      expect(rateRes.stopMessage).toContain("Retry after 20s");

      // Unchanged Page After Pagination
      const unchangedRes = await runBulkPaginatedBatches({
        batchSize: 10,
        fetchPage: async () => ({
          items: Array.from({ length: 10 }, (_, i) => ({ id: `same_${i}` })),
          hasNextPage: true,
          pageFingerprint: "identical-dom",
        }),
        advancePage: async () => ({ ok: true }),
        processBatch: async (items) => ({ results: items }),
        getItemKey: (it) => it.id,
      });
      expect(unchangedRes.completedAll).toBe(false);
      expect(unchangedRes.stopReason).toBe("page_unchanged");
    });

    it("enforces 60 req/min rolling pacing in RateLimitPacer", () => {
      let now = 500_000;
      const pacer = new RateLimitPacer(ASK_RATE_LIMIT_RPM, 60_000, () => now);
      for (let i = 0; i < ASK_RATE_LIMIT_RPM; i++) {
        expect(pacer.check().allowedNow).toBe(true);
        pacer.recordRequest();
        now += 100;
      }
      const blocked = pacer.check();
      expect(blocked.allowedNow).toBe(false);
      expect(blocked.usedInWindow).toBe(60);
      expect(blocked.waitMs).toBeGreaterThan(0);

      now += 65_000;
      expect(pacer.check().allowedNow).toBe(true);
    });
  });

  describe("8. First run with no provider configured guides user cleanly instead of static Connected", () => {
    it("renders initial Checking state (not Connected) and first-run banner in sidepanel.html", () => {
      const html = fs.readFileSync(path.join(root, "extension/sidepanel.html"), "utf-8");
      expect(html).toContain('id="firstRunProviderBanner"');
      expect(html).toContain("pehle Settings mein provider chuno");
      expect(html).toContain('id="firstRunOpenSettingsBtn"');
      expect(html).not.toMatch(/id="activeProviderStatusBadge"[^>]*>Connected</);
    });

    it("maps provider_not_configured to 'pehle Settings mein provider chuno' and checks provider availability", () => {
      const mapped = mapFriendlyError({
        code: "provider_not_configured",
        provider: "openai",
        message: "OpenAI API key missing",
      });
      expect(mapped.code).toBe("provider_not_configured");
      expect(mapped.userMessage).toContain("pehle Settings mein provider chuno");

      const spJs = fs.readFileSync(path.join(root, "extension/sidepanel.js"), "utf-8");
      const bgJs = fs.readFileSync(path.join(root, "extension/background.js"), "utf-8");
      expect(spJs).toContain("syncFirstRunProviderBanner");
      expect(spJs).toContain("hasAnyConfiguredProvider");
      expect(spJs).toContain("pehle Settings mein provider chuno");
      expect(bgJs).toContain("pehle Settings mein provider chuno");
    });
  });
});

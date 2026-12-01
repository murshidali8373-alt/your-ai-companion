import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  executeAgentDag as agentsExecuteAgentDag,
  executeTaskDag as agentsExecuteTaskDag,
  validateAgentDag as agentsValidateAgentDag,
  createDagController as agentsCreateDagController,
  getDagController as agentsGetDagController,
  isDagRunActive as agentsIsDagRunActive,
  skipDagSubtask as agentsSkipDagSubtask,
} from "../src/lib/agents/dag-executor";
import {
  executeAgentDag as enginesExecuteAgentDag,
  executeTaskDag as enginesExecuteTaskDag,
  validateAgentDag as enginesValidateAgentDag,
  createDagController as enginesCreateDagController,
  getDagController as enginesGetDagController,
  isDagRunActive as enginesIsDagRunActive,
  skipDagSubtask as enginesSkipDagSubtask,
} from "../src/lib/engines/dag-executor";
import {
  SPECIALIZED_AGENT_REGISTRY as canonicalRegistry,
  listSpecializedAgents as canonicalListAgents,
  selectAgentsForObjective as canonicalSelectAgents,
  buildObjectiveDagPlan as canonicalBuildPlan,
} from "../src/lib/agents/agents-registry";
import {
  SPECIALIZED_AGENT_REGISTRY as compatRegistry,
  listSpecializedAgents as compatListAgents,
  selectAgentsForObjective as compatSelectAgents,
  buildObjectiveDagPlan as compatBuildPlan,
} from "../src/lib/agents/agent-registry";
import * as orchestratorMod from "../src/lib/engines/unified-orchestrator";
import { createTaskSessionContext } from "../src/shared/task-context";
import {
  createMultiActionPlan,
  executeNextPlanStep,
  skipCurrentPlanStep,
} from "../src/shared/task-lifecycle";
import type { AutonomousStepState } from "../src/lib/engines/action-engine";
import { readScopedCollection, updateScopedCollection } from "../src/lib/persistence/store.server";
import type { AgentDagRunState } from "../src/lib/agents/types";

const root = path.resolve(__dirname, "..");
const backgroundJsPath = path.join(root, "extension", "background.js");
const sidepanelJsPath = path.join(root, "extension", "sidepanel.js");
const bridgeJsPath = path.join(root, "extension", "bridge.js");

let tmpDir = "";
const prevDataDir = process.env.AI_BUDDY_DATA_DIR;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aibuddy-p3-"));
  process.env.AI_BUDDY_DATA_DIR = tmpDir;
});

afterEach(() => {
  vi.restoreAllMocks();
  if (prevDataDir === undefined) delete process.env.AI_BUDDY_DATA_DIR;
  else process.env.AI_BUDDY_DATA_DIR = prevDataDir;
  if (tmpDir && fs.existsSync(tmpDir)) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

describe("Phase 3 Fixes Verification", () => {
  // ---------------------------------------------------------------------------
  // 1 & 3. agents.ts routes through Unified Orchestrator + persists/restores inputs
  // ---------------------------------------------------------------------------
  it("Item 1 & 3: /agents routes through Unified Orchestrator and persists/restores full run inputs across POST and PATCH (pause/resume, retry_failed, approve_step)", async () => {
    const agentsSrc = fs.readFileSync(
      path.join(root, "src", "routes", "api", "public", "extension", "agents.ts"),
      "utf-8",
    );
    expect(agentsSrc).toContain("orchestrateAgentDagRun");
    expect(agentsSrc).toContain("resumeOrchestratedAgentDagRun");
    expect(agentsSrc).not.toContain("executeAgentDag(");
    expect(agentsSrc).not.toContain("buildObjectiveDagPlan(");
    expect(agentsSrc).not.toContain("selectAgentsForObjective(");

    const orchSpy = vi.spyOn(orchestratorMod, "orchestrateAgentDagRun");
    const resumeSpy = vi.spyOn(orchestratorMod, "resumeOrchestratedAgentDagRun");

    const { Route: agentsRoute } = await import("../src/routes/api/public/extension/agents");
    const handlers = (
      agentsRoute.options.server as {
        handlers: {
          POST: (ctx: { request: Request }) => Promise<Response>;
          PATCH: (ctx: { request: Request }) => Promise<Response>;
        };
      }
    ).handlers;

    const rows = [
      { SKU: "SKU-10", Amount: 500 },
      { SKU: "SKU-20", Amount: 900 },
    ];
    const comparisonRows = [
      { SKU: "SKU-10", Amount: 500 },
      { SKU: "SKU-20", Amount: 1200 },
    ];
    const researchSources = [
      {
        id: "src_1",
        url: "https://cbic-gst.gov.in/rules",
        title: "CBIC GST Rules",
        domain: "cbic-gst.gov.in",
        snippets: ["Monthly TCS reconciliation applies to marketplace suppliers."],
      },
    ];
    const messages = [{ sender: "ops@supplier.in", text: "Please confirm reconciliation diff." }];
    const snapshot = {
      url: "https://supplier.meesho.com/orders",
      origin: "https://supplier.meesho.com",
      title: "Meesho Orders",
      forms: [],
      controls: [{ ref: "c1", selector: "#export", role: "button", name: "Export" }],
    };

    const postRes = await handlers.POST({
      request: new Request("http://localhost:3000/api/public/extension/agents", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          objective:
            "Compare supplier and accounting XLSX rows, verify GST rules, draft reply, and export CSV",
          fileName: "supplier.xlsx",
          comparisonFileName: "accounting.xlsx",
          keyField: "SKU",
          compareFields: ["Amount"],
          rows,
          comparisonRows,
          researchSources,
          messages,
          snapshot,
          outputFormats: ["csv"],
          requiresSendApproval: true,
          maxConcurrency: 3,
        }),
      }),
    });

    expect(postRes.status).toBe(200);
    expect(orchSpy).toHaveBeenCalledTimes(1);
    const postBody = (await postRes.json()) as {
      ok: boolean;
      guestSessionId?: string;
      run: AgentDagRunState;
    };
    expect(postBody.ok).toBe(true);
    const runId = postBody.run.runId;
    const guestSessionId =
      postRes.headers.get("x-guest-session-id") || postBody.guestSessionId || "";
    expect(guestSessionId).toMatch(/^guest_[a-f0-9]{32,64}$/);

    // Verify full inputs were persisted cleanly in dag_run_inputs
    const savedMap = await readScopedCollection<Record<string, Record<string, unknown>>>(
      guestSessionId,
      "dag_run_inputs",
      {},
    );
    expect(savedMap[runId]).toBeDefined();
    expect(savedMap[runId].rows).toEqual(rows);
    expect(savedMap[runId].comparisonRows).toEqual(comparisonRows);
    expect(savedMap[runId].researchSources).toEqual(researchSources);
    expect(savedMap[runId].messages).toEqual(messages);
    expect(savedMap[runId].outputFormats).toEqual(["csv"]);
    expect(savedMap[runId].snapshot).toMatchObject({ url: snapshot.url });

    // Simulate paused / failed / awaiting_approval subtasks on the persisted run
    const awaitingStep = postBody.run.subtasks.find((s) => s.status === "awaiting_approval");
    expect(awaitingStep).toBeDefined();

    // 1) approve_step restores inputs cleanly
    const approveRes = await handlers.PATCH({
      request: new Request("http://localhost:3000/api/public/extension/agents", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          "x-guest-session-id": guestSessionId,
        },
        body: JSON.stringify({
          runId,
          action: "approve_step",
          subtaskId: awaitingStep!.id,
        }),
      }),
    });
    expect(approveRes.status).toBe(200);
    expect(resumeSpy).toHaveBeenCalledTimes(1);
    const approveBody = (await approveRes.json()) as { ok: boolean; run: AgentDagRunState };
    expect(approveBody.run.status).toBe("completed");
    // Exported CSV artifact proves restored outputFormats & rows were present on PATCH
    expect(approveBody.run.artifacts.some((a) => a.kind === "csv")).toBe(true);

    // 2) retry_failed restores inputs cleanly and uses restored comparisonRows
    await updateScopedCollection<AgentDagRunState[]>(guestSessionId, "dag_runs", [], (runs) =>
      runs.map((r) => {
        if (r.runId !== runId) return r;
        const copy: AgentDagRunState = {
          ...r,
          status: "failed",
          subtasks: r.subtasks.map((s) =>
            s.agentId === "spreadsheet"
              ? { ...s, status: "failed" as const, output: undefined }
              : s,
          ),
        };
        return copy;
      }),
    );

    const retryRes = await handlers.PATCH({
      request: new Request("http://localhost:3000/api/public/extension/agents", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          "x-guest-session-id": guestSessionId,
        },
        body: JSON.stringify({ runId, action: "retry_failed" }),
      }),
    });
    expect(retryRes.status).toBe(200);
    const retryBody = (await retryRes.json()) as { ok: boolean; run: AgentDagRunState };
    const sheetSubtask = retryBody.run.subtasks.find((s) => s.agentId === "spreadsheet");
    expect(sheetSubtask?.status).toBe("completed");
    expect(sheetSubtask?.output?.summary).toContain("discrepanc");

    // 3) resume restores inputs cleanly (research + comparison)
    await updateScopedCollection<AgentDagRunState[]>(guestSessionId, "dag_runs", [], (runs) =>
      runs.map((r) => {
        if (r.runId !== runId) return r;
        return {
          ...r,
          status: "paused",
          subtasks: r.subtasks.map((s) =>
            s.agentId === "research" ? { ...s, status: "paused" as const, output: undefined } : s,
          ),
        };
      }),
    );

    const resumeRes = await handlers.PATCH({
      request: new Request("http://localhost:3000/api/public/extension/agents", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          "x-guest-session-id": guestSessionId,
        },
        body: JSON.stringify({ runId, action: "resume" }),
      }),
    });
    expect(resumeRes.status).toBe(200);
    const resumeBody = (await resumeRes.json()) as { ok: boolean; run: AgentDagRunState };
    const researchSubtask = resumeBody.run.subtasks.find((s) => s.agentId === "research");
    expect(researchSubtask?.status).toBe("completed");
    expect(researchSubtask?.output?.summary).toContain("1 source");
    expect(resumeSpy).toHaveBeenCalledTimes(3);
  });

  // ---------------------------------------------------------------------------
  // 2. Consolidated DAG executor & agent registry
  // ---------------------------------------------------------------------------
  it("Item 2: consolidates duplicate DAG executors and duplicate agent registries into single canonical modules", () => {
    expect(enginesExecuteTaskDag).toBe(agentsExecuteTaskDag);
    expect(enginesExecuteAgentDag).toBe(agentsExecuteAgentDag);
    expect(enginesValidateAgentDag).toBe(agentsValidateAgentDag);
    expect(enginesCreateDagController).toBe(agentsCreateDagController);
    expect(enginesGetDagController).toBe(agentsGetDagController);
    expect(enginesIsDagRunActive).toBe(agentsIsDagRunActive);
    expect(enginesSkipDagSubtask).toBe(agentsSkipDagSubtask);

    expect(compatRegistry).toBe(canonicalRegistry);
    expect(compatListAgents).toBe(canonicalListAgents);
    expect(compatSelectAgents).toBe(canonicalSelectAgents);
    expect(compatBuildPlan).toBe(canonicalBuildPlan);
  });

  // ---------------------------------------------------------------------------
  // 4. AutonomousStepState includes "ready" cleanly without cast
  // ---------------------------------------------------------------------------
  it("Item 4: AutonomousStepState natively supports 'ready' without unsafe casts in action-engine.ts", () => {
    const actionEngineSrc = fs.readFileSync(
      path.join(root, "src", "lib", "engines", "action-engine.ts"),
      "utf-8",
    );
    expect(actionEngineSrc).not.toContain("as AutonomousStepState");
    const state: AutonomousStepState = "ready";
    expect(state).toBe("ready");
  });

  // ---------------------------------------------------------------------------
  // 5. Task never marked done unless verification passed; otherwise "unverified"
  // ---------------------------------------------------------------------------
  it("Item 5: DAG executors, task-lifecycle, background executePlan, and sidepanel runPlanLoop mark unverified tasks 'unverified' instead of 'completed'", async () => {
    // 5a. executeTaskDag
    const ctx = createTaskSessionContext({ userId: "u_ver" });
    const now = new Date().toISOString();
    const taskRes = await agentsExecuteTaskDag(
      ctx,
      {
        taskId: "t_unver",
        goal: "Fill field without verification",
        executionPath: "multi_agent_path",
        status: "planned",
        createdAt: now,
        updatedAt: now,
        subtasks: [
          {
            taskId: "s_unver",
            parentTaskId: "t_unver",
            title: "Unverified step",
            agentId: "form_filling",
            capabilityId: "fill_form",
            dependencies: [],
            status: "pending",
            retryLimit: 0,
            retryCount: 0,
            permissions: { requiredLevel: "assist", isConsequential: false, approved: true },
          },
        ],
      },
      {
        instruction: "Fill form",
        permissionLevel: "assist",
        consentGranted: true,
        sessionContext: ctx,
      },
      {
        customExecutor: async (st) => ({
          ok: true,
          agentId: "form_filling",
          subtaskId: st.taskId,
          capabilityId: st.capabilityId,
          summary: "Action ran",
          provenance: "extracted",
          verified: false,
          verificationDetail: "Readback could not confirm value",
        }),
      },
    );
    expect(taskRes.unverifiedIds).toEqual(["s_unver"]);
    expect(taskRes.completedIds).toEqual([]);
    expect(taskRes.taskNode.status).toBe("unverified");
    expect(taskRes.taskNode.subtasks[0]?.status).toBe("unverified");

    // 5b. executeAgentDag
    const agentRun = await agentsExecuteAgentDag({
      runId: "dag_unver_check",
      userId: "u_ver",
      objective: "Verify honesty",
      subtasks: [
        {
          id: "step_1",
          title: "Run step",
          agentId: "browser",
          capabilityId: "observe_webpage",
          dependencies: [],
          priority: 5,
          retryLimit: 0,
          retryCount: 0,
          status: "pending",
        },
      ],
      runner: async () => ({
        ok: true,
        summary: "Ran without passing verification",
        provenance: "extracted",
        verified: false,
      }),
    });
    expect(agentRun.status).toBe("unverified");
    expect(agentRun.completedAt).toBeUndefined();
    expect(agentRun.subtasks[0]?.status).toBe("unverified");

    // 5c. task-lifecycle executeNextPlanStep + skipCurrentPlanStep
    let plan = createMultiActionPlan("Fill name with Murshad");
    plan = await executeNextPlanStep(plan, async () => ({
      success: true,
      verified: false,
      result: "Executed but unverified",
    }));
    expect(plan.steps[0]?.status).toBe("unverified");
    if (plan.steps.length === 1) {
      expect(plan.status).toBe("unverified");
    } else {
      const skipped = skipCurrentPlanStep({ ...plan, steps: plan.steps.slice(0, 2) });
      expect(skipped.status).toBe("unverified");
    }

    // 5d. sidepanel.js runPlanLoop marks step & plan "unverified" when EXECUTE_STEP returns verified: false
    const spJs = fs.readFileSync(sidepanelJsPath, "utf-8");
    const helperStart = spJs.indexOf("function extractRequestedDocFieldKeys(");
    const helperEnd = spJs.indexOf("async function executeNaturalBrowserAction(");
    const planStart = spJs.indexOf("// --- MULTI-ACTION TASK OPERATOR ENGINE ---");
    const planEnd = spJs.indexOf("// Smart Mode & Placeholders Registry");
    const els = new Map<string, Record<string, unknown>>();
    const $: (id: string) => Record<string, unknown> = (id) => {
      if (!els.has(id)) {
        els.set(id, {
          id,
          hidden: false,
          textContent: "",
          className: "",
          style: {},
          appendChild: () => {},
        });
      }
      return els.get(id)!;
    };
    const historyLog: string[] = [];
    const ctxObj: Record<string, unknown> = {
      console,
      setTimeout,
      clearTimeout,
      Date,
      JSON,
      Math,
      Array,
      Object,
      String,
      Number,
      Boolean,
      Set,
      Map,
      RegExp,
      Promise,
      $: $,
      document: {
        createElement: () => ({
          className: "",
          textContent: "",
          title: "",
          style: {},
          appendChild: () => {},
        }),
      },
      chrome: {
        storage: {
          local: {
            get: (_k: unknown, cb?: (d: Record<string, unknown>) => void) => {
              cb?.({});
              return Promise.resolve({});
            },
            set: () => Promise.resolve(),
            remove: () => Promise.resolve(),
          },
        },
      },
      BuddyStateManager: { setProcessingStage: vi.fn() },
      sendRuntimeMessage: vi.fn(async (m: { type: string }) => {
        if (m.type === "GET_PAGE_SNAPSHOT") {
          return { ok: true, snapshot: { url: "https://example.com", controls: [], forms: [] } };
        }
        if (m.type === "WAIT_FOR_PAGE_SETTLE") return { ok: true };
        if (m.type === "EXECUTE_STEP") return { ok: true, verified: false, result: "No proof" };
        return { ok: true };
      }),
      appendHistory: (_r: string, msg: string) => historyLog.push(msg),
      setRigEmotion: vi.fn(),
      latestCostTelemetry: null,
      latestOrchestrationMeta: null,
      activeUploadedDocument: null,
      spLog: () => {},
      recordTaskExecution: async () => {},
      resolveLiveStepTarget: () => ({}),
      resolveLocalWorkflowCommand: () => null,
      generateMultiActionPlan: () => ({
        id: "plan_unv",
        title: "Unverified Plan",
        status: "pending",
        currentStepIndex: 0,
        extractedData: [],
        steps: [
          {
            id: "st1",
            stepNumber: 1,
            title: "Search query",
            action: "click",
            textTarget: "Search",
            status: "pending",
          },
        ],
      }),
    };
    vm.createContext(ctxObj);
    vm.runInContext(
      `${spJs.slice(helperStart, helperEnd)}\n${spJs.slice(planStart, planEnd)}\nglobalThis.__p3GetPlan = () => activePlan;`,
      ctxObj,
    );
    await (ctxObj.startMultiActionPlan as (s: string) => Promise<void>)("Click search");
    const sidepanelPlan = (
      ctxObj.__p3GetPlan as () => { status: string; steps: Array<{ status: string }> }
    )();
    expect(sidepanelPlan.steps[0]?.status).toBe("unverified");
    expect(sidepanelPlan.status).toBe("unverified");
    expect(historyLog.some((h) => h.includes("unverified"))).toBe(true);
  });

  // ---------------------------------------------------------------------------
  // 6 & 7. smartFillForm exact match, search_submit verification, highlight focus
  // ---------------------------------------------------------------------------
  it("Item 6a: smartFillForm uses normalized exact match instead of .includes() for verification", async () => {
    const bg = fs.readFileSync(backgroundJsPath, "utf-8");
    const startIdx = bg.indexOf("async function smartFillForm(");
    const endIdx = bg.indexOf("async function navigateTab(");
    expect(startIdx).toBeGreaterThan(-1);
    expect(endIdx).toBeGreaterThan(startIdx);

    let capturedFunc!: (fields: unknown, opts: unknown) => Promise<Record<string, unknown>>;
    const makeMockInput = (name: string, coerceFn: (v: string) => string) => {
      let val = "";
      const el: Record<string, unknown> = {
        nodeType: 1,
        isConnected: true,
        tagName: "INPUT",
        type: "text",
        name,
        id: name,
        placeholder: name,
        disabled: false,
        readOnly: false,
        isContentEditable: false,
        style: {},
        getAttribute: () => null,
        closest: () => null,
        getBoundingClientRect: () => ({ width: 120, height: 28, top: 10, left: 10 }),
        getClientRects: () => [{ width: 120, height: 28 }],
        scrollIntoView: () => {},
        focus: () => {},
        dispatchEvent: () => true,
        checkValidity: () => true,
      };
      Object.defineProperty(el, "value", {
        get: () => val,
        set: (v: string) => {
          val = coerceFn(String(v));
        },
      });
      return el;
    };

    // Field 1: site mutates/prepends suffix so actual becomes "Ali-INVALID" (should FAIL exact match!)
    const badInput = makeMockInput("lastName", (v) => `${v}-INVALID`);
    // Field 2: normalizes extra whitespace/casing (should PASS normalized exact match!)
    const goodInput = makeMockInput("firstName", (v) => `  ${v.toLowerCase()}  `);

    const fakeDoc: Record<string, unknown> = {
      body: {},
      documentElement: {},
      activeElement: null,
      querySelectorAll: () => [badInput, goodInput],
      querySelector: () => null,
      createTreeWalker: () => ({ nextNode: () => null }),
    };

    const sandbox: Record<string, unknown> = {
      document: fakeDoc,
      NodeFilter: { SHOW_ELEMENT: 1 },
      window: {
        HTMLInputElement: { prototype: {} },
        HTMLTextAreaElement: { prototype: {} },
        HTMLSelectElement: { prototype: {} },
        getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1" }),
      },
      Event: class {
        constructor(public type: string) {}
      },
      InputEvent: class {
        constructor(public type: string) {}
      },
      MouseEvent: class {
        constructor(public type: string) {}
      },
      PointerEvent: class {
        constructor(public type: string) {}
      },
      CSS: { escape: (s: string) => s },
      setTimeout,
      clearTimeout,
      Promise,
      Date,
      Math,
      JSON,
      Set,
      Map,
      RegExp,
      activeTab: async () => ({ id: 1, url: "https://example.com/form" }),
      RESTRICTED: /^chrome:/,
      runTabScript: async (cfg: {
        func: (...args: unknown[]) => Promise<Record<string, unknown>>;
        args: unknown[];
      }) => {
        capturedFunc = cfg.func as typeof capturedFunc;
        // Inject doc globals so inner script executes in same sandbox
        const fnSrc = `(${cfg.func.toString()})`;
        const compiled = vm.runInNewContext(fnSrc, sandbox) as (
          ...a: unknown[]
        ) => Promise<Record<string, unknown>>;
        const result = await compiled(...cfg.args);
        return { results: [{ result }] };
      },
    };
    vm.createContext(sandbox);
    vm.runInContext(bg.slice(startIdx, endIdx), sandbox);

    const runSmartFill = sandbox.smartFillForm as (
      fields: null,
      opts: Record<string, unknown>,
    ) => Promise<{
      ok: boolean;
      results: { filled: Array<{ key: string }>; errors: Array<{ key: string }> };
    }>;

    // 1. Substring mismatch ("Ali" written -> "Ali-INVALID" readback) must FAIL
    const resFail = await runSmartFill(null, {
      explicitPairs: [{ target: "lastName", value: "Ali", overwrite: true }],
      explicitUserProvided: true,
    });
    expect(capturedFunc).toBeDefined();
    expect(resFail.results.filled).toHaveLength(0);
    expect(resFail.results.errors).toHaveLength(1);

    // 2. Whitespace/case normalized exact match ("  Murshad  " vs "  murshad  ") must PASS
    const resPass = await runSmartFill(null, {
      explicitPairs: [{ target: "firstName", value: "  Murshad  ", overwrite: true }],
      explicitUserProvided: true,
    });
    expect(resPass.ok).toBe(true);
    expect(resPass.results.filled).toHaveLength(1);
  });

  it("Item 6b: search_submit verifies search results loaded or URL changed and returns ok:false if static", async () => {
    const bg = fs.readFileSync(backgroundJsPath, "utf-8");
    const execStart = bg.indexOf("async function executeAction(");
    const execEnd = bg.indexOf("/**\n * Extracts structured data");
    expect(execStart).toBeGreaterThan(-1);
    expect(execEnd).toBeGreaterThan(execStart);

    // Verify outer executeAction also includes search_submit in URL-change recovery
    const execSrc = bg.slice(execStart, execEnd);
    expect(execSrc).toContain('"search_submit",\n      ]');

    let searchInputValue = "";
    let bodyInnerText = "Search page header";
    let dynamicResults: Array<Record<string, unknown>> = [];
    const currentHref = "https://example.com/home";
    let triggerResultsOnSubmit = false;

    const searchInput: Record<string, unknown> = {
      nodeType: 1,
      tagName: "INPUT",
      type: "search",
      name: "q",
      id: "search-box",
      placeholder: "Search",
      disabled: false,
      readOnly: false,
      style: {},
      getAttribute: (k: string) => (k === "aria-label" ? "Search" : null),
      closest: (sel: string) => (sel === "form" ? formEl : null),
      getBoundingClientRect: () => ({ width: 200, height: 32, top: 10, left: 10 }),
      getClientRects: () => [{ width: 200, height: 32 }],
      scrollIntoView: () => {},
      focus: () => {},
      dispatchEvent: () => true,
    };
    Object.defineProperty(searchInput, "value", {
      get: () => searchInputValue,
      set: (v: string) => {
        searchInputValue = String(v);
      },
    });
    const formEl = {
      querySelector: () => null,
      requestSubmit: () => {
        if (triggerResultsOnSubmit) {
          bodyInnerText =
            "Showing results for HGH injections — 25 matching clinical products found on this store";
          dynamicResults = [{ innerText: "HGH injections result 1" }, { innerText: "Result 2" }];
        }
      },
    };

    const sandbox: Record<string, unknown> = {
      chrome: {
        tabs: {
          get: async () => ({ id: 1, url: currentHref }),
        },
      },
      document: {
        body: {
          get innerText() {
            return bodyInnerText;
          },
        },
        querySelectorAll: (sel: string) => {
          if (sel.includes('input[type="search"]')) return [searchInput];
          if (sel.includes("result")) return dynamicResults;
          return [];
        },
        querySelector: (sel: string) =>
          sel.includes("main") ? { innerText: bodyInnerText } : null,
        createTreeWalker: () => ({ nextNode: () => null }),
      },
      NodeFilter: { SHOW_ELEMENT: 1 },
      window: {
        location: {
          get href() {
            return currentHref;
          },
        },
        HTMLInputElement: { prototype: {} },
        HTMLTextAreaElement: { prototype: {} },
        getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1" }),
      },
      Event: class {
        constructor(public type: string) {}
      },
      KeyboardEvent: class {
        constructor(public type: string) {}
      },
      MouseEvent: class {
        constructor(public type: string) {}
      },
      PointerEvent: class {
        constructor(public type: string) {}
      },
      CSS: { escape: (s: string) => s },
      setTimeout,
      clearTimeout,
      Promise,
      Date,
      Math,
      JSON,
      Set,
      Map,
      RegExp,
      activeTab: async () => ({ id: 1, url: currentHref }),
      RESTRICTED: /^chrome:/,
      waitForTriggeredDownload: async () => null,
      runTabScript: async (cfg: {
        func: (...args: unknown[]) => Promise<Record<string, unknown>>;
        args: unknown[];
      }) => {
        const compiled = vm.runInNewContext(`(${cfg.func.toString()})`, sandbox) as (
          ...a: unknown[]
        ) => Promise<Record<string, unknown>>;
        const result = await compiled(...cfg.args);
        return { results: [{ result }] };
      },
    };
    vm.createContext(sandbox);
    vm.runInContext(execSrc, sandbox);

    const execAction = sandbox.executeAction as (
      action: string,
      selector: string | null,
      value: string,
    ) => Promise<{ ok: boolean; verified?: boolean; verifyReason?: string }>;

    // Case 1: Static page (no URL change, no DOM results update) -> ok: false, verified: false
    triggerResultsOnSubmit = false;
    const staticRes = await execAction("search_submit", null, "HGH injections");
    expect(staticRes.ok).toBe(false);
    expect(staticRes.verified).toBe(false);

    // Case 2: Results update in DOM -> ok: true, verified: true
    triggerResultsOnSubmit = true;
    const loadedRes = await execAction("search_submit", null, "HGH injections");
    expect(loadedRes.ok).toBe(true);
    expect(loadedRes.verified).toBe(true);
  });

  it("Item 7: highlight() focuses editable input fields without focusing non-input buttons", async () => {
    const bg = fs.readFileSync(backgroundJsPath, "utf-8");
    const hlStart = bg.indexOf("async function highlight(");
    const hlEnd = bg.indexOf("async function highlightElement(");
    expect(hlStart).toBeGreaterThan(-1);
    expect(hlEnd).toBeGreaterThan(hlStart);

    const focusSpyInput = vi.fn();
    const focusSpyButton = vi.fn();
    const makeNode = (tagName: string, type: string, focusFn: () => void) => ({
      tagName,
      type,
      disabled: false,
      isConnected: true,
      isContentEditable: false,
      getAttribute: () => null,
      getBoundingClientRect: () => ({
        left: 50,
        top: 80,
        right: 250,
        bottom: 112,
        width: 200,
        height: 32,
      }),
      getClientRects: () => [{ width: 200, height: 32 }],
      scrollIntoView: () => {},
      focus: focusFn,
    });

    const inputNode = makeNode("INPUT", "text", focusSpyInput);
    const btnNode = makeNode("BUTTON", "button", focusSpyButton);
    let currentEl = inputNode;

    const fakeOverlayChild = {
      id: "",
      style: {},
      classList: { add: () => {}, remove: () => {} },
      setAttribute: () => {},
      offsetHeight: 70,
    };
    const hostEl = {
      id: "",
      isConnected: true,
      style: { cssText: "" },
      remove: () => {},
      attachShadow: () => ({
        innerHTML: "",
        getElementById: () => ({ ...fakeOverlayChild }),
        querySelector: () => ({ style: {} }),
      }),
    };

    const sandbox: Record<string, unknown> = {
      document: {
        getElementById: () => null,
        querySelector: () => currentEl,
        createElement: () => ({ ...hostEl }),
        documentElement: { appendChild: () => {} },
      },
      window: {
        innerWidth: 1280,
        innerHeight: 800,
        matchMedia: () => ({ matches: true }),
        addEventListener: () => {},
        removeEventListener: () => {},
      },
      performance: { now: () => 100 },
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
      setTimeout,
      clearTimeout,
      Promise,
    };
    vm.createContext(sandbox);
    vm.runInContext(bg.slice(hlStart, hlEnd), sandbox);

    const runHighlight = sandbox.highlight as (
      sel: string,
      title: string,
      desc: string,
    ) => Promise<{ ok: boolean }>;
    const r1 = await runHighlight("#first-name", "First Name", "Enter name here");
    expect(r1.ok).toBe(true);
    expect(focusSpyInput).toHaveBeenCalledWith({ preventScroll: true });

    currentEl = btnNode;
    const r2 = await runHighlight("#submit-btn", "Submit", "Button");
    expect(r2.ok).toBe(true);
    expect(focusSpyButton).not.toHaveBeenCalled();
  });

  // ---------------------------------------------------------------------------
  // 8. bridge.js SPA listeners + sidepanel.js activeFormSession preservation
  // ---------------------------------------------------------------------------
  it("Item 8a: bridge.js attaches popstate, hashchange, and history.pushState listeners and reports SPA_ROUTE_CHANGED", () => {
    const bridgeCode = fs.readFileSync(bridgeJsPath, "utf-8");
    const listeners = new Map<string, Array<(e?: unknown) => void>>();
    const sentMessages: Array<Record<string, unknown>> = [];
    let currentHref = "https://supplier.meesho.com/panel/form";
    let currentPath = "/panel/form";

    const historyObj = {
      pushState: (_s: unknown, _t: string, nextUrl?: string) => {
        if (nextUrl) {
          const parsed = new URL(nextUrl, currentHref);
          currentHref = parsed.href;
          currentPath = parsed.pathname;
        }
      },
      replaceState: (_s: unknown, _t: string, nextUrl?: string) => {
        if (nextUrl) {
          const parsed = new URL(nextUrl, currentHref);
          currentHref = parsed.href;
          currentPath = parsed.pathname;
        }
      },
    };

    const winObj: Record<string, unknown> = {
      __AI_BUDDY_EXTENSION__: false,
      location: {
        get href() {
          return currentHref;
        },
        get origin() {
          return new URL(currentHref).origin;
        },
        get pathname() {
          return currentPath;
        },
      },
      history: historyObj,
      addEventListener: (ev: string, fn: () => void) => {
        const list = listeners.get(ev) ?? [];
        list.push(fn);
        listeners.set(ev, list);
      },
      dispatchEvent: () => true,
    };
    winObj.top = winObj;

    const sandbox: Record<string, unknown> = {
      window: winObj,
      document: { title: "Supplier Form" },
      CustomEvent: class {
        constructor(
          public type: string,
          public init?: unknown,
        ) {}
      },
      URL,
      console,
      chrome: {
        runtime: {
          sendMessage: (payload: Record<string, unknown>, cb?: (res: unknown) => void) => {
            sentMessages.push(payload);
            cb?.({ ok: true });
          },
          onMessage: { addListener: () => {} },
        },
      },
    };
    vm.createContext(sandbox);
    vm.runInContext(bridgeCode, sandbox);

    expect(listeners.has("popstate")).toBe(true);
    expect(listeners.has("hashchange")).toBe(true);

    // 1) pushState to same-page query update -> samePageSpa: true
    historyObj.pushState({}, "", "/panel/form?step=2");
    // 2) hashchange on same page -> samePageSpa: true
    currentHref = "https://supplier.meesho.com/panel/form?step=2#details";
    listeners.get("hashchange")!.forEach((fn) => fn());
    // 3) popstate back to a different path -> samePageSpa: false
    currentHref = "https://supplier.meesho.com/panel/orders";
    currentPath = "/panel/orders";
    listeners.get("popstate")!.forEach((fn) => fn());

    const spaEvents = sentMessages.filter((m) => m.type === "SPA_ROUTE_CHANGED");
    expect(spaEvents).toHaveLength(3);
    expect(spaEvents[0]).toMatchObject({ trigger: "pushState", samePageSpa: true });
    expect(spaEvents[1]).toMatchObject({ trigger: "hashchange", samePageSpa: true });
    expect(spaEvents[2]).toMatchObject({ trigger: "popstate", samePageSpa: false });
  });

  it("Item 8b: sidepanel.js preserves activeFormSession on same-page SPA updates and clears it on cross-page navigation or tab switch", () => {
    const spJs = fs.readFileSync(sidepanelJsPath, "utf-8");
    const stateStart = spJs.indexOf("let busy = false;");
    const managerEnd = spJs.indexOf("setEmotion(emotion, label)");
    const listenerStart = spJs.indexOf(
      "// Listen for tab switch, step progress, and session changes",
    );
    const listenerEnd = spJs.indexOf("// --- SELF-HEALING SIDEPANEL MONITOR");
    expect(stateStart).toBeGreaterThan(-1);
    expect(managerEnd).toBeGreaterThan(stateStart);
    expect(listenerStart).toBeGreaterThan(-1);
    expect(listenerEnd).toBeGreaterThan(listenerStart);

    const els = new Map<string, Record<string, unknown>>();
    const $: (id: string) => Record<string, unknown> = (id) => {
      if (!els.has(id)) els.set(id, { id, hidden: false });
      return els.get(id)!;
    };
    let runtimeListener: ((msg: Record<string, unknown>) => unknown) | null = null;

    const mgrBlock = `${spJs.slice(stateStart, spJs.indexOf("function maybeAutoActivateMic"))}
const BuddyStateManager = {
  ${spJs.slice(spJs.indexOf("handleTabSwitch(tabId"), managerEnd)}
};`;

    const sandbox: Record<string, unknown> = {
      $: $,
      URL,
      Date,
      Array,
      Object,
      String,
      Boolean,
      Set,
      Map,
      console,
      navigator: {},
      chrome: {
        runtime: {
          onMessage: {
            addListener: (fn: (m: Record<string, unknown>) => unknown) => {
              runtimeListener = fn;
            },
          },
        },
      },
      spLog: () => {},
      sendRuntimeMessage: async () => ({ ok: true }),
      ensureNonBlankState: () => {},
      updateGreetingContext: () => {},
      checkPageForErrors: () => {},
      loadPageContextSummary: () => {},
    };
    vm.createContext(sandbox);
    vm.runInContext(
      `${mgrBlock}\n${spJs.slice(listenerStart, listenerEnd)}\nglobalThis.__getSession = () => activeFormSession;\nglobalThis.__setSession = (s) => { activeFormSession = s; };\nglobalThis.__setSlot = (s) => { pendingSlot = s; };\nglobalThis.__getSlot = () => pendingSlot;`,
      sandbox,
    );

    expect(runtimeListener).toBeDefined();
    const setSession = sandbox.__setSession as (v: unknown) => void;
    const getSession = sandbox.__getSession as () => unknown;
    const setSlot = sandbox.__setSlot as (v: unknown) => void;
    const getSlot = sandbox.__getSlot as () => unknown;

    // Seed initial activeFormSession on tab 7 at /form
    runtimeListener!({
      type: "TAB_UPDATED",
      tabId: 7,
      active: true,
      url: "https://example.com/form",
    });
    const sessionObj = {
      active: true,
      awaitingField: { key: "lastName" },
      filledFields: ["firstName"],
    };
    const slotObj = { type: "fill_value", field: "lastName" };
    setSession(sessionObj);
    setSlot(slotObj);

    // 1) Same-page SPA update (query/hash/rerender) -> MUST NOT wipe activeFormSession
    runtimeListener!({
      type: "TAB_UPDATED",
      tabId: 7,
      active: true,
      url: "https://example.com/form?step=2",
      isSpaUpdate: true,
      samePageSpa: true,
    });
    expect(getSession()).toEqual(sessionObj);
    expect(getSlot()).toEqual(slotObj);

    // 2) tabs.onUpdated completion on same URL -> MUST NOT wipe activeFormSession
    runtimeListener!({
      type: "TAB_UPDATED",
      tabId: 7,
      active: true,
      url: "https://example.com/form?step=2",
      isSamePageUpdate: true,
    });
    expect(getSession()).toEqual(sessionObj);

    // 3) Cross-route navigation to different pathname -> SHOULD clear activeFormSession
    runtimeListener!({
      type: "TAB_UPDATED",
      tabId: 7,
      active: true,
      url: "https://example.com/checkout",
      isSpaUpdate: true,
      samePageSpa: false,
    });
    expect(getSession()).toBeNull();
    expect(getSlot()).toBeNull();

    // 4) Real tab switch (TAB_CHANGED) -> SHOULD clear activeFormSession
    setSession(sessionObj);
    runtimeListener!({
      type: "TAB_CHANGED",
      tabId: 8,
      url: "https://other.example.com/",
    });
    expect(getSession()).toBeNull();
  });
});

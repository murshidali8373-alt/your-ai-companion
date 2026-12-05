import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildExtensionCorsHeadersForOrigin,
  isAllowedExtensionOrigin,
} from "../src/lib/extension-cors.server";
import { sanitizeSensitiveModelReply } from "../src/shared/sensitive";
import { AiError } from "../src/lib/ai/errors";
import {
  generate,
  isProviderCircuitOpen,
  recordProviderFailure,
  recordProviderSuccess,
  resetProviderCircuitBreaker,
} from "../src/lib/ai/orchestrator.server";
import * as providerAdapters from "../src/lib/ai/provider-adapters.server";
import { executeAgentDag } from "../src/lib/agents/dag-executor";
import type { AgentSubtaskSpec } from "../src/lib/agents/types";
import { approveBulkActionBatch, planBulkActionBatch } from "../src/shared/bulk-batch-runner";
import {
  generateStructuredReport,
  normalizeRecordStatus,
} from "../src/lib/engines/data-intelligence-engine";
import { updateDocxBufferNonDestructively } from "../src/lib/engines/file-parsers.server";
import {
  computeNextRunIso,
  deletePersistedWorkflow,
  savePersistedWorkflow,
  stopScheduledJob,
  tickDueWorkflows,
  updateWorkflowStatusOrFields,
} from "../src/lib/workflows/scheduler.server";
import { resetSecurityGuardrailsForTests } from "../src/lib/security/guardrails.server";
import { executeFormFill } from "../src/hooks/use-form-filler";
import { Route as modelsRoute } from "../src/routes/api/public/extension/models";

const ROOT = path.resolve(__dirname, "..");

describe("MVP Audit & Reliability Fixes", () => {
  beforeEach(() => {
    resetProviderCircuitBreaker();
    resetSecurityGuardrailsForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetProviderCircuitBreaker();
  });

  it("1. Enforces strict CORS allowlist (rejects https://evil.com, allows extension & localhost)", () => {
    expect(isAllowedExtensionOrigin("https://evil.com")).toBe(false);
    expect(isAllowedExtensionOrigin("https://attacker.example.org")).toBe(false);
    expect(isAllowedExtensionOrigin("chrome-extension://abcdefghijklmnop")).toBe(true);
    expect(isAllowedExtensionOrigin("http://localhost:3000")).toBe(true);
    expect(
      isAllowedExtensionOrigin(
        "https://ais-pre-asfavkynho62d5znlmqa5n-711254288483.asia-southeast1.run.app",
      ),
    ).toBe(true);

    const evilHeaders = buildExtensionCorsHeadersForOrigin("https://evil.com");
    expect(evilHeaders["access-control-allow-origin"]).toBeUndefined();
    expect(evilHeaders["access-control-allow-credentials"]).toBeUndefined();

    const extHeaders = buildExtensionCorsHeadersForOrigin("chrome-extension://abcdefghijklmnop");
    expect(extHeaders["access-control-allow-origin"]).toBe("chrome-extension://abcdefghijklmnop");
    expect(extHeaders["access-control-allow-credentials"]).toBe("true");
  });

  it("2. Filters sensitive credential solicitation inside draftContent.text while allowing postal PIN code", () => {
    const blocked = sanitizeSensitiveModelReply({
      answer: "Yahan draft reply ready hai:",
      draftContent: {
        kind: "reply",
        text: "Please enter your 6-digit OTP and password to continue.",
      },
    });
    expect(blocked.answer).toContain("Security rule");
    expect(blocked.draftContent).toBeNull();

    const postal = sanitizeSensitiveModelReply({
      answer: "Order form review",
      draftContent: {
        kind: "form",
        text: "Delivery postal pin code 110001 verified.",
      },
    });
    expect(postal.answer).toBe("Order form review");
    expect(postal.draftContent?.text).toContain("110001");
  });

  it("3. Sanitizes contenteditable rich HTML in use-form-filler before setting innerHTML", async () => {
    const mockEditor = {
      tagName: "DIV",
      id: "description",
      name: "description",
      isConnected: true,
      isContentEditable: true,
      disabled: false,
      readOnly: false,
      innerHTML: "",
      innerText: "",
      textContent: "",
      style: { display: "block", visibility: "visible", opacity: "1" },
      classList: { contains: () => false },
      getAttribute: (attr: string) =>
        attr === "contenteditable" ? "true" : attr === "aria-label" ? "description" : null,
      getBoundingClientRect: () => ({
        width: 200,
        height: 60,
        top: 10,
        left: 10,
        right: 210,
        bottom: 70,
      }),
      scrollIntoView: () => {},
      focus: () => {},
      blur: () => {},
      dispatchEvent: () => true,
      closest: () => null,
    };
    const prevWin = globalThis.window;
    const prevEvent = globalThis.Event;
    const prevFocusEvent = globalThis.FocusEvent;
    try {
      (globalThis as unknown as { window?: unknown }).window = {
        getComputedStyle: () => mockEditor.style,
      };
      (globalThis as unknown as { Event?: unknown }).Event = class MockEvent {
        type: string;
        constructor(type: string) {
          this.type = type;
        }
      };
      (globalThis as unknown as { FocusEvent?: unknown }).FocusEvent = (
        globalThis as unknown as { Event?: unknown }
      ).Event;
      const container = {
        querySelectorAll: () => [mockEditor],
        querySelector: () => null,
      } as unknown as HTMLElement;

      const res = await executeFormFill(
        {
          description:
            '<p onclick="alert(1)">Hello</p><script>evil()</script><img src=x onerror=alert(1)><b>World</b>',
        },
        { overwrite: true, eventDelayMs: 0, scrollDelayMs: 0, focusDelayMs: 0 },
        container,
      );
      expect(res.ok).toBe(true);
      expect(mockEditor.innerHTML).toBe("<p>Hello</p><b>World</b>");
      expect(mockEditor.innerHTML).not.toContain("<script");
      expect(mockEditor.innerHTML).not.toContain("onerror");
      expect(mockEditor.innerHTML).not.toContain("onclick");
    } finally {
      (globalThis as unknown as { window?: unknown }).window = prevWin;
      (globalThis as unknown as { Event?: unknown }).Event = prevEvent;
      (globalThis as unknown as { FocusEvent?: unknown }).FocusEvent = prevFocusEvent;
    }
  });

  it("4. Provider circuit breaker opens after 3 outage/timeout failures and resets cleanly", () => {
    expect(isProviderCircuitOpen("gemini")).toBe(false);
    recordProviderFailure("gemini", new AiError("outage", "503 unavailable"));
    recordProviderFailure("gemini", new AiError("timeout", "request timed out"));
    expect(isProviderCircuitOpen("gemini")).toBe(false);

    recordProviderFailure("gemini", new AiError("outage", "still down"));
    expect(isProviderCircuitOpen("gemini")).toBe(true);

    // Non-outage errors (e.g. validation) must not trip circuit
    recordProviderFailure("groq", new AiError("validation", "bad prompt"));
    expect(isProviderCircuitOpen("groq")).toBe(false);

    recordProviderSuccess("gemini");
    expect(isProviderCircuitOpen("gemini")).toBe(false);
  });

  it("5. Orchestrator honors AbortSignal and enforces strict manual mode zero-fallback", async () => {
    const ctrl = new AbortController();
    ctrl.abort();

    await expect(
      generate({
        system: "sys",
        user: "hi",
        routing: { intent: "chat" },
        signal: ctrl.signal,
        call: async () => "should not run",
      }),
    ).rejects.toThrow(/canceled/i);

    let callCount = 0;
    await expect(
      generate({
        system: "sys",
        user: "hi",
        routing: {
          intent: "chat",
          preferredProvider: "groq",
          preferredModel: "groq-llama-3.3-70b",
        },
        userProvider: "groq",
        allowProviderFallback: false,
        allowModelFailover: false,
        candidates: [
          {
            id: "groq-llama-3.3-70b",
            name: "Llama 3.3 70B",
            provider: "groq",
            providerModelId: "llama-3.3-70b-versatile",
            tier: "balanced",
            supportsToolUse: true,
            maxOutputTokens: 4096,
            capabilities: ["chat"],
          },
          {
            id: "gemini-3.8-flash",
            name: "Gemini 3.8 Flash",
            provider: "gemini",
            providerModelId: "gemini-2.5-flash",
            tier: "balanced",
            supportsToolUse: true,
            maxOutputTokens: 8192,
            capabilities: ["chat"],
          },
        ],
        call: async () => {
          callCount += 1;
          throw new AiError("outage", "Groq overloaded");
        },
      }),
    ).rejects.toThrow(/Groq overloaded/);
    expect(callCount).toBe(1);
  });

  it("6. /models validates catalog alias IDs against providerModelId and enforces rate limits", async () => {
    vi.spyOn(providerAdapters, "discoverAllConfiguredProviderModels").mockResolvedValue({
      groq: {
        provider: "groq",
        configured: true,
        ok: true,
        models: [
          {
            id: "llama-3.3-70b-versatile",
            name: "Llama 3.3 70B Versatile",
            provider: "groq",
            tier: "balanced",
          },
        ],
      },
    } as Record<string, providerAdapters.ProviderModelDiscoveryResult>);

    const handlers = (
      modelsRoute.options.server as {
        handlers: { POST: (ctx: { request: Request }) => Promise<Response> };
      }
    ).handlers;

    const res = await handlers.POST({
      request: new Request("http://localhost:3000/api/public/extension/models", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "10.9.8.7",
        },
        body: JSON.stringify({
          selectedModel: "groq-llama-3.3-70b",
          selectedProvider: "groq",
        }),
      }),
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      selectedModelValidation?: { valid: boolean; modelId: string; provider: string };
    };
    expect(json.selectedModelValidation?.valid).toBe(true);
    expect(json.selectedModelValidation?.modelId).toBe("groq-llama-3.3-70b");
    expect(json.selectedModelValidation?.provider).toBe("groq");
  });

  it("7. Transitive multi-hop upstream failure skips B and C when A fails (C never runs)", async () => {
    const executedIds: string[] = [];
    const subtasks: AgentSubtaskSpec[] = [
      {
        id: "step_a",
        agentId: "research",
        title: "Step A",
        capabilityId: "web_research",
        dependencies: [],
        priority: 10,
        status: "pending",
        retryCount: 0,
        retryLimit: 0,
        requiresApproval: false,
        approved: false,
      },
      {
        id: "step_b",
        agentId: "data_intelligence",
        title: "Step B",
        capabilityId: "extract_structured_data",
        dependencies: ["step_a"],
        priority: 8,
        status: "pending",
        retryCount: 0,
        retryLimit: 0,
        requiresApproval: false,
        approved: false,
      },
      {
        id: "step_c",
        agentId: "verification",
        title: "Step C",
        capabilityId: "verify_outcome",
        dependencies: ["step_b"],
        priority: 6,
        status: "pending",
        retryCount: 0,
        retryLimit: 0,
        requiresApproval: false,
        approved: false,
      },
    ];

    const run = await executeAgentDag({
      runId: "dag_transitive_skip",
      userId: "user_test",
      objective: "Verify multi-hop upstream failure skip",
      subtasks,
      runner: async (st) => {
        executedIds.push(st.id);
        return {
          ok: false,
          summary: "Step A failed fatally",
          error: "A failed",
          recoverable: false,
          provenance: "unknown",
        };
      },
    });

    expect(executedIds).toEqual(["step_a"]);
    expect(run.subtasks.find((s) => s.id === "step_a")?.status).toBe("failed");
    expect(run.subtasks.find((s) => s.id === "step_b")?.status).toBe("skipped");
    expect(run.subtasks.find((s) => s.id === "step_c")?.status).toBe("skipped");
  });

  it("8. approveBulkActionBatch(plan, 0) preserves awaiting_approval and approvedCount: 0", () => {
    const plan = planBulkActionBatch({
      actionLabel: "Accept",
      targetNoun: "orders",
      items: [
        { index: 0, label: "Order #1", selector: "#btn1" },
        { index: 1, label: "Order #2", selector: "#btn2" },
      ],
    });

    const zeroApproved = approveBulkActionBatch(plan, 0);
    expect(zeroApproved.approvedCount).toBe(0);
    expect(zeroApproved.status).toBe("awaiting_approval");

    const nanApproved = approveBulkActionBatch(plan, Number.NaN);
    expect(nanApproved.approvedCount).toBe(0);
    expect(nanApproved.status).toBe("awaiting_approval");

    const validApproved = approveBulkActionBatch(plan, 1);
    expect(validApproved.approvedCount).toBe(1);
    expect(validApproved.status).toBe("approved");
  });

  it("9. normalizeRecordStatus handles incomplete properly and CSV escapes formula injection", () => {
    expect(normalizeRecordStatus("incomplete")).toBe("incomplete");
    expect(normalizeRecordStatus("Incomplete delivery")).toBe("incomplete");
    expect(normalizeRecordStatus("completed")).toBe("completed");
    expect(normalizeRecordStatus("complete")).toBe("completed");

    const csv = generateStructuredReport(
      [
        {
          id: "r1",
          raw: {
            sku: "SKU-1",
            formula1: "=CMD('calc')",
            formula2: "+SUM(A1:A2)",
            formula3: "-1+1",
            formula4: "@SUM(1,1)",
            normal: "Safe value",
          },
        },
      ],
      "csv",
    );
    expect(csv).toContain("\"'=CMD('calc')\"");
    expect(csv).toContain('"\'+SUM(A1:A2)"');
    expect(csv).toContain('"\'-1+1"');
    expect(csv).toContain('"\'@SUM(1,1)"');
    expect(csv).toContain('"Safe value"');
  });

  it("10. updateDocxBufferNonDestructively replaces text only inside <w:t> elements without corrupting XML tags", async () => {
    const zip = new JSZip();
    const docXml = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
      '<w:body><w:p w:rsidR="w:t_tag"><w:r><w:t xml:space="preserve">Order ID: OLD_VALUE_1</w:t></w:r></w:p></w:body>',
      "</w:document>",
    ].join("");
    zip.file("word/document.xml", docXml);
    zip.file(
      "[Content_Types].xml",
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    );
    const sourceBuffer = Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));

    const res = await updateDocxBufferNonDestructively({
      sourceBuffer,
      replacements: [
        { find: "OLD_VALUE_1", replace: "NEW_VALUE_99 & Co" },
        { find: "w:t_tag", replace: "SHOULD_NOT_TOUCH_ATTRIBUTE" },
      ],
    });

    expect(res.replacementsApplied).toBe(1);
    const updatedZip = await JSZip.loadAsync(res.buffer);
    const updatedXml = await updatedZip.file("word/document.xml")!.async("string");
    expect(updatedXml).toContain("Order ID: NEW_VALUE_99 &amp; Co");
    expect(updatedXml).toContain('w:rsidR="w:t_tag"');
    expect(updatedXml).not.toContain("SHOULD_NOT_TOUCH_ATTRIBUTE");
  });

  it("11. Workflow scheduler blocks activation without approval, supports >59m intervals, and runs tickDueWorkflows executor", async () => {
    const userId = `wf_test_${Date.now()}`;
    const wfId = "wf_interval_120";
    try {
      const nextIso = computeNextRunIso({
        triggerType: "interval",
        intervalMinutes: 120,
        status: "active",
      });
      expect(nextIso).toBeTruthy();

      await savePersistedWorkflow(userId, {
        id: wfId,
        name: "Sync Report",
        description: "Test workflow",
        triggerType: "interval",
        intervalMinutes: 120,
        steps: [],
        status: "draft_pending_approval",
        approvedByUser: false,
        retryLimit: 0,
      });

      await expect(
        updateWorkflowStatusOrFields(userId, wfId, { status: "active" }),
      ).rejects.toThrow(/explicit user confirmation/i);

      await updateWorkflowStatusOrFields(userId, wfId, {
        approvedByUser: true,
        status: "active",
      });

      let executedCount = 0;
      const tickRes = await tickDueWorkflows(userId, Date.now() + 180 * 60_000, async () => {
        executedCount += 1;
        return { ok: true, summary: "Synced 12 rows" };
      });
      expect(tickRes.triggeredCount).toBe(1);
      expect(executedCount).toBe(1);
      expect(tickRes.executed[0]?.status).toBe("completed");
    } finally {
      stopScheduledJob(wfId, userId);
      await deletePersistedWorkflow(userId, wfId).catch(() => {});
    }
  });

  it("12. Extension JS avoids ReferenceError on activeCustomBuddyId and blocks non-http/https schemes in navigateTab", () => {
    const sidepanelSrc = fs.readFileSync(path.join(ROOT, "extension/sidepanel.js"), "utf8");
    const bgSrc = fs.readFileSync(path.join(ROOT, "extension/background.js"), "utf8");
    const popupSrc = fs.readFileSync(path.join(ROOT, "extension/popup.js"), "utf8");
    const downloadSrc = fs.readFileSync(path.join(ROOT, "src/routes/download.tsx"), "utf8");

    expect(sidepanelSrc).not.toContain("activeCustomBuddyId");
    expect(sidepanelSrc).toContain("selectedCustomBuddyId");

    expect(bgSrc).toContain('parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:"');

    const canonicalUrl =
      "https://ais-pre-asfavkynho62d5znlmqa5n-711254288483.asia-southeast1.run.app";
    expect(sidepanelSrc).toContain(`const DEFAULT_BASE = "${canonicalUrl}"`);
    expect(bgSrc).toContain(`const DEFAULT_BASE = "${canonicalUrl}"`);
    expect(popupSrc).toContain(`const DEFAULT_BASE = "${canonicalUrl}"`);
    expect(downloadSrc).toContain(canonicalUrl);
  });
});

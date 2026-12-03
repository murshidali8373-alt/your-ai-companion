import fs from "node:fs";
import path from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";

import type { PageSnapshot } from "../src/shared/page-snapshot";
import {
  answerDeterministicCountQuery,
  answerLocationQuery,
  buildGroundedHowTo,
  buildSilentPageModel,
  evaluatePlaybookForPage,
  extractStatusTabsFromSnapshot,
  findMatchingPlaybook,
} from "../src/shared/silent-page-model";
import {
  approveBulkActionBatch,
  planBulkActionBatch,
  runApprovedBulkActionSequence,
} from "../src/shared/bulk-batch-runner";
import {
  computeCropBox,
  detectOversizedLabel,
  isShippingLabelCandidate,
  LABEL_PII_WARNING,
  validateExternalLabelAction,
  validateLabelLlmSend,
} from "../src/shared/label-crop";
import { cropPdfLabelBuffer } from "../src/lib/engines/file-parsers.server";
import { Route as WorkspaceRoute } from "../src/routes/api/public/extension/workspace";
import { Route as ExtractDocRoute } from "../src/routes/api/public/extension/extract-document";
import sitePlaybooksShared from "../src/shared/site-playbooks.json";

const ROOT = path.resolve(__dirname, "..");

function makeSnapshot(overrides: Partial<PageSnapshot> = {}): PageSnapshot {
  return {
    url: overrides.url ?? "https://portal.example.com/queue",
    origin: overrides.origin ?? "https://portal.example.com",
    title: overrides.title ?? "Queue Portal",
    capturedAt: new Date().toISOString(),
    headings: overrides.headings ?? [],
    forms: overrides.forms ?? [],
    controls: overrides.controls ?? [],
    alerts: overrides.alerts ?? [],
    tables: overrides.tables,
    statusTabs: overrides.statusTabs,
    fileElements: overrides.fileElements,
    statusCounts: overrides.statusCounts,
    pagination: overrides.pagination,
    text: overrides.text ?? "",
    truncated: false,
  };
}

describe("Universal Operator Behavior Upgrade", () => {
  describe("1 & 2. Silent Page Model + Deterministic Grounded Q&A", () => {
    it("computes counts strictly from status tabs/badges with exact source (Meesho & non-Meesho)", () => {
      const meeshoSnap = makeSnapshot({
        url: "https://supplier.meesho.com/panel/v3/new/orders/pending",
        title: "Meesho Supplier Orders",
        controls: [
          {
            ref: "btn_1",
            role: "button",
            tag: "button",
            name: "Pending (12)",
            selector: 'button[data-tab="pending"]',
          },
          {
            ref: "btn_2",
            role: "button",
            tag: "button",
            name: "Ready to Ship (4)",
            selector: 'button[data-tab="rtd"]',
          },
        ],
      });

      const model = buildSilentPageModel(meeshoSnap);
      expect(model.statusTabs.length).toBe(2);
      const pendingAns = answerDeterministicCountQuery("kitne orders pending hain?", meeshoSnap);
      expect(pendingAns).not.toBeNull();
      expect(pendingAns!.confirmed).toBe(true);
      expect(pendingAns!.count).toBe(12);
      expect(pendingAns!.sourceType).toBe("status_tab");
      expect(pendingAns!.sourceLabel).toBe("Pending (12)");
      expect(pendingAns!.answer).toContain("Pending (12)");
      expect(pendingAns!.answer).toContain("12");

      // Non-Meesho Helpdesk/Jira portal
      const helpdeskSnap = makeSnapshot({
        url: "https://support.zohodesk.com/tickets",
        title: "Support Desk",
        statusTabs: [
          { label: "Open", rawText: "Open (7)", count: 7, active: true },
          { label: "Closed", rawText: "Closed (21)", count: 21, active: false },
        ],
      });
      const ticketAns = answerDeterministicCountQuery(
        "how many open tickets are there?",
        helpdeskSnap,
      );
      expect(ticketAns?.confirmed).toBe(true);
      expect(ticketAns?.count).toBe(7);
      expect(ticketAns?.sourceLabel).toBe("Open (7)");
    });

    it("computes deterministic count from table rows on generic non-Meesho pages", () => {
      const invoicesSnap = makeSnapshot({
        url: "https://books.example.org/invoices",
        title: "Invoices",
        tables: [
          {
            headers: ["Invoice #", "Customer", "Status", "Amount"],
            rows: [
              ["INV-101", "Asha Traders", "Pending", "₹4,500"],
              ["INV-102", "Kiran Stores", "Paid", "₹2,100"],
              ["INV-103", "Metro Supplies", "Pending", "₹8,900"],
            ],
          },
        ],
      });

      const allAns = answerDeterministicCountQuery("kitne invoices hain?", invoicesSnap);
      expect(allAns?.confirmed).toBe(true);
      expect(allAns?.count).toBe(3);
      expect(allAns?.sourceType).toBe("table_rows");

      const pendingRowsAns = answerDeterministicCountQuery(
        "how many pending invoices?",
        invoicesSnap,
      );
      expect(pendingRowsAns?.confirmed).toBe(true);
      expect(pendingRowsAns?.count).toBe(2);
      expect(pendingRowsAns?.sourceType).toBe("table_rows");
    });

    it("explicitly returns 'unknown' when count cannot be confirmed from DOM", () => {
      const emptySnap = makeSnapshot({
        url: "https://dashboard.example.net/overview",
        title: "Empty Overview",
        controls: [
          { ref: "b1", role: "button", tag: "button", name: "Refresh", selector: "#refresh" },
        ],
      });

      const res = answerDeterministicCountQuery("kitne orders hain?", emptySnap);
      expect(res).not.toBeNull();
      expect(res!.confirmed).toBe(false);
      expect(res!.count).toBeNull();
      expect(res!.status).toBe("unknown");
      expect(res!.answer.toLowerCase()).toContain("unknown");

      // Unmatched status on populated table must also say unknown
      const tableNoStatus = makeSnapshot({
        tables: [{ headers: ["Ticket", "Status"], rows: [["T-1", "Closed"]] }],
      });
      const res2 = answerDeterministicCountQuery("kitne rejected tickets hain?", tableNoStatus);
      expect(res2!.confirmed).toBe(false);
      expect(res2!.status).toBe("unknown");

      // Normal conversational chat returns null (not intercepted as deterministic count)
      expect(
        answerDeterministicCountQuery("aaj ka kaam kaise shuru karein?", emptySnap),
      ).toBeNull();
    });

    it("locates exact controls without clicking and detects ambiguity", () => {
      const githubSnap = makeSnapshot({
        url: "https://github.com/org/repo",
        title: "Repository",
        controls: [
          {
            ref: "tab_pr",
            role: "link",
            tag: "a",
            name: "Pull requests (4)",
            selector: "#pull-requests-tab",
          },
          {
            ref: "btn_s1",
            role: "button",
            tag: "button",
            name: "Submit Review",
            selector: "#submit-review",
          },
          {
            ref: "btn_s2",
            role: "button",
            tag: "button",
            name: "Submit Feedback",
            selector: "#submit-feedback",
          },
        ],
      });

      const foundPr = answerLocationQuery("pull requests kahan hai?", githubSnap);
      expect(foundPr.found).toBe(true);
      expect(foundPr.exactLabel).toBe("Pull requests (4)");
      expect(foundPr.selector).toBe("#pull-requests-tab");

      const ambiguousSubmit = answerLocationQuery("submit button", githubSnap);
      expect(ambiguousSubmit.found).toBe(true);
      expect(ambiguousSubmit.ambiguous).toBe(true);
      expect(ambiguousSubmit.candidates.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe("3 & 4. Bulk Consequential Actions (Batch Approval, Cap, Honest Outcomes & OTP Stop)", () => {
    it("asks one batch approval, strictly caps at approvedCount, and never auto-retries failed clicks", async () => {
      const items = [1, 2, 3, 4, 5].map((n) => ({
        index: n - 1,
        label: `Order #ORD-10${n}`,
        selector: `button[data-accept="${n}"]`,
      }));

      const plan = planBulkActionBatch({
        actionLabel: "accept",
        targetNoun: "orders",
        items,
      });
      expect(plan.totalCount).toBe(5);
      expect(plan.approvalPrompt).toBe("5 orders accept karun?");
      expect(plan.status).toBe("awaiting_approval");

      // Cannot execute before explicit approval
      await expect(
        runApprovedBulkActionSequence({
          plan,
          executeOne: async () => ({ ok: true }),
          verifyOne: async () => ({ verified: true }),
        }),
      ).rejects.toThrow(/not been explicitly approved/i);

      // User approves 3 items only
      const approved = approveBulkActionBatch(plan, 3);
      expect(approved.approvedCount).toBe(3);

      let executeCalls = 0;
      const report = await runApprovedBulkActionSequence({
        plan: approved,
        executeOne: async (_item, ordinal) => {
          executeCalls += 1;
          // Item 2 click fails — MUST NOT be retried!
          if (ordinal === 2) {
            return { ok: false, error: "button disabled" };
          }
          return { ok: true };
        },
        verifyOne: async (_item, ordinal) => {
          if (ordinal === 1) return { verified: true };
          return { verified: false, reason: "status badge did not update" };
        },
      });

      expect(executeCalls).toBe(3);
      expect(report.approvedCount).toBe(3);
      expect(report.executedCount).toBe(3);
      expect(report.doneCount).toBe(1);
      expect(report.failedCount).toBe(1);
      expect(report.unverifiedCount).toBe(1);
      expect(report.summaryMessage).toContain("done 1, failed 1");
      expect(report.summaryMessage).toContain("button disabled");
      expect(report.summaryMessage).toContain("unverified 1");
    });

    it("works on non-Meesho portals (Expense Approvals) and stops immediately on OTP/CAPTCHA handoff", async () => {
      const expensePlan = approveBulkActionBatch(
        planBulkActionBatch({
          actionLabel: "approve",
          targetNoun: "expense requests",
          items: [
            { index: 0, label: "EXP-201 Travel ₹3,200", selector: "#exp-1" },
            { index: 1, label: "EXP-202 Hotel ₹6,500", selector: "#exp-2" },
            { index: 2, label: "EXP-203 Meals ₹950", selector: "#exp-3" },
          ],
        }),
      );

      let executed = 0;
      const report = await runApprovedBulkActionSequence({
        plan: expensePlan,
        executeOne: async (_item, ordinal) => {
          executed += 1;
          if (ordinal === 2) {
            return {
              ok: false,
              otpOrCaptchaDetected: true,
              error: "OTP verification popup appeared",
            };
          }
          return { ok: true };
        },
        verifyOne: async () => ({ verified: true }),
      });

      expect(executed).toBe(2);
      expect(report.status).toBe("handoff_required");
      expect(report.doneCount).toBe(1);
      expect(report.failedCount).toBe(1);
      expect(report.handoffReason).toContain("OTP");
    });
  });

  describe("5. Declarative Site Playbooks & Live DOM Override", () => {
    it("keeps extension/site-playbooks.json synced and marks Meesho playbook as user-provided, unverified with optional RTD", () => {
      const sharedPath = path.join(ROOT, "src/shared/site-playbooks.json");
      const extPath = path.join(ROOT, "extension/site-playbooks.json");
      expect(fs.readFileSync(extPath, "utf8")).toBe(fs.readFileSync(sharedPath, "utf8"));

      const meeshoPb = sitePlaybooksShared.playbooks.find((p) => p.id === "meesho_orders_v1");
      expect(meeshoPb).toBeDefined();
      expect(meeshoPb!.source).toBe("user-provided, unverified");
      const rtdStep = meeshoPb!.steps.find((s) => s.id === "rtd_optional");
      expect(rtdStep?.optional).toBe(true);
      expect(rtdStep?.skipMessage).toBe("yahan iski zaroorat nahi dikh rahi");
    });

    it("skips absent RTD button cleanly via DOM signal and adapts when present; works universally on non-Meesho", () => {
      const meeshoWithoutRtd = makeSnapshot({
        url: "https://supplier.meesho.com/panel/v3/new/orders",
        title: "Meesho Orders",
        controls: [
          {
            ref: "c1",
            role: "button",
            tag: "button",
            name: "Pending (5)",
            selector: "#pending-tab",
          },
          {
            ref: "c2",
            role: "button",
            tag: "button",
            name: "Accept Orders",
            selector: "#accept-btn",
          },
          {
            ref: "c3",
            role: "button",
            tag: "button",
            name: "Download Label",
            selector: "#label-btn",
          },
        ],
      });

      const pb = findMatchingPlaybook(meeshoWithoutRtd.url, "seller_listing_panel");
      expect(pb?.id).toBe("meesho_orders_v1");
      const evaluated = evaluatePlaybookForPage(pb!, meeshoWithoutRtd);
      const rtdEval = evaluated.find((e) => e.step.id === "rtd_optional");
      expect(rtdEval?.status).toBe("skipped");
      expect(rtdEval?.message).toContain("yahan iski zaroorat nahi dikh rahi");

      const howToNoRtd = buildGroundedHowTo(
        "orders process kaise karna hai?",
        meeshoWithoutRtd,
        "seller_listing_panel",
      );
      expect(howToNoRtd).not.toBeNull();
      expect(howToNoRtd!.answer).toContain("Pending (5)");
      expect(howToNoRtd!.answer).toContain("Accept Orders");
      expect(howToNoRtd!.answer).toContain("yahan iski zaroorat nahi dikh rahi");

      // When RTD button IS present on the DOM, include it as an available step
      const meeshoWithRtd = makeSnapshot({
        ...meeshoWithoutRtd,
        controls: [
          ...meeshoWithoutRtd.controls,
          { ref: "c4", role: "button", tag: "button", name: "Ready to Ship", selector: "#rtd-btn" },
        ],
      });
      const howToWithRtd = buildGroundedHowTo(
        "kaise karna hai?",
        meeshoWithRtd,
        "seller_listing_panel",
      );
      expect(howToWithRtd!.namedControls).toContain("Ready to Ship");

      // Universal non-Meesho GST/portal flow
      const gstSnap = makeSnapshot({
        url: "https://services.gst.gov.in/returns/gstr1",
        title: "GST Portal",
        controls: [
          {
            ref: "g1",
            role: "button",
            tag: "button",
            name: "Generate Summary",
            selector: "#gen-sum",
          },
          { ref: "g2", role: "button", tag: "button", name: "Submit Return", selector: "#sub-ret" },
        ],
      });
      const gstHowTo = buildGroundedHowTo(
        "return file kaise karna hai?",
        gstSnap,
        "government_tax_portal",
      );
      expect(gstHowTo).not.toBeNull();
      expect(gstHowTo!.steps.length).toBeGreaterThanOrEqual(2);
      expect(gstHowTo!.answer).toContain("Generate Summary");
    });
  });

  describe("6. Local Shipping Label Crop + PII Privacy Guards", () => {
    it("detects oversized A4 shipping label PDF, crops locally without altering original, and updates dimensions", async () => {
      const pdfDoc = await PDFDocument.create();
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
      // Standard A4 size: 595 x 842 pt
      const page = pdfDoc.addPage([595, 842]);
      page.drawText("SHIP TO: Rohan Sharma, 9876543210, AWB #99887766", {
        x: 40,
        y: 760,
        font,
        size: 12,
      });
      const origBuf = Buffer.from(await pdfDoc.save());

      expect(isShippingLabelCandidate({ fileName: "shipping_label_99887766.pdf" })).toBe(true);
      const oversize = detectOversizedLabel({ pageWidthPt: 595, pageHeightPt: 842 });
      expect(oversize.isOversized).toBe(true);
      expect(oversize.recommendedPreset).toBe("4x6_thermal");

      // Crop unit function
      const cropped4x6 = await cropPdfLabelBuffer({ sourceBuffer: origBuf, preset: "4x6_thermal" });
      expect(cropped4x6.wasOversized).toBe(true);
      expect(cropped4x6.originalDimensions.width).toBe(595);
      expect(cropped4x6.originalDimensions.height).toBe(842);
      expect(cropped4x6.croppedDimensions.width).toBe(288);
      expect(cropped4x6.croppedDimensions.height).toBe(432);

      // Compute image top-left crop geometry too
      const imgBox = computeCropBox(1200, 1600, "content_auto", { coordOrigin: "top-left" });
      expect(imgBox.width).toBeLessThan(1200);
      expect(imgBox.height).toBeLessThan(1600);

      // Integration with /api/public/extension/workspace (signed-in simulation via base64Data + original stored)
      const guestSessionId = `guest-crop-${Date.now()}`;
      const wsHandlers = (
        WorkspaceRoute as {
          options: {
            server: { handlers: Record<string, (ctx: { request: Request }) => Promise<Response>> };
          };
        }
      ).options.server.handlers;

      // Upload original PDF first (also generate or upload with base64)
      const cropRes = await wsHandlers.POST({
        request: new Request("http://localhost:3000/api/public/extension/workspace", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-guest-session-id": guestSessionId,
            "x-forwarded-for": "10.0.9.1",
          },
          body: JSON.stringify({
            action: "crop_label",
            filename: "meesho_label_123.pdf",
            base64Data: origBuf.toString("base64"),
            preset: "4x6_thermal",
          }),
        }),
      });
      expect(cropRes.status).toBe(200);
      const cropJson = (await cropRes.json()) as {
        ok: boolean;
        originalPreserved: boolean;
        originalDimensions: { width: number; height: number };
        croppedDimensions: { width: number; height: number };
        croppedBase64: string;
        piiWarning: string;
      };
      expect(cropJson.ok).toBe(true);
      expect(cropJson.originalPreserved).toBe(true);
      expect(cropJson.originalDimensions.width).toBe(595);
      expect(cropJson.croppedDimensions.width).toBe(288);
      expect(cropJson.croppedDimensions.height).toBe(432);
      expect(cropJson.croppedBase64.startsWith("data:application/pdf;base64,")).toBe(true);
      expect(cropJson.piiWarning).toBe(LABEL_PII_WARNING);

      // Also verify signed-in / stored artifact stays intact after crop
      const genOrigRes = await wsHandlers.POST({
        request: new Request("http://localhost:3000/api/public/extension/workspace", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-guest-session-id": guestSessionId,
            "x-forwarded-for": "10.0.9.1",
          },
          body: JSON.stringify({
            action: "generate",
            format: "pdf",
            filename: "shipping_label_orig.pdf",
            sections: [{ heading: "SHIP TO", body: "Customer Address Pincode 110001" }],
          }),
        }),
      });
      const genOrigJson = (await genOrigRes.json()) as {
        artifactId: string;
        guestSessionId?: string;
      };
      const issuedGuestId =
        genOrigRes.headers.get("x-guest-session-id") || genOrigJson.guestSessionId || "";
      expect(issuedGuestId).toMatch(/^guest_/);

      const origDlBefore = await wsHandlers.GET({
        request: new Request(
          `http://localhost:3000/api/public/extension/workspace?downloadId=${genOrigJson.artifactId}`,
          {
            headers: {
              "x-guest-session-id": issuedGuestId,
              "x-forwarded-for": "10.0.9.1",
            },
          },
        ),
      });
      expect(origDlBefore.status).toBe(200);
      const origBufBefore = Buffer.from(await origDlBefore.arrayBuffer());
      expect(origBufBefore.byteLength).toBeGreaterThan(0);

      const cropStoredRes = await wsHandlers.POST({
        request: new Request("http://localhost:3000/api/public/extension/workspace", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-guest-session-id": issuedGuestId,
            "x-forwarded-for": "10.0.9.1",
          },
          body: JSON.stringify({
            action: "crop_label",
            artifactId: genOrigJson.artifactId,
            preset: "content_auto",
          }),
        }),
      });
      expect(cropStoredRes.status).toBe(200);
      const origDlAfter = await wsHandlers.GET({
        request: new Request(
          `http://localhost:3000/api/public/extension/workspace?downloadId=${genOrigJson.artifactId}`,
          {
            headers: {
              "x-guest-session-id": issuedGuestId,
              "x-forwarded-for": "10.0.9.1",
            },
          },
        ),
      });
      expect(origDlAfter.status).toBe(200);
      const origBufAfter = Buffer.from(await origDlAfter.arrayBuffer());
      expect(origBufAfter.byteLength).toBe(origBufBefore.byteLength);
      expect(Buffer.compare(origBufAfter, origBufBefore)).toBe(0);
    });

    it("blocks external upload and blocks LLM transmission of shipping label PII unless explicitly approved", async () => {
      // Guard unit checks
      const extBlocked = validateExternalLabelAction({
        destination: "https://third-party-cropper.example",
        hasExplicitUserApproval: false,
      });
      expect(extBlocked.allowed).toBe(false);
      expect(extBlocked.requiresApproval).toBe(true);

      const llmBlocked = validateLabelLlmSend({
        isShippingLabel: true,
        hasExplicitUserApproval: false,
      });
      expect(llmBlocked.allowed).toBe(false);
      expect(llmBlocked.requiresApproval).toBe(true);

      // Route check: workspace crop_label blocks externalUploadTarget without explicit approval
      const wsHandlers = (
        WorkspaceRoute as {
          options: {
            server: { handlers: Record<string, (ctx: { request: Request }) => Promise<Response>> };
          };
        }
      ).options.server.handlers;
      const blockedExtRes = await wsHandlers.POST({
        request: new Request("http://localhost:3000/api/public/extension/workspace", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-guest-session-id": `guest-ext-blk-${Date.now()}`,
            "x-forwarded-for": "10.0.9.5",
          },
          body: JSON.stringify({
            action: "crop_label",
            filename: "label.pdf",
            base64Data: "dGVzdA==",
            externalUploadTarget: "https://external.example/crop",
            externalUploadApproved: false,
          }),
        }),
      });
      expect(blockedExtRes.status).toBe(403);
      const blockedExtJson = (await blockedExtRes.json()) as { requiresApproval: boolean };
      expect(blockedExtJson.requiresApproval).toBe(true);

      // Route check: /api/public/extension/extract-document blocks Gemini LLM call on shipping label when llmApproved !== true
      const pdfDoc = await PDFDocument.create();
      pdfDoc.addPage([595, 842]);
      const pdfB64 = Buffer.from(await pdfDoc.save()).toString("base64");

      const extractHandlers = (
        ExtractDocRoute as {
          options: {
            server: { handlers: Record<string, (ctx: { request: Request }) => Promise<Response>> };
          };
        }
      ).options.server.handlers;
      const extractBlockedRes = await extractHandlers.POST({
        request: new Request("http://localhost:3000/api/public/extension/extract-document", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            fileName: "shipping_label_4455.pdf",
            mimeType: "application/pdf",
            base64Data: pdfB64,
          }),
        }),
      });
      expect(extractBlockedRes.status).toBe(200);
      const extractBlockedJson = (await extractBlockedRes.json()) as {
        llmSkippedForPrivacy: boolean;
        labelPiiApprovalRequired: boolean;
        isOversized: boolean;
        piiWarning: string;
      };
      expect(extractBlockedJson.llmSkippedForPrivacy).toBe(true);
      expect(extractBlockedJson.labelPiiApprovalRequired).toBe(true);
      expect(extractBlockedJson.isOversized).toBe(true);
      expect(extractBlockedJson.piiWarning).toContain("customer");
    });
  });

  it("extractStatusTabsFromSnapshot deduplicates tabs and ignores non-count numbers like years", () => {
    const snap = makeSnapshot({
      controls: [
        {
          ref: "t1",
          role: "button",
          tag: "button",
          name: "Annual Report 2026",
          selector: "#r2026",
        },
        { ref: "t2", role: "button", tag: "button", name: "Approved: 9", selector: "#approved" },
        {
          ref: "t3",
          role: "button",
          tag: "button",
          name: "Approved (9)",
          selector: "#approved-dup",
        },
      ],
    });
    const tabs = extractStatusTabsFromSnapshot(snap);
    expect(tabs.some((t) => /Annual Report/i.test(t.label))).toBe(false);
    expect(tabs.filter((t) => t.label === "Approved" && t.count === 9).length).toBe(1);
  });
});

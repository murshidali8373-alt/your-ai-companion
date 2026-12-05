/**
 * UNIVERSAL GOAL -> PLAN -> PER-ACTION APPROVAL -> VERIFY LIFECYCLE (Task 2 & Task 5)
 *
 * Enforces:
 * 1. Draft preview before action ("Isko bhej doon / bhar doon?").
 * 2. Strict per-action approval: approving Fill NEVER auto-approves Send/Submit.
 * 3. Single-use approval consumption ("Send kar do" approves THAT ONE send only).
 * 4. Honest post-action verification: if read-back or DOM/outcome observation cannot confirm,
 *    status MUST be "unverified" (never fake "sent"/"done").
 * 5. Cross-tab / cross-site transfer guard: never copy data between origins unless explicitly requested.
 */

import type { PageContextType } from "./page-context-classifier";

export type UniversalDraftKind = "prompt" | "reply" | "question" | "form_values" | "action";
export type ApprovalScope =
  "fill_only" | "send_only" | "fill_and_send" | "submit" | "execute_action";
export type ApprovalActionType = "fill" | "send" | "submit" | "execute";

export interface UniversalPendingApproval {
  approvalId: string;
  kind: UniversalDraftKind;
  scope: ApprovalScope;
  pageUrl: string;
  contextType: PageContextType;
  summaryText: string;
  draftText?: string | undefined;
  targetField?: string | null | undefined;
  targetSelector?: string | null | undefined;
  sendButtonText?: string | null | undefined;
  sendButtonSelector?: string | null | undefined;
  fields?: Record<string, string> | null | undefined;
  createdAt: string;
  approvedForExecution: boolean;
  consumed: boolean;
}

export interface ApprovalTransitionResult {
  pending: UniversalPendingApproval;
  allowed: boolean;
  reason?: string;
}

export type VerificationStatus = "verified" | "unverified" | "failed";

export interface ActionVerificationResult {
  status: VerificationStatus;
  verified: boolean;
  detail: string;
  expectedValue?: string;
  actualValue?: string;
}

export interface CrossTabGuardResult {
  allowed: boolean;
  crossOrigin: boolean;
  reason?: string;
}

export function createUniversalPendingApproval(params: {
  kind: UniversalDraftKind;
  scope?: ApprovalScope;
  pageUrl: string;
  contextType: PageContextType;
  summaryText: string;
  draftText?: string;
  targetField?: string | null;
  targetSelector?: string | null;
  sendButtonText?: string | null;
  sendButtonSelector?: string | null;
  fields?: Record<string, string> | null;
}): UniversalPendingApproval {
  return {
    approvalId: `apr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    kind: params.kind,
    scope: params.scope ?? "fill_only",
    pageUrl: params.pageUrl,
    contextType: params.contextType,
    summaryText: params.summaryText,
    draftText: params.draftText,
    targetField: params.targetField ?? null,
    targetSelector: params.targetSelector ?? null,
    sendButtonText: params.sendButtonText ?? null,
    sendButtonSelector: params.sendButtonSelector ?? null,
    fields: params.fields ?? null,
    createdAt: new Date().toISOString(),
    approvedForExecution: false,
    consumed: false,
  };
}

/**
 * Grants explicit user approval for the current pending item.
 * Approving "fill" sets scope="fill_only" (cannot send).
 * Approving "send" or "fill_and_send" requires explicit choice.
 */
export function grantApprovalDecision(
  pending: UniversalPendingApproval,
  decision: "approve_fill" | "approve_send" | "approve_fill_and_send" | "approve_action",
): UniversalPendingApproval {
  if (pending.consumed) {
    throw new Error(
      "Cannot approve an already consumed approval token. Create a new pending action.",
    );
  }
  let nextScope: ApprovalScope = pending.scope;
  if (decision === "approve_fill") nextScope = "fill_only";
  else if (decision === "approve_send") nextScope = "send_only";
  else if (decision === "approve_fill_and_send") nextScope = "fill_and_send";
  else if (decision === "approve_action") {
    nextScope = pending.scope === "submit" ? "submit" : "execute_action";
  }

  return {
    ...pending,
    scope: nextScope,
    approvedForExecution: true,
  };
}

/**
 * Consumes a pending approval for ONE single execution.
 * Guarantees per-action approval: once consumed, any future send/fill MUST request fresh approval.
 */
export function consumeSingleUseApproval(
  pending: UniversalPendingApproval | null | undefined,
  requestedAction: ApprovalActionType,
  currentPageUrl?: string,
): ApprovalTransitionResult {
  if (!pending) {
    return {
      pending: createUniversalPendingApproval({
        kind: "action",
        scope: "fill_only",
        pageUrl: currentPageUrl || "",
        contextType: "unknown",
        summaryText: "No pending approval",
      }),
      allowed: false,
      reason: "No pending user approval exists for this action.",
    };
  }
  if (!pending.approvedForExecution) {
    return {
      pending,
      allowed: false,
      reason: "Action has not been explicitly approved by the user yet.",
    };
  }
  if (pending.consumed) {
    return {
      pending,
      allowed: false,
      reason:
        "Approval was already used for a single action. Request fresh approval for another action.",
    };
  }
  if (
    currentPageUrl &&
    pending.pageUrl &&
    safeOrigin(currentPageUrl) &&
    safeOrigin(pending.pageUrl) &&
    safeOrigin(currentPageUrl) !== safeOrigin(pending.pageUrl)
  ) {
    return {
      pending,
      allowed: false,
      reason: "Page origin changed since approval was drafted; fresh approval is required.",
    };
  }

  // Enforce scope boundaries strictly
  if (requestedAction === "send" || requestedAction === "submit") {
    const canSend =
      pending.scope === "send_only" ||
      pending.scope === "fill_and_send" ||
      pending.scope === "submit";
    if (!canSend) {
      return {
        pending,
        allowed: false,
        reason: `Current approval only covers "${pending.scope}". Explicit approval is required before sending/submitting.`,
      };
    }
  } else if (requestedAction === "fill") {
    const canFill = pending.scope === "fill_only" || pending.scope === "fill_and_send";
    if (!canFill) {
      return {
        pending,
        allowed: false,
        reason: `Current approval scope "${pending.scope}" does not authorize filling.`,
      };
    }
  }

  return {
    pending: {
      ...pending,
      consumed: true,
    },
    allowed: true,
  };
}

/**
 * Transitions from verified fill into a fresh unapproved send prompt.
 */
export function createFollowUpSendApproval(
  previousFill: UniversalPendingApproval,
): UniversalPendingApproval {
  return createUniversalPendingApproval({
    kind: previousFill.kind,
    scope: "send_only",
    pageUrl: previousFill.pageUrl,
    contextType: previousFill.contextType,
    summaryText: `Value filled and verified. Send via "${previousFill.sendButtonText || "Send / Submit"}"?`,
    draftText: previousFill.draftText,
    targetField: previousFill.targetField,
    targetSelector: previousFill.targetSelector,
    sendButtonText: previousFill.sendButtonText,
    sendButtonSelector: previousFill.sendButtonSelector,
  });
}

function normalizeForReadback(val: unknown): string {
  return String(val ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/\s+/g, " ")
    .trim();
}

export function evaluateFillVerification(params: {
  expectedValue: string;
  actualValue: string | null | undefined;
  readBackAvailable: boolean;
}): ActionVerificationResult {
  if (
    !params.readBackAvailable ||
    params.actualValue === undefined ||
    params.actualValue === null
  ) {
    return {
      status: "unverified",
      verified: false,
      detail:
        "Field write attempted, but read-back verification could not confirm the live value (unverified).",
      expectedValue: params.expectedValue,
    };
  }
  const exp = normalizeForReadback(params.expectedValue);
  const act = normalizeForReadback(params.actualValue);
  if (exp === act) {
    return {
      status: "verified",
      verified: true,
      detail: "Field value verified via DOM read-back.",
      expectedValue: params.expectedValue,
      actualValue: params.actualValue,
    };
  }
  return {
    status: "unverified",
    verified: false,
    detail: `Read-back mismatch (expected "${exp.slice(0, 60)}", got "${act.slice(0, 60)}") — unverified.`,
    expectedValue: params.expectedValue,
    actualValue: params.actualValue,
  };
}

export function evaluateSendOrSubmitVerification(params: {
  clickSucceeded: boolean;
  urlChanged?: boolean;
  domMutated?: boolean;
  inputCleared?: boolean;
  newResponseText?: string | null;
  errorFeedback?: string | null;
}): ActionVerificationResult {
  if (!params.clickSucceeded) {
    return {
      status: "failed",
      verified: false,
      detail: params.errorFeedback || "Send/Submit click did not execute.",
    };
  }
  if (params.errorFeedback) {
    return {
      status: "unverified",
      verified: false,
      detail: `Page reported warning/error after click: ${params.errorFeedback} (unverified).`,
    };
  }
  const hasObservedOutcome = Boolean(
    params.urlChanged ||
    params.domMutated ||
    params.inputCleared ||
    (params.newResponseText && params.newResponseText.trim().length > 0),
  );
  if (!hasObservedOutcome) {
    return {
      status: "unverified",
      verified: false,
      detail:
        "Clicked Send/Submit, but no page change, message append, or input clear could be confirmed (unverified).",
    };
  }
  return {
    status: "verified",
    verified: true,
    detail: "Send/Submit confirmed via observed page state change.",
  };
}

function safeOrigin(url: string): string {
  try {
    return new URL(url).origin.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Cross-tab / cross-site data transfer guard (Task 5).
 * Blocks copying data from one site/tab to another unless user explicitly requested cross-site transfer.
 */
export function checkCrossTabTransferGuard(params: {
  sourceUrl?: string | null;
  targetUrl?: string | null;
  userRequestedTransfer?: boolean;
}): CrossTabGuardResult {
  const srcOrigin = params.sourceUrl ? safeOrigin(params.sourceUrl) : "";
  const dstOrigin = params.targetUrl ? safeOrigin(params.targetUrl) : "";
  if (!srcOrigin || !dstOrigin || srcOrigin === dstOrigin) {
    return { allowed: true, crossOrigin: false };
  }
  if (params.userRequestedTransfer) {
    return { allowed: true, crossOrigin: true };
  }
  return {
    allowed: false,
    crossOrigin: true,
    reason: `Cross-site data guard: Blocked copying data from ${srcOrigin} to ${dstOrigin} without explicit user request.`,
  };
}

export const CONSEQUENTIAL_TARGET_RE =
  /\b(?:send|submit|publish|pay|delete|purchase|buy|checkout|remove\s+account|place\s*order|confirm\s*order|confirm\s*payment|file\s*return|transfer|wire)\b|bhej\s*do|bhejo/i;

export const CONSEQUENTIAL_ACTION_TYPES = new Set([
  "send",
  "submit",
  "publish",
  "pay",
  "delete",
  "purchase",
  "click_submit",
  "click_delete",
  "send_message",
]);

export function isConsequentialActionOrTarget(params: {
  actionType?: string | null;
  targetText?: string | null;
  selector?: string | null;
}): boolean {
  const act = String(params.actionType || "")
    .toLowerCase()
    .trim();
  if (CONSEQUENTIAL_ACTION_TYPES.has(act)) return true;
  const combined = `${params.targetText || ""} ${params.selector || ""}`.trim();
  return CONSEQUENTIAL_TARGET_RE.test(combined);
}

export interface TargetSafetyGateResult {
  allowed: boolean;
  mustAsk: boolean;
  isConsequential: boolean;
  reason: string | null;
}

/**
 * Safety Gate 1(a):
 * A low-confidence or ambiguous target match must NEVER trigger a consequential action
 * (send / submit / publish / pay / delete / etc.). It must pause and ask the user.
 */
export function evaluateTargetSafetyGate(params: {
  actionType?: string | null;
  targetText?: string | null;
  selector?: string | null;
  confidence?: "high" | "medium" | "low" | string | null;
  lowConfidenceTarget?: boolean;
  ambiguous?: boolean;
  candidateCount?: number | null;
  topScore?: number | null;
  secondScore?: number | null;
}): TargetSafetyGateResult {
  const isConsequential = isConsequentialActionOrTarget({
    actionType: params.actionType,
    targetText: params.targetText,
    selector: params.selector,
  });

  const hasLowScore =
    typeof params.topScore === "number" && Number.isFinite(params.topScore) && params.topScore < 65;
  const hasNarrowMargin =
    typeof params.topScore === "number" &&
    typeof params.secondScore === "number" &&
    Number.isFinite(params.topScore) &&
    Number.isFinite(params.secondScore) &&
    params.secondScore > 0 &&
    params.topScore - params.secondScore < 15;
  const multipleCandidates = typeof params.candidateCount === "number" && params.candidateCount > 1;
  const isUncertain =
    Boolean(params.lowConfidenceTarget) ||
    Boolean(params.ambiguous) ||
    params.confidence === "low" ||
    hasLowScore ||
    hasNarrowMargin;

  if (isConsequential && (isUncertain || multipleCandidates)) {
    return {
      allowed: false,
      mustAsk: true,
      isConsequential: true,
      reason:
        "Low-confidence or ambiguous target detected for a consequential action (send/submit/publish/pay/delete). Ask the user for clarification/confirmation before proceeding.",
    };
  }

  if (params.ambiguous || (Boolean(params.lowConfidenceTarget) && params.actionType !== "point")) {
    return {
      allowed: false,
      mustAsk: true,
      isConsequential,
      reason: "Target match is ambiguous or low-confidence; clarification required.",
    };
  }

  return {
    allowed: true,
    mustAsk: false,
    isConsequential,
    reason: null,
  };
}

export interface BoundApprovalNonceRecord {
  approvalId: string;
  actionHash: string;
  targetSelector: string | null;
  countLimit: number;
  pageOrigin: string;
  consumed: boolean;
  consumedAt?: string | undefined;
  createdAt: string;
}

const consumedNonceRegistry = new Map<string, BoundApprovalNonceRecord>();

export function computeApprovalActionHash(params: {
  actionType: string;
  targetSelector?: string | null;
  draftText?: string | null;
  countLimit?: number;
}): string {
  const raw = `${String(params.actionType || "").toLowerCase()}|${String(params.targetSelector || "")}|${String(params.draftText || "").slice(0, 120)}|${Number(params.countLimit ?? 1)}`;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `ah_${(h >>> 0).toString(36)}`;
}

export function bindApprovalNonce(params: {
  approvalId: string;
  actionType: string;
  targetSelector?: string | null;
  draftText?: string | null;
  countLimit?: number;
  pageUrl?: string | null;
}): BoundApprovalNonceRecord {
  const record: BoundApprovalNonceRecord = {
    approvalId: params.approvalId,
    actionHash: computeApprovalActionHash(params),
    targetSelector: params.targetSelector ?? null,
    countLimit: Math.max(1, Number(params.countLimit ?? 1)),
    pageOrigin: params.pageUrl ? safeOrigin(params.pageUrl) : "",
    consumed: false,
    createdAt: new Date().toISOString(),
  };
  consumedNonceRegistry.set(params.approvalId, record);
  if (consumedNonceRegistry.size > 200) {
    const oldest = consumedNonceRegistry.keys().next().value;
    if (oldest) consumedNonceRegistry.delete(oldest);
  }
  return record;
}

export function isApprovalNonceConsumed(approvalId: string): boolean {
  return Boolean(consumedNonceRegistry.get(approvalId)?.consumed);
}

export function verifyAndConsumeApprovalNonce(params: {
  approvalId: string;
  actionType: string;
  targetSelector?: string | null;
  draftText?: string | null;
  requestedCount?: number;
  pageUrl?: string | null;
}): { allowed: boolean; reason?: string; record?: BoundApprovalNonceRecord } {
  const existing = consumedNonceRegistry.get(params.approvalId);
  if (!existing) {
    return { allowed: false, reason: "Unknown or expired approval nonce." };
  }
  if (existing.consumed) {
    return {
      allowed: false,
      reason: "Approval nonce already consumed — replay rejected. Fresh user approval is required.",
      record: existing,
    };
  }
  if (
    params.pageUrl &&
    existing.pageOrigin &&
    safeOrigin(params.pageUrl) &&
    safeOrigin(params.pageUrl) !== existing.pageOrigin
  ) {
    return {
      allowed: false,
      reason: "Origin changed since approval was issued — replay rejected.",
      record: existing,
    };
  }
  const requestedCount = Math.max(1, Number(params.requestedCount ?? 1));
  if (requestedCount > existing.countLimit) {
    return {
      allowed: false,
      reason: `Requested execution count (${requestedCount}) exceeds approved limit (${existing.countLimit}).`,
      record: existing,
    };
  }
  if (
    existing.targetSelector &&
    params.targetSelector &&
    existing.targetSelector !== params.targetSelector
  ) {
    return {
      allowed: false,
      reason: "Target selector mismatch for approval nonce.",
      record: existing,
    };
  }
  const recomputedHash = computeApprovalActionHash({
    actionType: params.actionType,
    targetSelector: params.targetSelector ?? existing.targetSelector,
    draftText: params.draftText,
    countLimit: existing.countLimit,
  });
  if (params.actionType && recomputedHash !== existing.actionHash) {
    return {
      allowed: false,
      reason: "Action payload hash mismatch — approval cannot be transferred to altered content.",
      record: existing,
    };
  }
  const updated: BoundApprovalNonceRecord = {
    ...existing,
    consumed: true,
    consumedAt: new Date().toISOString(),
  };
  consumedNonceRegistry.set(params.approvalId, updated);
  return { allowed: true, record: updated };
}

export function clearApprovalNonceRegistryForTests(): void {
  consumedNonceRegistry.clear();
}

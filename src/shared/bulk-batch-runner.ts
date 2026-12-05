/**
 * Bulk Paginated Batch Runner & /ask Rate-Limit Pacer (Launch Readiness 7).
 *
 * Ensures large pages (e.g., 50+ listings across pagination or rows) run in visible batches
 * without hitting /ask 60 req/min rate limits, and report exact early-stop reasons honestly.
 */

export const ASK_RATE_LIMIT_RPM = 60;

export type BulkStopReason =
  | "completed_all"
  | "stopped_by_user"
  | "rate_limited"
  | "no_more_pages"
  | "page_unchanged"
  | "max_batches_reached"
  | "error";

export interface BulkBatchProgress {
  phase: "collecting" | "processing" | "paginating" | "waiting_rate_limit" | "stopped" | "done";
  pageNumber: number;
  batchIndex: number;
  totalProcessed: number;
  totalDiscovered: number;
  percent: number;
  message: string;
}

export interface BulkPageFetchResult<T> {
  items: T[];
  hasNextPage: boolean;
  pageFingerprint?: string | null;
}

export interface BulkBatchRunResult<R> {
  completedAll: boolean;
  stopReason: BulkStopReason;
  stopMessage: string;
  pagesVisited: number;
  batchesCompleted: number;
  totalDiscovered: number;
  totalProcessed: number;
  results: R[];
  retryAfterSeconds?: number | null;
}

export interface RateLimitDecision {
  allowedNow: boolean;
  waitMs: number;
  usedInWindow: number;
  limitPerMinute: number;
}

/**
 * Rolling 60-second request pacer aligned with `/api/public/extension/ask` limit (60 req/min).
 */
export class RateLimitPacer {
  private readonly timestamps: number[] = [];
  private cooldownUntilMs = 0;

  constructor(
    private readonly limitPerMinute: number = ASK_RATE_LIMIT_RPM,
    private readonly windowMs: number = 60_000,
    private readonly nowFn: () => number = () => Date.now(),
  ) {}

  private prune(now: number): void {
    const cutoff = now - this.windowMs;
    while (this.timestamps.length > 0 && this.timestamps[0]! <= cutoff) {
      this.timestamps.shift();
    }
  }

  check(): RateLimitDecision {
    const now = this.nowFn();
    this.prune(now);
    if (this.cooldownUntilMs > now) {
      return {
        allowedNow: false,
        waitMs: this.cooldownUntilMs - now,
        usedInWindow: this.timestamps.length,
        limitPerMinute: this.limitPerMinute,
      };
    }
    if (this.timestamps.length >= this.limitPerMinute) {
      const oldest = this.timestamps[0]!;
      const waitMs = Math.max(50, oldest + this.windowMs - now);
      return {
        allowedNow: false,
        waitMs,
        usedInWindow: this.timestamps.length,
        limitPerMinute: this.limitPerMinute,
      };
    }
    return {
      allowedNow: true,
      waitMs: 0,
      usedInWindow: this.timestamps.length,
      limitPerMinute: this.limitPerMinute,
    };
  }

  recordRequest(): void {
    const now = this.nowFn();
    this.prune(now);
    this.timestamps.push(now);
  }

  applyServerRateLimit(retryAfterSeconds: number): void {
    const secs =
      Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0 ? retryAfterSeconds : 10;
    this.cooldownUntilMs = Math.max(this.cooldownUntilMs, this.nowFn() + secs * 1000);
  }
}

export async function runBulkPaginatedBatches<T, R>(options: {
  batchSize?: number;
  maxBatches?: number;
  maxPages?: number;
  rateLimitRpm?: number;
  maxRateLimitWaitMs?: number;
  fetchPage: (pageNumber: number) => Promise<BulkPageFetchResult<T>>;
  advancePage?: (pageNumber: number) => Promise<{ ok: boolean; reason?: string }>;
  processBatch: (
    items: T[],
    meta: { pageNumber: number; batchIndex: number; offset: number },
  ) => Promise<{
    results: R[];
    rateLimited?: boolean;
    retryAfterSeconds?: number | null;
    error?: string | null;
  }>;
  getItemKey?: (item: T) => string;
  isStopped?: () => boolean;
  onProgress?: (progress: BulkBatchProgress) => void;
  sleepFn?: (ms: number) => Promise<void>;
  nowFn?: () => number;
}): Promise<BulkBatchRunResult<R>> {
  const batchSize = Math.max(1, Math.min(50, options.batchSize ?? 10));
  const maxBatches = Math.max(1, options.maxBatches ?? 50);
  const maxPages = Math.max(1, options.maxPages ?? 25);
  const maxRateLimitWaitMs = Math.max(0, options.maxRateLimitWaitMs ?? 5000);
  const sleepFn = options.sleepFn ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const pacer = new RateLimitPacer(
    options.rateLimitRpm ?? ASK_RATE_LIMIT_RPM,
    60_000,
    options.nowFn,
  );

  const seenItemKeys = new Set<string>();
  const allResults: R[] = [];
  let pagesVisited = 0;
  let batchesCompleted = 0;
  let totalDiscovered = 0;
  let totalProcessed = 0;
  let prevFingerprint: string | null = null;
  let stopReason: BulkStopReason = "completed_all";
  let stopMessage = "Completed all available items.";
  let lastRetryAfter: number | null = null;

  const emit = (progress: BulkBatchProgress) => {
    try {
      options.onProgress?.(progress);
    } catch {
      // Non-fatal progress listener error
    }
  };

  for (let pageNumber = 1; pageNumber <= maxPages; pageNumber++) {
    if (options.isStopped?.()) {
      stopReason = "stopped_by_user";
      stopMessage = `Stopped by user after processing ${totalProcessed} item(s).`;
      break;
    }

    emit({
      phase: "collecting",
      pageNumber,
      batchIndex: batchesCompleted,
      totalProcessed,
      totalDiscovered,
      percent:
        totalDiscovered > 0
          ? Math.min(95, Math.round((totalProcessed / totalDiscovered) * 100))
          : 5,
      message: `Reading page ${pageNumber}…`,
    });

    const pageRes = await options.fetchPage(pageNumber);
    pagesVisited = pageNumber;

    const fingerprint =
      pageRes.pageFingerprint ??
      JSON.stringify(
        (pageRes.items || []).map((it, idx) =>
          options.getItemKey ? options.getItemKey(it) : `${idx}:${String(it)}`,
        ),
      );

    if (pageNumber > 1 && prevFingerprint && fingerprint === prevFingerprint) {
      stopReason = "page_unchanged";
      stopMessage = `Stopped early on page ${pageNumber}: page content did not change after pagination (${totalProcessed} processed).`;
      break;
    }
    prevFingerprint = fingerprint;

    const freshItems: T[] = [];
    for (const item of pageRes.items || []) {
      const k = options.getItemKey ? options.getItemKey(item) : JSON.stringify(item);
      if (!seenItemKeys.has(k)) {
        seenItemKeys.add(k);
        freshItems.push(item);
      }
    }
    totalDiscovered += freshItems.length;

    if (freshItems.length === 0 && !pageRes.hasNextPage) {
      stopReason = totalProcessed > 0 ? "no_more_pages" : "completed_all";
      stopMessage =
        totalProcessed > 0
          ? `Reached last page (page ${pageNumber}); processed ${totalProcessed} item(s).`
          : "No items found to process on this page.";
      break;
    }

    for (let offset = 0; offset < freshItems.length; offset += batchSize) {
      if (options.isStopped?.()) {
        stopReason = "stopped_by_user";
        stopMessage = `Stopped by user after processing ${totalProcessed} of ${totalDiscovered} item(s).`;
        break;
      }

      if (batchesCompleted >= maxBatches) {
        stopReason = "max_batches_reached";
        stopMessage = `Reached safe batch limit (${maxBatches} batches, ${totalProcessed} item(s) processed). Say "continue" to process remaining items.`;
        break;
      }

      const decision = pacer.check();
      if (!decision.allowedNow) {
        if (decision.waitMs > maxRateLimitWaitMs) {
          const waitSec = Math.ceil(decision.waitMs / 1000);
          lastRetryAfter = waitSec;
          stopReason = "rate_limited";
          stopMessage = `Paused due to rate limit (${decision.usedInWindow}/${decision.limitPerMinute} req/min). Retry after ${waitSec}s — ${totalProcessed} item(s) processed so far.`;
          break;
        }
        emit({
          phase: "waiting_rate_limit",
          pageNumber,
          batchIndex: batchesCompleted,
          totalProcessed,
          totalDiscovered,
          percent:
            totalDiscovered > 0
              ? Math.min(98, Math.round((totalProcessed / totalDiscovered) * 100))
              : 10,
          message: `Pacing request to respect ${pacer["limitPerMinute"]} req/min limit…`,
        });
        await sleepFn(decision.waitMs);
      }

      const slice = freshItems.slice(offset, offset + batchSize);
      const batchIndex = batchesCompleted + 1;
      emit({
        phase: "processing",
        pageNumber,
        batchIndex,
        totalProcessed,
        totalDiscovered,
        percent:
          totalDiscovered > 0
            ? Math.min(99, Math.round((totalProcessed / totalDiscovered) * 100))
            : 20,
        message: `Processing batch ${batchIndex} (page ${pageNumber}: ${slice.length} item(s), ${totalProcessed}/${totalDiscovered} done)…`,
      });

      pacer.recordRequest();
      const batchRes = await options.processBatch(slice, { pageNumber, batchIndex, offset });

      if (batchRes.rateLimited) {
        const retrySec = Number(batchRes.retryAfterSeconds) || 15;
        lastRetryAfter = retrySec;
        pacer.applyServerRateLimit(retrySec);
        stopReason = "rate_limited";
        stopMessage = `Server rate limit reached (429). Retry after ${retrySec}s. Processed ${totalProcessed} item(s) before stopping.`;
        break;
      }

      if (batchRes.error) {
        stopReason = "error";
        stopMessage = `Stopped on batch ${batchIndex}: ${batchRes.error} (${totalProcessed} item(s) processed).`;
        break;
      }

      const resList = Array.isArray(batchRes.results) ? batchRes.results : [];
      allResults.push(...resList);
      totalProcessed += slice.length;
      batchesCompleted += 1;

      emit({
        phase: "processing",
        pageNumber,
        batchIndex,
        totalProcessed,
        totalDiscovered,
        percent:
          totalDiscovered > 0
            ? Math.min(99, Math.round((totalProcessed / totalDiscovered) * 100))
            : 50,
        message: `Batch ${batchIndex} done (${totalProcessed}/${totalDiscovered} processed).`,
      });
    }

    if (stopReason !== "completed_all") {
      break;
    }

    if (!pageRes.hasNextPage) {
      stopReason = "completed_all";
      stopMessage = `Completed all ${totalProcessed} item(s) across ${pagesVisited} page(s) in ${batchesCompleted} batch(es).`;
      break;
    }

    if (pageNumber >= maxPages) {
      stopReason = "max_batches_reached";
      stopMessage = `Reached max page cap (${maxPages} pages, ${totalProcessed} item(s) processed).`;
      break;
    }

    if (options.isStopped?.()) {
      stopReason = "stopped_by_user";
      stopMessage = `Stopped by user before opening page ${pageNumber + 1} (${totalProcessed} item(s) processed).`;
      break;
    }

    if (!options.advancePage) {
      stopReason = "no_more_pages";
      stopMessage = `Processed ${totalProcessed} item(s) on page ${pageNumber}; automatic pagination callback not provided.`;
      break;
    }

    emit({
      phase: "paginating",
      pageNumber: pageNumber + 1,
      batchIndex: batchesCompleted,
      totalProcessed,
      totalDiscovered,
      percent:
        totalDiscovered > 0
          ? Math.min(98, Math.round((totalProcessed / totalDiscovered) * 100))
          : 80,
      message: `Moving to page ${pageNumber + 1}…`,
    });

    const nextRes = await options.advancePage(pageNumber);
    if (!nextRes.ok) {
      stopReason = "no_more_pages";
      stopMessage =
        nextRes.reason ||
        `Stopped after page ${pageNumber}: no next page available (${totalProcessed} item(s) processed).`;
      break;
    }
  }

  emit({
    phase: stopReason === "completed_all" ? "done" : "stopped",
    pageNumber: pagesVisited,
    batchIndex: batchesCompleted,
    totalProcessed,
    totalDiscovered,
    percent:
      stopReason === "completed_all"
        ? 100
        : Math.min(99, Math.round((totalProcessed / Math.max(1, totalDiscovered)) * 100)),
    message: stopMessage,
  });

  return {
    completedAll: stopReason === "completed_all",
    stopReason,
    stopMessage,
    pagesVisited,
    batchesCompleted,
    totalDiscovered,
    totalProcessed,
    results: allResults,
    retryAfterSeconds: lastRetryAfter,
  };
}

// ============================================================================
// SEQUENTIAL CONSEQUENTIAL BULK ACTION STATE MACHINE (Approve once -> execute & verify)
// ============================================================================

export interface BulkActionItem {
  index: number;
  id?: string;
  label: string;
  selector: string;
  beforeStatus?: string;
  beforeRowText?: string;
}

export interface BulkActionPlan {
  planId: string;
  actionLabel: string;
  targetNoun: string;
  totalCount: number;
  approvedCount: number | null;
  items: BulkActionItem[];
  summaryLines: string[];
  approvalPrompt: string;
  status: "awaiting_approval" | "approved" | "running" | "paused" | "stopped" | "completed";
}

export interface BulkItemOutcome {
  index: number;
  label: string;
  status: "done" | "failed" | "unverified";
  reason?: string;
}

export interface BulkSequenceExecutionReport {
  status: "completed" | "stopped" | "paused" | "handoff_required";
  handoffReason?: string;
  approvedCount: number;
  executedCount: number;
  doneCount: number;
  failedCount: number;
  unverifiedCount: number;
  outcomes: BulkItemOutcome[];
  summaryMessage: string;
}

export function planBulkActionBatch(params: {
  actionLabel: string;
  targetNoun: string;
  items: BulkActionItem[];
}): BulkActionPlan {
  const cleanAction = params.actionLabel.trim() || "process";
  const cleanNoun = params.targetNoun.trim() || "items";
  const count = params.items.length;
  const previewItems = params.items.slice(0, 4).map((it, i) => `${i + 1}. ${it.label}`);
  if (count > 4) {
    previewItems.push(`...aur ${count - 4} aur`);
  }

  return {
    planId: `bulk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    actionLabel: cleanAction,
    targetNoun: cleanNoun,
    totalCount: count,
    approvedCount: null,
    items: params.items,
    summaryLines: previewItems,
    approvalPrompt: `${count} ${cleanNoun} ${cleanAction} karun?`,
    status: "awaiting_approval",
  };
}

export function approveBulkActionBatch(
  plan: BulkActionPlan,
  approvedLimit?: number,
): BulkActionPlan {
  if (typeof approvedLimit === "number") {
    if (!Number.isFinite(approvedLimit) || approvedLimit <= 0) {
      return {
        ...plan,
        approvedCount: 0,
        status: "awaiting_approval",
      };
    }
    return {
      ...plan,
      approvedCount: Math.min(Math.floor(approvedLimit), plan.totalCount),
      status: "approved",
    };
  }
  return {
    ...plan,
    approvedCount: plan.totalCount,
    status: "approved",
  };
}

/**
 * Execute an approved bulk action sequentially, capped strictly at `approvedCount`.
 * - NEVER exceeds approvedCount.
 * - NEVER auto-retries a failed consequential click.
 * - Verifies every executed item individually.
 * - Stops immediately and hands off on OTP / CAPTCHA / login / pause / stop.
 */
export async function runApprovedBulkActionSequence(options: {
  plan: BulkActionPlan;
  executeOne: (
    item: BulkActionItem,
    ordinal: number,
  ) => Promise<{
    ok: boolean;
    error?: string;
    otpOrCaptchaDetected?: boolean;
    loginRequired?: boolean;
  }>;
  verifyOne: (
    item: BulkActionItem,
    ordinal: number,
  ) => Promise<{
    verified: boolean;
    failed?: boolean;
    reason?: string;
  }>;
  checkInterruption?: () => Promise<{
    interrupted: boolean;
    reason?: string;
  }>;
  isPaused?: () => boolean;
  isStopped?: () => boolean;
  onProgress?: (info: {
    executedCount: number;
    approvedCount: number;
    currentItem: BulkActionItem;
    doneCount: number;
    failedCount: number;
    unverifiedCount: number;
    message: string;
  }) => void;
}): Promise<BulkSequenceExecutionReport> {
  const { plan } = options;
  if (plan.status !== "approved" || !plan.approvedCount || plan.approvedCount <= 0) {
    throw new Error("Bulk action batch has not been explicitly approved by the user.");
  }

  const approvedCap = Math.min(plan.approvedCount, plan.items.length);
  const outcomes: BulkItemOutcome[] = [];
  let executedCount = 0;
  let doneCount = 0;
  let failedCount = 0;
  let unverifiedCount = 0;
  let terminalStatus: BulkSequenceExecutionReport["status"] = "completed";
  let handoffReason: string | undefined;

  for (let i = 0; i < approvedCap; i++) {
    if (options.isStopped?.()) {
      terminalStatus = "stopped";
      handoffReason = "Stopped by user";
      break;
    }
    if (options.isPaused?.()) {
      terminalStatus = "paused";
      handoffReason = "Paused by user";
      break;
    }

    if (options.checkInterruption) {
      const intr = await options.checkInterruption();
      if (intr.interrupted) {
        terminalStatus = "handoff_required";
        handoffReason = intr.reason || "OTP / CAPTCHA / login screen detected — hand off to user.";
        break;
      }
    }

    const item = plan.items[i]!;
    options.onProgress?.({
      executedCount,
      approvedCount: approvedCap,
      currentItem: item,
      doneCount,
      failedCount,
      unverifiedCount,
      message: `${i + 1}/${approvedCap}: "${item.label}" par ${plan.actionLabel} chal raha hai…`,
    });

    executedCount += 1;
    // Execute ONCE — never auto-retry a consequential browser click
    const execRes = await options.executeOne(item, i + 1);
    if (execRes.otpOrCaptchaDetected || execRes.loginRequired) {
      failedCount += 1;
      outcomes.push({
        index: item.index,
        label: item.label,
        status: "failed",
        reason: execRes.error || "OTP / CAPTCHA / login screen required",
      });
      terminalStatus = "handoff_required";
      handoffReason = execRes.error || "OTP / CAPTCHA / login screen detected";
      break;
    }

    if (!execRes.ok) {
      failedCount += 1;
      outcomes.push({
        index: item.index,
        label: item.label,
        status: "failed",
        reason: execRes.error || "action click failed",
      });
      continue;
    }

    const verRes = await options.verifyOne(item, i + 1);
    if (verRes.verified) {
      doneCount += 1;
      outcomes.push({
        index: item.index,
        label: item.label,
        status: "done",
      });
    } else if (verRes.failed) {
      failedCount += 1;
      outcomes.push({
        index: item.index,
        label: item.label,
        status: "failed",
        reason: verRes.reason || "page showed error after action",
      });
    } else {
      unverifiedCount += 1;
      outcomes.push({
        index: item.index,
        label: item.label,
        status: "unverified",
        reason: verRes.reason || "row status/badge change confirm nahi ho paaya",
      });
    }
  }

  const failReasons = outcomes
    .filter((o) => o.status === "failed")
    .slice(0, 3)
    .map((o) => `${o.label}: ${o.reason || "failed"}`)
    .join("; ");
  const handoffNote = handoffReason ? ` Stopped early: ${handoffReason}.` : "";
  const failNote = failReasons ? ` (${failReasons})` : "";
  const summaryMessage =
    `done ${doneCount}, failed ${failedCount}${failNote}, unverified ${unverifiedCount}.${handoffNote}`.trim();

  return {
    status: terminalStatus,
    handoffReason,
    approvedCount: approvedCap,
    executedCount,
    doneCount,
    failedCount,
    unverifiedCount,
    outcomes,
    summaryMessage,
  };
}

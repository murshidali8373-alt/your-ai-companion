/**
 * PERSISTENT WORKFLOW AUTOMATION SERVER ENGINE (AI Buddy 2.0 — Phase 4)
 *
 * Responsibilities:
 * - Store, list, enable, pause, resume, edit, and delete user workflows persistently
 * - Isolate workflows strictly by userId
 * - Enforce explicit approval before enabling/scheduling
 * - Compute next runs and execute due workflows with bounded retry policy & failure alerts
 * - Honestly expose scheduler runtime infrastructure & serverless cron requirements
 */

import fs from "node:fs";
import path from "node:path";
import {
  approveWorkflowRecipe,
  editWorkflowNaturally,
  recordWorkflowExecution,
  type ScheduleConfig,
  type WorkflowExecutionRun,
  type WorkflowRecipe,
} from "./workflow-recipe-engine";

export interface FailureNotification {
  id: string;
  userId: string;
  workflowId: string;
  workflowName: string;
  error: string;
  timestamp: string;
  acknowledged: boolean;
}

interface PersistedWorkflowState {
  workflows: WorkflowRecipe[];
  failureNotifications: FailureNotification[];
}

const DATA_DIR = path.resolve(process.cwd(), ".aistudio_data");
const WORKFLOWS_FILE = path.join(DATA_DIR, "workflows.json");
const GLOBAL_CACHE_KEY = "__aiBuddyWorkflowAutomationStateV1";
const DEFAULT_GUEST_WORKFLOW_TTL_MS = 24 * 60 * 60 * 1000;

function getGuestWorkflowTtlMs(): number {
  const raw = process.env["AI_BUDDY_GUEST_TTL_MS"]?.trim();
  if (raw) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return DEFAULT_GUEST_WORKFLOW_TTL_MS;
}

function isGuestUserScope(uid?: string | null): boolean {
  return Boolean(uid && (uid === "guest" || uid.startsWith("guest_")));
}

function isGuestRecordExpired(
  updatedOrCreatedIso: string | undefined,
  nowMs: number,
  ttlMs: number,
): boolean {
  if (!updatedOrCreatedIso) return false;
  const ts = Date.parse(updatedOrCreatedIso);
  if (Number.isNaN(ts)) return false;
  return nowMs - ts >= ttlMs;
}

export function cleanupExpiredGuestWorkflows(nowMs = Date.now(), ttlMsOverride?: number): number {
  const state = loadPersistedState(false);
  const ttlMs = ttlMsOverride ?? getGuestWorkflowTtlMs();
  const before = state.workflows.length + state.failureNotifications.length;
  state.workflows = state.workflows.filter((w) => {
    if (!isGuestUserScope(w.userId)) return true;
    const refIso =
      (w as WorkflowRecipe & { updatedAt?: string }).updatedAt || w.createdAt || w.lastExecutedAt;
    return !isGuestRecordExpired(refIso, nowMs, ttlMs);
  });
  state.failureNotifications = state.failureNotifications.filter((n) => {
    if (!isGuestUserScope(n.userId)) return true;
    return !isGuestRecordExpired(n.timestamp, nowMs, ttlMs);
  });
  const removed = before - (state.workflows.length + state.failureNotifications.length);
  if (removed > 0) {
    persistState(state);
  }
  return removed;
}

function loadPersistedState(runCleanup = true): PersistedWorkflowState {
  const g = globalThis as Record<string, unknown>;
  if (g[GLOBAL_CACHE_KEY]) {
    const cached = g[GLOBAL_CACHE_KEY] as PersistedWorkflowState;
    if (runCleanup) {
      const ttlMs = getGuestWorkflowTtlMs();
      const nowMs = Date.now();
      const hasExpired =
        cached.workflows.some(
          (w) =>
            isGuestUserScope(w.userId) &&
            isGuestRecordExpired(
              (w as WorkflowRecipe & { updatedAt?: string }).updatedAt ||
                w.createdAt ||
                w.lastExecutedAt,
              nowMs,
              ttlMs,
            ),
        ) ||
        cached.failureNotifications.some(
          (n) => isGuestUserScope(n.userId) && isGuestRecordExpired(n.timestamp, nowMs, ttlMs),
        );
      if (hasExpired) {
        cleanupExpiredGuestWorkflows(nowMs, ttlMs);
      }
    }
    return cached;
  }

  let state: PersistedWorkflowState = { workflows: [], failureNotifications: [] };
  try {
    if (fs.existsSync(WORKFLOWS_FILE)) {
      const raw = fs.readFileSync(WORKFLOWS_FILE, "utf8");
      const parsed = JSON.parse(raw) as Partial<PersistedWorkflowState>;
      state = {
        workflows: Array.isArray(parsed.workflows) ? parsed.workflows : [],
        failureNotifications: Array.isArray(parsed.failureNotifications)
          ? parsed.failureNotifications
          : [],
      };
    }
  } catch {
    state = { workflows: [], failureNotifications: [] };
  }
  g[GLOBAL_CACHE_KEY] = state;
  if (runCleanup) {
    cleanupExpiredGuestWorkflows(Date.now());
  }
  return state;
}

function persistState(state: PersistedWorkflowState): void {
  const g = globalThis as Record<string, unknown>;
  g[GLOBAL_CACHE_KEY] = state;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(WORKFLOWS_FILE, JSON.stringify(state, null, 2), "utf8");
  } catch {
    // Non-fatal in read-only edge runtimes; in-memory state remains authoritative
  }
}

export function resetWorkflowStoreForTests(): void {
  const empty: PersistedWorkflowState = { workflows: [], failureNotifications: [] };
  const g = globalThis as Record<string, unknown>;
  g[GLOBAL_CACHE_KEY] = empty;
  try {
    if (fs.existsSync(WORKFLOWS_FILE)) {
      fs.unlinkSync(WORKFLOWS_FILE);
    }
  } catch {
    // ignore
  }
}

export function computeNextRunIso(
  schedule: ScheduleConfig | undefined,
  fromDate: Date = new Date(),
): string | undefined {
  if (!schedule || schedule.type === "manual" || schedule.type === "condition_trigger") {
    return undefined;
  }
  if (schedule.type === "once") {
    if (schedule.runAtIso) {
      const parsed = new Date(schedule.runAtIso);
      if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
    }
    const tomorrow = new Date(fromDate.getTime() + 24 * 60 * 60 * 1000);
    return tomorrow.toISOString();
  }
  if (schedule.intervalMinutes && schedule.intervalMinutes > 0) {
    return new Date(fromDate.getTime() + schedule.intervalMinutes * 60 * 1000).toISOString();
  }
  if (schedule.frequency === "weekly") {
    return new Date(fromDate.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  }
  // Daily default: next occurrence of timeOfDay or +24h
  const next = new Date(fromDate.getTime() + 24 * 60 * 60 * 1000);
  if (schedule.timeOfDay && /^\d{1,2}:\d{2}$/.test(schedule.timeOfDay)) {
    const [hh, mm] = schedule.timeOfDay.split(":").map(Number);
    const candidate = new Date(fromDate);
    candidate.setHours(hh || 9, mm || 0, 0, 0);
    if (candidate.getTime() <= fromDate.getTime()) {
      candidate.setDate(candidate.getDate() + 1);
    }
    return candidate.toISOString();
  }
  return next.toISOString();
}

export function listWorkflows(userId: string): WorkflowRecipe[] {
  if (!userId) return [];
  const state = loadPersistedState();
  return state.workflows.filter((w) => w.userId === userId);
}

export function getWorkflow(userId: string, workflowId: string): WorkflowRecipe | null {
  return listWorkflows(userId).find((w) => w.id === workflowId) ?? null;
}

export function saveWorkflow(userId: string, recipe: WorkflowRecipe): WorkflowRecipe {
  if (!userId) {
    throw new Error("userId is required to save workflow.");
  }
  const state = loadPersistedState();
  const nowIso = new Date().toISOString();
  const safeRecipe: WorkflowRecipe = {
    ...recipe,
    userId,
    approvedByUser: Boolean(recipe.approvedByUser),
    enabled: Boolean(recipe.approvedByUser && recipe.enabled),
    schedule: recipe.schedule
      ? {
          ...recipe.schedule,
          nextRunAtIso:
            recipe.approvedByUser && recipe.enabled
              ? recipe.schedule.nextRunAtIso || computeNextRunIso(recipe.schedule)
              : recipe.schedule.nextRunAtIso,
        }
      : { type: "manual", frequency: "manual" },
    ...({
      updatedAt: nowIso,
      createdAt: (recipe as WorkflowRecipe & { createdAt?: string }).createdAt || nowIso,
    } as object),
  };
  const idx = state.workflows.findIndex((w) => w.id === safeRecipe.id && w.userId === userId);
  if (idx >= 0) {
    state.workflows[idx] = safeRecipe;
  } else {
    state.workflows.unshift(safeRecipe);
  }
  persistState(state);
  return safeRecipe;
}

export function enableApprovedWorkflow(
  userId: string,
  workflowId: string,
): { ok: boolean; workflow?: WorkflowRecipe; message: string } {
  const state = loadPersistedState();
  const idx = state.workflows.findIndex((w) => w.id === workflowId && w.userId === userId);
  if (idx < 0) {
    return { ok: false, message: "Workflow not found for this user." };
  }
  const current = state.workflows[idx]!;
  if (current.missingDetails && current.missingDetails.length > 0) {
    return {
      ok: false,
      message: `Cannot enable workflow until missing details are resolved: ${current.missingDetails.join("; ")}`,
    };
  }
  const approved = approveWorkflowRecipe(current);
  const nextRun = computeNextRunIso(approved.schedule);
  const updated: WorkflowRecipe = {
    ...approved,
    enabled: true,
    schedule: approved.schedule
      ? { ...approved.schedule, nextRunAtIso: nextRun }
      : { type: "manual", frequency: "manual" },
  };
  state.workflows[idx] = updated;
  persistState(state);
  return {
    ok: true,
    workflow: updated,
    message: nextRun
      ? `Workflow "${updated.name}" approved and enabled. Next run scheduled at ${nextRun}.`
      : `Workflow "${updated.name}" approved and enabled.`,
  };
}

export function pauseWorkflow(
  userId: string,
  workflowId: string,
): { ok: boolean; workflow?: WorkflowRecipe; message: string } {
  const state = loadPersistedState();
  const idx = state.workflows.findIndex((w) => w.id === workflowId && w.userId === userId);
  if (idx < 0) return { ok: false, message: "Workflow not found." };
  const updated: WorkflowRecipe = { ...state.workflows[idx]!, enabled: false };
  state.workflows[idx] = updated;
  persistState(state);
  return { ok: true, workflow: updated, message: `Workflow "${updated.name}" paused.` };
}

export function resumeWorkflow(
  userId: string,
  workflowId: string,
): { ok: boolean; workflow?: WorkflowRecipe; message: string } {
  const state = loadPersistedState();
  const idx = state.workflows.findIndex((w) => w.id === workflowId && w.userId === userId);
  if (idx < 0) return { ok: false, message: "Workflow not found." };
  const current = state.workflows[idx]!;
  if (!current.approvedByUser) {
    return {
      ok: false,
      message: "Workflow requires explicit approval before enabling.",
    };
  }
  const nextRun = computeNextRunIso(current.schedule);
  const updated: WorkflowRecipe = {
    ...current,
    enabled: true,
    schedule: current.schedule ? { ...current.schedule, nextRunAtIso: nextRun } : current.schedule,
  };
  state.workflows[idx] = updated;
  persistState(state);
  return { ok: true, workflow: updated, message: `Workflow "${updated.name}" resumed.` };
}

export function applyNaturalEditToWorkflow(
  userId: string,
  workflowId: string,
  instruction: string,
): { ok: boolean; workflow?: WorkflowRecipe; changeSummary?: string; message: string } {
  const state = loadPersistedState();
  const idx = state.workflows.findIndex((w) => w.id === workflowId && w.userId === userId);
  if (idx < 0) return { ok: false, message: "Workflow not found." };
  const current = state.workflows[idx]!;
  const edited = editWorkflowNaturally(current, instruction);
  if (edited.recipe.enabled && !edited.recipe.approvedByUser) {
    edited.recipe.enabled = false;
  }
  if (edited.recipe.enabled && edited.recipe.schedule) {
    edited.recipe.schedule.nextRunAtIso = computeNextRunIso(edited.recipe.schedule);
  }
  state.workflows[idx] = edited.recipe;
  persistState(state);
  return {
    ok: true,
    workflow: edited.recipe,
    changeSummary: edited.changeSummary,
    message: edited.changeSummary,
  };
}

export function deleteWorkflow(userId: string, workflowId: string): boolean {
  const state = loadPersistedState();
  const before = state.workflows.length;
  state.workflows = state.workflows.filter((w) => !(w.id === workflowId && w.userId === userId));
  if (state.workflows.length !== before) {
    persistState(state);
    return true;
  }
  return false;
}

export async function executeWorkflowRun(
  userId: string,
  workflowId: string,
  runnerFn?: (
    workflow: WorkflowRecipe,
  ) => Promise<{ ok: boolean; stepsCompleted: number; summary?: string; error?: string }>,
  triggeredBy: WorkflowExecutionRun["triggeredBy"] = "manual",
): Promise<{
  ok: boolean;
  status?: WorkflowExecutionRun["status"];
  reason?: string;
  run?: WorkflowExecutionRun;
  workflow?: WorkflowRecipe;
  failureNotification?: FailureNotification;
  message: string;
}> {
  const state = loadPersistedState();
  const idx = state.workflows.findIndex((w) => w.id === workflowId && w.userId === userId);
  if (idx < 0) return { ok: false, message: "Workflow not found." };
  const wf = state.workflows[idx]!;
  if (!wf.approvedByUser) {
    return { ok: false, message: "Workflow has not been approved by the user yet." };
  }

  const maxRetries = wf.retryPolicy?.maxRetries ?? 1;
  const startedMs = Date.now();
  let attempt = 0;
  let lastError = "";
  let succeeded = false;
  let notExecuted = false;
  let stepsCompleted = 0;
  let outputSummary = "";

  if (!runnerFn) {
    notExecuted = true;
    lastError =
      "Workflow was not executed: no browser/action runner is attached to execute workflow steps.";
  } else {
    while (attempt <= maxRetries) {
      attempt += 1;
      try {
        const res = await runnerFn(wf);
        if (res.ok) {
          succeeded = true;
          stepsCompleted = res.stepsCompleted;
          outputSummary = res.summary || `Completed ${res.stepsCompleted} step(s).`;
          break;
        }
        lastError = res.error || "Workflow runner reported failure.";
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }
  }

  const runStatus: WorkflowExecutionRun["status"] = notExecuted
    ? "not_executed"
    : succeeded
      ? "completed"
      : "failed";

  const run: WorkflowExecutionRun = {
    runId: `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    recipeId: wf.id,
    executedAt: new Date().toISOString(),
    durationMs: Date.now() - startedMs,
    status: runStatus,
    stepsCompleted,
    outputSummary: succeeded ? outputSummary : undefined,
    error: succeeded ? undefined : lastError || "Execution failed.",
    triggeredBy,
  };

  let updated = recordWorkflowExecution(wf, run);
  if (updated.schedule) {
    if (updated.schedule.type === "once" && succeeded) {
      updated = { ...updated, enabled: false };
    } else if (updated.enabled && !notExecuted) {
      updated = {
        ...updated,
        schedule: {
          ...updated.schedule,
          nextRunAtIso: computeNextRunIso(updated.schedule),
        },
      };
    }
  }

  state.workflows[idx] = updated;

  let failureNotification: FailureNotification | undefined;
  if (!succeeded && !notExecuted && (wf.retryPolicy?.notifyOnFailure ?? true)) {
    failureNotification = {
      id: `fail_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      userId,
      workflowId: wf.id,
      workflowName: wf.name,
      error: run.error || "Unknown workflow failure",
      timestamp: run.executedAt,
      acknowledged: false,
    };
    state.failureNotifications.unshift(failureNotification);
    state.failureNotifications = state.failureNotifications.slice(0, 50);
  }

  persistState(state);
  return {
    ok: succeeded,
    status: runStatus,
    reason: notExecuted ? lastError : undefined,
    run,
    workflow: updated,
    failureNotification,
    message: succeeded
      ? outputSummary
      : notExecuted
        ? `not_executed: ${lastError}`
        : `Workflow failed: ${run.error}`,
  };
}

export async function runDueWorkflows(
  nowIso: string = new Date().toISOString(),
  runnerFn?: (
    workflow: WorkflowRecipe,
  ) => Promise<{ ok: boolean; stepsCompleted: number; summary?: string; error?: string }>,
): Promise<{
  checkedCount: number;
  executedCount: number;
  notExecutedCount: number;
  status: "no_due_workflows" | "completed" | "failed" | "not_executed";
  reason?: string;
  results: Array<{
    workflowId: string;
    userId: string;
    ok: boolean;
    status?: WorkflowExecutionRun["status"];
    reason?: string;
    message: string;
  }>;
}> {
  const nowMs = new Date(nowIso).getTime();
  const state = loadPersistedState();
  const due = state.workflows.filter(
    (w) =>
      w.approvedByUser &&
      w.enabled &&
      w.schedule?.nextRunAtIso &&
      new Date(w.schedule.nextRunAtIso).getTime() <= nowMs,
  );

  const results: Array<{
    workflowId: string;
    userId: string;
    ok: boolean;
    status?: WorkflowExecutionRun["status"];
    reason?: string;
    message: string;
  }> = [];
  for (const wf of due) {
    const uid = wf.userId;
    if (!uid) continue;
    const res = await executeWorkflowRun(uid, wf.id, runnerFn, "schedule");
    results.push({
      workflowId: wf.id,
      userId: uid,
      ok: res.ok,
      status: res.run?.status,
      reason: res.run?.error,
      message: res.message,
    });
  }

  const notExecutedCount = results.filter((r) => r.status === "not_executed").length;
  const executedCount = results.filter((r) => r.status !== "not_executed").length;
  const status =
    results.length === 0
      ? "no_due_workflows"
      : notExecutedCount === results.length
        ? "not_executed"
        : results.every((r) => r.ok)
          ? "completed"
          : "failed";

  return {
    checkedCount: state.workflows.length,
    executedCount,
    notExecutedCount,
    status,
    reason:
      notExecutedCount > 0
        ? "Due workflow(s) were not executed because no browser/action runner is attached."
        : undefined,
    results,
  };
}

export function listFailureNotifications(userId: string): FailureNotification[] {
  const state = loadPersistedState();
  return state.failureNotifications.filter((n) => n.userId === userId);
}

export function getSchedulerInfrastructureReport(): {
  persistence: string;
  dueTriggerEndpoint: string;
  cronSecretProtected: boolean;
  honestLimitation: string;
} {
  return {
    persistence: "JSON file store (.aistudio_data/workflows.json) + process memory cache",
    dueTriggerEndpoint: "POST /api/public/extension/workflows { action: 'run_due' }",
    cronSecretProtected: Boolean(process.env["WORKFLOW_CRON_SECRET"]?.trim()),
    honestLimitation:
      "Serverless/Node container instances can sleep when idle. For guaranteed 24/7 recurring execution while the browser and container are closed, trigger the dueTriggerEndpoint from an external scheduler (e.g. Cloud Scheduler or Supabase pg_cron).",
  };
}

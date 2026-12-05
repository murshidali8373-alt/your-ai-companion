/**
 * Unified Parallel Multi-Agent DAG Execution Engine (Phase 3)
 *
 * Single canonical DAG executor serving both AgentDagRunState runs (`executeAgentDag`)
 * and TaskSessionContext/TaskNode runs (`executeTaskDag`) on one shared wave scheduler.
 *
 * Features:
 * - Topological validation & strict cycle rejection (Kahn's algorithm)
 * - Parallel execution of dependency-ready subtasks with bounded concurrency
 * - Exclusive tab & file lock enforcement so concurrent agents never collide
 * - Priority ordering across ready subtasks
 * - Pause, resume, cancel, bounded retry, and human-approval gates
 * - Verification-honesty gating: tasks/steps never become "completed" if verification fails ("unverified")
 * - Failure isolation preserving partial results from healthy branches
 * - Dynamic replanning hook on failure & checkpoint persistence
 */

import {
  getExecutableParallelSubtasks,
  syncSessionSubtaskBuckets,
  validateTaskGraphDependencies,
  type Subtask,
  type TaskNode,
  type TaskSessionContext,
} from "@/shared/task-context";
import {
  createTaskCheckpoint,
  recordStepCheckpoint,
  type TaskCheckpoint,
} from "@/shared/task-checkpoint";
import { executeSpecializedAgent } from "./agents-registry";
import type {
  AgentDagRunState,
  AgentExecutionResult,
  AgentRuntimeEnv,
  AgentSubtaskResult,
  AgentSubtaskSpec,
  DagCheckpointSnapshot,
  Phase3AgentId,
} from "./types";
import { planDeterministicRecovery, sanitizeDiagnosticReport } from "@/shared/self-healing";
import { startTelemetrySpan } from "@/lib/telemetry/observability.server";

export interface DagExecutionLocks {
  tabs: Map<string, string>;
  files: Map<string, string>;
}

export interface DagController {
  runId: string;
  pause: () => void;
  resume: () => void;
  cancel: () => void;
  approveStep: (subtaskId: string) => void;
  skipStep: (subtaskId: string) => { ok: boolean; reason?: string; completedRun?: boolean };
  retryFailed: () => boolean;
  getRunState: () => AgentDagRunState;
  isPaused: () => boolean;
  isCancelled: () => boolean;
}

export type SubtaskRunnerFn = (
  subtask: AgentSubtaskSpec,
  runState: AgentDagRunState,
) => Promise<AgentSubtaskResult>;

export type ReplanHookFn = (
  failedSubtask: AgentSubtaskSpec,
  runState: AgentDagRunState,
) => Promise<AgentSubtaskSpec[] | null>;

export type CheckpointHookFn = (runState: AgentDagRunState) => Promise<void> | void;

export interface DagExecutionOptions {
  maxConcurrency?: number | undefined;
  enableDynamicReplanning?: boolean | undefined;
  onCheckpoint?: ((checkpoint: TaskCheckpoint) => void) | undefined;
  onSubtaskComplete?: ((subtask: Subtask, result: AgentExecutionResult) => void) | undefined;
  customExecutor?:
    ((subtask: Subtask, env: AgentRuntimeEnv) => Promise<AgentExecutionResult>) | undefined;
}

export interface DagExecutionSummary {
  taskNode: TaskNode;
  checkpoint: TaskCheckpoint;
  parallelWaves: number;
  maxObservedConcurrency: number;
  completedIds: string[];
  unverifiedIds: string[];
  failedIds: string[];
  awaitingApprovalIds: string[];
  cancelledIds: string[];
  replannedSubtasks: string[];
  agentResults: Record<string, AgentExecutionResult>;
  cycleError?: string | undefined;
}

export function validateAgentDag(subtasks: AgentSubtaskSpec[]): {
  valid: boolean;
  errors: string[];
  topologicalOrder: string[];
} {
  const errors: string[] = [];
  const byId = new Map<string, AgentSubtaskSpec>();

  for (const s of subtasks) {
    if (byId.has(s.id)) {
      errors.push(`Duplicate subtask ID "${s.id}".`);
    } else {
      byId.set(s.id, s);
    }
  }

  for (const s of subtasks) {
    for (const dep of s.dependencies) {
      if (dep === s.id) {
        errors.push(`Subtask "${s.id}" cannot depend on itself.`);
      } else if (!byId.has(dep)) {
        errors.push(`Subtask "${s.id}" depends on unknown subtask "${dep}".`);
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors, topologicalOrder: [] };
  }

  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const s of subtasks) {
    inDegree.set(s.id, s.dependencies.length);
    for (const dep of s.dependencies) {
      const list = dependents.get(dep) ?? [];
      list.push(s.id);
      dependents.set(dep, list);
    }
  }

  const queue = subtasks
    .filter((s) => s.dependencies.length === 0)
    .sort((a, b) => b.priority - a.priority)
    .map((s) => s.id);
  const topologicalOrder: string[] = [];

  while (queue.length > 0) {
    const current = queue.shift()!;
    topologicalOrder.push(current);
    for (const depId of dependents.get(current) ?? []) {
      const next = (inDegree.get(depId) ?? 1) - 1;
      inDegree.set(depId, next);
      if (next === 0) queue.push(depId);
    }
  }

  if (topologicalOrder.length !== subtasks.length) {
    errors.push("Cycle detected in agent execution DAG.");
    return { valid: false, errors, topologicalOrder: [] };
  }

  return { valid: true, errors: [], topologicalOrder };
}

function captureCheckpoint(runState: AgentDagRunState): DagCheckpointSnapshot {
  const partialOutputs: Record<string, unknown> = {};
  for (const st of runState.subtasks) {
    if (st.output) {
      partialOutputs[st.id] = {
        ok: st.output.ok,
        summary: st.output.summary,
        provenance: st.output.provenance,
        verified: st.output.verified,
      };
    }
  }
  return {
    checkpointId: `chk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    runId: runState.runId,
    capturedAt: new Date().toISOString(),
    completedIds: runState.subtasks.filter((s) => s.status === "completed").map((s) => s.id),
    failedIds: runState.subtasks.filter((s) => s.status === "failed").map((s) => s.id),
    pendingIds: runState.subtasks
      .filter((s) => s.status === "pending" || s.status === "ready" || s.status === "paused")
      .map((s) => s.id),
    awaitingApprovalIds: runState.subtasks
      .filter((s) => s.status === "awaiting_approval")
      .map((s) => s.id),
    partialOutputs,
  };
}

function tryAcquireResourceLock(
  locks: DagExecutionLocks,
  ownerId: string,
  tabOwnership: number | string | null | undefined,
  fileOwnership: string | null | undefined,
): boolean {
  const tabKey = tabOwnership !== undefined && tabOwnership !== null ? String(tabOwnership) : null;
  const fileKey = fileOwnership || null;

  if (tabKey && locks.tabs.has(tabKey) && locks.tabs.get(tabKey) !== ownerId) return false;
  if (fileKey && locks.files.has(fileKey) && locks.files.get(fileKey) !== ownerId) return false;

  if (tabKey) locks.tabs.set(tabKey, ownerId);
  if (fileKey) locks.files.set(fileKey, ownerId);
  return true;
}

function releaseResourceLocks(locks: DagExecutionLocks, ownerId: string): void {
  for (const [k, owner] of locks.tabs.entries()) {
    if (owner === ownerId) locks.tabs.delete(k);
  }
  for (const [k, owner] of locks.files.entries()) {
    if (owner === ownerId) locks.files.delete(k);
  }
}

interface SharedWaveRunnerConfig<T> {
  maxConcurrency: number;
  maxIterations: number;
  locks: DagExecutionLocks;
  isCancelled: () => boolean;
  isPaused: () => boolean;
  onCancelled: () => Promise<void> | void;
  onPaused: () => Promise<void> | void;
  selectReadyBatch: (locks: DagExecutionLocks, maxConcurrency: number) => T[];
  onNoReadyBatch: () => Promise<void> | void;
  getId: (item: T) => string;
  runItem: (item: T) => Promise<void>;
  onAfterWave: () => Promise<void> | void;
}

async function runDagWaves<T>(cfg: SharedWaveRunnerConfig<T>): Promise<{
  parallelWaves: number;
  maxObservedConcurrency: number;
}> {
  let parallelWaves = 0;
  let maxObservedConcurrency = 0;

  for (let pass = 0; pass < cfg.maxIterations; pass++) {
    if (cfg.isCancelled()) {
      await cfg.onCancelled();
      break;
    }

    if (cfg.isPaused()) {
      await cfg.onPaused();
      break;
    }

    const readyBatch = cfg.selectReadyBatch(cfg.locks, cfg.maxConcurrency);
    if (readyBatch.length === 0) {
      await cfg.onNoReadyBatch();
      break;
    }

    parallelWaves += 1;
    maxObservedConcurrency = Math.max(maxObservedConcurrency, readyBatch.length);

    await Promise.all(
      readyBatch.map(async (item) => {
        try {
          await cfg.runItem(item);
        } finally {
          releaseResourceLocks(cfg.locks, cfg.getId(item));
        }
      }),
    );

    await cfg.onAfterWave();

    if (cfg.isCancelled()) {
      await cfg.onCancelled();
      break;
    }
    if (cfg.isPaused()) {
      await cfg.onPaused();
      break;
    }
  }

  return { parallelWaves, maxObservedConcurrency };
}

const CONTROLLERS_KEY = "__aiBuddyDagControllersV1";
const ACTIVE_RUNS_KEY = "__aiBuddyDagActiveRunsV1";

function getControllerRegistry(): Map<string, DagController> {
  const g = globalThis as Record<string, unknown>;
  if (!g[CONTROLLERS_KEY]) {
    g[CONTROLLERS_KEY] = new Map<string, DagController>();
  }
  return g[CONTROLLERS_KEY] as Map<string, DagController>;
}

function getActiveRunsRegistry(): Set<string> {
  const g = globalThis as Record<string, unknown>;
  if (!g[ACTIVE_RUNS_KEY]) {
    g[ACTIVE_RUNS_KEY] = new Set<string>();
  }
  return g[ACTIVE_RUNS_KEY] as Set<string>;
}

export function getDagController(runId: string): DagController | undefined {
  return getControllerRegistry().get(runId);
}

export function isDagRunActive(runId: string): boolean {
  return getActiveRunsRegistry().has(runId);
}

function hasUnverifiedOutcome(runState: AgentDagRunState): boolean {
  const hasUnverifiedSubtask = runState.subtasks.some(
    (s) => s.status === "unverified" || s.output?.verified === false,
  );
  const hasFailedVerificationCheck = runState.verifications.some((v) => !v.passed);
  return hasUnverifiedSubtask || hasFailedVerificationCheck;
}

export function skipDagSubtask(
  runState: AgentDagRunState,
  subtaskId: string,
): { ok: boolean; reason?: string; completedRun?: boolean } {
  const target = runState.subtasks.find((s) => s.id === subtaskId);
  if (!target) {
    return { ok: false, reason: `Subtask "${subtaskId}" not found.` };
  }
  if (target.status === "completed" || target.status === "skipped") {
    return {
      ok: false,
      reason: `Subtask "${target.title}" is already ${target.status}.`,
    };
  }
  if (target.status === "running") {
    return {
      ok: false,
      reason: `Cannot skip "${target.title}" while it is actively executing.`,
    };
  }

  const blockingDependents = runState.subtasks.filter(
    (s) =>
      s.dependencies.includes(subtaskId) &&
      s.status !== "completed" &&
      s.status !== "unverified" &&
      s.status !== "skipped" &&
      s.status !== "cancelled",
  );
  if (blockingDependents.length > 0) {
    return {
      ok: false,
      reason: `Cannot skip required step "${target.title}" because downstream step(s) depend on it: ${blockingDependents
        .map((b) => b.title)
        .join(", ")}`,
    };
  }

  target.status = "skipped";
  target.error = "Skipped by user.";
  target.completedAt = new Date().toISOString();
  runState.updatedAt = new Date().toISOString();

  const hasRemaining = runState.subtasks.some(
    (s) =>
      s.status === "pending" ||
      s.status === "ready" ||
      s.status === "running" ||
      s.status === "paused" ||
      s.status === "awaiting_approval",
  );

  if (!hasRemaining) {
    const hasFailed = runState.subtasks.some((s) => s.status === "failed");
    const hasCompleted = runState.subtasks.some(
      (s) => s.status === "completed" || s.status === "unverified",
    );
    if (hasFailed) {
      runState.status = hasCompleted ? "partially_completed" : "failed";
    } else if (hasUnverifiedOutcome(runState)) {
      runState.status = "unverified";
      runState.completedAt = undefined;
    } else {
      runState.status = "completed";
      runState.completedAt = new Date().toISOString();
    }
    return { ok: true, completedRun: true };
  }

  return { ok: true, completedRun: false };
}

export function createDagController(runState: AgentDagRunState): DagController {
  let paused = runState.status === "paused";
  let cancelled = runState.status === "cancelled";

  const controller: DagController = {
    runId: runState.runId,
    pause() {
      paused = true;
      if (runState.status === "running" || runState.status === "planned") {
        runState.status = "paused";
        runState.updatedAt = new Date().toISOString();
      }
    },
    resume() {
      paused = false;
      if (runState.status === "paused") {
        runState.status = "running";
        runState.updatedAt = new Date().toISOString();
      }
    },
    cancel() {
      cancelled = true;
      paused = false;
      const hadRunning = runState.subtasks.some((s) => s.status === "running");
      if (hadRunning) {
        runState.unconfirmedStopNote =
          "Stop requested while in-flight step(s) were active; external actions already dispatched may still finish.";
      }
      runState.status = "cancelled";
      for (const st of runState.subtasks) {
        if (
          st.status === "pending" ||
          st.status === "ready" ||
          st.status === "paused" ||
          st.status === "awaiting_approval"
        ) {
          st.status = "cancelled";
        }
      }
      runState.updatedAt = new Date().toISOString();
    },
    approveStep(subtaskId: string) {
      const target = runState.subtasks.find((s) => s.id === subtaskId);
      if (target) {
        target.approved = true;
        if (target.status === "awaiting_approval") {
          target.status = "pending";
        }
        if (runState.status === "awaiting_approval") {
          runState.status = "running";
        }
        runState.updatedAt = new Date().toISOString();
      }
    },
    skipStep(subtaskId: string) {
      return skipDagSubtask(runState, subtaskId);
    },
    retryFailed() {
      let reset = false;
      for (const st of runState.subtasks) {
        if (st.status === "failed") {
          st.status = "pending";
          st.retryCount = 0;
          st.error = undefined;
          reset = true;
        }
      }
      if (reset) {
        runState.status = "running";
        runState.updatedAt = new Date().toISOString();
      }
      return reset;
    },
    getRunState: () => runState,
    isPaused: () => paused,
    isCancelled: () => cancelled,
  };

  getControllerRegistry().set(runState.runId, controller);
  return controller;
}

export async function executeAgentDag(params: {
  runId: string;
  userId: string;
  objective: string;
  subtasks: AgentSubtaskSpec[];
  runner: SubtaskRunnerFn;
  maxConcurrency?: number | undefined;
  retryDelayMs?: number | undefined;
  allowReplan?: boolean | undefined;
  requireVerification?: boolean | undefined;
  onReplan?: ReplanHookFn | undefined;
  onCheckpoint?: CheckpointHookFn | undefined;
  existingRunState?: AgentDagRunState | undefined;
}): Promise<AgentDagRunState> {
  const validation = validateAgentDag(params.subtasks);
  if (!validation.valid) {
    throw new Error(`Invalid multi-agent DAG: ${validation.errors.join("; ")}`);
  }

  const maxConcurrency = Math.max(1, Math.min(params.maxConcurrency ?? 4, 8));
  const retryDelayMs = params.retryDelayMs ?? 15;
  const now = new Date().toISOString();

  const runState: AgentDagRunState = params.existingRunState
    ? {
        ...params.existingRunState,
        subtasks: params.subtasks,
        status: "running",
        updatedAt: now,
      }
    : {
        runId: params.runId,
        userId: params.userId,
        objective: params.objective,
        status: "running",
        selectedAgents: Array.from(new Set(params.subtasks.map((s) => s.agentId as Phase3AgentId))),
        subtasks: params.subtasks.map((s) => ({ ...s })),
        checkpoints: [],
        artifacts: [],
        verifications: [],
        replanCount: 0,
        createdAt: now,
        updatedAt: now,
      };

  const controller = createDagController(runState);
  const activeRuns = getActiveRunsRegistry();
  activeRuns.add(runState.runId);
  const locks: DagExecutionLocks = { tabs: new Map(), files: new Map() };
  let blockedForApproval = false;

  try {
    await runDagWaves<AgentSubtaskSpec>({
      maxConcurrency,
      maxIterations: runState.subtasks.length * 4 + 8,
      locks,
      isCancelled: () => controller.isCancelled(),
      isPaused: () => controller.isPaused(),
      onCancelled: () => {
        runState.status = "cancelled";
      },
      onPaused: async () => {
        runState.status = "paused";
        runState.checkpoints.unshift(captureCheckpoint(runState));
        runState.checkpoints = runState.checkpoints.slice(0, 12);
        await params.onCheckpoint?.(runState);
      },
      selectReadyBatch: (waveLocks, waveMax) => {
        blockedForApproval = false;
        const upstreamFailedIds = new Set(
          runState.subtasks
            .filter(
              (s) =>
                s.status === "failed" ||
                s.status === "cancelled" ||
                (s.status === "skipped" && /upstream dependency/i.test(s.error || "")),
            )
            .map((s) => s.id),
        );

        // Transitively isolate downstream nodes whose required dependency failed/cancelled
        let propagated = true;
        while (propagated) {
          propagated = false;
          for (const st of runState.subtasks) {
            if (st.status === "pending" || st.status === "ready") {
              if (st.dependencies.some((d) => upstreamFailedIds.has(d))) {
                st.status = "skipped";
                st.error = "Skipped because an upstream dependency did not succeed.";
                upstreamFailedIds.add(st.id);
                propagated = true;
              }
            }
          }
        }

        const doneIds = new Set(
          runState.subtasks
            .filter(
              (s) =>
                s.status === "completed" ||
                s.status === "unverified" ||
                (s.status === "skipped" && !upstreamFailedIds.has(s.id)),
            )
            .map((s) => s.id),
        );

        const readyBatch: AgentSubtaskSpec[] = [];
        const candidates = runState.subtasks
          .filter((s) => s.status === "pending" || s.status === "ready")
          .sort((a, b) => b.priority - a.priority);

        for (const st of candidates) {
          if (!st.dependencies.every((d) => doneIds.has(d))) continue;

          if (st.requiresApproval && !st.approved) {
            st.status = "awaiting_approval";
            blockedForApproval = true;
            continue;
          }

          if (readyBatch.length >= waveMax) break;
          if (!tryAcquireResourceLock(waveLocks, st.id, st.tabOwnership, st.fileOwnership))
            continue;

          st.status = "running";
          st.startedAt = new Date().toISOString();
          readyBatch.push(st);
        }

        return readyBatch;
      },
      onNoReadyBatch: async () => {
        if (blockedForApproval || runState.subtasks.some((s) => s.status === "awaiting_approval")) {
          runState.status = "awaiting_approval";
          runState.checkpoints.unshift(captureCheckpoint(runState));
          runState.checkpoints = runState.checkpoints.slice(0, 12);
          await params.onCheckpoint?.(runState);
        }
      },
      getId: (st) => st.id,
      runItem: async (st) => {
        const startMs = Date.now();
        let attempt = 0;
        let lastErr: unknown = null;
        const isBrowserSideEffect =
          Boolean(st.requiresApproval) ||
          /\b(?:click|fill|send|submit|publish|pay|delete)\b/i.test(`${st.id} ${st.title}`);
        const effectiveRetryLimit = isBrowserSideEffect ? 0 : st.retryLimit;

        while (attempt <= effectiveRetryLimit) {
          if (controller.isCancelled()) {
            st.status = "cancelled";
            return;
          }
          try {
            const result = await params.runner(st, runState);
            st.output = result;

            if (controller.isCancelled()) {
              const stepUnverified =
                result.verified === false || Boolean(result.verifications?.some((v) => !v.passed));
              st.status = result.ok ? (stepUnverified ? "unverified" : "completed") : "cancelled";
              st.completedAt = new Date().toISOString();
              st.durationMs = Date.now() - startMs;
              runState.unconfirmedStopNote =
                "Stop requested while this step was in flight; side-effects already dispatched cannot be automatically rolled back.";
              return;
            }

            if (result.requiresApproval && !st.approved) {
              st.status = "awaiting_approval";
              st.requiresApproval = true;
              return;
            }

            if (result.ok) {
              const stepUnverified =
                result.verified === false || Boolean(result.verifications?.some((v) => !v.passed));
              st.status = stepUnverified ? "unverified" : "completed";
              st.completedAt = new Date().toISOString();
              st.durationMs = Date.now() - startMs;
              if (result.artifacts?.length) {
                for (const art of result.artifacts) {
                  if (!runState.artifacts.some((a) => a.id === art.id)) {
                    runState.artifacts.push(art);
                  }
                }
              }
              if (result.verifications?.length) {
                runState.verifications.push(...result.verifications);
              }
              return;
            }

            if (result.verifications?.length) {
              runState.verifications.push(...result.verifications);
            }
            lastErr = new Error(result.summary || "Agent subtask returned unsuccessful result.");
          } catch (err) {
            lastErr = err;
          }

          if (controller.isCancelled()) {
            st.status = "cancelled";
            runState.unconfirmedStopNote =
              "Stop requested while this step was in flight; any external work started before stop cannot be undone automatically.";
            return;
          }

          attempt += 1;
          st.retryCount = attempt;
          if (attempt <= st.retryLimit && retryDelayMs > 0) {
            await new Promise((r) => setTimeout(r, retryDelayMs * attempt));
          }
        }

        // Exhausted retries — mark failed safely without crashing sibling branches
        st.status = "failed";
        st.completedAt = new Date().toISOString();
        st.durationMs = Date.now() - startMs;
        st.error =
          lastErr instanceof Error ? lastErr.message : String(lastErr || "Subtask failed.");

        if (params.allowReplan && params.onReplan && runState.replanCount < 2) {
          try {
            const replacementNodes = await params.onReplan(st, runState);
            if (replacementNodes && replacementNodes.length > 0) {
              const candidateGraph = [...runState.subtasks, ...replacementNodes];
              const check = validateAgentDag(candidateGraph);
              if (check.valid) {
                runState.subtasks.push(...replacementNodes);
                runState.replanCount += 1;
              }
            }
          } catch {
            // Replanning failure stays contained
          }
        }
      },
      onAfterWave: async () => {
        runState.updatedAt = new Date().toISOString();
        runState.checkpoints.unshift(captureCheckpoint(runState));
        runState.checkpoints = runState.checkpoints.slice(0, 12);
        await params.onCheckpoint?.(runState);
      },
    });

    // Final status reconciliation: never mark completed unless verification checks passed
    if (runState.status !== "cancelled" && runState.status !== "paused") {
      const hasAwaiting = runState.subtasks.some((s) => s.status === "awaiting_approval");
      const hasFailed = runState.subtasks.some((s) => s.status === "failed");
      const hasCompleted = runState.subtasks.some(
        (s) => s.status === "completed" || s.status === "unverified",
      );
      const hasPending = runState.subtasks.some(
        (s) => s.status === "pending" || s.status === "ready" || s.status === "running",
      );
      const unverifiedByRequireFlag =
        Boolean(params.requireVerification) &&
        !runState.verifications.some((v) => v.passed) &&
        !runState.subtasks.some((s) => s.agentId === "verification" && s.status === "completed");
      const hasUnverified = hasUnverifiedOutcome(runState) || unverifiedByRequireFlag;

      if (hasAwaiting) {
        runState.status = "awaiting_approval";
      } else if (hasFailed) {
        runState.status = hasCompleted ? "partially_completed" : "failed";
      } else if (hasPending) {
        runState.status = "partially_completed";
      } else if (hasUnverified) {
        runState.status = "unverified";
        runState.completedAt = undefined;
      } else {
        runState.status = "completed";
        runState.completedAt = new Date().toISOString();
      }
    }

    const completedSummaries = runState.subtasks
      .filter((s) => (s.status === "completed" || s.status === "unverified") && s.output?.summary)
      .map(
        (s) =>
          `• ${s.title}${s.status === "unverified" ? " [unverified]" : ""}: ${s.output!.summary}`,
      );

    runState.finalSummary =
      completedSummaries.length > 0
        ? completedSummaries.join("\n")
        : `Task status: ${runState.status}`;

    runState.updatedAt = new Date().toISOString();
    await params.onCheckpoint?.(runState);
    return runState;
  } finally {
    activeRuns.delete(runState.runId);
  }
}

/**
 * Executes a validated TaskNode DAG on the shared TaskSessionContext.
 * Independent ready subtasks run concurrently via the same shared wave scheduler;
 * dependent subtasks wait until upstream dependencies finish, and unverified outputs
 * transition the task to "unverified" rather than "completed".
 */
export async function executeTaskDag(
  sessionCtx: TaskSessionContext,
  taskNode: TaskNode,
  env: AgentRuntimeEnv,
  options: DagExecutionOptions = {},
): Promise<DagExecutionSummary> {
  const maxConcurrency = Math.max(1, Math.min(8, options.maxConcurrency ?? 3));
  const executor = options.customExecutor ?? executeSpecializedAgent;
  const agentResults: Record<string, AgentExecutionResult> = {};
  const replannedSubtasks: string[] = [];

  sessionCtx.currentTask = taskNode;

  // 1. Validate DAG structure (Kahn's cycle check + missing dep check)
  const validation = validateTaskGraphDependencies(taskNode.subtasks);
  let checkpoint = createTaskCheckpoint({
    taskId: taskNode.taskId,
    title: taskNode.goal.slice(0, 80),
    goal: taskNode.goal,
    steps: taskNode.subtasks.map((s) => ({
      id: s.taskId,
      label: s.title,
      actionType: s.capabilityId,
    })),
    pageUrl: env.snapshot?.url,
    pageOrigin: env.snapshot?.origin,
    buddySlug: env.buddySlug ?? undefined,
  });

  if (!validation.valid) {
    taskNode.status = "failed";
    taskNode.updatedAt = new Date().toISOString();
    return {
      taskNode,
      checkpoint,
      parallelWaves: 0,
      maxObservedConcurrency: 0,
      completedIds: [],
      unverifiedIds: [],
      failedIds: taskNode.subtasks.map((s) => s.taskId),
      awaitingApprovalIds: [],
      cancelledIds: [],
      replannedSubtasks,
      agentResults,
      cycleError: validation.errors.join("; "),
    };
  }

  const locks: DagExecutionLocks = {
    tabs: new Map(Object.entries(sessionCtx.resourceLocks.tabs)),
    files: new Map(Object.entries(sessionCtx.resourceLocks.files)),
  };

  const syncSessionLocks = () => {
    sessionCtx.resourceLocks.tabs = Object.fromEntries(locks.tabs.entries());
    sessionCtx.resourceLocks.files = Object.fromEntries(locks.files.entries());
  };

  const { parallelWaves, maxObservedConcurrency } = await runDagWaves<Subtask>({
    maxConcurrency,
    maxIterations: Math.max(4, taskNode.subtasks.length * 3 + 4),
    locks,
    isCancelled: () => Boolean(sessionCtx.cancelRequested || taskNode.status === "cancelled"),
    isPaused: () => Boolean(sessionCtx.pauseRequested || taskNode.status === "paused"),
    onCancelled: () => {
      for (const st of taskNode.subtasks) {
        if (st.status === "pending" || st.status === "ready") {
          st.status = "cancelled";
        }
      }
      taskNode.status = "cancelled";
    },
    onPaused: () => {
      taskNode.status = "paused";
      checkpoint.status = "paused";
    },
    selectReadyBatch: (waveLocks, waveMax) => {
      const upstreamFailedSet = new Set(
        taskNode.subtasks
          .filter(
            (s) =>
              s.status === "failed" ||
              s.status === "cancelled" ||
              (s.status === "skipped" && s.error?.code === "upstream_failed"),
          )
          .map((s) => s.taskId),
      );
      let taskPropagated = true;
      while (taskPropagated) {
        taskPropagated = false;
        for (const st of taskNode.subtasks) {
          if (
            (st.status === "pending" || st.status === "ready") &&
            st.dependencies.some((d) => upstreamFailedSet.has(d))
          ) {
            st.status = "skipped";
            st.error = {
              code: "upstream_failed",
              message: "Skipped because an upstream dependency failed.",
              recoverable: false,
              timestamp: new Date().toISOString(),
            };
            upstreamFailedSet.add(st.taskId);
            taskPropagated = true;
          }
        }
      }

      // Check if any ready subtasks require approval before execution
      for (const st of taskNode.subtasks) {
        if (
          (st.status === "pending" || st.status === "ready") &&
          st.permissions.isConsequential &&
          !st.permissions.approved
        ) {
          const depsDone = st.dependencies.every((d) => {
            if (upstreamFailedSet.has(d)) return false;
            const dep = taskNode.subtasks.find((x) => x.taskId === d);
            return (
              dep &&
              (dep.status === "completed" ||
                dep.status === "unverified" ||
                dep.status === "skipped")
            );
          });
          if (depsDone) {
            st.status = "awaiting_approval";
            sessionCtx.approvalState.pendingSubtaskId = st.taskId;
            sessionCtx.approvalState.prompt = `Approval required for "${st.title}" (${st.capabilityId}).`;
          }
        }
      }

      const readyAll = getExecutableParallelSubtasks(sessionCtx)
        .filter((st) => !st.dependencies.some((d) => upstreamFailedSet.has(d)))
        .sort((a, b) => (b.priority ?? 5) - (a.priority ?? 5));

      const batch: Subtask[] = [];
      for (const candidate of readyAll) {
        if (batch.length >= waveMax) break;
        if (
          tryAcquireResourceLock(
            waveLocks,
            candidate.taskId,
            candidate.tabOwnership,
            candidate.fileOwnership,
          )
        ) {
          candidate.status = "running";
          candidate.startedAt = new Date().toISOString();
          batch.push(candidate);
        }
      }
      syncSessionLocks();
      return batch;
    },
    onNoReadyBatch: () => {
      // Nothing else ready to schedule in this wave
    },
    getId: (st) => st.taskId,
    runItem: async (st) => {
      const startMs = Date.now();
      const span = startTelemetrySpan({
        correlationId: taskNode.taskId,
        type: "agent.execute",
        userId: sessionCtx.userId ?? undefined,
        detail: `${st.agentId}:${st.capabilityId} (${st.title})`,
      });
      let attempt = 0;
      const isBrowserSideEffectCapability =
        /^(?:fill_form|smart_fill|click_element|send_reply|submit_form|universal_action|send_email|send_message)$/i.test(
          String(st.capabilityId || ""),
        ) ||
        /\b(?:click|fill|send|submit|publish|pay|delete)\b/i.test(String(st.capabilityId || "")) ||
        Boolean(st.permissions?.isConsequential);
      // Safety rule 1(b): never auto-re-run browser click/fill/send actions on transient or other errors
      const maxAttempts = isBrowserSideEffectCapability ? 1 : Math.max(1, (st.retryLimit ?? 1) + 1);
      let finalRes: AgentExecutionResult | null = null;
      let lastErrMsg = "";

      while (attempt < maxAttempts) {
        if (sessionCtx.cancelRequested) {
          st.status = "cancelled";
          break;
        }
        attempt += 1;
        try {
          const res = await executor(st, env);
          finalRes = res;
          if (res.ok) {
            break;
          }
          lastErrMsg = res.error || res.summary;
          if (res.requiresApproval) {
            st.status = "awaiting_approval";
            sessionCtx.approvalState.pendingSubtaskId = st.taskId;
            sessionCtx.approvalState.prompt = res.approvalPrompt || res.summary;
            break;
          }
          if (!res.recoverable || isBrowserSideEffectCapability || attempt >= maxAttempts) {
            break;
          }
          st.retryCount += 1;
        } catch (err) {
          lastErrMsg = err instanceof Error ? err.message : String(err);
          if (isBrowserSideEffectCapability || attempt >= maxAttempts) break;
          st.retryCount += 1;
        }
      }

      st.durationMs = Date.now() - startMs;

      if (st.status === "cancelled" || st.status === "awaiting_approval") {
        if (finalRes) agentResults[st.taskId] = finalRes;
        return;
      }

      if (finalRes && finalRes.ok) {
        const isVerified = finalRes.verified !== false;
        st.status = isVerified ? "completed" : "unverified";
        st.completedAt = new Date().toISOString();
        st.output = finalRes.data ?? { summary: finalRes.summary };
        st.verification = {
          verified: isVerified,
          strategy: `agent:${finalRes.agentId}`,
          detail: finalRes.verificationDetail,
        };
        agentResults[st.taskId] = finalRes;

        sessionCtx.executionHistory.push({
          timestamp: st.completedAt,
          agentId: st.agentId,
          subtaskId: st.taskId,
          action: st.capabilityId,
          outcome: isVerified ? "ok" : "error",
          detail: isVerified
            ? finalRes.summary
            : `[unverified] ${finalRes.summary} (${finalRes.verificationDetail})`,
        });
        checkpoint = recordStepCheckpoint(checkpoint, st.taskId, st.output);
        span.finish("ok", finalRes.summary, {
          agentId: st.agentId,
          capabilityId: st.capabilityId,
          verified: isVerified,
        });
        options.onSubtaskComplete?.(st, finalRes);
      } else {
        st.status = "failed";
        const diag = sanitizeDiagnosticReport({
          component: "agent_execution",
          errorMessage: lastErrMsg || "Subtask execution failed",
          taskId: st.taskId,
          agentId: st.agentId,
          capabilityId: st.capabilityId,
        });
        const recovery = planDeterministicRecovery(diag);
        st.error = {
          code: diag.attribution,
          message: diag.errorMessage,
          attribution: diag.attribution,
          recoverable: recovery.canAutoExecute,
          timestamp: diag.timestamp,
          fingerprint: diag.fingerprint,
        };
        if (finalRes) agentResults[st.taskId] = finalRes;
        sessionCtx.executionHistory.push({
          timestamp: diag.timestamp,
          agentId: st.agentId,
          subtaskId: st.taskId,
          action: st.capabilityId,
          outcome: "error",
          detail: diag.errorMessage,
        });
        span.finish("error", diag.errorMessage, {
          agentId: st.agentId,
          capabilityId: st.capabilityId,
          failureCategory: diag.failureCategory,
        });

        // Optional dynamic replanning: append isolated self-healing/fallback subtask once
        if (
          options.enableDynamicReplanning &&
          recovery.canAutoExecute &&
          (taskNode.replannedCount ?? 0) < 2
        ) {
          taskNode.replannedCount = (taskNode.replannedCount ?? 0) + 1;
          const healId = `${st.taskId}_replan_${taskNode.replannedCount}`;
          taskNode.subtasks.push({
            taskId: healId,
            parentTaskId: taskNode.taskId,
            title: `Recover & diagnose "${st.title}"`,
            agentId: "self_healing",
            capabilityId: "undo_reversible_action",
            dependencies: [],
            status: "pending",
            priority: 8,
            retryLimit: 0,
            retryCount: 0,
            permissions: {
              requiredLevel: "observe",
              isConsequential: false,
              approved: true,
            },
          });
          replannedSubtasks.push(healId);
        }
      }
    },
    onAfterWave: () => {
      syncSessionLocks();
      options.onCheckpoint?.(checkpoint);
    },
  });

  syncSessionLocks();

  // Isolate downstream dependents of failed subtasks transitively without clobbering unrelated branches
  const failedSet = new Set(
    taskNode.subtasks
      .filter(
        (s) =>
          s.status === "failed" ||
          s.status === "cancelled" ||
          (s.status === "skipped" && s.error?.code === "upstream_failed"),
      )
      .map((s) => s.taskId),
  );
  let postPropagated = true;
  while (postPropagated) {
    postPropagated = false;
    for (const st of taskNode.subtasks) {
      if (
        (st.status === "pending" || st.status === "ready") &&
        st.dependencies.some((d) => failedSet.has(d))
      ) {
        st.status = "skipped";
        st.error = {
          code: "upstream_failed",
          message: "Skipped because an upstream dependency failed.",
          recoverable: false,
          timestamp: new Date().toISOString(),
        };
        failedSet.add(st.taskId);
        postPropagated = true;
      }
    }
  }

  syncSessionSubtaskBuckets(sessionCtx);

  const completedIds = taskNode.subtasks
    .filter((s) => s.status === "completed")
    .map((s) => s.taskId);
  const unverifiedIds = taskNode.subtasks
    .filter((s) => s.status === "unverified")
    .map((s) => s.taskId);
  const failedIds = taskNode.subtasks.filter((s) => s.status === "failed").map((s) => s.taskId);
  const awaitingApprovalIds = taskNode.subtasks
    .filter((s) => s.status === "awaiting_approval")
    .map((s) => s.taskId);
  const cancelledIds = taskNode.subtasks
    .filter((s) => s.status === "cancelled")
    .map((s) => s.taskId);

  if (taskNode.status !== "cancelled" && taskNode.status !== "paused") {
    if (awaitingApprovalIds.length > 0) {
      taskNode.status = "awaiting_approval";
    } else if (failedIds.length > 0) {
      taskNode.status =
        completedIds.length > 0 || unverifiedIds.length > 0 ? "partially_completed" : "failed";
    } else if (unverifiedIds.length > 0) {
      taskNode.status = "unverified";
    } else if (completedIds.length === taskNode.subtasks.length) {
      taskNode.status = "completed";
    } else {
      taskNode.status = "planned";
    }
  }

  taskNode.updatedAt = new Date().toISOString();
  sessionCtx.checkpoints = [checkpoint, ...sessionCtx.checkpoints].slice(0, 10);

  return {
    taskNode,
    checkpoint,
    parallelWaves,
    maxObservedConcurrency,
    completedIds,
    unverifiedIds,
    failedIds,
    awaitingApprovalIds,
    cancelledIds,
    replannedSubtasks,
    agentResults,
  };
}

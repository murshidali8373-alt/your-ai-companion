/**
 * Multi-Agent Orchestration & DAG Control API Endpoint
 * Supports listing all 15 agents, executing parallel DAG objectives through the
 * Unified Orchestrator, polling status/checkpoints, persisting/restoring full run inputs,
 * and Pause/Resume/Cancel/Retry/Approve/Skip controls.
 */

import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  extensionJsonResponse,
  handleExtensionOptions,
} from "@/lib/extension-cors.server";
import {
  getGuestHeaders,
  resolveExtensionScope,
} from "@/lib/guest-session.server";
import { checkApiRateLimit, extractCallerKey } from "@/lib/security/guardrails.server";
import { recordTelemetry } from "@/lib/telemetry/observability.server";
import { listSpecializedAgents } from "@/lib/agents/agents-registry";
import {
  getDagController,
  isDagRunActive,
  skipDagSubtask,
} from "@/lib/agents/dag-executor";
import {
  orchestrateAgentDagRun,
  resumeOrchestratedAgentDagRun,
  type OrchestrateAgentDagInput,
} from "@/lib/engines/unified-orchestrator";
import {
  dagControlActionSchema,
  type AgentDagRunState,
} from "@/lib/agents/types";
import {
  readScopedCollection,
  updateScopedCollection,
} from "@/lib/persistence/store.server";
import type { PageSnapshot } from "@/shared/page-snapshot";

const runObjectiveSchema = z.object({
  objective: z.string().min(2).max(2000),
  fileName: z.string().max(260).optional(),
  comparisonFileName: z.string().max(260).optional(),
  keyField: z.string().max(120).optional(),
  compareFields: z.array(z.string().max(120)).max(20).optional(),
  rows: z.array(z.record(z.unknown())).max(5000).optional(),
  comparisonRows: z.array(z.record(z.unknown())).max(5000).optional(),
  uploadedBufferBase64: z.string().max(16_000_000).optional(),
  outputFormats: z.array(z.enum(["xlsx", "docx", "pdf", "csv", "json"])).optional(),
  researchSources: z
    .array(
      z.object({
        id: z.string(),
        url: z.string(),
        title: z.string(),
        domain: z.string(),
        snippets: z.array(z.string()),
      }),
    )
    .optional(),
  messages: z
    .array(
      z.object({
        sender: z.string(),
        timestamp: z.string().optional(),
        text: z.string(),
      }),
    )
    .optional(),
  snapshot: z.any().optional(),
  maxConcurrency: z.number().int().min(1).max(8).optional(),
  requiresSendApproval: z.boolean().optional(),
  privacyMode: z.boolean().optional(),
});

const patchControlSchema = z.object({
  runId: z.string().min(1),
  action: dagControlActionSchema,
  subtaskId: z.string().optional(),
});

export type PersistedDagRunInputs = Omit<
  OrchestrateAgentDagInput,
  "userId" | "onCheckpoint"
> & {
  savedAt: string;
};

function checkAgentsRateLimit(request: Request, scopeId: string): Response | null {
  const callerKey = extractCallerKey(request, scopeId);
  const rate = checkApiRateLimit("extension_agents", callerKey, {
    maxRequests: 60,
    windowMs: 60_000,
  });
  if (rate.allowed) return null;
  recordTelemetry({
    type: "security.block",
    outcome: "blocked",
    userId: scopeId,
    detail: `Rate limit exceeded on /api/public/extension/agents (${callerKey})`,
  });
  return extensionJsonResponse(
    request,
    {
      ok: false,
      error: "rate_limited",
      message: `Too many agent requests. Retry after ${rate.retryAfterSeconds}s.`,
      retryAfterSeconds: rate.retryAfterSeconds,
    },
    429,
  );
}

async function persistRun(userId: string, run: AgentDagRunState): Promise<void> {
  await updateScopedCollection<AgentDagRunState[]>(userId, "dag_runs", [], (runs) => {
    const idx = runs.findIndex((r) => r.runId === run.runId);
    if (idx >= 0) {
      const next = [...runs];
      next[idx] = run;
      return next;
    }
    return [run, ...runs.slice(0, 29)];
  });
}

async function persistRunInputs(userId: string, inputs: PersistedDagRunInputs): Promise<void> {
  await updateScopedCollection<Record<string, PersistedDagRunInputs>>(
    userId,
    "dag_run_inputs",
    {},
    (map) => {
      const next: Record<string, PersistedDagRunInputs> = {
        ...map,
        [inputs.runId]: inputs,
      };
      const entries = Object.entries(next);
      if (entries.length > 30) {
        entries.sort((a, b) => (a[1].savedAt > b[1].savedAt ? -1 : 1));
        return Object.fromEntries(entries.slice(0, 30));
      }
      return next;
    },
  );
}

async function readRunInputs(
  userId: string,
  runId: string,
): Promise<PersistedDagRunInputs | null> {
  const map = await readScopedCollection<Record<string, PersistedDagRunInputs>>(
    userId,
    "dag_run_inputs",
    {},
  );
  return map[runId] ?? null;
}

export const Route = createFileRoute("/api/public/extension/agents")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => handleExtensionOptions(request),
      GET: async ({ request }) => {
        const scope = await resolveExtensionScope(request);
        const limited = checkAgentsRateLimit(request, scope.scopeId);
        if (limited) return limited;

        const userId = scope.scopeId;
        const isGuest = scope.isGuest;
        const guestHeaders = getGuestHeaders(scope);
        const guestPayload = scope.guestSessionId ? { guestSessionId: scope.guestSessionId } : {};

        const url = new URL(request.url);
        const runId = url.searchParams.get("runId");

        const runs = await readScopedCollection<AgentDagRunState[]>(userId, "dag_runs", []);
        if (runId) {
          const found = runs.find((r) => r.runId === runId);
          if (!found) {
            return extensionJsonResponse(
              request,
              { ok: false, error: "DAG run not found", ...guestPayload },
              404,
              guestHeaders,
            );
          }
          return extensionJsonResponse(
            request,
            { ok: true, run: found, isGuest, ...guestPayload },
            200,
            guestHeaders,
          );
        }

        return extensionJsonResponse(
          request,
          {
            ok: true,
            agents: listSpecializedAgents(),
            runs,
            isGuest,
            ...guestPayload,
          },
          200,
          guestHeaders,
        );
      },

      POST: async ({ request }) => {
        const scope = await resolveExtensionScope(request);
        const limited = checkAgentsRateLimit(request, scope.scopeId);
        if (limited) return limited;

        const userId = scope.scopeId;
        const isGuest = scope.isGuest;
        const guestHeaders = getGuestHeaders(scope);
        const guestPayload = scope.guestSessionId ? { guestSessionId: scope.guestSessionId } : {};

        let body: z.infer<typeof runObjectiveSchema>;
        try {
          body = runObjectiveSchema.parse(await request.json());
        } catch (err) {
          return extensionJsonResponse(
            request,
            {
              ok: false,
              error: err instanceof Error ? err.message : "Invalid multi-agent payload",
              ...guestPayload,
            },
            400,
            guestHeaders,
          );
        }

        const runId = `dag_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const runInputs: PersistedDagRunInputs = {
          runId,
          objective: body.objective,
          fileName: body.fileName,
          comparisonFileName: body.comparisonFileName,
          keyField: body.keyField,
          compareFields: body.compareFields,
          rows: body.rows,
          comparisonRows: body.comparisonRows,
          uploadedBufferBase64: body.uploadedBufferBase64,
          outputFormats: body.outputFormats,
          researchSources: body.researchSources,
          messages: body.messages,
          snapshot: (body.snapshot as PageSnapshot | null | undefined) ?? null,
          maxConcurrency: body.maxConcurrency,
          requiresSendApproval: body.requiresSendApproval,
          privacyMode: body.privacyMode,
          savedAt: new Date().toISOString(),
        };

        // Never retain raw uploaded file bytes on disk for guests beyond the run
        const persistedInputs: PersistedDagRunInputs = isGuest
          ? { ...runInputs, uploadedBufferBase64: undefined }
          : runInputs;

        await persistRunInputs(userId, persistedInputs);

        try {
          const run = await orchestrateAgentDagRun({
            ...runInputs,
            userId,
            onCheckpoint: async (state) => {
              await persistRun(userId, state);
            },
          });

          return extensionJsonResponse(
            request,
            { ok: true, run, isGuest, ...guestPayload },
            200,
            guestHeaders,
          );
        } catch (err) {
          console.error("[extension/agents] POST error:", err);
          return extensionJsonResponse(
            request,
            {
              ok: false,
              error: "agent_execution_failed",
              message: err instanceof Error ? err.message : "Failed to execute agent plan.",
              ...guestPayload,
            },
            500,
            guestHeaders,
          );
        }
      },

      PATCH: async ({ request }) => {
        const scope = await resolveExtensionScope(request);
        const limited = checkAgentsRateLimit(request, scope.scopeId);
        if (limited) return limited;

        const userId = scope.scopeId;
        const isGuest = scope.isGuest;
        const guestHeaders = getGuestHeaders(scope);
        const guestPayload = scope.guestSessionId ? { guestSessionId: scope.guestSessionId } : {};

        let body: z.infer<typeof patchControlSchema>;
        try {
          body = patchControlSchema.parse(await request.json());
        } catch {
          return extensionJsonResponse(
            request,
            { ok: false, error: "Invalid DAG control payload", ...guestPayload },
            400,
            guestHeaders,
          );
        }

        const runs = await readScopedCollection<AgentDagRunState[]>(userId, "dag_runs", []);
        const existing = runs.find((r) => r.runId === body.runId);
        if (!existing) {
          return extensionJsonResponse(
            request,
            { ok: false, error: "DAG run not found", ...guestPayload },
            404,
            guestHeaders,
          );
        }

        const ctrl = getDagController(body.runId);
        const liveActive = isDagRunActive(body.runId);

        if (body.action === "pause") {
          ctrl?.pause();
          existing.status = "paused";
          existing.updatedAt = new Date().toISOString();
          await persistRun(userId, existing);
          return extensionJsonResponse(
            request,
            { ok: true, run: existing, isGuest, ...guestPayload },
            200,
            guestHeaders,
          );
        }

        if (body.action === "cancel") {
          ctrl?.cancel();
          if (existing.subtasks.some((s) => s.status === "running")) {
            existing.unconfirmedStopNote =
              "Cancelled while in-flight step(s) were active; external actions already dispatched cannot be rolled back automatically.";
          }
          existing.status = "cancelled";
          for (const st of existing.subtasks) {
            if (
              st.status === "pending" ||
              st.status === "ready" ||
              st.status === "paused" ||
              st.status === "awaiting_approval"
            ) {
              st.status = "cancelled";
            }
          }
          existing.updatedAt = new Date().toISOString();
          await persistRun(userId, existing);
          return extensionJsonResponse(
            request,
            { ok: true, run: existing, isGuest, ...guestPayload },
            200,
            guestHeaders,
          );
        }

        if (body.action === "skip_step") {
          if (!body.subtaskId) {
            return extensionJsonResponse(
              request,
              { ok: false, error: "subtaskId is required for skip_step", ...guestPayload },
              400,
              guestHeaders,
            );
          }
          const skipRes = ctrl
            ? ctrl.skipStep(body.subtaskId)
            : skipDagSubtask(existing, body.subtaskId);
          if (!skipRes.ok) {
            return extensionJsonResponse(
              request,
              { ok: false, error: skipRes.reason || "Cannot skip this subtask", ...guestPayload },
              409,
              guestHeaders,
            );
          }
          if (ctrl) {
            const liveState = ctrl.getRunState();
            const target = existing.subtasks.find((s) => s.id === body.subtaskId);
            if (target) {
              target.status = "skipped";
              target.error = "Skipped by user.";
              target.completedAt = liveState.updatedAt;
            }
            existing.status = liveState.status;
            existing.completedAt = liveState.completedAt;
            existing.updatedAt = liveState.updatedAt;
          }
          await persistRun(userId, existing);
          if (skipRes.completedRun || existing.status !== "running" || liveActive) {
            return extensionJsonResponse(
              request,
              { ok: true, run: existing, isGuest, ...guestPayload },
              200,
              guestHeaders,
            );
          }
        }

        // Resume, retry_failed, or approve_step — re-run remaining DAG via Unified Orchestrator
        if (body.action === "approve_step" && body.subtaskId) {
          ctrl?.approveStep(body.subtaskId);
          for (const st of existing.subtasks) {
            if (st.id === body.subtaskId) {
              st.approved = true;
              st.status = "pending";
            }
          }
        } else if (body.action === "retry_failed") {
          ctrl?.retryFailed();
          for (const st of existing.subtasks) {
            if (st.status === "failed") {
              st.status = "pending";
              st.retryCount = 0;
              st.error = undefined;
            }
          }
        } else if (body.action === "resume") {
          ctrl?.resume();
          for (const st of existing.subtasks) {
            if (st.status === "paused") st.status = "pending";
          }
        }

        if (liveActive) {
          existing.status = "running";
          existing.updatedAt = new Date().toISOString();
          await persistRun(userId, existing);
          return extensionJsonResponse(
            request,
            { ok: true, run: existing, isGuest, ...guestPayload },
            200,
            guestHeaders,
          );
        }

        const savedInputs = await readRunInputs(userId, existing.runId);

        try {
          const updatedRun = await resumeOrchestratedAgentDagRun({
            userId,
            existingRunState: existing,
            savedInputs,
            onCheckpoint: async (state) => {
              await persistRun(userId, state);
            },
          });

          return extensionJsonResponse(
            request,
            { ok: true, run: updatedRun, isGuest, ...guestPayload },
            200,
            guestHeaders,
          );
        } catch (err) {
          console.error("[extension/agents] PATCH error:", err);
          return extensionJsonResponse(
            request,
            {
              ok: false,
              error: "agent_execution_failed",
              message: err instanceof Error ? err.message : "Failed to update agent run.",
              ...guestPayload,
            },
            500,
            guestHeaders,
          );
        }
      },
    },
  },
});

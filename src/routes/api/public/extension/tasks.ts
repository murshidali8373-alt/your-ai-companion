/**
 * Public extension endpoint to list recent tasks and record execution progress.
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

const postSchema = z.object({
  id: z.string().optional(),
  title: z.string().min(1).max(300),
  intent: z.string().default("multi_action"),
  buddySlug: z.string().optional(),
  pageUrl: z.string().optional(),
  pageTitle: z.string().optional(),
  status: z
    .enum([
      "running",
      "completed",
      "failed",
      "cancelled",
      "paused",
      "awaiting_approval",
      "waiting_for_user_assistance",
    ])
    .default("completed"),
  answer: z.string().optional(),
  error: z.string().optional(),
  latencyMs: z.number().optional(),
  checkpoint: z.record(z.unknown()).optional(),
  needsUserAttention: z.boolean().optional(),
  attentionReason: z.string().optional(),
  idempotencyKey: z.string().optional(),
  steps: z
    .array(
      z.object({
        id: z.string().optional(),
        phase: z.string(),
        detail: z.string().optional(),
        status: z.string().optional(),
        actionHash: z.string().optional(),
      }),
    )
    .optional(),
});

import {
  readScopedCollection,
  updateScopedCollection,
} from "@/lib/persistence/store.server";

interface StoredGuestTask {
  id: string;
  title: string;
  intent: string;
  buddySlug?: string;
  pageUrl?: string;
  pageTitle?: string;
  status: string;
  answer?: string;
  error?: string;
  latencyMs?: number;
  checkpoint?: Record<string, unknown>;
  needsUserAttention?: boolean;
  attentionReason?: string;
  idempotencyKey?: string;
  created_at: string;
}

function checkTasksRateLimit(request: Request, scopeId: string): Response | null {
  const callerKey = extractCallerKey(request, scopeId);
  const rate = checkApiRateLimit("extension_tasks", callerKey, {
    maxRequests: 60,
    windowMs: 60_000,
  });
  if (rate.allowed) return null;
  recordTelemetry({
    type: "security.block",
    outcome: "blocked",
    userId: scopeId,
    detail: `Rate limit exceeded on /api/public/extension/tasks (${callerKey})`,
  });
  return extensionJsonResponse(
    request,
    {
      ok: false,
      error: "rate_limited",
      message: `Too many task requests. Retry after ${rate.retryAfterSeconds}s.`,
      retryAfterSeconds: rate.retryAfterSeconds,
    },
    429,
  );
}

export const Route = createFileRoute("/api/public/extension/tasks")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => handleExtensionOptions(request),
      GET: async ({ request }) => {
        const scope = await resolveExtensionScope(request);
        const limited = checkTasksRateLimit(request, scope.scopeId);
        if (limited) return limited;

        const url = new URL(request.url);
        const requestedTaskId = url.searchParams.get("taskId");
        const auth = scope.auth;

        if (auth) {
          if (requestedTaskId) {
            const { data, error } = await auth.db
              .from("tasks")
              .select("id, title, intent, buddy_slug, page_url, page_title, status, answer, error, latency_ms, created_at")
              .eq("id", requestedTaskId)
              .eq("user_id", auth.userId)
              .single();

            if (error || !data) {
              return extensionJsonResponse(request, { ok: false, error: "Task not found" }, 404);
            }
            return extensionJsonResponse(request, { ok: true, task: data, isGuest: false });
          }

          const { data, error } = await auth.db
            .from("tasks")
            .select("id, title, intent, buddy_slug, page_url, page_title, status, answer, error, latency_ms, created_at")
            .eq("user_id", auth.userId)
            .order("created_at", { ascending: false })
            .limit(20);

          if (error) {
            return extensionJsonResponse(request, { ok: false, error: "Failed to fetch tasks", tasks: [] }, 500);
          }

          return extensionJsonResponse(request, { ok: true, tasks: data || [], isGuest: false });
        }

        const guestHeaders = getGuestHeaders(scope);
        const guestPayload = scope.guestSessionId ? { guestSessionId: scope.guestSessionId } : {};

        // Per-client isolated guest handling
        const guestTasks = await readScopedCollection<StoredGuestTask[]>(scope.scopeId, "tasks", []);
        if (requestedTaskId) {
          const match = guestTasks.find((t) => t.id === requestedTaskId);
          if (!match) {
            return extensionJsonResponse(
              request,
              { ok: false, error: "Task not found", ...guestPayload },
              404,
              guestHeaders,
            );
          }
          return extensionJsonResponse(
            request,
            { ok: true, task: match, isGuest: true, ...guestPayload },
            200,
            guestHeaders,
          );
        }

        return extensionJsonResponse(
          request,
          {
            ok: true,
            tasks: guestTasks.slice(0, 20),
            isGuest: true,
            ...guestPayload,
          },
          200,
          guestHeaders,
        );
      },

      POST: async ({ request }) => {
        const scope = await resolveExtensionScope(request);
        const limited = checkTasksRateLimit(request, scope.scopeId);
        if (limited) return limited;

        const auth = scope.auth;
        const guestHeaders = getGuestHeaders(scope);
        const guestPayload = scope.guestSessionId ? { guestSessionId: scope.guestSessionId } : {};

        let body: z.infer<typeof postSchema>;
        try {
          body = postSchema.parse(await request.json());
        } catch {
          return extensionJsonResponse(
            request,
            { ok: false, message: "Invalid task data", ...guestPayload },
            400,
            guestHeaders,
          );
        }

        const taskId = body.id || `task_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

        if (auth) {
          const { error } = await auth.db.from("tasks").upsert({
            id: taskId,
            user_id: auth.userId,
            title: body.title,
            intent: body.intent,
            buddy_slug: body.buddySlug || "friendly",
            page_url: body.pageUrl || null,
            page_title: body.pageTitle || null,
            status: body.status,
            answer: body.answer || null,
            error: body.error || null,
            latency_ms: body.latencyMs || null,
            updated_at: new Date().toISOString(),
          });

          if (error) {
            console.error("[extension/tasks] db error:", error);
            return extensionJsonResponse(
              request,
              { ok: false, error: "Failed to persist task", message: error.message },
              500,
            );
          }

          if (body.steps && body.steps.length > 0) {
            const events = body.steps.map((s) => ({
              task_id: taskId,
              user_id: auth.userId,
              phase: s.phase,
              detail: s.detail || null,
              payload: {
                status: s.status || "completed",
                actionHash: s.actionHash || null,
              },
            }));
            try {
              await auth.db.from("task_events").insert(events);
            } catch {
              // Non-fatal
            }
          }

          return extensionJsonResponse(request, { ok: true, taskId, status: body.status, checkpoint: body.checkpoint });
        }

        // Per-client isolated guest handling
        const taskEntry: StoredGuestTask = {
          id: taskId,
          title: body.title,
          intent: body.intent,
          buddySlug: body.buddySlug,
          pageUrl: body.pageUrl,
          pageTitle: body.pageTitle,
          status: body.status,
          answer: body.answer,
          error: body.error,
          latencyMs: body.latencyMs,
          checkpoint: body.checkpoint,
          needsUserAttention: body.needsUserAttention,
          attentionReason: body.attentionReason,
          idempotencyKey: body.idempotencyKey,
          created_at: new Date().toISOString(),
        };

        await updateScopedCollection<StoredGuestTask[]>(scope.scopeId, "tasks", [], (list) => {
          const existingIdx = list.findIndex((t) => t.id === taskId);
          if (existingIdx >= 0) {
            const next = [...list];
            next[existingIdx] = taskEntry;
            return next;
          }
          return [taskEntry, ...list.slice(0, 49)];
        });

        return extensionJsonResponse(
          request,
          {
            ok: true,
            taskId,
            status: body.status,
            checkpoint: body.checkpoint,
            isGuest: true,
            ...guestPayload,
          },
          200,
          guestHeaders,
        );
      },
    },
  },
});


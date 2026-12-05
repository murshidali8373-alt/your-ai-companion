/**
 * "Buddy, diagnose yourself." Reports what the extension needs to know without
 * leaking configuration details. Signed-in callers additionally get their own
 * account health.
 */

import { createFileRoute } from "@tanstack/react-router";

import { getGeminiKey, isProviderConfigured } from "@/lib/ai/provider-keys.server";
import {
  extensionJsonResponse,
  handleExtensionOptions,
} from "@/lib/extension-cors.server";
import { evaluateReleaseReadiness } from "@/lib/release/release-readiness.server";
import { checkApiRateLimit, extractCallerKey } from "@/lib/security/guardrails.server";
import { verifyBearer } from "@/lib/supabase-bearer.server";

export const Route = createFileRoute("/api/public/extension/health")({
  server: {
    handlers: {
      OPTIONS: async (ctx?: { request?: Request }) => handleExtensionOptions(ctx?.request),
      GET: async (ctx?: { request?: Request }) => {
        const request = ctx?.request;
        if (request) {
          const callerKey = extractCallerKey(request, null);
          const rate = checkApiRateLimit("extension_health", callerKey, {
            maxRequests: 120,
            windowMs: 60_000,
          });
          if (!rate.allowed) {
            return extensionJsonResponse(
              request,
              {
                ok: false,
                error: "rate_limited",
                message: `Too many health checks. Retry after ${rate.retryAfterSeconds}s.`,
                retryAfterSeconds: rate.retryAfterSeconds,
              },
              429,
            );
          }
        }
        const correlationId =
          request?.headers?.get("x-request-id")?.trim() ||
          request?.headers?.get("x-correlation-id")?.trim() ||
          crypto.randomUUID();
        const geminiKey = getGeminiKey();
        const hasGemini = Boolean(geminiKey);
        const providerNames = [
          "gemini",
          "lovable-gateway",
          "groq",
          "openrouter",
          "openai",
          "anthropic",
          "github",
          "cloudflare",
          "huggingface",
          "ollama",
        ] as const;
        const configuredProviders = providerNames.filter((p) => isProviderConfigured(p));
        const hasAnyProvider = configuredProviders.length > 0;

        const checks: Record<string, { ok: boolean; detail: string }> = {
          backend: { ok: false, detail: "not checked" },
          ai: {
            ok: hasAnyProvider,
            detail: hasGemini
              ? "gemini configured"
              : hasAnyProvider
                ? `configured (${configuredProviders.join(", ")})`
                : "not configured — set GEMINI_API_KEY (or GOOGLE_API_KEY) on server or add key in Extension Settings",
          },
          session: { ok: false, detail: "signed out" },
        };

        let auth: Awaited<ReturnType<typeof verifyBearer>> = null;
        try {
          auth = await verifyBearer(request?.headers.get("authorization") ?? null);
        } catch (error) {
          console.error(
            "[extension/health] auth",
            error instanceof Error ? error.message : "verification_failed",
          );
        }

        if (auth) {
          checks["session"] = { ok: true, detail: "signed in" };
          const { error } = await auth.db
            .from("permission_settings")
            .select("level")
            .eq("user_id", auth.userId)
            .maybeSingle();
          checks["backend"] = error
            ? { ok: false, detail: "database unreachable" }
            : { ok: true, detail: "reachable" };
          const { data: usage } = await auth.db
            .from("usage_counters")
            .select("requests")
            .eq("user_id", auth.userId)
            .order("day", { ascending: false })
            .limit(1)
            .maybeSingle();
          checks["usage"] = {
            ok: true,
            detail: `${usage?.requests ?? 0} requests today`,
          };
        } else {
          checks["backend"] = { ok: true, detail: "reachable" };
        }

        const backendReachable = Boolean(checks["backend"]?.ok);
        const aiConfigured = hasAnyProvider;
        const authValid = Boolean(auth);
        const url = request?.url ? new URL(request.url, "http://localhost") : null;
        const runLivePing = url?.searchParams.get("live") === "1";
        let aiLiveReachable: boolean | null = null;
        let aiLiveDetail = "skipped (pass ?live=1 to probe)";
        if (runLivePing && hasAnyProvider) {
          try {
            const { verifyProviderConnection } = await import("@/lib/ai/provider-adapters.server");
            const probeTarget = hasGemini ? "gemini" : configuredProviders[0]!;
            const pingRes = await verifyProviderConnection(probeTarget);
            aiLiveReachable = pingRes.ok;
            aiLiveDetail = `${probeTarget}: ${pingRes.message} (${pingRes.latencyMs}ms)`;
            checks["ai_live"] = { ok: pingRes.ok, detail: aiLiveDetail };
          } catch (err) {
            aiLiveReachable = false;
            aiLiveDetail = err instanceof Error ? err.message : "Live provider ping failed";
            checks["ai_live"] = { ok: false, detail: aiLiveDetail };
          }
        }

        const ok = Object.values(checks).every((c) => c.ok);
        const readiness = evaluateReleaseReadiness();
        return extensionJsonResponse(
          request,
          {
            ok,
            correlationId,
            requestId: correlationId,
            backendReachable,
            aiConfigured,
            aiLiveReachable,
            authValid,
            planes: {
              backend: checks["backend"],
              auth: checks["session"],
              aiConfig: checks["ai"],
              aiLive: { ok: aiLiveReachable, detail: aiLiveDetail },
            },
            checks,
            providers: {
              geminiConfigured: hasGemini,
              configuredProviders,
            },
            readiness: {
              readyForRelease: readiness.readyForRelease,
              score: readiness.score,
              blockerCount: readiness.blockers.length,
              warningCount: readiness.warnings.length,
            },
            version: "0.1.0",
          },
          200,
        );
      },
    },
  },
});

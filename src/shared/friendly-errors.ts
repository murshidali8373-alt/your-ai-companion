/**
 * Unified friendly Hinglish error mapper & transient auto-retry helper (B4).
 * Maps all failure classes cleanly (400/401/403/404/429/5xx/timeout/network/provider/model)
 * and keeps raw technical HTTP/stack details separate.
 */

export type FriendlyErrorCode =
  | "network_down"
  | "auth_401_403"
  | "bad_request_400"
  | "not_found_404"
  | "rate_limit_429"
  | "server_5xx_503"
  | "timeout"
  | "provider_not_configured"
  | "model_not_in_list";

export interface FriendlyErrorInput {
  status?: number | null;
  code?: string | null;
  kind?: string | null;
  message?: string | null;
  provider?: string | null;
  model?: string | null;
  retryAfterSeconds?: number | null;
  details?: string | null;
  autoRouting?: boolean | null;
}

export interface FriendlyErrorResult {
  code: FriendlyErrorCode;
  userMessage: string;
  nextStep: string;
  technicalDetails: string;
  retryAfterSeconds: number | null;
  retryable: boolean;
}

export function extractRetryAfterSeconds(raw: FriendlyErrorInput): number | null {
  if (
    typeof raw.retryAfterSeconds === "number" &&
    Number.isFinite(raw.retryAfterSeconds) &&
    raw.retryAfterSeconds > 0
  ) {
    return Math.ceil(raw.retryAfterSeconds);
  }
  const combined = `${raw.message || ""} ${raw.details || ""}`;
  const m =
    combined.match(/retry\s+after\s+(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?)?/i) ||
    combined.match(/wait\s+(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?)/i);
  if (m?.[1]) {
    const val = Math.ceil(Number(m[1]));
    if (Number.isFinite(val) && val > 0) return val;
  }
  return null;
}

export function mapFriendlyError(input: FriendlyErrorInput): FriendlyErrorResult {
  const status = typeof input.status === "number" ? input.status : null;
  const codeLower = String(input.code || input.kind || "").toLowerCase();
  const msg = String(input.message || "").trim();
  const msgLower = msg.toLowerCase();
  const providerLabel = input.provider ? String(input.provider) : "selected AI provider";
  const modelLabel = input.model ? String(input.model) : "selected model";
  const technicalParts = [
    status ? `HTTP ${status}` : null,
    input.code ? `code=${input.code}` : null,
    input.kind ? `kind=${input.kind}` : null,
    input.provider ? `provider=${input.provider}` : null,
    input.model ? `model=${input.model}` : null,
    msg || null,
    input.details && input.details !== msg ? input.details : null,
  ].filter(Boolean);
  const technicalDetails = technicalParts.join(" | ") || "Unknown error";

  // 1. Model not in list
  if (
    codeLower === "unknown_model" ||
    codeLower === "model_not_in_list" ||
    codeLower === "provider_model_mismatch" ||
    /unknown ai model|model.*not found|model.*not in list|invalid model/i.test(msgLower)
  ) {
    const nextStep = "Settings → AI Model Hub se ek valid model chunein ya Auto-Routing on karein.";
    return {
      code: "model_not_in_list",
      userMessage: `Selected model (${modelLabel}) available list mein nahi mila. ${nextStep}`,
      nextStep,
      technicalDetails,
      retryAfterSeconds: null,
      retryable: false,
    };
  }

  // 2. Provider not configured
  if (
    codeLower === "missing_api" ||
    codeLower === "not_connected" ||
    codeLower === "provider_not_configured" ||
    codeLower === "unknown_provider" ||
    /not configured|missing_api|api[_ ]?key.*missing|add .*_api_key|ollama.*not_connected|selected ai provider.*not configured/i.test(
      msgLower,
    )
  ) {
    const isAutoNoKey =
      input.autoRouting === true || String(input.provider || "").toLowerCase() === "auto";
    const resolvedProviderLabel = isAutoNoKey ? "Koi AI provider" : providerLabel;
    const nextStep = isAutoNoKey
      ? "pehle Settings mein provider chuno (AI Models tab mein apni API key add karein — Auto mode already ON hai par koi API key saved nahi hai)."
      : "pehle Settings mein provider chuno (Settings → AI Model Hub mein provider ki API key add karein ya Auto mode on karein).";
    return {
      code: "provider_not_configured",
      userMessage: `${resolvedProviderLabel} abhi configured nahi hai — ${nextStep}`,
      nextStep,
      technicalDetails,
      retryAfterSeconds: null,
      retryable: false,
    };
  }

  // 3. Rate limit (429)
  if (
    status === 429 ||
    codeLower === "rate_limit" ||
    codeLower === "rate_limited" ||
    /rate\s*limit|too many requests|429|quota/i.test(msgLower)
  ) {
    const retryAfter = extractRetryAfterSeconds(input) ?? 10;
    const nextStep = `Retry after ${retryAfter} seconds.`;
    return {
      code: "rate_limit_429",
      userMessage: `Abhi requests ki limit poori ho gayi hai. ${nextStep}`,
      nextStep,
      technicalDetails,
      retryAfterSeconds: retryAfter,
      retryable: true,
    };
  }

  // 4. Auth (401/403)
  if (
    status === 401 ||
    status === 403 ||
    codeLower === "auth" ||
    codeLower === "auth_error" ||
    codeLower === "unauthorized" ||
    /401|403|unauthorized|forbidden|invalid.*key|rejected your key|permission_denied|referer|referrer|service_disabled|session.*expired/i.test(
      msgLower,
    )
  ) {
    const combinedAuthText = `${msg} ${input.details || ""}`;
    const isApiKeyAuth =
      Boolean(input.provider) ||
      codeLower === "auth" ||
      codeLower === "auth_error" ||
      /api[\s_-]?key|rejected your key|referer|referrer|permission_denied|generativelanguage|service_disabled|provider/i.test(
        combinedAuthText,
      );
    const is403Restriction =
      status === 403 ||
      /\b403\b|forbidden|permission_denied|referer|referrer|service_disabled/i.test(
        combinedAuthText,
      );
    if (isApiKeyAuth && is403Restriction) {
      const nextStep =
        "AI Models tab mein unrestricted valid API key save karein (Google Cloud mein HTTP referrer restriction hata dein aur Generative Language API enable rakhein).";
      return {
        code: "auth_401_403",
        userMessage: `AI provider API key verify nahi ho saki (HTTP 403 Forbidden / key restriction). ${nextStep}`,
        nextStep,
        technicalDetails,
        retryAfterSeconds: null,
        retryable: false,
      };
    }
    if (isApiKeyAuth) {
      const nextStep = "AI Models tab mein apni API key check karke dobara save karein.";
      return {
        code: "auth_401_403",
        userMessage: `AI provider API key invalid ya unauthorized hai. ${nextStep}`,
        nextStep,
        technicalDetails,
        retryAfterSeconds: null,
        retryable: false,
      };
    }
    const nextStep = "Settings mein apni API key check karein ya dobara Sign In karein.";
    return {
      code: "auth_401_403",
      userMessage: `Authentication ya session verify nahi ho saki. ${nextStep}`,
      nextStep,
      technicalDetails,
      retryAfterSeconds: null,
      retryable: false,
    };
  }

  // 5. Timeout (408 / 504)
  if (
    status === 408 ||
    status === 504 ||
    codeLower === "timeout" ||
    codeLower === "aborted" ||
    /timed?\s*out|timeout|aborterror|took too long/i.test(msgLower)
  ) {
    const nextStep = "Connection slow ho sakta hai — ek baar Retry dabayein.";
    return {
      code: "timeout",
      userMessage: `Server ya AI se jawab aane mein time-out ho gaya (HTTP ${status === 504 ? 504 : 408}). ${nextStep}`,
      nextStep,
      technicalDetails,
      retryAfterSeconds: null,
      retryable: true,
    };
  }

  // 6. HTTP 404 / Route Not Found / Unpublished Shared URL
  if (
    status === 404 ||
    codeLower === "not_found" ||
    codeLower === "not_found_404" ||
    /\b404\b|not published|route not found|endpoint not found/i.test(msgLower)
  ) {
    const nextStep =
      "AI Buddy web app tab khula rakhein ya Settings → Backend Server URL mein live URL save karke Test Connection chalayein.";
    return {
      code: "not_found_404",
      userMessage: `Backend server par yeh route ya app abhi available nahi hai (HTTP 404). ${nextStep}`,
      nextStep,
      technicalDetails,
      retryAfterSeconds: null,
      retryable: false,
    };
  }

  // 7. HTTP 400 / Malformed or rejected request payload
  if (
    status === 400 ||
    codeLower === "bad_request" ||
    codeLower === "bad_request_400" ||
    codeLower === "validation_error" ||
    /\b400\b|bad request|malformed|invalid request/i.test(msgLower)
  ) {
    const nextStep = "Kripya apna sawal ya command thoda clearly dobara likhein.";
    return {
      code: "bad_request_400",
      userMessage: `Request format invalid ya incomplete tha (HTTP 400). ${nextStep}`,
      nextStep,
      technicalDetails,
      retryAfterSeconds: null,
      retryable: false,
    };
  }

  // 8. Server 5xx / 502 / 503
  if (
    (status !== null && status >= 500) ||
    codeLower === "outage" ||
    codeLower === "server_error" ||
    codeLower === "server" ||
    /\b50[0234]\b|service unavailable|overloaded|bad gateway|internal server error/i.test(msgLower)
  ) {
    const nextStep = "Thode seconds baad phir try karein.";
    const gatewayHint =
      status === 502 || status === 503 || /bad gateway|service unavailable/i.test(msgLower)
        ? ` (HTTP ${status || 503} gateway/unavailable)`
        : status === 500
          ? " (HTTP 500 internal error)"
          : "";
    return {
      code: "server_5xx_503",
      userMessage: `Server ya AI service abhi temporarily busy/unavailable hai${gatewayHint}. ${nextStep}`,
      nextStep,
      technicalDetails,
      retryAfterSeconds: null,
      retryable: true,
    };
  }

  // 9. Network / CORS / TLS down (default transport failure)
  const isTlsOrCors = /cors|ssl|tls|certificate|err_cert|networkerror|failed to fetch/i.test(
    msgLower,
  );
  const nextStep = isTlsOrCors
    ? "Internet, CORS, ya Settings → Backend Server URL (HTTPS) check karke Test Connection chalayein."
    : "Apna internet ya Settings → Server URL check karke phir try karein.";
  return {
    code: "network_down",
    userMessage: `Backend server ya internet abhi reachable nahi hai. ${nextStep}`,
    nextStep,
    technicalDetails,
    retryAfterSeconds: null,
    retryable: true,
  };
}

export async function runWithTransientRetry<T>(
  fn: (attempt: number) => Promise<T>,
  opts?: {
    actionKind?: "backend_api" | "browser_action";
    maxRetries?: number;
    baseDelayMs?: number;
    maxRetryAfterMs?: number;
    classifyError?: (err: unknown) => FriendlyErrorResult;
    sleepFn?: (ms: number) => Promise<void>;
  },
): Promise<{ result: T; attempts: number }> {
  // Safety rule 1(b): transient-error auto-retry applies ONLY to backend API requests, never browser actions.
  const isBrowserAction = opts?.actionKind === "browser_action";
  const maxRetries = isBrowserAction ? 0 : Math.max(0, Math.min(2, opts?.maxRetries ?? 2));
  const baseDelayMs = Math.max(10, opts?.baseDelayMs ?? 300);
  const maxRetryAfterMs = Math.max(50, opts?.maxRetryAfterMs ?? 3000);
  const sleepFn = opts?.sleepFn ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));

  let attempt = 0;
  let lastError: unknown;
  while (attempt <= maxRetries) {
    attempt += 1;
    try {
      const result = await fn(attempt);
      return { result, attempts: attempt };
    } catch (err) {
      lastError = err;
      const mapped = opts?.classifyError
        ? opts.classifyError(err)
        : mapFriendlyError({
            status: (err as { status?: number })?.status ?? null,
            kind: (err as { kind?: string })?.kind ?? null,
            code: (err as { code?: string })?.code ?? null,
            message: err instanceof Error ? err.message : String(err),
            retryAfterSeconds: (err as { retryAfterSeconds?: number })?.retryAfterSeconds ?? null,
          });
      if (!mapped.retryable || attempt > maxRetries) {
        throw err;
      }
      const waitMs =
        mapped.retryAfterSeconds !== null
          ? Math.min(mapped.retryAfterSeconds * 1000, maxRetryAfterMs)
          : baseDelayMs * attempt;
      await sleepFn(waitMs);
    }
  }
  throw lastError;
}

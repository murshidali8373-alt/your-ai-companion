/**
 * AI orchestrator — server only.
 *
 * Responsibilities: pick a model, call it, stream it (so long reasoning runs never
 * die on a request timeout), detect a stalled stream, propagate AbortSignal,
 * maintain a per-provider circuit breaker, apply bounded jittered backoff,
 * normalise every failure, and walk an ordered fallback chain with a hard attempt cap.
 */

import { AiError, isFallbackWorthy, normalizeGatewayError, normalizeProviderError } from "./errors";
import { MODELS, route, type ModelEntry, type RouteRequest } from "./registry";

const GATEWAY = "https://ai.gateway.lovable.dev/v1";

/** If no bytes arrive for this long the stream is considered stalled and cancelled. */
const STALL_MS = 45_000;
const GATEWAY_TOTAL_TIMEOUT_MS = 60_000;
const MAX_ATTEMPTS = 3;
const CIRCUIT_FAILURE_THRESHOLD = 3;
const CIRCUIT_WINDOW_MS = 60_000;
const CIRCUIT_OPEN_COOLDOWN_MS = 30_000;

export interface ModelCallResult {
  text: string;
  model: string;
  provider: string;
  latencyMs: number;
  attempts: number;
  fellBack: boolean;
}

interface ProviderCircuitEntry {
  consecutiveFailures: number;
  windowStartMs: number;
  openUntilMs: number;
}

const CIRCUIT_STORE_KEY = "__aiBuddyProviderCircuitBreakerV1";

function getCircuitStore(): Map<string, ProviderCircuitEntry> {
  const g = globalThis as Record<string, unknown>;
  if (!g[CIRCUIT_STORE_KEY]) {
    g[CIRCUIT_STORE_KEY] = new Map<string, ProviderCircuitEntry>();
  }
  return g[CIRCUIT_STORE_KEY] as Map<string, ProviderCircuitEntry>;
}

export function resetProviderCircuitBreaker(provider?: string): void {
  const store = getCircuitStore();
  if (provider) store.delete(provider);
  else store.clear();
}

export function isProviderCircuitOpen(provider: string, now = Date.now()): boolean {
  const entry = getCircuitStore().get(provider);
  if (!entry) return false;
  if (entry.openUntilMs > now) return true;
  if (entry.openUntilMs > 0 && entry.openUntilMs <= now) {
    // Cooldown expired -> allow half-open probe
    getCircuitStore().delete(provider);
  }
  return false;
}

export function recordProviderSuccess(provider: string): void {
  getCircuitStore().delete(provider);
}

export function recordProviderFailure(provider: string, error: AiError, now = Date.now()): void {
  if (error.kind !== "outage" && error.kind !== "timeout") {
    return;
  }
  const store = getCircuitStore();
  const prev = store.get(provider);
  if (!prev || now - prev.windowStartMs > CIRCUIT_WINDOW_MS) {
    store.set(provider, {
      consecutiveFailures: 1,
      windowStartMs: now,
      openUntilMs: 0,
    });
    return;
  }
  const nextFailures = prev.consecutiveFailures + 1;
  store.set(provider, {
    consecutiveFailures: nextFailures,
    windowStartMs: prev.windowStartMs,
    openUntilMs: nextFailures >= CIRCUIT_FAILURE_THRESHOLD ? now + CIRCUIT_OPEN_COOLDOWN_MS : 0,
  });
}

function combineFetchSignals(
  signal?: AbortSignal,
  timeoutMs = GATEWAY_TOTAL_TIMEOUT_MS,
): AbortSignal {
  const timeoutSig = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeoutSig;
  const anyFn = (AbortSignal as unknown as { any?: (signals: AbortSignal[]) => AbortSignal }).any;
  if (typeof anyFn === "function") {
    return anyFn([signal, timeoutSig]);
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal.aborted || timeoutSig.aborted) {
    controller.abort();
    return controller.signal;
  }
  signal.addEventListener("abort", abort, { once: true });
  timeoutSig.addEventListener("abort", abort, { once: true });
  return controller.signal;
}

function apiKey(): string {
  const key = process.env["LOVABLE_API_KEY"];
  if (!key) {
    throw new AiError("auth", "The AI service is not configured on our side yet.");
  }
  return key;
}

/** Read an SSE body, applying an inactivity (not total-duration) guard and AbortSignal. */
async function readEventStream(
  response: Response,
  onEvent: (event: Record<string, unknown>) => void,
  signal?: AbortSignal,
): Promise<void> {
  const body = response.body;
  if (!body) throw new AiError("invalid_response", "The AI service sent an empty reply.");
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const onAbort = () => {
    void reader.cancel().catch(() => undefined);
  };
  if (signal) {
    if (signal.aborted) {
      await reader.cancel().catch(() => undefined);
      throw new AiError("timeout", "Request was canceled by user.");
    }
    signal.addEventListener("abort", onAbort, { once: true });
  }

  try {
    for (;;) {
      let timerId: ReturnType<typeof setTimeout> | undefined;
      const timer = new Promise<"stalled">((resolve) => {
        timerId = setTimeout(() => resolve("stalled"), STALL_MS);
      });
      const next = await Promise.race([reader.read(), timer]);
      if (timerId) clearTimeout(timerId);
      if (signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        throw new AiError("timeout", "Request was canceled by user.");
      }
      if (next === "stalled") {
        await reader.cancel().catch(() => undefined);
        throw new AiError("timeout", "The AI service stopped responding midway.", {
          retryable: true,
        });
      }
      if (next.done) break;
      buffer += decoder.decode(next.value, { stream: true });
      const chunks = buffer.split("\n\n");
      buffer = chunks.pop() ?? "";
      for (const chunk of chunks) {
        for (const rawLine of chunk.split("\n")) {
          const line = rawLine.trim();
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            onEvent(JSON.parse(payload) as Record<string, unknown>);
          } catch {
            // A partial or non-JSON keep-alive frame: ignore it.
          }
        }
      }
    }
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
}

async function callResponses(
  model: ModelEntry,
  system: string,
  user: string,
  signal?: AbortSignal,
): Promise<string> {
  const response = await fetch(`${GATEWAY}/responses`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Lovable-API-Key": apiKey(),
      "X-Lovable-AIG-SDK": "fetch",
    },
    body: JSON.stringify({
      model: model.id,
      instructions: system,
      input: user,
      stream: true,
      store: false,
      reasoning: { effort: model.reasoningEffort ?? "low", summary: "auto" },
    }),
    signal: combineFetchSignals(signal),
  });

  if (!response.ok) {
    throw normalizeGatewayError(
      response.status,
      await response.text().catch(() => ""),
      response.headers.get("retry-after"),
    );
  }

  let text = "";
  await readEventStream(
    response,
    (event) => {
      if (event["type"] === "response.output_text.delta" && typeof event["delta"] === "string") {
        text += event["delta"];
      }
      if (event["type"] === "response.completed") {
        const payload = event["response"] as { output_text?: string } | undefined;
        if (!text && typeof payload?.output_text === "string") text = payload.output_text;
      }
    },
    signal,
  );
  return text;
}

async function callChat(
  model: ModelEntry,
  system: string,
  user: string,
  signal?: AbortSignal,
): Promise<string> {
  const response = await fetch(`${GATEWAY}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Lovable-API-Key": apiKey(),
      "X-Lovable-AIG-SDK": "fetch",
    },
    body: JSON.stringify({
      model: model.id,
      stream: true,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
    signal: combineFetchSignals(signal),
  });

  if (!response.ok) {
    throw normalizeGatewayError(
      response.status,
      await response.text().catch(() => ""),
      response.headers.get("retry-after"),
    );
  }

  let text = "";
  await readEventStream(
    response,
    (event) => {
      const choices = event["choices"] as
        Array<{ delta?: { content?: string }; message?: { content?: string } }> | undefined;
      const delta = choices?.[0]?.delta?.content ?? choices?.[0]?.message?.content;
      if (typeof delta === "string") text += delta;
    },
    signal,
  );
  return text;
}

async function callOnce(
  model: ModelEntry,
  system: string,
  user: string,
  options?: {
    userApiKey?: string;
    customBaseUrl?: string;
    allowModelFailover?: boolean;
    signal?: AbortSignal;
  },
): Promise<string> {
  if (options?.signal?.aborted) {
    throw new AiError("timeout", "Request was canceled by user.", { provider: model.provider });
  }
  try {
    let text = "";
    if (model.provider === "lovable-gateway") {
      if (model.api === "responses") {
        text = await callResponses(model, system, user, options?.signal);
      } else {
        text = await callChat(model, system, user, options?.signal);
      }
    } else {
      const { dispatchModelCall } = await import("./provider-adapters.server");
      const { findCatalogModel } = await import("./model-hub");
      const catalog = findCatalogModel(model.id) ?? {
        id: model.id,
        name: model.id,
        provider: model.provider,
        providerModelId: model.providerModelId || model.id,
        tier: "free" as const,
        contextWindow: model.contextTokens,
        capabilities: model.vision ? (["vision", "streaming"] as const) : (["streaming"] as const),
        speedRating: 4 as const,
        costRating: 1 as const,
        recommendedUse: "Dynamic catalog entry",
      };
      text = await dispatchModelCall(catalog as never, {
        systemPrompt: system,
        userPrompt: user,
        userApiKey: options?.userApiKey,
        customBaseUrl: options?.customBaseUrl,
        allowModelFailover: options?.allowModelFailover,
        signal: options?.signal,
      });
    }

    if (!text.trim()) {
      throw new AiError("invalid_response", "The AI service returned an empty answer.", {
        retryable: true,
        provider: model.provider,
      });
    }
    return text;
  } catch (error) {
    if (error instanceof AiError) {
      if (!error.provider) error.provider = model.provider;
      throw error;
    }
    throw normalizeProviderError(error, model.provider);
  }
}

const sleepWithSignal = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AiError("timeout", "Request was canceled by user."));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AiError("timeout", "Request was canceled by user."));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });

export interface ExecutionTraceStep {
  model: string;
  provider: string;
  error: string;
  kind: string;
}

/**
 * Run a request against the routed candidates. Tries at most MAX_ATTEMPTS times in
 * total across all eligible providers; handles authentication failures by failing over
 * to secondary providers, without wasting attempts on the same unconfigured provider.
 */
export async function generate(input: {
  system: string;
  user: string;
  routing: RouteRequest;
  /** Override the candidate list (used by tests and by explicit model choice). */
  candidates?: ModelEntry[];
  call?: (
    model: ModelEntry,
    system: string,
    user: string,
    options?: {
      userApiKey?: string;
      customBaseUrl?: string;
      allowModelFailover?: boolean;
      signal?: AbortSignal;
    },
  ) => Promise<string>;
  userApiKey?: string;
  customBaseUrl?: string;
  userProvider?: string;
  allowProviderFallback?: boolean;
  allowModelFailover?: boolean;
  signal?: AbortSignal;
}): Promise<ModelCallResult> {
  if (input.signal?.aborted) {
    throw new AiError("timeout", "Request was canceled by user.", {
      provider: input.userProvider,
    });
  }

  const candidates = input.candidates ?? route(input.routing);
  const allowProviderFallback = input.allowProviderFallback !== false;
  const allowModelFailover = input.allowModelFailover !== false;
  const call = input.call ?? callOnce;
  // Exclude providers with no server key (unless the caller supplied their own key for it).
  const { inferProviderFromApiKey, isProviderConfigured } = await import("./provider-keys.server");
  const inferredKeyProv = inferProviderFromApiKey(input.userApiKey);
  const userKeyProvider = input.userApiKey
    ? (inferredKeyProv ?? input.userProvider ?? candidates[0]?.provider)
    : undefined;
  const usable = (list: ModelEntry[]) =>
    input.call
      ? list
      : list.filter((m) => isProviderConfigured(m.provider, userKeyProvider, input.customBaseUrl));
  const usableCandidates = usable(candidates);
  const pool = usableCandidates.length
    ? usableCandidates
    : allowProviderFallback
      ? usable(MODELS)
      : [];
  if (!pool.length) {
    if (!allowProviderFallback) {
      const requested = input.userProvider || candidates[0]?.provider || "selected provider";
      throw new AiError("auth", `Selected AI provider (${requested}) is not configured.`, {
        provider: requested,
        resolution: "Add the provider API key in Settings → AI Model Hub or switch to Auto.",
      });
    }
    throw new AiError("auth", "No AI provider is configured on the server.", {
      provider: input.userProvider === "auto" ? "auto" : undefined,
      resolution:
        "Add any provider API key in AI Models (AI Model Hub) or GEMINI_API_KEY in Project Settings → Secrets.",
    });
  }
  const started = Date.now();

  let attempts = 0;
  let lastError: AiError | undefined;
  const failedProviders = new Set<string>();
  const executionTrace: ExecutionTraceStep[] = [];
  const primaryProvider = input.userProvider ?? pool[0]?.provider;

  // Circuit breaker: in auto-fallback mode only, prefer providers whose circuit is closed
  // if at least one non-open alternative exists in the pool.
  const orderedPool =
    allowProviderFallback && !input.call
      ? [
          ...pool.filter((m) => !isProviderCircuitOpen(m.provider)),
          ...pool.filter((m) => isProviderCircuitOpen(m.provider)),
        ]
      : pool;

  for (let idx = 0; idx < orderedPool.length; idx++) {
    const model = orderedPool[idx]!;
    if (attempts >= MAX_ATTEMPTS) break;
    if (input.signal?.aborted) {
      throw new AiError("timeout", "Request was canceled by user.", { provider: model.provider });
    }

    // Skip candidate if this provider already failed with non-recoverable auth or balance error
    if (failedProviders.has(model.provider)) {
      continue;
    }

    if (!allowProviderFallback && primaryProvider && model.provider !== primaryProvider) {
      continue;
    }

    attempts += 1;
    try {
      const keyMatchesModelProvider = Boolean(
        input.userApiKey && (!userKeyProvider || userKeyProvider === model.provider),
      );
      const callOptions = keyMatchesModelProvider
        ? {
            userApiKey: input.userApiKey,
            customBaseUrl: input.customBaseUrl,
            allowModelFailover,
            signal: input.signal,
          }
        : model.provider === "ollama" && input.customBaseUrl
          ? {
              customBaseUrl: input.customBaseUrl,
              allowModelFailover,
              signal: input.signal,
            }
          : { allowModelFailover, signal: input.signal };

      const text = await call(model, input.system, input.user, callOptions);
      if (!input.call) {
        recordProviderSuccess(model.provider);
      }
      return {
        text,
        model: model.id,
        provider: model.provider,
        latencyMs: Date.now() - started,
        attempts,
        fellBack: model !== orderedPool[0],
      };
    } catch (error) {
      const aiError =
        error instanceof AiError ? error : normalizeProviderError(error, model.provider);

      if (!aiError.provider) aiError.provider = model.provider;
      lastError = aiError;

      if (!input.call) {
        recordProviderFailure(model.provider, aiError);
      }

      executionTrace.push({
        model: model.id,
        provider: model.provider,
        error: aiError.userMessage,
        kind: aiError.kind,
      });

      if (input.signal?.aborted) {
        (aiError as Error & { executionTrace?: ExecutionTraceStep[] }).executionTrace =
          executionTrace;
        throw aiError;
      }

      // Avoid retrying subsequent models on the exact same provider if credentials failed
      if (aiError.kind === "auth" || aiError.kind === "credits") {
        failedProviders.add(model.provider);
      }

      if (!allowModelFailover) {
        (aiError as Error & { executionTrace?: ExecutionTraceStep[] }).executionTrace =
          executionTrace;
        throw aiError;
      }

      if (!isFallbackWorthy(aiError)) throw aiError;

      const hasMoreAttempts = attempts < MAX_ATTEMPTS && idx < orderedPool.length - 1;
      if (hasMoreAttempts) {
        if (aiError.kind === "rate_limit") {
          const baseMs = Math.min((aiError.retryAfterSeconds ?? 1) * 1000, 3_000);
          const jitter = Math.floor(Math.random() * 200);
          await sleepWithSignal(baseMs + jitter, input.signal);
        } else if (aiError.kind === "outage" || aiError.kind === "timeout") {
          const backoffMs =
            Math.min(250 * 2 ** (attempts - 1), 1500) + Math.floor(Math.random() * 150);
          await sleepWithSignal(backoffMs, input.signal);
        }
      }
    }
  }

  const finalError =
    lastError ??
    new AiError("outage", "No AI provider was available. Please try again in a moment.");
  (finalError as Error & { executionTrace?: ExecutionTraceStep[] }).executionTrace = executionTrace;
  throw finalError;
}

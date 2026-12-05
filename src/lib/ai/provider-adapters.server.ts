/**
 * Server-Side Provider Adapters for AI Buddy Model Hub
 *
 * Real implementations for:
 * - Google Gemini (@google/genai SDK)
 * - GroqCloud
 * - OpenRouter
 * - OpenAI
 * - Ollama (Local)
 * - Hugging Face
 * - Cloudflare Workers AI
 * - GitHub Models
 */

import { getGeminiKey, getOllamaBaseUrl, getProviderKey, isRealKey } from "./provider-keys.server";
import { AiError, normalizeGatewayError, normalizeProviderError } from "./errors";
import { type ModelEntry, type ProviderId, PROVIDERS } from "./model-hub";

const INFERENCE_TIMEOUT_MS = 30_000;
const VERIFY_TIMEOUT_MS = 10_000;

function combineSignals(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeoutSig = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeoutSig;
  const anyFn = (AbortSignal as unknown as { any?: (signals: AbortSignal[]) => AbortSignal }).any;
  if (typeof anyFn === "function") return anyFn([signal, timeoutSig]);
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

async function withAbortAndTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  signal: AbortSignal | undefined,
  provider: ProviderId,
): Promise<T> {
  if (signal?.aborted) {
    throw new AiError("timeout", "Request was canceled by user.", { provider });
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(
            new AiError(
              "timeout",
              `${PROVIDERS[provider]?.name || provider} request timed out after ${Math.round(timeoutMs / 1000)}s.`,
              { provider, retryable: true },
            ),
          );
        }, timeoutMs);
        if (signal) {
          onAbort = () => {
            reject(new AiError("timeout", "Request was canceled by user.", { provider }));
          };
          signal.addEventListener("abort", onAbort, { once: true });
        }
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    if (signal && onAbort) signal.removeEventListener("abort", onAbort);
  }
}

const PRIVATE_IPV4_RE = /^(?:10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/;

function isPrivateOrLocalHostname(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "::1" ||
    host === "::" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  if (PRIVATE_IPV4_RE.test(host)) return true;
  if (host.startsWith("::ffff:")) {
    const mapped = host.slice("::ffff:".length);
    if (PRIVATE_IPV4_RE.test(mapped)) return true;
  }
  if (/^(?:fc|fd)[0-9a-f:]*$/i.test(host) || /^fe80:/i.test(host)) {
    return true;
  }
  return false;
}

export function validateProviderBaseUrl(
  rawUrl: string,
  options: { allowLocalhost?: boolean; provider?: string } = {},
): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new AiError("bad_request", "Invalid custom provider URL.", {
      provider: options.provider,
    });
  }

  if (parsed.username || parsed.password) {
    throw new AiError("bad_request", "Provider URL must not contain embedded credentials.", {
      provider: options.provider,
    });
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const isLoopback = host === "localhost" || host === "127.0.0.1" || host === "::1";

  if (options.allowLocalhost && isLoopback) {
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new AiError("bad_request", "Unsupported protocol for local Ollama URL.", {
        provider: options.provider,
      });
    }
    return parsed.toString().replace(/\/+$/, "");
  }

  if (parsed.protocol !== "https:") {
    throw new AiError("bad_request", "Custom provider URL must use HTTPS.", {
      provider: options.provider,
    });
  }

  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new AiError(
      "bad_request",
      "Custom provider URL cannot target private or local network addresses.",
      { provider: options.provider },
    );
  }

  return parsed.toString().replace(/\/+$/, "");
}

function resolveCredential(
  userApiKey: string | undefined,
  provider: ProviderId,
): string | undefined {
  if (isRealKey(userApiKey)) return userApiKey.trim();
  return getProviderKey(provider);
}

function resolveSafeBaseUrl(
  customBaseUrl: string | undefined,
  defaultBaseUrl: string,
  provider: ProviderId,
  allowLocalhost = false,
): string {
  const candidate = customBaseUrl?.trim();
  if (!candidate) return defaultBaseUrl.replace(/\/+$/, "");
  return validateProviderBaseUrl(candidate, { allowLocalhost, provider });
}

export interface ProviderCallOptions {
  systemPrompt: string;
  userPrompt: string;
  userApiKey?: string;
  customBaseUrl?: string;
  signal?: AbortSignal;
  allowModelFailover?: boolean;
}

export interface ProviderVerificationResult {
  providerId: ProviderId;
  ok: boolean;
  status: "connected" | "available_free" | "needs_key" | "offline" | "error";
  latencyMs: number;
  message: string;
  resolvedModel?: string;
}

/**
 * 1. Google Gemini via official @google/genai SDK
 * Supports gemini-3.8-flash (primary) and gemini-3.1-flash-lite (alternate),
 * with jittered exponential backoff for temporary 503 high-demand / 504 timeout spikes.
 */
export async function callGemini(model: ModelEntry, opts: ProviderCallOptions): Promise<string> {
  const apiKey = isRealKey(opts.userApiKey) ? opts.userApiKey.trim() : getGeminiKey();
  if (!apiKey) {
    throw new AiError("auth", "Google Gemini API key is not configured.", {
      resolution:
        "Provide your Gemini API key in Settings > AI Model Hub or check your server environment.",
      provider: "gemini",
    });
  }

  const { GoogleGenAI } = await import("@google/genai");
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });

  // Never rewrite a user-selected model ID to a different model ID
  const targetModelId = (model.providerModelId || model.id).trim();

  // Strict single model by default or when allowModelFailover === false
  const candidateModels =
    opts.allowModelFailover === true
      ? [
          targetModelId,
          "gemini-4-hydrogen",
          "gemini-3.8-flash",
          "gemini-3.1-flash-lite",
          "gemini-flash-latest",
        ]
      : [targetModelId];
  const trialModels = candidateModels.filter((m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx);

  let lastErr: unknown;

  for (let i = 0; i < trialModels.length; i++) {
    const currentModel = trialModels[i]!;
    if (i > 0) {
      const jitter = Math.floor(Math.random() * 400) + 600;
      await new Promise((r) => setTimeout(r, jitter));
    }

    try {
      if (opts.signal?.aborted) {
        throw new AiError("timeout", "Request was canceled by user.", { provider: "gemini" });
      }

      const response = await withAbortAndTimeout(
        ai.models.generateContent({
          model: currentModel,
          contents: opts.userPrompt,
          config: {
            systemInstruction: opts.systemPrompt,
          },
        }),
        INFERENCE_TIMEOUT_MS,
        opts.signal,
        "gemini",
      );

      const text = response.text ?? "";
      if (text.trim()) {
        return text;
      }
    } catch (err: unknown) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRecoverableByAlternateModel =
        msg.includes("503") ||
        msg.includes("504") ||
        msg.includes("404") ||
        msg.includes("DEADLINE_EXCEEDED") ||
        msg.includes("high demand") ||
        msg.includes("UNAVAILABLE") ||
        msg.includes("no longer available") ||
        msg.includes("not found");

      if (!isRecoverableByAlternateModel || i === trialModels.length - 1) {
        break;
      }
    }
  }

  throw normalizeProviderError(lastErr || new Error("Gemini returned an empty reply"), "gemini");
}

/**
 * 2. GroqCloud via OpenAI-compatible endpoint
 */
export async function callGroq(model: ModelEntry, opts: ProviderCallOptions): Promise<string> {
  const apiKey = resolveCredential(opts.userApiKey, "groq");
  if (!apiKey) {
    throw new AiError("auth", "GroqCloud API key is missing.", {
      provider: "groq",
      resolution:
        "Get a free Groq key from console.groq.com and paste it in AI Model Hub settings.",
    });
  }

  const baseUrl = resolveSafeBaseUrl(
    opts.customBaseUrl,
    PROVIDERS.groq.defaultBaseUrl || "https://api.groq.com/openai/v1",
    "groq",
  );
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: model.providerModelId,
      messages: [
        { role: "system", content: opts.systemPrompt },
        { role: "user", content: opts.userPrompt },
      ],
      temperature: 0.6,
      max_tokens: 4096,
    }),
    signal: opts.signal ?? AbortSignal.timeout(INFERENCE_TIMEOUT_MS),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw normalizeGatewayError(res.status, errText, res.headers.get("retry-after"), "groq");
  }

  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = data.choices?.[0]?.message?.content ?? "";
  if (!text.trim()) {
    throw new AiError("invalid_response", "Groq returned an empty answer.", {
      retryable: true,
      provider: "groq",
    });
  }
  return text;
}

/**
 * 3. OpenRouter Aggregator
 */
export async function callOpenRouter(
  model: ModelEntry,
  opts: ProviderCallOptions,
): Promise<string> {
  const apiKey = resolveCredential(opts.userApiKey, "openrouter");
  if (!apiKey) {
    throw new AiError("auth", "OpenRouter API key is missing.", {
      provider: "openrouter",
      resolution: "Get an OpenRouter API key from openrouter.ai/keys to access 200+ models.",
    });
  }

  const baseUrl = resolveSafeBaseUrl(
    opts.customBaseUrl,
    PROVIDERS.openrouter.defaultBaseUrl || "https://openrouter.ai/api/v1",
    "openrouter",
  );
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      "HTTP-Referer": "https://ai-buddy.app",
      "X-Title": "AI Buddy Assistant",
    },
    body: JSON.stringify({
      model: model.providerModelId,
      messages: [
        { role: "system", content: opts.systemPrompt },
        { role: "user", content: opts.userPrompt },
      ],
    }),
    signal: opts.signal ?? AbortSignal.timeout(INFERENCE_TIMEOUT_MS),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw normalizeGatewayError(res.status, errText, res.headers.get("retry-after"), "openrouter");
  }

  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = data.choices?.[0]?.message?.content ?? "";
  if (!text.trim()) {
    throw new AiError("invalid_response", "OpenRouter returned an empty answer.", {
      retryable: true,
      provider: "openrouter",
    });
  }
  return text;
}

/**
 * 4. OpenAI Direct
 */
export async function callOpenAI(model: ModelEntry, opts: ProviderCallOptions): Promise<string> {
  const apiKey = resolveCredential(opts.userApiKey, "openai");
  if (!apiKey) {
    throw new AiError("auth", "OpenAI API key is missing.", {
      provider: "openai",
      resolution: "Add your OpenAI API key from platform.openai.com in Settings > AI Model Hub.",
    });
  }

  const baseUrl = resolveSafeBaseUrl(
    opts.customBaseUrl,
    PROVIDERS.openai.defaultBaseUrl || "https://api.openai.com/v1",
    "openai",
  );
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: model.providerModelId,
      messages: [
        { role: "system", content: opts.systemPrompt },
        { role: "user", content: opts.userPrompt },
      ],
    }),
    signal: opts.signal ?? AbortSignal.timeout(INFERENCE_TIMEOUT_MS),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw normalizeGatewayError(res.status, errText, res.headers.get("retry-after"), "openai");
  }

  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = data.choices?.[0]?.message?.content ?? "";
  if (!text.trim()) {
    throw new AiError("invalid_response", "OpenAI returned an empty answer.", {
      retryable: true,
      provider: "openai",
    });
  }
  return text;
}

/**
 * 4b. Anthropic Claude Direct (Messages API)
 */
export async function callAnthropic(model: ModelEntry, opts: ProviderCallOptions): Promise<string> {
  const apiKey = resolveCredential(opts.userApiKey, "anthropic");
  if (!apiKey) {
    throw new AiError("auth", "Anthropic Claude API key is missing.", {
      provider: "anthropic",
      resolution:
        "Add your Anthropic API key (sk-ant-...) from console.anthropic.com in Settings > AI Model Hub.",
    });
  }

  const baseUrl = resolveSafeBaseUrl(
    opts.customBaseUrl,
    PROVIDERS.anthropic.defaultBaseUrl || "https://api.anthropic.com/v1",
    "anthropic",
  );
  const res = await fetch(`${baseUrl}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: model.providerModelId || model.id,
      max_tokens: 4096,
      system: opts.systemPrompt,
      messages: [{ role: "user", content: opts.userPrompt }],
    }),
    signal: opts.signal ?? AbortSignal.timeout(INFERENCE_TIMEOUT_MS),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw normalizeGatewayError(res.status, errText, res.headers.get("retry-after"), "anthropic");
  }

  const data = (await res.json()) as {
    content?: Array<{ type?: string; text?: string }>;
  };
  const text = (data.content || [])
    .filter((block) => block?.type === "text" && typeof block.text === "string")
    .map((block) => block.text)
    .join("");
  if (!text.trim()) {
    throw new AiError("invalid_response", "Anthropic Claude returned an empty response.", {
      retryable: true,
      provider: "anthropic",
    });
  }
  return text;
}

/**
 * 5. Ollama Local Edge Model
 */
export async function callOllama(model: ModelEntry, opts: ProviderCallOptions): Promise<string> {
  const baseUrl = resolveSafeBaseUrl(opts.customBaseUrl, getOllamaBaseUrl(), "ollama", true);

  let res: Response;
  try {
    res = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: model.providerModelId,
        messages: [
          { role: "system", content: opts.systemPrompt },
          { role: "user", content: opts.userPrompt },
        ],
        stream: false,
      }),
      signal: opts.signal ?? AbortSignal.timeout(INFERENCE_TIMEOUT_MS),
    });
  } catch (err) {
    throw new AiError(
      "network",
      `Could not reach local Ollama instance at ${baseUrl}. Ensure Ollama is running ('ollama serve').`,
      {
        cause: err,
        provider: "ollama",
      },
    );
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw normalizeGatewayError(res.status, errText, res.headers.get("retry-after"), "ollama");
  }

  const data = (await res.json()) as { message?: { content?: string } };
  const text = data.message?.content ?? "";
  if (!text.trim()) {
    throw new AiError("invalid_response", "Ollama returned an empty response.", {
      retryable: true,
      provider: "ollama",
    });
  }
  return text;
}

/**
 * 6. Hugging Face Inference
 */
export async function callHuggingFace(
  model: ModelEntry,
  opts: ProviderCallOptions,
): Promise<string> {
  const apiKey = resolveCredential(opts.userApiKey, "huggingface");
  if (!apiKey) {
    throw new AiError("auth", "Hugging Face User Access Token is missing.", {
      provider: "huggingface",
      resolution: "Create a free User Access Token on huggingface.co/settings/tokens.",
    });
  }

  const baseUrl = resolveSafeBaseUrl(
    opts.customBaseUrl,
    PROVIDERS.huggingface.defaultBaseUrl || "https://router.huggingface.co/v1",
    "huggingface",
  );
  const useLegacyModelPath = /\/models\/?$/i.test(baseUrl);
  const url = useLegacyModelPath
    ? `${baseUrl}/${model.providerModelId}`
    : `${baseUrl}/chat/completions`;
  const payload = useLegacyModelPath
    ? {
        inputs: `System: ${opts.systemPrompt}\nUser: ${opts.userPrompt}\nAssistant:`,
        parameters: { max_new_tokens: 1024, return_full_text: false },
      }
    : {
        model: model.providerModelId || model.id,
        messages: [
          { role: "system", content: opts.systemPrompt },
          { role: "user", content: opts.userPrompt },
        ],
        max_tokens: 1024,
      };

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
    signal: opts.signal ?? AbortSignal.timeout(INFERENCE_TIMEOUT_MS),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw normalizeGatewayError(res.status, errText, res.headers.get("retry-after"), "huggingface");
  }

  const data = (await res.json()) as
    | Array<{ generated_text?: string }>
    | { generated_text?: string; choices?: Array<{ message?: { content?: string } }> };
  const text = Array.isArray(data)
    ? (data[0]?.generated_text ?? "")
    : (data.choices?.[0]?.message?.content ?? data.generated_text ?? "");
  if (!text.trim()) {
    throw new AiError("invalid_response", "Hugging Face returned an empty response.", {
      retryable: true,
      provider: "huggingface",
    });
  }
  return text;
}

/**
 * 7. GitHub Models via Azure AI inference
 */
export async function callGitHubModels(
  model: ModelEntry,
  opts: ProviderCallOptions,
): Promise<string> {
  const token = resolveCredential(opts.userApiKey, "github");
  if (!token) {
    throw new AiError("auth", "GitHub Personal Access Token is missing.", {
      provider: "github",
      resolution: "Generate a GitHub PAT with read permission on github.com/settings/tokens.",
    });
  }

  const baseUrl = resolveSafeBaseUrl(
    opts.customBaseUrl,
    PROVIDERS.github.defaultBaseUrl || "https://models.inference.ai.azure.com",
    "github",
  );
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      model: model.providerModelId,
      messages: [
        { role: "system", content: opts.systemPrompt },
        { role: "user", content: opts.userPrompt },
      ],
    }),
    signal: opts.signal ?? AbortSignal.timeout(INFERENCE_TIMEOUT_MS),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw normalizeGatewayError(res.status, errText, res.headers.get("retry-after"), "github");
  }

  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = data.choices?.[0]?.message?.content ?? "";
  if (!text.trim()) {
    throw new AiError("invalid_response", "GitHub Models returned an empty response.", {
      retryable: true,
      provider: "github",
    });
  }
  return text;
}

/**
 * 8. Cloudflare Workers AI
 */
export async function callCloudflare(
  model: ModelEntry,
  opts: ProviderCallOptions,
): Promise<string> {
  const token = resolveCredential(opts.userApiKey, "cloudflare");
  const accountId = process.env["CLOUDFLARE_ACCOUNT_ID"]?.trim();
  if (!token || !accountId) {
    throw new AiError(
      "provider_error",
      'Provider "cloudflare" is not integrated without CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.',
      {
        provider: "cloudflare",
        resolution:
          "Configure both CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID on the server or choose another provider.",
      },
    );
  }
  const modelId = model.providerModelId || model.id;
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${modelId}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        messages: [
          { role: "system", content: opts.systemPrompt },
          { role: "user", content: opts.userPrompt },
        ],
      }),
      signal: opts.signal ?? AbortSignal.timeout(INFERENCE_TIMEOUT_MS),
    },
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw normalizeGatewayError(res.status, errText, res.headers.get("retry-after"), "cloudflare");
  }
  const data = (await res.json()) as {
    result?: { response?: string };
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.result?.response ?? data.choices?.[0]?.message?.content ?? "";
  if (!text.trim()) {
    throw new AiError("invalid_response", "Cloudflare Workers AI returned an empty response.", {
      retryable: true,
      provider: "cloudflare",
    });
  }
  return text;
}

/**
 * 9. Lovable Gateway (direct OpenAI-compatible inference when configured)
 */
export async function callLovableGateway(
  model: ModelEntry,
  opts: ProviderCallOptions,
): Promise<string> {
  const key = resolveCredential(opts.userApiKey, "lovable-gateway");
  if (!key) {
    throw new AiError(
      "auth",
      'Provider "lovable-gateway" is not integrated/configured (missing LOVABLE_API_KEY).',
      {
        provider: "lovable-gateway",
        resolution:
          "Configure LOVABLE_API_KEY on the server or select another configured provider.",
      },
    );
  }
  const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Lovable-API-Key": key,
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: model.providerModelId || model.id,
      messages: [
        { role: "system", content: opts.systemPrompt },
        { role: "user", content: opts.userPrompt },
      ],
    }),
    signal: opts.signal ?? AbortSignal.timeout(INFERENCE_TIMEOUT_MS),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw normalizeGatewayError(
      res.status,
      errText,
      res.headers.get("retry-after"),
      "lovable-gateway",
    );
  }
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = data.choices?.[0]?.message?.content ?? "";
  if (!text.trim()) {
    throw new AiError("invalid_response", "Lovable Gateway returned an empty response.", {
      retryable: true,
      provider: "lovable-gateway",
    });
  }
  return text;
}

/**
 * 10. Dispatcher: executes query on any model in the catalog
 */
export async function dispatchModelCall(
  model: ModelEntry,
  opts: ProviderCallOptions,
): Promise<string> {
  switch (model.provider) {
    case "gemini":
      return callGemini(model, opts);
    case "groq":
      return callGroq(model, opts);
    case "openrouter":
      return callOpenRouter(model, opts);
    case "openai":
      return callOpenAI(model, opts);
    case "anthropic":
      return callAnthropic(model, opts);
    case "ollama":
      return callOllama(model, opts);
    case "huggingface":
      return callHuggingFace(model, opts);
    case "cloudflare":
      return callCloudflare(model, opts);
    case "github":
      return callGitHubModels(model, opts);
    case "lovable-gateway":
      return callLovableGateway(model, opts);
    default:
      throw new AiError(
        "provider_error",
        `Provider "${model.provider}" is not integrated on this server.`,
        {
          provider: model.provider,
          resolution: "Select an integrated provider in Settings → AI Model Hub.",
        },
      );
  }
}

/**
 * Live Provider Verification / Ping Diagnostic Endpoint
 * Truthfully pings each provider to check if authorized and reachable
 * without executing a full model inference request.
 */
export async function verifyProviderConnection(
  providerId: ProviderId,
  userApiKey?: string,
  customBaseUrl?: string,
): Promise<ProviderVerificationResult> {
  const start = Date.now();

  try {
    switch (providerId) {
      case "gemini": {
        const key = isRealKey(userApiKey) ? userApiKey.trim() : getGeminiKey();
        const rawEnv = process.env["GEMINI_API_KEY"]?.trim();
        if (!key) {
          return {
            providerId,
            ok: false,
            status: "needs_key",
            latencyMs: 0,
            message:
              rawEnv?.startsWith("MY_") || rawEnv?.startsWith("__")
                ? "GEMINI_API_KEY is a placeholder/sentinel token, not a real API key. Configure a valid Gemini key in AI Model Hub."
                : "Missing GEMINI_API_KEY. Configure in AI Model Hub or environment.",
          };
        }
        const { GoogleGenAI } = await import("@google/genai");
        const ai = new GoogleGenAI({
          apiKey: key,
          httpOptions: { headers: { "User-Agent": "aistudio-build" } },
        });
        const pingCandidates = ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.1-flash-lite"];
        let pingModel = pingCandidates[0]!;
        let pingErr: unknown = null;
        for (const candidate of pingCandidates) {
          try {
            await ai.models.get({ model: candidate });
            pingModel = candidate;
            pingErr = null;
            break;
          } catch (err) {
            pingErr = err;
          }
        }
        if (pingErr) {
          throw pingErr;
        }
        return {
          providerId,
          ok: true,
          status: "connected",
          latencyMs: Date.now() - start,
          message: "Google Gemini is active and responding.",
          resolvedModel: pingModel,
        };
      }

      case "groq": {
        const key = resolveCredential(userApiKey, "groq");
        if (!key) {
          return {
            providerId,
            ok: false,
            status: "needs_key",
            latencyMs: 0,
            message: "Enter a Groq API key (free at console.groq.com) to activate.",
          };
        }
        const baseUrl = resolveSafeBaseUrl(
          customBaseUrl,
          PROVIDERS.groq.defaultBaseUrl || "https://api.groq.com/openai/v1",
          "groq",
        );
        const res = await fetch(`${baseUrl}/models`, {
          headers: { Authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
        });
        if (!res.ok) {
          return {
            providerId,
            ok: false,
            status: "error",
            latencyMs: Date.now() - start,
            message: `Groq authentication failed (${res.status}). Verify your key.`,
          };
        }
        return {
          providerId,
          ok: true,
          status: "connected",
          latencyMs: Date.now() - start,
          message: "GroqCloud is verified and connected.",
        };
      }

      case "openrouter": {
        const key = resolveCredential(userApiKey, "openrouter");
        if (!key) {
          return {
            providerId,
            ok: false,
            status: "needs_key",
            latencyMs: 0,
            message: "Enter an OpenRouter key from openrouter.ai/keys.",
          };
        }
        const baseUrl = resolveSafeBaseUrl(
          customBaseUrl,
          PROVIDERS.openrouter.defaultBaseUrl || "https://openrouter.ai/api/v1",
          "openrouter",
        );
        const res = await fetch(`${baseUrl}/auth/key`, {
          headers: { Authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
        });
        if (!res.ok) {
          return {
            providerId,
            ok: false,
            status: "error",
            latencyMs: Date.now() - start,
            message: `OpenRouter key verification failed (${res.status}).`,
          };
        }
        return {
          providerId,
          ok: true,
          status: "connected",
          latencyMs: Date.now() - start,
          message: "OpenRouter connection verified.",
        };
      }

      case "openai": {
        const key = resolveCredential(userApiKey, "openai");
        if (!key) {
          return {
            providerId,
            ok: false,
            status: "needs_key",
            latencyMs: 0,
            message: "Enter your OpenAI API key to connect GPT-4o and o-series models.",
          };
        }
        const baseUrl = resolveSafeBaseUrl(
          customBaseUrl,
          PROVIDERS.openai.defaultBaseUrl || "https://api.openai.com/v1",
          "openai",
        );
        const res = await fetch(`${baseUrl}/models`, {
          headers: { Authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
        });
        if (!res.ok) {
          return {
            providerId,
            ok: false,
            status: "error",
            latencyMs: Date.now() - start,
            message: `OpenAI key rejected (${res.status}). Verify permissions.`,
          };
        }
        return {
          providerId,
          ok: true,
          status: "connected",
          latencyMs: Date.now() - start,
          message: "OpenAI API verified and connected.",
        };
      }

      case "anthropic": {
        const key = resolveCredential(userApiKey, "anthropic");
        if (!key) {
          return {
            providerId,
            ok: false,
            status: "needs_key",
            latencyMs: 0,
            message: "Enter your Anthropic API key (sk-ant-...) to connect Claude models.",
          };
        }
        const baseUrl = resolveSafeBaseUrl(
          customBaseUrl,
          PROVIDERS.anthropic.defaultBaseUrl || "https://api.anthropic.com/v1",
          "anthropic",
        );
        const res = await fetch(`${baseUrl}/models`, {
          headers: {
            "x-api-key": key,
            "anthropic-version": "2023-06-01",
          },
          signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
        });
        if (!res.ok) {
          return {
            providerId,
            ok: false,
            status: "error",
            latencyMs: Date.now() - start,
            message: `Anthropic API key rejected (${res.status}). Verify permissions.`,
          };
        }
        return {
          providerId,
          ok: true,
          status: "connected",
          latencyMs: Date.now() - start,
          message: "Anthropic Claude API verified and connected.",
        };
      }

      case "ollama": {
        const baseUrl = resolveSafeBaseUrl(customBaseUrl, getOllamaBaseUrl(), "ollama", true);
        try {
          const res = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(3000) });
          if (!res.ok) throw new Error(`Status ${res.status}`);
          const data = (await res.json()) as { models?: Array<{ name: string }> };
          const count = data.models?.length ?? 0;
          return {
            providerId,
            ok: true,
            status: "connected",
            latencyMs: Date.now() - start,
            message: `Ollama local daemon detected with ${count} installed model${count === 1 ? "" : "s"}.`,
          };
        } catch {
          return {
            providerId,
            ok: false,
            status: "offline",
            latencyMs: Date.now() - start,
            message:
              "Ollama not detected at localhost:11434. Start Ollama locally with 'ollama serve'.",
          };
        }
      }

      case "github": {
        const token = resolveCredential(userApiKey, "github");
        if (!token) {
          return {
            providerId,
            ok: false,
            status: "needs_key",
            latencyMs: 0,
            message: "Provide a GitHub Personal Access Token to test GitHub Models.",
          };
        }
        const baseUrl = resolveSafeBaseUrl(
          customBaseUrl,
          PROVIDERS.github.defaultBaseUrl || "https://models.inference.ai.azure.com",
          "github",
        );
        const res = await fetch(`${baseUrl}/models`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
        });
        if (!res.ok) {
          return {
            providerId,
            ok: false,
            status: "error",
            latencyMs: Date.now() - start,
            message: `GitHub token rejected (${res.status}). Ensure it has model preview access.`,
          };
        }
        return {
          providerId,
          ok: true,
          status: "connected",
          latencyMs: Date.now() - start,
          message: "GitHub Models connection verified.",
        };
      }

      case "huggingface": {
        const key = resolveCredential(userApiKey, "huggingface");
        if (!key) {
          return {
            providerId,
            ok: false,
            status: "needs_key",
            latencyMs: 0,
            message: "Hugging Face Access Token required.",
          };
        }
        const res = await fetch("https://huggingface.co/api/whoami-v2", {
          headers: { Authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
        });
        if (!res.ok) {
          return {
            providerId,
            ok: false,
            status: "error",
            latencyMs: Date.now() - start,
            message: "Invalid Hugging Face token.",
          };
        }
        return {
          providerId,
          ok: true,
          status: "connected",
          latencyMs: Date.now() - start,
          message: "Hugging Face connection verified.",
        };
      }

      case "cloudflare": {
        const token = resolveCredential(userApiKey, "cloudflare");
        if (!token) {
          return {
            providerId,
            ok: false,
            status: "needs_key",
            latencyMs: 0,
            message: "Cloudflare Workers AI token is required (CLOUDFLARE_API_TOKEN).",
          };
        }
        const accountId = process.env["CLOUDFLARE_ACCOUNT_ID"]?.trim();
        if (!accountId) {
          return {
            providerId,
            ok: false,
            status: "needs_key",
            latencyMs: 0,
            message:
              "CLOUDFLARE_ACCOUNT_ID is missing for Cloudflare Workers AI inference.",
          };
        }
        const res = await fetch("https://api.cloudflare.com/client/v4/user/tokens/verify", {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
        });
        if (!res.ok) {
          return {
            providerId,
            ok: false,
            status: "error",
            latencyMs: Date.now() - start,
            message: `Cloudflare token rejected (${res.status}).`,
          };
        }
        return {
          providerId,
          ok: true,
          status: "connected",
          latencyMs: Date.now() - start,
          message: "Cloudflare Workers AI token verified.",
        };
      }

      case "lovable-gateway": {
        const key = resolveCredential(userApiKey, "lovable-gateway");
        if (!key) {
          return {
            providerId,
            ok: false,
            status: "needs_key",
            latencyMs: 0,
            message: "Built-in fallback gateway is not configured on this server.",
          };
        }
        return {
          providerId,
          ok: true,
          status: "connected",
          latencyMs: Date.now() - start,
          message: "Built-in fallback gateway is configured.",
        };
      }

      default:
        return {
          providerId,
          ok: false,
          status: "error",
          latencyMs: 0,
          message: `Unsupported provider "${String(providerId)}".`,
        };
    }
  } catch (error) {
    const normalized = normalizeProviderError(error, providerId);
    let status: ProviderVerificationResult["status"] = "error";
    if (normalized.kind === "auth") {
      status = "needs_key";
    } else if (normalized.kind === "network" || normalized.kind === "outage") {
      status = "offline";
    }

    return {
      providerId,
      ok: false,
      status,
      latencyMs: Date.now() - start,
      message: normalized.userMessage,
    };
  }
}

/**
 * Diagnostic alias for lightweight connectivity verification.
 */
export const pingProvider = verifyProviderConnection;

export interface DiscoveredModelInfo {
  id: string;
  name: string;
  provider: ProviderId;
}

export interface ProviderModelDiscoveryResult {
  providerId: ProviderId;
  ok: boolean;
  configured: boolean;
  supported: boolean;
  models: DiscoveredModelInfo[];
  latencyMs: number;
  error?: string;
}

const DISCOVERY_TIMEOUT_MS = 6_000;

/**
 * Live ListModels call per provider where a credential/host exists.
 * Never fabricates models or rewrites model IDs.
 */
export async function listProviderModels(
  providerId: ProviderId,
  userApiKey?: string,
  customBaseUrl?: string,
): Promise<ProviderModelDiscoveryResult> {
  const started = Date.now();
  try {
    switch (providerId) {
      case "gemini": {
        const key = isRealKey(userApiKey) ? userApiKey.trim() : getGeminiKey();
        if (!key) {
          return {
            providerId,
            ok: false,
            configured: false,
            supported: true,
            models: [],
            latencyMs: 0,
            error: "GEMINI_API_KEY is not configured.",
          };
        }
        const { GoogleGenAI } = await import("@google/genai");
        const ai = new GoogleGenAI({
          apiKey: key,
          httpOptions: { headers: { "User-Agent": "aistudio-build" } },
        });
        const models: DiscoveredModelInfo[] = [];
        const pager = await Promise.race([
          ai.models.list({ config: { pageSize: 100 } }),
          new Promise<never>((_, rej) =>
            setTimeout(() => rej(new Error("Gemini ListModels timed out.")), DISCOVERY_TIMEOUT_MS),
          ),
        ]);
        for await (const m of pager) {
          const rawName = String(m?.name || "").trim();
          const cleanId = rawName.replace(/^models\//, "");
          if (!cleanId) continue;
          models.push({
            id: cleanId,
            name: String(m?.displayName || cleanId),
            provider: "gemini",
          });
          if (models.length >= 150) break;
        }
        return {
          providerId,
          ok: true,
          configured: true,
          supported: true,
          models,
          latencyMs: Date.now() - started,
        };
      }

      case "openai":
      case "groq":
      case "openrouter":
      case "github": {
        const key = resolveCredential(userApiKey, providerId);
        if (!key) {
          return {
            providerId,
            ok: false,
            configured: false,
            supported: true,
            models: [],
            latencyMs: 0,
            error: `${PROVIDERS[providerId]?.envKeyName || providerId.toUpperCase()} is not configured.`,
          };
        }
        const defaultUrl =
          PROVIDERS[providerId]?.defaultBaseUrl ||
          (providerId === "openai"
            ? "https://api.openai.com/v1"
            : providerId === "groq"
              ? "https://api.groq.com/openai/v1"
              : providerId === "openrouter"
                ? "https://openrouter.ai/api/v1"
                : "https://models.inference.ai.azure.com");
        const baseUrl = resolveSafeBaseUrl(customBaseUrl, defaultUrl, providerId);
        const res = await fetch(`${baseUrl}/models`, {
          headers: { Authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
        });
        if (!res.ok) {
          return {
            providerId,
            ok: false,
            configured: true,
            supported: true,
            models: [],
            latencyMs: Date.now() - started,
            error: `${PROVIDERS[providerId]?.name || providerId} ListModels failed (HTTP ${res.status}).`,
          };
        }
        const json = (await res.json()) as
          { data?: Array<{ id?: string; name?: string }> } | Array<{ id?: string; name?: string }>;
        const rows = Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : [];
        const models: DiscoveredModelInfo[] = [];
        for (const item of rows) {
          const id = String(item?.id || "").trim();
          if (!id) continue;
          models.push({ id, name: String(item?.name || id), provider: providerId });
          if (models.length >= 200) break;
        }
        return {
          providerId,
          ok: true,
          configured: true,
          supported: true,
          models,
          latencyMs: Date.now() - started,
        };
      }

      case "anthropic": {
        const key = resolveCredential(userApiKey, "anthropic");
        if (!key) {
          return {
            providerId,
            ok: false,
            configured: false,
            supported: true,
            models: [],
            latencyMs: 0,
            error: "ANTHROPIC_API_KEY is not configured.",
          };
        }
        const baseUrl = resolveSafeBaseUrl(
          customBaseUrl,
          PROVIDERS.anthropic.defaultBaseUrl || "https://api.anthropic.com/v1",
          "anthropic",
        );
        const res = await fetch(`${baseUrl}/models`, {
          headers: {
            "x-api-key": key,
            "anthropic-version": "2023-06-01",
          },
          signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
        });
        if (!res.ok) {
          return {
            providerId,
            ok: false,
            configured: true,
            supported: true,
            models: [],
            latencyMs: Date.now() - started,
            error: `Anthropic ListModels failed (HTTP ${res.status}).`,
          };
        }
        const json = (await res.json()) as {
          data?: Array<{ id?: string; display_name?: string }>;
        };
        const rows = Array.isArray(json?.data) ? json.data : [];
        const models: DiscoveredModelInfo[] = rows
          .map((item) => ({
            id: String(item?.id || "").trim(),
            name: String(item?.display_name || item?.id || "").trim(),
            provider: "anthropic" as const,
          }))
          .filter((m) => Boolean(m.id));
        return {
          providerId,
          ok: true,
          configured: true,
          supported: true,
          models,
          latencyMs: Date.now() - started,
        };
      }

      case "ollama": {
        const hasHost = Boolean(
          customBaseUrl?.trim() ||
          process.env["OLLAMA_BASE_URL"]?.trim() ||
          process.env["OLLAMA_ENABLED"] === "true",
        );
        if (!hasHost) {
          return {
            providerId,
            ok: false,
            configured: false,
            supported: true,
            models: [],
            latencyMs: 0,
            error: "Ollama host is not configured (OLLAMA_BASE_URL).",
          };
        }
        const baseUrl = resolveSafeBaseUrl(customBaseUrl, getOllamaBaseUrl(), "ollama", true);
        const res = await fetch(`${baseUrl}/api/tags`, {
          signal: AbortSignal.timeout(3000),
        });
        if (!res.ok) {
          return {
            providerId,
            ok: false,
            configured: true,
            supported: true,
            models: [],
            latencyMs: Date.now() - started,
            error: `Ollama /api/tags failed (HTTP ${res.status}).`,
          };
        }
        const data = (await res.json()) as { models?: Array<{ name?: string }> };
        const models: DiscoveredModelInfo[] = (data.models || [])
          .map((m) => String(m?.name || "").trim())
          .filter(Boolean)
          .map((id) => ({ id, name: id, provider: "ollama" as const }));
        return {
          providerId,
          ok: true,
          configured: true,
          supported: true,
          models,
          latencyMs: Date.now() - started,
        };
      }

      case "huggingface": {
        const key = resolveCredential(userApiKey, "huggingface");
        if (!key) {
          return {
            providerId,
            ok: false,
            configured: false,
            supported: true,
            models: [],
            latencyMs: 0,
            error: "HUGGINGFACE_API_KEY is not configured.",
          };
        }
        const res = await fetch(
          "https://huggingface.co/api/models?pipeline_tag=text-generation&sort=downloads&direction=-1&limit=30",
          {
            headers: { Authorization: `Bearer ${key}` },
            signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
          },
        );
        if (!res.ok) {
          return {
            providerId,
            ok: false,
            configured: true,
            supported: true,
            models: [],
            latencyMs: Date.now() - started,
            error: `Hugging Face ListModels failed (HTTP ${res.status}).`,
          };
        }
        const rows = (await res.json()) as Array<{ id?: string; modelId?: string }>;
        const models: DiscoveredModelInfo[] = (Array.isArray(rows) ? rows : [])
          .map((r) => String(r?.id || r?.modelId || "").trim())
          .filter(Boolean)
          .map((id) => ({ id, name: id, provider: "huggingface" as const }));
        return {
          providerId,
          ok: true,
          configured: true,
          supported: true,
          models,
          latencyMs: Date.now() - started,
        };
      }

      case "cloudflare": {
        const token = resolveCredential(userApiKey, "cloudflare");
        const accountId = process.env["CLOUDFLARE_ACCOUNT_ID"]?.trim();
        if (!token || !accountId) {
          return {
            providerId,
            ok: false,
            configured: Boolean(token),
            supported: false,
            models: [],
            latencyMs: 0,
            error:
              "CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are required for model discovery.",
          };
        }
        const res = await fetch(
          `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/models/search?per_page=30`,
          {
            headers: { Authorization: `Bearer ${token}` },
            signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
          },
        );
        if (!res.ok) {
          return {
            providerId,
            ok: false,
            configured: true,
            supported: true,
            models: [],
            latencyMs: Date.now() - started,
            error: `Cloudflare ListModels failed (HTTP ${res.status}).`,
          };
        }
        const data = (await res.json()) as { result?: Array<{ name?: string; id?: string }> };
        const models: DiscoveredModelInfo[] = (data.result || [])
          .map((m) => String(m?.name || m?.id || "").trim())
          .filter(Boolean)
          .map((id) => ({ id, name: id, provider: "cloudflare" as const }));
        return {
          providerId,
          ok: true,
          configured: true,
          supported: true,
          models,
          latencyMs: Date.now() - started,
        };
      }

      case "lovable-gateway": {
        const key = resolveCredential(userApiKey, "lovable-gateway");
        return {
          providerId,
          ok: false,
          configured: Boolean(key),
          supported: false,
          models: [],
          latencyMs: Date.now() - started,
          error: key
            ? "Lovable Gateway does not expose a ListModels endpoint."
            : "LOVABLE_API_KEY is not configured.",
        };
      }

      default:
        return {
          providerId,
          ok: false,
          configured: false,
          supported: false,
          models: [],
          latencyMs: 0,
          error: `Unsupported provider "${String(providerId)}".`,
        };
    }
  } catch (err) {
    return {
      providerId,
      ok: false,
      configured: Boolean(resolveCredential(userApiKey, providerId)),
      supported: true,
      models: [],
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function discoverAllConfiguredProviderModels(opts?: {
  userApiKey?: string;
  userKeyProvider?: ProviderId;
  customBaseUrl?: string;
}): Promise<Record<string, ProviderModelDiscoveryResult>> {
  const providerIds = (Object.keys(PROVIDERS) as ProviderId[]).filter(
    (id) => id !== "lovable-gateway",
  );
  const results = await Promise.all(
    providerIds.map(async (pid) => {
      const userKey =
        opts?.userApiKey && (!opts?.userKeyProvider || opts.userKeyProvider === pid)
          ? opts.userApiKey
          : undefined;
      const customUrl = opts?.userKeyProvider === pid ? opts.customBaseUrl : undefined;
      return listProviderModels(pid, userKey, customUrl);
    }),
  );
  const map: Record<string, ProviderModelDiscoveryResult> = {};
  for (const r of results) {
    map[r.providerId] = r;
  }
  return map;
}

export interface MediaProviderCallOptions {
  provider: ProviderId;
  modelId?: string;
  systemPrompt?: string;
  userPrompt: string;
  mediaBase64: string;
  mimeType: string;
  userApiKey?: string;
  customBaseUrl?: string;
  signal?: AbortSignal;
  allowModelFailover?: boolean;
  responseMimeType?: string;
  responseSchema?: unknown;
}

export async function callProviderWithMedia(
  opts: MediaProviderCallOptions,
): Promise<{ text: string; model: string; provider: ProviderId }> {
  const provider = opts.provider;
  const cleanMime = opts.mimeType === "image/jpg" ? "image/jpeg" : opts.mimeType;
  const cleanBase64 = opts.mediaBase64.replace(/^data:[^;]+;base64,/, "");
  const isPdf = /^application\/pdf$/i.test(cleanMime);
  const explicitModel = opts.modelId && opts.modelId !== "auto" ? opts.modelId.trim() : undefined;

  if (provider === "gemini") {
    const apiKey = isRealKey(opts.userApiKey) ? opts.userApiKey.trim() : getGeminiKey();
    if (!apiKey) {
      throw new AiError(
        "auth",
        "Google Gemini API key is not configured for vision/document inspection.",
        {
          provider: "gemini",
          resolution: "Add GEMINI_API_KEY on the server or in Settings → AI Model Hub.",
        },
      );
    }
    const { GoogleGenAI } = await import("@google/genai");
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
    const candidates = explicitModel
      ? [explicitModel]
      : opts.allowModelFailover === true
        ? ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.1-flash-lite"]
        : ["gemini-3.8-flash"];

    let lastErr: unknown = null;
    for (const model of candidates) {
      try {
        if (opts.signal?.aborted) {
          throw new AiError("timeout", "Request was canceled by user.", { provider: "gemini" });
        }
        const config: Record<string, unknown> = {};
        if (opts.systemPrompt) config["systemInstruction"] = opts.systemPrompt;
        if (opts.responseMimeType) config["responseMimeType"] = opts.responseMimeType;
        if (opts.responseSchema) config["responseSchema"] = opts.responseSchema;

        const res = await withAbortAndTimeout(
          ai.models.generateContent({
            model,
            contents: {
              parts: [
                { inlineData: { mimeType: cleanMime, data: cleanBase64 } },
                { text: opts.userPrompt },
              ],
            },
            config,
          }),
          INFERENCE_TIMEOUT_MS,
          opts.signal,
          "gemini",
        );
        const text = (res.text ?? "").trim();
        if (text) return { text, model, provider: "gemini" };
      } catch (err) {
        lastErr = err;
        const normalized = normalizeProviderError(err, "gemini");
        if (
          normalized.kind === "auth" ||
          normalized.kind === "credits" ||
          normalized.kind === "blocked"
        ) {
          throw normalized;
        }
      }
    }
    if (lastErr) throw normalizeProviderError(lastErr, "gemini");
    throw new AiError("invalid_response", "Google Gemini returned an empty vision response.", {
      provider: "gemini",
    });
  }

  if (isPdf) {
    throw new AiError(
      "bad_request",
      `Provider "${provider}" does not support direct binary PDF payloads. Select Google Gemini or upload a PNG/JPEG screenshot.`,
      { provider },
    );
  }

  if (provider === "openai" || provider === "openrouter" || provider === "github") {
    const apiKey = resolveCredential(opts.userApiKey, provider);
    if (!apiKey) {
      throw new AiError(
        "auth",
        `${PROVIDERS[provider]?.name || provider} API key is not configured.`,
        {
          provider,
          resolution: `Add your ${PROVIDERS[provider]?.name || provider} API key in Settings → AI Model Hub.`,
        },
      );
    }
    const defaultModel = provider === "openrouter" ? "anthropic/claude-3.5-sonnet" : "gpt-4o-mini";
    const resolvedModel = explicitModel || defaultModel;
    const defaultUrl =
      PROVIDERS[provider]?.defaultBaseUrl ||
      (provider === "openai"
        ? "https://api.openai.com/v1"
        : provider === "openrouter"
          ? "https://openrouter.ai/api/v1"
          : "https://models.inference.ai.azure.com");
    const baseUrl = resolveSafeBaseUrl(opts.customBaseUrl, defaultUrl, provider);
    const dataUrl = `data:${cleanMime};base64,${cleanBase64}`;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    };
    if (provider === "openrouter") {
      headers["HTTP-Referer"] = "https://ai-buddy.app";
      headers["X-Title"] = "AI Buddy Assistant";
    }
    const messages: Array<{ role: string; content: unknown }> = [];
    if (opts.systemPrompt) {
      messages.push({ role: "system", content: opts.systemPrompt });
    }
    messages.push({
      role: "user",
      content: [
        { type: "text", text: opts.userPrompt },
        { type: "image_url", image_url: { url: dataUrl } },
      ],
    });
    const bodyObj: Record<string, unknown> = {
      model: resolvedModel,
      messages,
      max_tokens: 4096,
    };
    if (opts.responseMimeType === "application/json" && provider === "openai") {
      bodyObj["response_format"] = { type: "json_object" };
    }

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify(bodyObj),
      signal: combineSignals(opts.signal, INFERENCE_TIMEOUT_MS),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw normalizeGatewayError(res.status, errText, res.headers.get("retry-after"), provider);
    }
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const text = (data.choices?.[0]?.message?.content ?? "").trim();
    if (!text) {
      throw new AiError(
        "invalid_response",
        `${PROVIDERS[provider]?.name || provider} returned an empty vision response.`,
        {
          retryable: true,
          provider,
        },
      );
    }
    return { text, model: resolvedModel, provider };
  }

  if (provider === "anthropic") {
    const apiKey = resolveCredential(opts.userApiKey, "anthropic");
    if (!apiKey) {
      throw new AiError("auth", "Anthropic Claude API key is not configured.", {
        provider: "anthropic",
        resolution: "Add your Anthropic API key (sk-ant-...) in Settings → AI Model Hub.",
      });
    }
    const resolvedModel = explicitModel || "claude-3-5-sonnet-20241022";
    const baseUrl = resolveSafeBaseUrl(
      opts.customBaseUrl,
      PROVIDERS.anthropic.defaultBaseUrl || "https://api.anthropic.com/v1",
      "anthropic",
    );
    const res = await fetch(`${baseUrl}/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: resolvedModel,
        max_tokens: 4096,
        ...(opts.systemPrompt ? { system: opts.systemPrompt } : {}),
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: cleanMime,
                  data: cleanBase64,
                },
              },
              { type: "text", text: opts.userPrompt },
            ],
          },
        ],
      }),
      signal: combineSignals(opts.signal, INFERENCE_TIMEOUT_MS),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw normalizeGatewayError(res.status, errText, res.headers.get("retry-after"), "anthropic");
    }
    const data = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    const text = (data.content || [])
      .filter((block) => block?.type === "text" && typeof block.text === "string")
      .map((block) => block.text)
      .join("")
      .trim();
    if (!text) {
      throw new AiError("invalid_response", "Anthropic Claude returned an empty vision response.", {
        retryable: true,
        provider: "anthropic",
      });
    }
    return { text, model: resolvedModel, provider: "anthropic" };
  }

  throw new AiError(
    "provider_error",
    `Provider "${provider}" does not support image/screenshot vision requests.`,
    { provider },
  );
}

/**
 * Public extension endpoint to discover available AI models, active providers,
 * and current fallback sequencing.
 * Does NOT leak API keys.
 */

import { createFileRoute } from "@tanstack/react-router";
import { getModelModalities, MODEL_CATALOG, PROVIDERS, type ProviderId } from "@/lib/ai/model-hub";
import { findModel } from "@/lib/ai/registry";
import {
  discoverAllConfiguredProviderModels,
  type DiscoveredModelInfo,
  type ProviderModelDiscoveryResult,
} from "@/lib/ai/provider-adapters.server";
import { inferProviderFromApiKey, isProviderConfigured } from "@/lib/ai/provider-keys.server";
import {
  extensionJsonResponse,
  handleExtensionOptions,
} from "@/lib/extension-cors.server";
import { checkApiRateLimit, extractCallerKey } from "@/lib/security/guardrails.server";

async function buildModelsResponse(request?: Request) {
  if (request) {
    const callerKey = extractCallerKey(request, null);
    const rate = checkApiRateLimit("extension_models", callerKey, {
      maxRequests: 90,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return extensionJsonResponse(
        request,
        {
          ok: false,
          error: "rate_limited",
          message: `Too many model discovery requests. Retry after ${rate.retryAfterSeconds}s.`,
          retryAfterSeconds: rate.retryAfterSeconds,
        },
        429,
      );
    }
  }
  let bodyData: {
    userApiKey?: string;
    userProvider?: string;
    customBaseUrl?: string;
    selectedModel?: string;
    selectedProvider?: string;
    configuredProvidersHint?: string[];
  } = {};

  if (request && request.method === "POST") {
    try {
      const json = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (json && typeof json === "object") {
        bodyData = {
          userApiKey: typeof json["userApiKey"] === "string" ? json["userApiKey"].trim() : undefined,
          userProvider:
            typeof json["userProvider"] === "string" ? json["userProvider"].trim() : undefined,
          customBaseUrl:
            typeof json["customBaseUrl"] === "string" ? json["customBaseUrl"].trim() : undefined,
          selectedModel:
            typeof json["selectedModel"] === "string" ? json["selectedModel"].trim() : undefined,
          selectedProvider:
            typeof json["selectedProvider"] === "string"
              ? json["selectedProvider"].trim()
              : undefined,
          configuredProvidersHint: Array.isArray(json["configuredProvidersHint"])
            ? json["configuredProvidersHint"]
                .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
                .map((x) => x.trim().toLowerCase())
            : undefined,
        };
      }
    } catch {
      // Ignore malformed JSON body on optional metadata
    }
  }

  const url = request?.url ? new URL(request.url, "http://localhost") : null;
  const userApiKey =
    bodyData.userApiKey || request?.headers.get("x-user-api-key")?.trim() || undefined;
  const inferredKeyProvider = inferProviderFromApiKey(userApiKey);
  const rawUserProvider =
    bodyData.userProvider ||
    request?.headers.get("x-user-provider")?.trim() ||
    url?.searchParams.get("provider")?.trim();
  const explicitKeyProvider =
    rawUserProvider && rawUserProvider !== "auto" && rawUserProvider in PROVIDERS
      ? (rawUserProvider as ProviderId)
      : undefined;
  const userKeyProvider =
    inferredKeyProvider && inferredKeyProvider in PROVIDERS
      ? (inferredKeyProvider as ProviderId)
      : explicitKeyProvider;
  const customBaseUrl =
    bodyData.customBaseUrl || request?.headers.get("x-user-base-url")?.trim() || undefined;
  const selectedModel =
    bodyData.selectedModel || url?.searchParams.get("selectedModel")?.trim() || undefined;
  const selectedProvider =
    bodyData.selectedProvider || url?.searchParams.get("selectedProvider")?.trim() || undefined;
  const hintedVaultProviders = new Set<string>(bodyData.configuredProvidersHint ?? []);

  let discovery: Record<string, ProviderModelDiscoveryResult> = {};
  try {
    discovery = await Promise.race([
      discoverAllConfiguredProviderModels({
        userApiKey,
        userKeyProvider,
        customBaseUrl,
      }),
      new Promise<Record<string, ProviderModelDiscoveryResult>>((resolve) =>
        setTimeout(() => resolve({}), 3500),
      ),
    ]);
  } catch {
    discovery = {};
  }

  const providerStatuses: Array<{
    id: ProviderId;
    name: string;
    configured: boolean;
    status: "connected" | "missing_api" | "not_connected";
    statusLabel: "Connected" | "Missing API" | "Not Connected";
    missingKeyName?: string;
    isDefault: boolean;
    freeTier: boolean;
    supportsLocal: boolean;
    rateLimitNote: string;
    discoveredCount: number;
    discoveryError?: string;
  }> = Object.values(PROVIDERS)
    .filter((p) => p.id !== "lovable-gateway")
    .sort((a, b) => (a.id === "gemini" ? -1 : b.id === "gemini" ? 1 : 0))
    .map((p) => {
      const configured =
        isProviderConfigured(p.id, userApiKey ? userKeyProvider : undefined, customBaseUrl) ||
        hintedVaultProviders.has(p.id);
      const disc = discovery[p.id];
      const status = configured
        ? "connected"
        : p.supportsLocal
          ? "not_connected"
          : "missing_api";
      const statusLabel = configured
        ? "Connected"
        : p.supportsLocal
          ? "Not Connected"
          : "Missing API";
      return {
        id: p.id,
        name: p.name,
        configured,
        status,
        statusLabel,
        missingKeyName: configured
          ? undefined
          : p.supportsLocal
            ? "Local Ollama Server (OLLAMA_BASE_URL)"
            : p.envKeyName,
        isDefault: p.id === "gemini",
        freeTier: p.freeTierAvailable,
        supportsLocal: p.supportsLocal,
        rateLimitNote: p.rateLimitNote,
        discoveredCount: disc?.ok ? disc.models.length : 0,
        discoveryError: disc && !disc.ok && disc.configured ? disc.error : undefined,
      };
    });

  const discoveredModels: DiscoveredModelInfo[] = [];
  for (const res of Object.values(discovery)) {
    if (res?.ok && Array.isArray(res.models)) {
      for (const m of res.models) {
        discoveredModels.push(m);
      }
    }
  }

  // Curate top featured catalog models for side panel dropdown
  const featuredModels = MODEL_CATALOG.slice(0, 45).map((m) => {
    const provDisc = discovery[m.provider];
    const inDiscoveredList =
      provDisc?.ok && provDisc.models.length > 0
        ? provDisc.models.some((dm) => dm.id === m.id || dm.id === m.providerModelId)
        : undefined;
    return {
      id: m.id,
      name: m.name,
      provider: m.provider,
      tier: m.tier,
      capabilities: m.capabilities,
      speedRating: m.speedRating,
      costRating: m.costRating,
      recommendedUse: m.recommendedUse,
      supportedModalities: getModelModalities(m.id),
      isDefault: Boolean(m.isDefault),
      discovered: inDiscoveredList,
    };
  });

  let selectedModelValidation:
    | { valid: boolean; modelId: string; provider: string; error?: string }
    | undefined;
  if (selectedModel && selectedModel !== "auto") {
    const matchedEntry = findModel(selectedModel);
    const checkProvider =
      (selectedProvider && selectedProvider !== "auto" ? selectedProvider : undefined) ||
      matchedEntry?.provider ||
      userKeyProvider ||
      "gemini";
    const provDisc = discovery[checkProvider];
    if (provDisc?.ok && provDisc.models.length > 0) {
      const targetProviderId = matchedEntry?.providerModelId || selectedModel;
      const found = provDisc.models.some(
        (dm) => dm.id === selectedModel || dm.id === targetProviderId,
      );
      selectedModelValidation = found
        ? { valid: true, modelId: selectedModel, provider: checkProvider }
        : {
            valid: false,
            modelId: selectedModel,
            provider: checkProvider,
            error: `Selected model "${selectedModel}" was not returned by ${PROVIDERS[checkProvider as ProviderId]?.name || checkProvider} ListModels.`,
          };
    }
  }

  const fallbackSequence = [
    "gemini-4-hydrogen",
    "gemini-3.8-flash",
    "groq-llama-3.3-70b",
    "openrouter-free-gemini-2.0-flash",
    "lovable-gateway",
  ];

  const correlationId =
    request?.headers?.get("x-request-id")?.trim() ||
    request?.headers?.get("x-correlation-id")?.trim() ||
    crypto.randomUUID();

  return extensionJsonResponse(request, {
    ok: true,
    correlationId,
    requestId: correlationId,
    defaultProvider: "gemini",
    defaultModel: "gemini-3.8-flash",
    autoRoutingDefault: false,
    providers: providerStatuses,
    models: featuredModels,
    discovery,
    discoveredModels,
    ...(selectedModelValidation ? { selectedModelValidation } : {}),
    totalAvailableCount: MODEL_CATALOG.length,
    fallbackSequence,
  });
}

export const Route = createFileRoute("/api/public/extension/models")({
  server: {
    handlers: {
      OPTIONS: async (ctx?: { request?: Request }) => handleExtensionOptions(ctx?.request),
      GET: async (ctx?: { request?: Request }) => buildModelsResponse(ctx?.request),
      POST: async (ctx?: { request?: Request }) => buildModelsResponse(ctx?.request),
    },
  },
});

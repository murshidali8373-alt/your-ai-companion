/**
 * Public talk endpoint: powers real-time voice and text chat with AI Buddy.
 * Seamlessly injects active Buddy persona and routes to Gemini backend.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const quickTalkInputSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  buddySlug: z.string().max(60).optional(),
  preferredProvider: z.string().max(40).optional(),
  preferredModel: z.string().max(100).optional(),
  autoRouting: z.boolean().optional(),
  history: z
    .array(z.object({ role: z.enum(["user", "buddy"]), text: z.string().max(2000) }))
    .max(20)
    .default([]),
});

export type QuickTalkInput = z.infer<typeof quickTalkInputSchema>;

export async function runQuickTalk(data: QuickTalkInput) {
  // Ensure server-side env vars are loaded
  if (typeof process.loadEnvFile === "function") {
    try {
      process.loadEnvFile(".env");
    } catch {
      // Environment variables already present in runtime
    }
  }

  const { generate } = await import("./ai/orchestrator.server");
  const { AiError } = await import("./ai/errors");
  const { getBuddyPreset, buildBuddySystemPrompt } = await import("./ai/buddy-personas");
  const { findModel, route } = await import("./ai/registry");
  const { PROVIDERS } = await import("./ai/model-hub");
  const { resolveProviderRouting } = await import("./buddy-service.server");

  const { sanitizeSensitiveModelReply } = await import("@/shared/sensitive");
  const { checkApiRateLimit } = await import("./security/guardrails.server");
  const rate = checkApiRateLimit("quick_talk", "global_talk", {
    maxRequests: 120,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return {
      ok: false as const,
      error: "rate_limited" as const,
      reply: `Too many voice/talk requests. Please retry after ${rate.retryAfterSeconds}s.`,
      buddyName: getBuddyPreset(data.buddySlug).name,
    };
  }

  const persona = getBuddyPreset(data.buddySlug);
  const explicitProvider =
    data.preferredProvider && data.preferredProvider.trim().toLowerCase() !== "auto"
      ? data.preferredProvider.trim().toLowerCase()
      : undefined;
  const explicitModel =
    data.preferredModel && data.preferredModel.trim().toLowerCase() !== "auto"
      ? data.preferredModel.trim()
      : undefined;
  const autoRouting =
    data.autoRouting !== undefined
      ? Boolean(data.autoRouting)
      : data.preferredProvider?.trim().toLowerCase() === "auto" ||
        (!explicitProvider && !explicitModel);

  if (explicitProvider && !(explicitProvider in PROVIDERS)) {
    return {
      ok: false as const,
      error: "unknown_provider" as const,
      reply: `Unknown AI provider "${explicitProvider}". Please choose a valid provider from Settings.`,
      buddyName: persona.name,
    };
  }

  const matchedModel = explicitModel ? findModel(explicitModel) : undefined;
  if (explicitModel && !matchedModel) {
    return {
      ok: false as const,
      error: "unknown_model" as const,
      reply: `Unknown AI model "${explicitModel}". Select a valid model or enable Auto-Routing.`,
      buddyName: persona.name,
    };
  }

  if (
    !autoRouting &&
    explicitProvider &&
    matchedModel &&
    matchedModel.provider !== explicitProvider
  ) {
    return {
      ok: false as const,
      error: "provider_model_mismatch" as const,
      reply: `Selected model "${matchedModel.id}" belongs to "${matchedModel.provider}", not "${explicitProvider}".`,
      buddyName: persona.name,
    };
  }

  const convo = data.history
    .map((h) => `${h.role === "user" ? "User" : persona.name}: ${h.text}`)
    .join("\n");

  const routingReq = {
    intent: "answer" as const,
    needsVision: false,
    contextTokens: 1200,
    latencySensitive: true,
    costSensitive: true,
  };

  const routingDecision = resolveProviderRouting({
    preferredProvider:
      explicitProvider ?? (autoRouting ? "auto" : (matchedModel?.provider ?? "gemini")),
    preferredModel: matchedModel?.id,
    autoRouting,
    defaultCandidates: route(routingReq),
    strictSelection: !autoRouting,
  });

  if (routingDecision.strictSelection && routingDecision.providerWarning) {
    return {
      ok: false as const,
      error: routingDecision.providerWarning.status || "provider_not_configured",
      reply: routingDecision.providerWarning.message,
      buddyName: persona.name,
    };
  }

  const effectiveProviderMeta =
    PROVIDERS[routingDecision.effectiveProvider as keyof typeof PROVIDERS];
  const systemPrompt = buildBuddySystemPrompt(persona, {
    isVoice: true,
    providerDisclosure: effectiveProviderMeta?.name || routingDecision.effectiveProvider,
  });

  try {
    const result = await generate({
      system: systemPrompt,
      user: `${convo ? convo + "\n" : ""}User: ${data.text}`,
      routing: routingReq,
      candidates: routingDecision.candidates,
      allowProviderFallback: !routingDecision.strictSelection,
      allowModelFailover: !routingDecision.strictSelection,
      userProvider: routingDecision.strictSelection ? routingDecision.effectiveProvider : undefined,
    });

    const filteredReply = sanitizeSensitiveModelReply({ answer: result.text.trim() }).answer;
    return {
      ok: true as const,
      reply: filteredReply,
      model: result.model,
      provider: result.provider,
      buddyName: persona.name,
    };
  } catch (error) {
    const message =
      error instanceof AiError ? error.userMessage : "Something went wrong. Try once more.";
    return {
      ok: false as const,
      error: error instanceof AiError ? error.kind : "ai_error",
      reply: message,
      buddyName: persona.name,
    };
  }
}

export const quickTalk = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => quickTalkInputSchema.parse(d))
  .handler(async ({ data }) => runQuickTalk(data));

/**
 * Public extension endpoint to test provider connectivity and measure real latency.
 */

import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { verifyProviderConnection } from "@/lib/ai/provider-adapters.server";
import { inferProviderFromApiKey } from "@/lib/ai/provider-keys.server";
import type { ProviderId } from "@/lib/ai/model-hub";
import {
  extensionJsonResponse,
  handleExtensionOptions,
} from "@/lib/extension-cors.server";

const testSchema = z.object({
  provider: z.enum([
    "auto",
    "gemini",
    "groq",
    "openrouter",
    "openai",
    "anthropic",
    "ollama",
    "huggingface",
    "cloudflare",
    "github",
    "lovable-gateway",
  ]),
  userApiKey: z.string().max(300).optional(),
  customBaseUrl: z.string().max(300).optional(),
});

export const Route = createFileRoute("/api/public/extension/test-model")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => handleExtensionOptions(request),
      POST: async ({ request }) => {
        const correlationId =
          request.headers.get("x-request-id")?.trim() ||
          request.headers.get("x-correlation-id")?.trim() ||
          crypto.randomUUID();
        let body: z.infer<typeof testSchema>;
        try {
          body = testSchema.parse(await request.json());
        } catch {
          return extensionJsonResponse(
            request,
            {
              ok: false,
              error: "bad_request",
              correlationId,
              requestId: correlationId,
              message: "Invalid provider verification request",
            },
            400,
          );
        }

        const targetProvider = (
          body.provider === "auto"
            ? inferProviderFromApiKey(body.userApiKey) ?? "gemini"
            : body.provider
        ) as ProviderId;

        try {
          const result = await verifyProviderConnection(
            targetProvider,
            body.userApiKey,
            body.customBaseUrl,
          );
          return extensionJsonResponse(request, {
            ...result,
            correlationId,
            requestId: correlationId,
          });
        } catch (error) {
          return extensionJsonResponse(request, {
            providerId: body.provider,
            ok: false,
            status: "error",
            latencyMs: 0,
            correlationId,
            requestId: correlationId,
            message: error instanceof Error ? error.message : "Verification failed",
          });
        }
      },
    },
  },
});

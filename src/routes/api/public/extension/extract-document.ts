/**
 * Document Understanding & OCR extraction endpoint for AI Buddy Extension.
 * Supports uploaded document images (PNG, JPEG, WEBP) and PDFs (Aadhaar, PAN,
 * invoices, shipping labels, etc.). Uses server-side @google/genai when available
 * and falls back safely to deterministic local text parsing without inventing fields.
 */

import { createFileRoute } from "@tanstack/react-router";
import { Type } from "@google/genai";
import { z } from "zod";

import { AiError } from "@/lib/ai/errors";
import { checkProviderModalitySupport, type ProviderId } from "@/lib/ai/model-hub";
import { findModel } from "@/lib/ai/registry";
import { callProviderWithMedia } from "@/lib/ai/provider-adapters.server";
import {
  getGeminiKey,
  getProviderKey,
  inferProviderFromApiKey,
  isRealKey,
} from "@/lib/ai/provider-keys.server";
import {
  extensionJsonResponse,
  handleExtensionOptions,
} from "@/lib/extension-cors.server";
import { getGuestHeaders, resolveExtensionScope } from "@/lib/guest-session.server";
import { checkApiRateLimit, extractCallerKey } from "@/lib/security/guardrails.server";
import {
  parseDocumentTextLocally,
  sanitizeExtractedFields,
  type DocumentType,
} from "@/shared/document-extractor";
import {
  detectOversizedLabel,
  isShippingLabelCandidate,
  LABEL_PII_WARNING,
  validateLabelLlmSend,
} from "@/shared/label-crop";
import { PDFDocument } from "pdf-lib";

const bodySchema = z.object({
  fileName: z.string().min(1).max(260),
  mimeType: z.string().min(1).max(120),
  base64Data: z.string().max(12_000_000).optional(),
  textContent: z.string().max(100_000).optional(),
  userApiKey: z.string().max(200).optional(),
  preferredProvider: z.string().max(40).optional(),
  preferredModel: z.string().max(100).optional(),
  autoRouting: z.boolean().optional(),
  isShippingLabel: z.boolean().optional(),
  llmApproved: z.boolean().optional(),
  imageWidth: z.number().optional(),
  imageHeight: z.number().optional(),
});

const ALLOWED_DOC_TYPES = new Set<DocumentType>([
  "aadhaar",
  "pan",
  "invoice",
  "shipping_label",
  "id_card",
  "form",
  "other",
]);

const GEMINI_DOC_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    documentType: {
      type: Type.STRING,
      description: "One of: aadhaar, pan, invoice, shipping_label, id_card, form, other",
    },
    confidence: {
      type: Type.STRING,
      description: "One of: high, medium, low",
    },
    fields: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING },
        fatherName: { type: Type.STRING },
        dob: { type: Type.STRING },
        gender: { type: Type.STRING },
        phone: { type: Type.STRING },
        email: { type: Type.STRING },
        address: { type: Type.STRING },
        city: { type: Type.STRING },
        state: { type: Type.STRING },
        pincode: { type: Type.STRING },
        aadhaarNumber: { type: Type.STRING },
        panNumber: { type: Type.STRING },
        gstin: { type: Type.STRING },
        invoiceNumber: { type: Type.STRING },
        orderId: { type: Type.STRING },
        trackingNumber: { type: Type.STRING },
        company: { type: Type.STRING },
        amount: { type: Type.STRING },
        date: { type: Type.STRING },
      },
    },
    ambiguousFields: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    notes: { type: Type.STRING },
  },
};

export const Route = createFileRoute("/api/public/extension/extract-document")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => handleExtensionOptions(request),
      POST: async ({ request }) => {
        const scope = await resolveExtensionScope(request);
        const guestHeaders = getGuestHeaders(scope);
        const callerKey = extractCallerKey(request, scope.scopeId);
        const rate = checkApiRateLimit("extension_extract_document", callerKey, {
          maxRequests: 30,
          windowMs: 60_000,
        });
        if (!rate.allowed) {
          return extensionJsonResponse(
            request,
            {
              ok: false,
              error: "rate_limited",
              message: `Too many document extraction requests. Retry after ${rate.retryAfterSeconds}s.`,
              retryAfterSeconds: rate.retryAfterSeconds,
            },
            429,
            guestHeaders,
          );
        }

        let parsed: z.infer<typeof bodySchema>;
        try {
          parsed = bodySchema.parse(await request.json());
        } catch {
          return extensionJsonResponse(
            request,
            { ok: false, error: "bad_request", message: "Invalid document payload." },
            400,
            guestHeaders,
          );
        }

        const explicitProviderInput =
          parsed.preferredProvider && parsed.preferredProvider.trim().toLowerCase() !== "auto"
            ? parsed.preferredProvider.trim().toLowerCase()
            : undefined;
        const explicitModel =
          parsed.preferredModel && parsed.preferredModel.trim().toLowerCase() !== "auto"
            ? parsed.preferredModel.trim()
            : undefined;
        const autoRoutingEnabled =
          parsed.autoRouting !== undefined
            ? Boolean(parsed.autoRouting)
            : parsed.preferredProvider?.trim().toLowerCase() === "auto" ||
              (!explicitProviderInput && !explicitModel);
        const inferredModelProvider = explicitModel ? findModel(explicitModel)?.provider : undefined;
        const selectedProvider = (explicitProviderInput || inferredModelProvider || "gemini") as ProviderId;

        const isBinaryDoc =
          Boolean(parsed.base64Data) &&
          /^(image\/(png|jpeg|jpg|webp|gif)|application\/pdf)$/i.test(parsed.mimeType);

        const looksLikeShippingLabel =
          Boolean(parsed.isShippingLabel) ||
          isShippingLabelCandidate({
            fileName: parsed.fileName,
            mimeType: parsed.mimeType,
            textContent: parsed.textContent,
          });

        let pdfDimensions: { width: number; height: number } | undefined;
        if (parsed.base64Data && /^application\/pdf$/i.test(parsed.mimeType)) {
          try {
            const rawB64 = parsed.base64Data.replace(/^data:[^;]+;base64,/, "");
            const pdfDoc = await PDFDocument.load(Buffer.from(rawB64, "base64"));
            const firstPage = pdfDoc.getPages()[0];
            if (firstPage) {
              const sz = firstPage.getSize();
              pdfDimensions = { width: sz.width, height: sz.height };
            }
          } catch {
            // Non-fatal dimension inspect
          }
        }

        const oversizeCheck = detectOversizedLabel({
          pageWidthPt: pdfDimensions?.width,
          pageHeightPt: pdfDimensions?.height,
          elementWidth: parsed.imageWidth,
          elementHeight: parsed.imageHeight,
        });

        const llmGuard = validateLabelLlmSend({
          isShippingLabel: looksLikeShippingLabel,
          hasExplicitUserApproval: parsed.llmApproved === true,
        });
        if (!llmGuard.allowed) {
          return extensionJsonResponse(
            request,
            {
              ok: true,
              documentType: "shipping_label",
              fileName: parsed.fileName,
              confidence: "high",
              fields: {},
              ambiguousFields: [],
              llmSkippedForPrivacy: true,
              labelPiiApprovalRequired: true,
              piiWarning: LABEL_PII_WARNING,
              isOversized: oversizeCheck.isOversized,
              oversizeReason: oversizeCheck.reason,
              recommendedCropPreset: oversizeCheck.recommendedPreset,
              dimensions: pdfDimensions,
              notes: oversizeCheck.isOversized
                ? `${LABEL_PII_WARNING} Label page se bada dikh raha hai — local crop preview ready hai.`
                : LABEL_PII_WARNING,
            },
            200,
            guestHeaders,
          );
        }

        if (isBinaryDoc && parsed.base64Data) {
          const isPdf = /^application\/pdf$/i.test(parsed.mimeType);
          const requiredModality = isPdf ? "pdf" : "image";
          const trimmedKey = isRealKey(parsed.userApiKey) ? parsed.userApiKey.trim() : undefined;
          const inferredKeyProv = trimmedKey ? inferProviderFromApiKey(trimmedKey) : undefined;
          const keyMatchesSelected =
            Boolean(trimmedKey) && (!inferredKeyProv || inferredKeyProv === selectedProvider);
          const hasProviderCred = keyMatchesSelected || Boolean(getProviderKey(selectedProvider));
          const modalitySupport = checkProviderModalitySupport(
            explicitModel || selectedProvider,
            [requiredModality],
          );

          if (!autoRoutingEnabled) {
            if (!modalitySupport.supported || (selectedProvider !== "gemini" && !hasProviderCred)) {
              return extensionJsonResponse(
                request,
                {
                  ok: false,
                  error: "provider_error",
                  provider: selectedProvider,
                  documentType: "other",
                  fileName: parsed.fileName,
                  confidence: "low",
                  fields: {},
                  ambiguousFields: [],
                  message: !modalitySupport.supported
                    ? `Selected provider "${selectedProvider}" does not support binary ${requiredModality.toUpperCase()} document OCR, and silent fallback is disabled (auto-routing is OFF).`
                    : `Selected provider "${selectedProvider}" is not configured for document OCR (missing API key), and silent fallback to Google Gemini is disabled (auto-routing is OFF).`,
                },
                422,
                guestHeaders,
              );
            }
          }

          let activeProvider: ProviderId = selectedProvider;
          let activeUserKey: string | undefined = keyMatchesSelected ? trimmedKey : undefined;
          if (autoRoutingEnabled && (!modalitySupport.supported || !hasProviderCred)) {
            const candidateProviders: ProviderId[] = isPdf
              ? ["gemini"]
              : ["gemini", "openai", "anthropic", "openrouter", "github"];
            for (const cand of candidateProviders) {
              const candModality = checkProviderModalitySupport(cand, [requiredModality]);
              if (!candModality.supported) continue;
              const candMatchesUserKey = Boolean(trimmedKey && inferredKeyProv === cand);
              const candHasServerKey = Boolean(
                cand === "gemini" ? getGeminiKey() : getProviderKey(cand),
              );
              if (candMatchesUserKey || candHasServerKey) {
                activeProvider = cand;
                activeUserKey = candMatchesUserKey ? trimmedKey : undefined;
                break;
              }
            }
          }

          const finalHasCred =
            Boolean(activeUserKey) ||
            Boolean(activeProvider === "gemini" ? getGeminiKey() : getProviderKey(activeProvider));
          if (!finalHasCred) {
            return extensionJsonResponse(
              request,
              {
                ok: false,
                error: "auth",
                provider: activeProvider,
                documentType: "other",
                fileName: parsed.fileName,
                confidence: "low",
                fields: {},
                ambiguousFields: [],
                needsVisionKey: true,
                message: `${activeProvider === "gemini" ? "Google Gemini" : activeProvider} API key is not configured for document OCR. Add your key on the server or in Settings → AI Model Hub.`,
                notes:
                  "Document uploaded, but no configured vision key is available to OCR binary pixels.",
              },
              401,
              guestHeaders,
            );
          }

          const extractionPrompt = [
            `Carefully read this uploaded document (${parsed.fileName}) and extract structured information into valid JSON only.`,
            'JSON format: {"documentType":"aadhaar|pan|invoice|shipping_label|id_card|form|other","confidence":"high|medium|low","fields":{"name":"","fatherName":"","dob":"","gender":"","phone":"","email":"","address":"","city":"","state":"","pincode":"","aadhaarNumber":"","panNumber":"","gstin":"","invoiceNumber":"","orderId":"","trackingNumber":"","company":"","amount":"","date":""},"ambiguousFields":[],"notes":""}',
            "CRITICAL RULES:",
            "1. Preserve original formatting (exact DD/MM/YYYY date of birth, Aadhaar 12-digit spacing, PAN letters/digits, full postal address, pincode).",
            "2. NEVER invent, guess, or fabricate any field that is not clearly visible in the document. Leave missing fields omitted or empty string.",
            "3. If a field is blurry, partially cut off, or has conflicting values, list its field name inside ambiguousFields.",
          ].join("\n");

          try {
            const defaultGeminiOcrModel =
              activeProvider === "gemini" ? "gemini-4-hydrogen" : undefined;
            const callRes = await callProviderWithMedia({
              provider: activeProvider,
              modelId: explicitModel ?? defaultGeminiOcrModel,
              userPrompt: extractionPrompt,
              mediaBase64: parsed.base64Data,
              mimeType: parsed.mimeType,
              userApiKey: activeUserKey,
              allowModelFailover: autoRoutingEnabled && !explicitModel,
              signal: request.signal,
              responseMimeType: "application/json",
              ...(activeProvider === "gemini" ? { responseSchema: GEMINI_DOC_RESPONSE_SCHEMA } : {}),
            });

            const jsonText = callRes.text
              .replace(/^```json\s*/i, "")
              .replace(/^```\s*/i, "")
              .replace(/```\s*$/i, "")
              .trim();
            const data = JSON.parse(jsonText) as {
              documentType?: string;
              confidence?: string;
              fields?: Record<string, unknown>;
              ambiguousFields?: unknown[];
              notes?: string;
            };
            const docType = ALLOWED_DOC_TYPES.has(data.documentType as DocumentType)
              ? (data.documentType as DocumentType)
              : "other";
            const cleanFields = sanitizeExtractedFields(data.fields);
            const ambiguous = Array.isArray(data.ambiguousFields)
              ? data.ambiguousFields.filter((x): x is string => typeof x === "string")
              : [];

            return extensionJsonResponse(
              request,
              {
                ok: Object.keys(cleanFields).length > 0 || ambiguous.length > 0,
                documentType: docType,
                fileName: parsed.fileName,
                confidence:
                  data.confidence === "high" ||
                  data.confidence === "medium" ||
                  data.confidence === "low"
                    ? data.confidence
                    : Object.keys(cleanFields).length > 0
                      ? "medium"
                      : "low",
                fields: cleanFields,
                ambiguousFields: ambiguous,
                notes: typeof data.notes === "string" ? data.notes : undefined,
                provider: `${callRes.provider}:${callRes.model}`,
              },
              200,
              guestHeaders,
            );
          } catch (err) {
            const errMsg = err instanceof Error ? err.message : String(err || "Extraction failed");
            const status = err instanceof AiError && err.kind === "bad_request" ? 422 : 502;
            return extensionJsonResponse(
              request,
              {
                ok: false,
                error: err instanceof AiError ? err.kind : "provider_error",
                provider: activeProvider,
                model: explicitModel || activeProvider,
                documentType: "other",
                fileName: parsed.fileName,
                confidence: "low",
                fields: {},
                ambiguousFields: [],
                message: `${activeProvider} document extraction failed: ${errMsg}`,
              },
              status,
              guestHeaders,
            );
          }
        }

        // Plain-text / CSV / JSON documents without binary image/PDF payload use deterministic local text parser
        if (parsed.textContent?.trim()) {
          const localResult = parseDocumentTextLocally(parsed.textContent, parsed.fileName);
          return extensionJsonResponse(request, localResult, 200, guestHeaders);
        }

        return extensionJsonResponse(
          request,
          {
            ok: false,
            documentType: "other",
            fileName: parsed.fileName,
            confidence: "low",
            fields: {},
            ambiguousFields: [],
            message: "Could not extract readable fields from this document.",
          },
          200,
          guestHeaders,
        );
      },
    },
  },
});

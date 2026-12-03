/**
 * Document Understanding & OCR extraction endpoint for AI Buddy Extension.
 * Supports uploaded document images (PNG, JPEG, WEBP) and PDFs (Aadhaar, PAN,
 * invoices, shipping labels, etc.). Uses server-side @google/genai when available
 * and falls back safely to deterministic local text parsing without inventing fields.
 */

import { createFileRoute } from "@tanstack/react-router";
import { GoogleGenAI, Type } from "@google/genai";
import { z } from "zod";

import { getGeminiKey } from "@/lib/ai/provider-keys.server";
import {
  extensionJsonResponse,
  handleExtensionOptions,
} from "@/lib/extension-cors.server";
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

export const Route = createFileRoute("/api/public/extension/extract-document")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => handleExtensionOptions(request),
      POST: async ({ request }) => {
        let parsed: z.infer<typeof bodySchema>;
        try {
          parsed = bodySchema.parse(await request.json());
        } catch {
          return extensionJsonResponse(
            request,
            { ok: false, error: "bad_request", message: "Invalid document payload." },
            400,
          );
        }

        const autoRoutingEnabled = parsed.autoRouting === true || parsed.preferredProvider === "auto";
        const selectedProvider =
          parsed.preferredProvider && parsed.preferredProvider !== "auto"
            ? parsed.preferredProvider.trim().toLowerCase()
            : "gemini";
        const explicitModel =
          parsed.preferredModel && parsed.preferredModel !== "auto"
            ? parsed.preferredModel.trim()
            : undefined;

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
          return extensionJsonResponse(request, {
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
          });
        }

        if (isBinaryDoc && parsed.base64Data) {
          if (selectedProvider !== "gemini" && !autoRoutingEnabled) {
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
                message: `Selected provider "${selectedProvider}" is not supported for binary document/PDF OCR, and silent fallback to Google Gemini is disabled (auto-routing is OFF).`,
              },
              422,
            );
          }

          const apiKey = parsed.userApiKey?.trim() || getGeminiKey();
          if (!apiKey) {
            return extensionJsonResponse(
              request,
              {
                ok: false,
                error: "auth",
                provider: "gemini",
                documentType: "other",
                fileName: parsed.fileName,
                confidence: "low",
                fields: {},
                ambiguousFields: [],
                needsVisionKey: true,
                message:
                  "Google Gemini API key is not configured for document OCR. Add GEMINI_API_KEY on the server or in Settings → AI Model Hub.",
                notes:
                  "Document image uploaded, but Google Gemini Vision key is not configured to OCR image pixels.",
              },
              401,
            );
          }

          const targetModel = explicitModel || "gemini-3.8-flash";
          const trialModels =
            explicitModel
              ? [explicitModel]
              : autoRoutingEnabled
                ? ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.1-flash-lite"]
                : [targetModel];

          let lastErr: unknown;
          const ai = new GoogleGenAI({
            apiKey,
            httpOptions: {
              headers: {
                "User-Agent": "aistudio-build",
              },
            },
          });
          const cleanBase64 = parsed.base64Data.replace(/^data:[^;]+;base64,/, "");

          for (const model of trialModels) {
            try {
              const response = await ai.models.generateContent({
                model,
                contents: {
                  parts: [
                    {
                      inlineData: {
                        mimeType:
                          parsed.mimeType === "image/jpg" ? "image/jpeg" : parsed.mimeType,
                        data: cleanBase64,
                      },
                    },
                    {
                      text: [
                        `Carefully read this uploaded document (${parsed.fileName}) and extract structured information into JSON.`,
                        "CRITICAL RULES:",
                        "1. Preserve original formatting (such as exact DD/MM/YYYY date of birth, exact Aadhaar 12-digit spacing, PAN letters/digits, full postal address, pincode).",
                        "2. NEVER invent, guess, or fabricate any field that is not clearly visible in the document. Leave missing fields omitted or empty string.",
                        "3. If a field is blurry, partially cut off, or has conflicting values, list its field name inside ambiguousFields.",
                      ].join("\n"),
                    },
                  ],
                },
                config: {
                  responseMimeType: "application/json",
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      documentType: {
                        type: Type.STRING,
                        description:
                          "One of: aadhaar, pan, invoice, shipping_label, id_card, form, other",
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
                  },
                },
              });

              const rawText = (response.text ?? "").trim();
              if (rawText) {
                const data = JSON.parse(rawText) as {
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

                return extensionJsonResponse(request, {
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
                  provider: `gemini:${model}`,
                });
              }
              lastErr = new Error(`Google Gemini model "${model}" returned an empty extraction response.`);
            } catch (err) {
              lastErr = err;
            }
          }

          const errMsg = lastErr instanceof Error ? lastErr.message : String(lastErr || "Extraction failed");
          return extensionJsonResponse(
            request,
            {
              ok: false,
              error: "provider_error",
              provider: "gemini",
              model: trialModels[trialModels.length - 1],
              documentType: "other",
              fileName: parsed.fileName,
              confidence: "low",
              fields: {},
              ambiguousFields: [],
              message: `Google Gemini document extraction failed (${trialModels[0]}): ${errMsg}`,
            },
            502,
          );
        }

        // Plain-text / CSV / JSON documents without binary image/PDF payload use deterministic local text parser
        if (parsed.textContent?.trim()) {
          const localResult = parseDocumentTextLocally(parsed.textContent, parsed.fileName);
          return extensionJsonResponse(request, localResult);
        }

        return extensionJsonResponse(request, {
          ok: false,
          documentType: "other",
          fileName: parsed.fileName,
          confidence: "low",
          fields: {},
          ambiguousFields: [],
          message: "Could not extract readable fields from this document.",
        });
      },
    },
  },
});

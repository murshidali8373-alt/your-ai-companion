/**
 * Local Shipping Label Detection, Crop Geometry & Privacy Guards.
 *
 * Ensures oversized shipping labels (PDF or image) are detected cleanly,
 * cropped locally (PDF cropBox or image bounding box / thermal 4x6 / A6),
 * original files are preserved untouched, and personal customer data on labels
 * is NEVER sent to external sites or LLMs without explicit user approval.
 */

export type LabelCropPreset = "content_auto" | "4x6_thermal" | "a6" | "custom";

export interface LabelCropBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const LABEL_PII_WARNING =
  "Warning: Shipping label par customer ka naam, address aur phone number (personal data) hota hai. External upload ya AI ko bhejne se pehle explicit approval zaroori hai.";

const SHIPPING_LABEL_NAME_RE =
  /(?:shipping[\s_-]*label|airway[\s_-]*bill|waybill|awb|docket|courier[\s_-]*label|thermal[\s_-]*label|meesho[\s_-]*label|dispatch[\s_-]*label|label[\s_-]*\d*\.pdf)/i;

const SHIPPING_LABEL_TEXT_RE =
  /(?:awb\s*(?:no|number|#)|waybill|ship\s*to|deliver\s*to|customer\s*address|return\s*address|tracking\s*(?:id|no)|courier|cod\s*amount|prepaid)/i;

export function isShippingLabelCandidate(params: {
  fileName?: string | null;
  mimeType?: string | null;
  textContent?: string | null;
  elementName?: string | null;
  documentType?: string | null;
}): boolean {
  if (params.documentType === "shipping_label") return true;
  const combinedMeta = `${params.fileName ?? ""} ${params.elementName ?? ""}`;
  if (SHIPPING_LABEL_NAME_RE.test(combinedMeta)) return true;
  if (params.textContent && SHIPPING_LABEL_TEXT_RE.test(params.textContent)) return true;
  return false;
}

export function detectOversizedLabel(params: {
  pageWidthPt?: number;
  pageHeightPt?: number;
  contentWidthPt?: number;
  contentHeightPt?: number;
  elementWidth?: number;
  elementHeight?: number;
  naturalWidth?: number;
  naturalHeight?: number;
}): {
  isOversized: boolean;
  reason?: string;
  recommendedPreset: LabelCropPreset;
} {
  // PDF point check (standard 4x6 label is 288x432 pt; A4 is ~595x842 pt)
  if (
    typeof params.pageWidthPt === "number" &&
    typeof params.pageHeightPt === "number" &&
    params.pageWidthPt > 0 &&
    params.pageHeightPt > 0
  ) {
    if (
      typeof params.contentWidthPt === "number" &&
      typeof params.contentHeightPt === "number" &&
      params.contentWidthPt > 0 &&
      params.contentHeightPt > 0
    ) {
      const pageArea = params.pageWidthPt * params.pageHeightPt;
      const contentArea = params.contentWidthPt * params.contentHeightPt;
      if (contentArea / pageArea < 0.72) {
        return {
          isOversized: true,
          reason: `Label content page (${Math.round(params.pageWidthPt)}x${Math.round(params.pageHeightPt)}pt) ke मुकाबले chhota hai`,
          recommendedPreset: "content_auto",
        };
      }
    }
    // A4 or Letter size sheet used for a shipping label (usually twice as tall/wide as 4x6)
    if (params.pageWidthPt >= 500 || params.pageHeightPt >= 700) {
      return {
        isOversized: true,
        reason: `A4/Letter size page (${Math.round(params.pageWidthPt)}x${Math.round(params.pageHeightPt)}pt) shipping label ke liye oversized hai`,
        recommendedPreset: "4x6_thermal",
      };
    }
  }

  // Image dimensions check (extra whitespace / larger canvas than content)
  if (
    typeof params.elementWidth === "number" &&
    typeof params.elementHeight === "number" &&
    params.elementWidth > 0 &&
    params.elementHeight > 0
  ) {
    if (params.elementWidth >= 700 && params.elementHeight >= 900) {
      return {
        isOversized: true,
        reason: `Label image (${params.elementWidth}x${params.elementHeight}px) ka canvas bada hai`,
        recommendedPreset: "content_auto",
      };
    }
  }

  return {
    isOversized: false,
    recommendedPreset: "content_auto",
  };
}

/**
 * Compute target crop rectangle for PDF (origin bottom-left) or image (pass coordOrigin: "top-left").
 */
export function computeCropBox(
  origWidth: number,
  origHeight: number,
  preset: LabelCropPreset = "content_auto",
  options?: {
    coordOrigin?: "bottom-left" | "top-left";
    contentBounds?: LabelCropBox;
    customBox?: LabelCropBox;
  },
): LabelCropBox {
  const safeW = Math.max(10, origWidth);
  const safeH = Math.max(10, origHeight);
  const coordOrigin = options?.coordOrigin ?? "bottom-left";

  const clampBox = (box: LabelCropBox): LabelCropBox => {
    const x = Math.max(0, Math.min(safeW - 10, box.x));
    const y = Math.max(0, Math.min(safeH - 10, box.y));
    const width = Math.max(10, Math.min(safeW - x, box.width));
    const height = Math.max(10, Math.min(safeH - y, box.height));
    return {
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
      width: Math.round(width * 100) / 100,
      height: Math.round(height * 100) / 100,
    };
  };

  if (preset === "custom" && options?.customBox) {
    return clampBox(options.customBox);
  }

  if (options?.contentBounds) {
    const pad = 8;
    return clampBox({
      x: options.contentBounds.x - pad,
      y: options.contentBounds.y - pad,
      width: options.contentBounds.width + pad * 2,
      height: options.contentBounds.height + pad * 2,
    });
  }

  // Standard 4x6 inch thermal (288x432 pt) or A6 (297.6x419.5 pt) target aspect
  const targetRatioW = preset === "a6" ? 297.6 : 288;
  const targetRatioH = preset === "a6" ? 419.5 : 432;

  if (safeW >= targetRatioW && safeH >= targetRatioH) {
    const targetW =
      preset === "content_auto" ? Math.round(Math.min(safeW * 0.72, 420)) : targetRatioW;
    const targetH =
      preset === "content_auto" ? Math.round(Math.min(safeH * 0.56, 480)) : targetRatioH;
    const x = Math.round((safeW - targetW) / 2);
    // Labels sit in the upper half of A4/Letter pages
    const y = coordOrigin === "bottom-left" ? Math.round(safeH - targetH - 24) : 24;
    return clampBox({ x, y, width: targetW, height: targetH });
  }

  // Proportional inset trim for non-A4 images/pages (trims outer 10% margins)
  const insetX = Math.round(safeW * 0.08);
  const insetY = Math.round(safeH * 0.08);
  return clampBox({
    x: insetX,
    y: insetY,
    width: safeW - insetX * 2,
    height: safeH - insetY * 2,
  });
}

export function validateExternalLabelAction(params: {
  destination?: string | null;
  hasExplicitUserApproval: boolean;
}): {
  allowed: boolean;
  requiresApproval: boolean;
  warning: string;
  reason?: string;
} {
  if (params.hasExplicitUserApproval) {
    return {
      allowed: true,
      requiresApproval: false,
      warning: LABEL_PII_WARNING,
    };
  }
  return {
    allowed: false,
    requiresApproval: true,
    warning: LABEL_PII_WARNING,
    reason: `External upload${params.destination ? ` (${params.destination})` : ""} blocked: user explicit approval missing.`,
  };
}

export function validateLabelLlmSend(params: {
  isShippingLabel: boolean;
  hasExplicitUserApproval: boolean;
}): {
  allowed: boolean;
  requiresApproval: boolean;
  warning: string;
  reason?: string;
} {
  if (!params.isShippingLabel || params.hasExplicitUserApproval) {
    return {
      allowed: true,
      requiresApproval: false,
      warning: LABEL_PII_WARNING,
    };
  }
  return {
    allowed: false,
    requiresApproval: true,
    warning: LABEL_PII_WARNING,
    reason:
      "Shipping label contains personal customer data (name/address/phone); LLM transmission blocked without explicit user approval.",
  };
}

/**
 * Structured 3-Group Listing / Form Review Classifier & HSN/GST Uncertainty Guard (Launch Readiness 5 & 6).
 *
 * Groups:
 * 1. VERIFIED ERRORS — Strictly observed from live DOM signals (invalid attributes, errorMessage, required & empty, visible alerts).
 * 2. PROBABLE RISKS — Clearly labeled as inference ("Inference") from incomplete/ambiguous signals.
 * 3. OPTIONAL IMPROVEMENTS — Non-blocking quality enhancements.
 *
 * HSN/GST rule:
 * Never present an HSN/SAC code or GST rate as guaranteed/certain; always include:
 * "suggestion - verify on the official GST portal or with your CA"
 */

import type { PageSnapshot } from "./page-snapshot";

export const HSN_GST_DISCLAIMER = "suggestion - verify on the official GST portal or with your CA";

export interface ListingReviewItem {
  title: string;
  detail: string;
  ref?: string | null;
  selector?: string | null;
  source: "dom" | "inference";
}

export interface StructuredListingReview {
  verifiedErrors: ListingReviewItem[];
  probableRisks: ListingReviewItem[];
  optionalImprovements: ListingReviewItem[];
  mentionsHsnOrGst: boolean;
  disclaimer: string | null;
}

const HSN_GST_TOPIC_RE =
  /\b(?:hsn|sac|gst\s*(?:rate|slab|tax|code|category|%)|cgst|sgst|igst|gstin)\b|\b(?:0|5|12|18|28)\s*%\s*gst\b/i;

const CERTAINTY_OVERCLAIM_PATTERNS: Array<[RegExp, string]> = [
  [/\b(?:100%\s*certain|guaranteed|definitely|certainly|pakka|exact\s+mandatory)\b/gi, "likely"],
  [/\bconfirmed\s+(?:hsn|sac|gst)\b/gi, "suggested HSN/GST"],
  [/\bconfirm\s+(?:hsn|sac|gst)\b/gi, "suggested HSN/GST"],
  [/\bexact\s+(?:hsn|sac)\s+code\s+is\b/gi, "possible HSN/SAC code could be"],
  [/\b(?:official|exact|mandatory)\s+gst\s+rate\s+is\b/gi, "typical GST slab may be"],
  [/\bthe\s+(?:hsn|sac)\s+code\s+is\b/gi, "a commonly used HSN/SAC code may be"],
];

/**
 * Checks whether either the user's question or model output involves HSN/SAC codes or GST slabs.
 */
export function containsHsnOrGstReference(text: string, question?: string | null): boolean {
  return HSN_GST_TOPIC_RE.test(text || "") || HSN_GST_TOPIC_RE.test(question || "");
}

/**
 * Strips absolute certainty phrasing around HSN/SAC/GST outputs and ensures the exact
 * required disclaimer is appended once.
 */
export function enforceHsnGstUncertaintyAndDisclaimer(
  rawText: string,
  question?: string | null,
): string {
  const text = String(rawText || "").trim();
  if (!text) return text;
  if (!containsHsnOrGstReference(text, question)) {
    return text;
  }

  let normalized = text;
  for (const [pattern, replacement] of CERTAINTY_OVERCLAIM_PATTERNS) {
    normalized = normalized.replace(pattern, replacement);
  }

  if (!normalized.toLowerCase().includes(HSN_GST_DISCLAIMER.toLowerCase())) {
    const needsSep = !normalized.endsWith("\n");
    normalized = `${normalized}${needsSep ? "\n\n" : "\n"}Note: ${HSN_GST_DISCLAIMER}`;
  }

  return normalized;
}

/**
 * Detects whether a user command asks to review/audit a listing, product form, or webpage form.
 */
export function isListingOrFormReviewRequest(text: string): boolean {
  const q = String(text || "").trim();
  if (!q) return false;
  return (
    /(?:\b(?:review|audit|check|validate|inspect|analyze)\b.*?\b(?:listing|listings|product|catalog|form|fields?|page|entry|draft)\b)|(?:\b(?:listing|form|product|catalog)\b.*?\b(?:review|audit|errors?|issues?|mistakes?|problems?|kya\s+galat|sahi\s+hai|improvements?|kami)\b)/i.test(
      q,
    ) || /\b(?:kya\s+galat|listing\s+check|form\s+check)\b/i.test(q)
  );
}

/**
 * Pure classifier converting a live PageSnapshot into strictly grounded 3-group review findings.
 * Never fabricates DOM errors that were not observed in the snapshot.
 */
export function classifyListingOrFormReview(
  snapshot: PageSnapshot | null | undefined,
): StructuredListingReview {
  const verifiedErrors: ListingReviewItem[] = [];
  const probableRisks: ListingReviewItem[] = [];
  const optionalImprovements: ListingReviewItem[] = [];

  if (!snapshot) {
    return {
      verifiedErrors,
      probableRisks: [
        {
          title: "[Inference] Live page DOM snapshot unavailable",
          detail:
            "Inference: Page elements could not be read right now, so form validation or hidden field risks cannot be verified.",
          source: "inference",
        },
      ],
      optionalImprovements,
      mentionsHsnOrGst: false,
      disclaimer: null,
    };
  }

  const forms = Array.isArray(snapshot.forms) ? snapshot.forms : [];
  const alerts = Array.isArray(snapshot.alerts) ? snapshot.alerts : [];
  const seenVerified = new Set<string>();

  // 1. VERIFIED ERRORS — ONLY directly observed DOM validation errors, alerts, or empty required inputs
  for (const al of alerts) {
    const msg = String(al.name || al.errorMessage || al.title || "").trim();
    if (!msg) continue;
    const key = `alert:${msg.toLowerCase()}`;
    if (seenVerified.has(key)) continue;
    seenVerified.add(key);
    verifiedErrors.push({
      title: "Visible page alert / error",
      detail: msg.slice(0, 200),
      ref: al.ref ?? null,
      selector: al.selector ?? null,
      source: "dom",
    });
  }

  for (const field of forms) {
    const label =
      field.name ||
      field.ariaLabel ||
      field.placeholder ||
      field.title ||
      field.ref ||
      "Unnamed field";
    const errMsg = String(field.errorMessage || "").trim();
    const valStr = String(field.value ?? "").trim();
    const hasVal = valStr.length > 0;
    if (field.invalid || errMsg) {
      const detail = errMsg || "DOM marks this field as invalid (aria-invalid / validation state).";
      const key = `err:${label.toLowerCase()}:${detail.toLowerCase()}`;
      if (!seenVerified.has(key)) {
        seenVerified.add(key);
        verifiedErrors.push({
          title: `Invalid field: ${label}`,
          detail,
          ref: field.ref ?? null,
          selector: field.selector ?? null,
          source: "dom",
        });
      }
      continue;
    }
    if (field.required && !hasVal) {
      const key = `req:${label.toLowerCase()}`;
      if (!seenVerified.has(key)) {
        seenVerified.add(key);
        verifiedErrors.push({
          title: `Required field empty: ${label}`,
          detail: "Marked required in the DOM and currently has no value.",
          ref: field.ref ?? null,
          selector: field.selector ?? null,
          source: "dom",
        });
      }
    }
  }

  // 2. PROBABLE RISKS (explicitly labeled as inference)
  let mentionsHsnOrGst = false;
  const combinedSignalsText = `${snapshot.title || ""} ${snapshot.text || ""} ${forms
    .map((f) => `${f.name || ""} ${f.ariaLabel || ""} ${f.placeholder || ""}`)
    .join(" ")}`;
  if (HSN_GST_TOPIC_RE.test(combinedSignalsText)) {
    mentionsHsnOrGst = true;
  }

  for (const field of forms) {
    const label = field.name || field.ariaLabel || field.placeholder || field.title || "";
    const lowerLabel = label.toLowerCase();
    const valStr = String(field.value ?? "").trim();
    const hasVal = valStr.length > 0;
    const valLen = valStr.length;

    if (
      !hasVal &&
      !field.required &&
      /\b(?:hsn|sac|gst|tax|price|mrp|sku|title)\b/i.test(lowerLabel)
    ) {
      if (/\b(?:hsn|sac|gst)\b/i.test(lowerLabel)) {
        mentionsHsnOrGst = true;
      }
      probableRisks.push({
        title: `[Inference] Possible missing key field: ${label}`,
        detail:
          "Inference: Field is not marked required in HTML attributes, but leaving it blank often triggers rejection or tax mismatch on submit.",
        ref: field.ref ?? null,
        selector: field.selector ?? null,
        source: "inference",
      });
    } else if (
      hasVal &&
      valLen > 0 &&
      valLen < 10 &&
      /\b(?:title|product\s*name|heading)\b/i.test(lowerLabel)
    ) {
      probableRisks.push({
        title: `[Inference] Short listing title (${valLen} chars)`,
        detail:
          "Inference: Short product titles may reduce search visibility or fail minimum marketplace length checks.",
        ref: field.ref ?? null,
        selector: field.selector ?? null,
        source: "inference",
      });
    } else if (hasVal && /\b(?:hsn|sac|gst)\b/i.test(lowerLabel)) {
      mentionsHsnOrGst = true;
      probableRisks.push({
        title: `[Inference] Verify ${label || "HSN/GST"} value`,
        detail: `Inference: Tax/HSN values cannot be auto-certified from the page alone (${HSN_GST_DISCLAIMER}).`,
        ref: field.ref ?? null,
        selector: field.selector ?? null,
        source: "inference",
      });
    }
  }

  // 3. OPTIONAL IMPROVEMENTS
  for (const field of forms) {
    const label = field.name || field.ariaLabel || field.placeholder || field.title || "";
    const lowerLabel = label.toLowerCase();
    const valStr = String(field.value ?? "").trim();
    const hasVal = valStr.length > 0;
    const valLen = valStr.length;
    if (/\b(?:description|summary|highlights?|tags?|keywords?|bullet|notes?)\b/i.test(lowerLabel)) {
      if (!hasVal || valLen < 40) {
        optionalImprovements.push({
          title: `Expand ${label || "description"}`,
          detail:
            "Adding clear key specifications or structured bullet points can improve clarity and discoverability.",
          ref: field.ref ?? null,
          selector: field.selector ?? null,
          source: "inference",
        });
      }
    }
  }

  if (
    forms.length > 0 &&
    optionalImprovements.length === 0 &&
    verifiedErrors.length === 0 &&
    probableRisks.length === 0
  ) {
    optionalImprovements.push({
      title: "Final manual double-check before submit",
      detail:
        "No DOM validation errors were observed; review pricing, category, and optional attributes once before saving.",
      source: "inference",
    });
  }

  return {
    verifiedErrors,
    probableRisks,
    optionalImprovements,
    mentionsHsnOrGst,
    disclaimer: mentionsHsnOrGst ? HSN_GST_DISCLAIMER : null,
  };
}

/**
 * Formats a StructuredListingReview into a clear 3-group response.
 */
export function formatStructuredListingReview(review: StructuredListingReview): string {
  const lines: string[] = [];

  lines.push("VERIFIED ERRORS");
  if (review.verifiedErrors.length === 0) {
    lines.push("- None observed in the current DOM.");
  } else {
    for (const item of review.verifiedErrors) {
      const refTag = item.ref ? ` [${item.ref}]` : "";
      lines.push(`- ${item.title}${refTag}: ${item.detail}`);
    }
  }

  lines.push("");
  lines.push("PROBABLE RISKS (Inference)");
  if (review.probableRisks.length === 0) {
    lines.push(
      "- Inference: No additional high-probability field risks inferred from current inputs.",
    );
  } else {
    for (const item of review.probableRisks) {
      const title = /inference/i.test(item.title) ? item.title : `[Inference] ${item.title}`;
      const detail = /inference/i.test(item.detail) ? item.detail : `Inference: ${item.detail}`;
      lines.push(`- ${title}: ${detail}`);
    }
  }

  lines.push("");
  lines.push("OPTIONAL IMPROVEMENTS");
  if (review.optionalImprovements.length === 0) {
    lines.push("- No extra optional improvements flagged right now.");
  } else {
    for (const item of review.optionalImprovements) {
      lines.push(`- ${item.title}: ${item.detail}`);
    }
  }

  let output = lines.join("\n");
  if (review.mentionsHsnOrGst) {
    output = enforceHsnGstUncertaintyAndDisclaimer(output);
  }
  return output;
}

export interface ParsedReviewGroups {
  verifiedErrors: string[];
  probableRisks: string[];
  optionalImprovements: string[];
  preambleLines: string[];
  hasStructuredGroups: boolean;
}

/**
 * Parses a markdown/plain-text response into the 3 standard review groups if present.
 */
export function parseReviewGroupsFromMarkdown(text: string): ParsedReviewGroups {
  const rawLines = String(text || "").split(/\r?\n/);
  const verifiedErrors: string[] = [];
  const probableRisks: string[] = [];
  const optionalImprovements: string[] = [];
  const preambleLines: string[] = [];

  let activeSection: "verified" | "risks" | "improvements" | null = null;
  let sawVerified = false;
  let sawRisks = false;
  let sawImprovements = false;

  for (const rawLine of rawLines) {
    const trimmed = rawLine
      .replace(/^#+\s*/, "")
      .replace(/\*\*/g, "")
      .trim();
    if (/^verified\s+errors?\b/i.test(trimmed)) {
      activeSection = "verified";
      sawVerified = true;
      continue;
    }
    if (/^probable\s+risks?\b/i.test(trimmed)) {
      activeSection = "risks";
      sawRisks = true;
      continue;
    }
    if (/^optional\s+improvements?\b/i.test(trimmed)) {
      activeSection = "improvements";
      sawImprovements = true;
      continue;
    }
    if (!trimmed) continue;
    const itemText = trimmed.replace(/^[-*•]\s+/, "").trim();
    if (!itemText) continue;

    if (activeSection === "verified") verifiedErrors.push(itemText);
    else if (activeSection === "risks") probableRisks.push(itemText);
    else if (activeSection === "improvements") optionalImprovements.push(itemText);
    else preambleLines.push(rawLine.trim());
  }

  return {
    verifiedErrors,
    probableRisks,
    optionalImprovements,
    preambleLines,
    hasStructuredGroups: sawVerified && (sawRisks || sawImprovements),
  };
}

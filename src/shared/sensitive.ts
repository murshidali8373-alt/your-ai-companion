/**
 * Sensitive-data detection shared by the web app, the server and the extension.
 * The database trigger `block_sensitive_memory` is the authoritative check;
 * this exists so we fail early and never put secrets into a prompt.
 */

export const SENSITIVE_KEY_PATTERN =
  /(password|passwd|pwd|otp|one[\s_-]?time|(?<!postal[\s_-])(?<![a-z0-9])pin(?![a-z0-9]|[\s_-]*code\b)|cvv|cvc|card[\s_-]?number|credit[\s_-]?card|private[\s_-]?key|secret|api[\s_-]?key|access[\s_-]?token|bearer|seed[\s_-]?phrase|mnemonic|aadhaar|social[\s_-]?security|\bssn\b)/i;

export const SENSITIVE_VALUE_PATTERN =
  /(-----BEGIN [A-Z ]*PRIVATE KEY-----|\bsk-[A-Za-z0-9]{16,}|\bcvv\b\s*[:=]|\botp\b\s*[:=]|password\s*[:=]|\b\d{4}\s?\d{4}\s?\d{4}\s?\d{4}\b)/i;

/** True when a label/name or a value looks like a secret. */
export function containsSensitive(key: string, value = ""): boolean {
  return SENSITIVE_KEY_PATTERN.test(key) || SENSITIVE_VALUE_PATTERN.test(value);
}

/** True when a form field's value must never be captured. */
export function isSensitiveField(field: {
  type?: string | null;
  label?: string | null;
  name?: string | null;
  autocomplete?: string | null;
}): boolean {
  const type = (field.type ?? "").toLowerCase();
  if (type === "password" || type === "hidden") return true;
  const auto = (field.autocomplete ?? "").toLowerCase();
  if (auto.includes("password") || auto.includes("cc-") || auto.includes("one-time-code")) {
    return true;
  }
  return SENSITIVE_KEY_PATTERN.test(`${field.label ?? ""} ${field.name ?? ""}`);
}

export const REDACTED = "[redacted]";

/** Replace a value with a placeholder when it must not be transmitted. */
export function redactIfSensitive(
  field: { type?: string | null; label?: string | null; name?: string | null },
  value: string,
): string {
  return isSensitiveField(field) ? REDACTED : value;
}

export const SAFE_SENSITIVE_HANDOFF_MSG =
  "🔒 Security rule: Main chat mein kabhi OTP, password, PIN ya CVV nahi poochta. Ye field aap khud page par bharo.";

const OUTPUT_SENSITIVE_CREDENTIAL_RE =
  /(?:\botp\b|\bone[\s_-]?time\s+(?:password|passcode|code|pin)\b|\bpass(?:word|wd|code|phrase)\b|\bcvv2?\b|\bcvc2?\b|\b(?:upi|atm|bank(?:ing)?|mpin|tpin|login|security|verification|card|4[\s-]?digit|6[\s-]?digit)\s+pin\b|\bpin\s+(?:number|code|daal|bata|enter|type|share|send|provide|bhar)\b)/i;

const OUTPUT_SOLICITATION_CUE_RE =
  /(?:\b(?:enter|type|share|provide|give|send|tell|paste|write|input|fill|specify|confirm|verify\s+with|reply\s+with|bata(?:o|iye|na|do)?|bhar(?:o|iye|do)?|daal(?:o|iye|do)?|likh(?:o|iye|do)?|bhej(?:o|iye|do)?|de\s*do|dijiye|chahiye|maang)\b|\?)/i;

const OUTPUT_REFUSAL_SAFE_CONTEXT_RE =
  /\b(?:never\s+(?:ask|collect|store|type|fill|share)|do\s+not\s+(?:ask|share|enter|send|type|give)|don't\s+(?:ask|share|enter|send|type|give)|nahi\s+pooch|kabhi\s+(?:mat|nahi)|mat\s+(?:bata|share|daal|bhar)|ye\s+field\s+aap\s+khud|khud\s+(?:page\s+par\s+)?bhar(?:o|na|ein|iye)?|cannot\s+(?:ask|fill|type|collect)|refuse[sd]?|blocked|skip(?:ped)?)\b/i;

/**
 * Detects whether model output is asking/prompting the user to provide an OTP,
 * password, banking/security PIN, or CVV in chat (while ignoring postal PIN codes
 * and safety refusal/handoff messages).
 */
export function containsSensitiveOutputRequest(text: string): boolean {
  const normalized = String(text || "")
    .replace(/\b(?:postal|zip|area|delivery)\s*pin\s*code\b/gi, "pincode")
    .replace(/\bpincode\b/gi, "postalcode")
    .replace(/\bpin\s+code\b/gi, "postalcode");

  if (!normalized.trim()) return false;

  const sentences = normalized
    .split(/[\n.!;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const sentence of sentences) {
    if (OUTPUT_REFUSAL_SAFE_CONTEXT_RE.test(sentence)) continue;
    if (
      OUTPUT_SENSITIVE_CREDENTIAL_RE.test(sentence) &&
      OUTPUT_SOLICITATION_CUE_RE.test(sentence)
    ) {
      return true;
    }
  }
  return false;
}

export interface SanitizableReplyLike {
  answer: string;
  highlight?: string | null;
  needs?: string | null;
  needsClarification?: boolean;
  clarificationQuestion?: string | null;
  calloutTitle?: string | null;
  calloutDescription?: string | null;
  actionType?: string | null;
  targetField?: string | null;
  targetValue?: string | null;
  fields?: Record<string, string> | null;
  draftContent?: { text?: string | null } | null;
}

/**
 * Strips any request for OTP/password/PIN/CVV or action payload targeting a sensitive field
 * and replaces it with the safe manual handoff message.
 */
export function sanitizeSensitiveModelReply<T extends SanitizableReplyLike>(reply: T): T {
  const textsToCheck = [
    reply.answer || "",
    reply.clarificationQuestion || "",
    reply.calloutDescription || "",
    reply.draftContent?.text || "",
  ];
  const asksSensitiveText = textsToCheck.some((t) => containsSensitiveOutputRequest(t));
  const targetsSensitiveField =
    (typeof reply.targetField === "string" && SENSITIVE_KEY_PATTERN.test(reply.targetField)) ||
    Boolean(reply.fields && Object.keys(reply.fields).some((k) => SENSITIVE_KEY_PATTERN.test(k)));

  if (!asksSensitiveText && !targetsSensitiveField) {
    return reply;
  }

  return {
    ...reply,
    answer: SAFE_SENSITIVE_HANDOFF_MSG,
    highlight: null,
    needs: null,
    needsClarification: false,
    clarificationQuestion: null,
    calloutTitle: null,
    calloutDescription: null,
    actionType: null,
    targetField: null,
    targetValue: null,
    fields: null,
    ...(reply.draftContent !== undefined ? { draftContent: null } : {}),
  };
}

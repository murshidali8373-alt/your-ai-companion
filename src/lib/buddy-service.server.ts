/**
 * The one place a Buddy request is executed. Shared by the web app (server function)
 * and the extension endpoint, so both behave identically.
 *
 * Flow: OBSERVE (snapshot arrives) → gate (URL + permission + usage) → UNDERSTAND
 * (persona + memory + budgeted context) → ASK the model with fallback → EXPLAIN.
 * Every phase is written to task_events so a failure is always attributable.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import { AiError } from "./ai/errors";
import { generate } from "./ai/orchestrator.server";
import {
  buildSystemPrompt,
  parseBuddyReply,
  type BuddyActionType,
  type BuddyDraftContent,
  type BuddyReply,
  type PlannedActionStep,
} from "./ai/prompt";
import {
  classifyPageContext,
  type DetectedPageContext,
  type PageContextType,
} from "@/shared/page-context-classifier";
import { getBuddyPreset } from "./ai/buddy-personas";
import { recommendSpecialistBuddy, type BuddyModeRecommendation } from "./ai/mode-recommendations";
import {
  checkProviderModalitySupport,
  MODEL_CATALOG,
  PROVIDERS,
  type ProviderId,
} from "./ai/model-hub";
import { inferProviderFromApiKey, isProviderConfigured } from "./ai/provider-keys.server";
import {
  MODELS,
  catalogToModelEntry,
  findModel,
  route,
  type ModelEntry,
  type TaskIntent,
} from "./ai/registry";
import { classifyUserRequest, type IntentCategory } from "./ai/request-classifier";
import {
  buildPageContext,
  estimateTokens,
  resolveRef,
  type PageSnapshot,
  type SnapshotElement,
} from "@/shared/page-snapshot";
import { matchSnapshotTargets } from "@/shared/target-matching";
import { mapFriendlyError, type FriendlyErrorResult } from "@/shared/friendly-errors";
import { can, type PermissionLevel } from "@/shared/permissions";
import { permissionDeniedMessage } from "@/shared/permissions";
import { checkUrl } from "@/shared/restricted-url";
import {
  evaluateTargetSafetyGate,
  isConsequentialActionOrTarget,
} from "@/shared/universal-approval";
import {
  classifyListingOrFormReview,
  enforceHsnGstUncertaintyAndDisclaimer,
  formatStructuredListingReview,
  isListingOrFormReviewRequest,
} from "@/shared/listing-review";
import { answerDeterministicCountQuery, buildGroundedHowTo } from "@/shared/silent-page-model";
import { isShippingLabelCandidate } from "@/shared/label-crop";
import { sanitizeSensitiveModelReply } from "@/shared/sensitive";

import {
  runUnifiedOrchestrator,
  reportExecutionError,
  type OrchestrationMetadata,
} from "./engines/unified-orchestrator";
import type { ProactiveSuggestion } from "./engines/proactive-engine";
import type { ParsedNaturalWorkflow } from "./engines/workflow-recipe-engine";
import type { TaskSessionContext } from "@/shared/task-context";
import { wrapUntrustedContent } from "./security/guardrails.server";
import { createCorrelationId, recordTelemetry } from "./telemetry/observability.server";

export const DAILY_REQUEST_LIMIT = 300;

type Db = SupabaseClient<Database>;

export interface AskInput {
  question: string;
  intent: TaskIntent;
  snapshot: PageSnapshot | null;
  source: "extension" | "web";
  history?: Array<{ role: "user" | "assistant"; content: string }> | null;
  preferredProvider?: string | null;
  preferredModel?: string | null;
  autoRouting?: boolean | null;
  userApiKey?: string | null;
  customBaseUrl?: string | null;
  buddySlug?: string | null;
  customBuddyId?: string | null;
  screenshotBase64?: string | null;
  uploadedDocumentSummary?: {
    fileName: string;
    documentType: string;
    availableFields: string[];
  } | null;
  actionContext?: {
    lastTargetField?: string | null;
    lastActionType?: string | null;
    pendingSlotType?: string | null;
    activeElementLabel?: string | null;
    recentFields?: string[];
  } | null;
  sessionContext?: TaskSessionContext | null;
  activeTabId?: number | null;
  pageContextOverride?: PageContextType | null;
  hasPendingApproval?: boolean;
  signal?: AbortSignal | null;
}

function sanitizeTextForPrompt(raw: string): string {
  return String(raw || "")
    .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [redacted]")
    .replace(/\b(?:sk|AIza)[A-Za-z0-9_-]{12,}/g, "[redacted_key]")
    .replace(
      /\b(password|passwd|pwd|otp|cvv|secret|token)\s*[:=]\s*[^\s,;]+/gi,
      (_match, key) => `${key}=[redacted]`,
    );
}

const VISION_FAILOVER_PROVIDERS: ProviderId[] = [
  "gemini",
  "openai",
  "openrouter",
  "anthropic",
  "github",
];

async function callVisionWithScreenshot(params: {
  provider: ProviderId;
  system: string;
  userText: string;
  screenshotBase64: string;
  userApiKey?: string | null;
  customBaseUrl?: string | null;
  preferredModel?: string | null;
  strictModel?: boolean;
  allowProviderFallback?: boolean;
  signal?: AbortSignal | null;
}): Promise<{
  text: string;
  model: string;
  provider: ProviderId;
  latencyMs: number;
  fellBack: boolean;
}> {
  const { callProviderWithMedia } = await import("./ai/provider-adapters.server");
  const { isFallbackWorthy } = await import("./ai/errors");
  const visualPrompt = `${params.userText}\n\n[VISUAL INTELLIGENCE INSPECTION]\nInspect the visible screenshot carefully for:\n1) Primary visible buttons/controls and labels.\n2) Any blocking modals, cookie/promo overlays, or confirmation dialogs.\n3) Loading spinners, skeleton placeholders, or disabled submit controls.\n4) Inline validation warnings or unexpected visual UI changes.\nGround your reply strictly in what is visibly shown; never invent elements not seen.`;
  const started = Date.now();

  const trimmedKey = params.userApiKey?.trim() || undefined;
  const inferredKeyProv = trimmedKey ? inferProviderFromApiKey(trimmedKey) : undefined;
  const attemptProviders: ProviderId[] = [params.provider];
  if (params.allowProviderFallback) {
    for (const candidateProv of VISION_FAILOVER_PROVIDERS) {
      if (candidateProv === params.provider) continue;
      if (
        isProviderConfigured(
          candidateProv,
          trimmedKey ? (inferredKeyProv ?? candidateProv) : undefined,
          params.customBaseUrl ?? undefined,
        )
      ) {
        attemptProviders.push(candidateProv);
      }
    }
  }

  let lastErr: unknown;
  for (let idx = 0; idx < attemptProviders.length; idx++) {
    const prov = attemptProviders[idx]!;
    if (params.signal?.aborted) {
      throw new AiError("timeout", "Request was canceled by user.", { provider: prov });
    }
    const isPrimary = idx === 0;
    const keyForProv =
      trimmedKey && (!inferredKeyProv || inferredKeyProv === prov) ? trimmedKey : undefined;
    try {
      const res = await callProviderWithMedia({
        provider: prov,
        modelId: isPrimary ? (params.preferredModel ?? undefined) : undefined,
        systemPrompt: params.system,
        userPrompt: visualPrompt,
        mediaBase64: params.screenshotBase64,
        mimeType: "image/jpeg",
        userApiKey: keyForProv,
        customBaseUrl: isPrimary ? (params.customBaseUrl ?? undefined) : undefined,
        allowModelFailover: !params.strictModel || !isPrimary,
        signal: params.signal ?? undefined,
      });
      return {
        ...res,
        latencyMs: Date.now() - started,
        fellBack: !isPrimary,
      };
    } catch (err) {
      lastErr = err;
      const aiErr = err instanceof AiError ? err : undefined;
      if (
        !params.allowProviderFallback ||
        params.signal?.aborted ||
        (aiErr && !isFallbackWorthy(aiErr)) ||
        idx === attemptProviders.length - 1
      ) {
        throw err;
      }
    }
  }
  throw lastErr;
}

export interface ProviderWarningInfo {
  requestedProvider: string;
  requestedProviderName: string;
  status:
    | "missing_api"
    | "not_connected"
    | "auth_error"
    | "rate_limit"
    | "timeout"
    | "outage"
    | "credits";
  missingKey?: string;
  fallbackUsed: string;
  message: string;
}

export interface ProviderFailureInfo {
  kind: string;
  provider: string;
  message: string;
  resolution?: string | undefined;
  executionTrace?:
    Array<{ model: string; provider: string; error: string; kind: string }> | undefined;
}

export interface AskOutput {
  taskId: string | null;
  reply: BuddyReply;
  /** The element to highlight, re-resolved against the snapshot we were given. */
  highlightSelector: string | null;
  targetSelector?: string | null;
  calloutTitle?: string | null;
  calloutDescription?: string | null;
  actionType?: BuddyActionType | null;
  targetText?: string | null;
  targetField?: string | null;
  targetValue?: string | null;
  fields?: Record<string, string> | null;
  scrollDirection?: "up" | "down" | "left" | "right" | "top" | "bottom" | null;
  scrollTarget?: string | null;
  steps?: PlannedActionStep[] | null;
  needsClarification?: boolean;
  clarificationQuestion?: string | null;
  targetRect?: SnapshotElement["rect"] | null;
  buddyName: string;
  permission: PermissionLevel;
  model?: string;
  activeProvider?: string;
  latencyMs?: number;
  blocked?: boolean;
  fellBack?: boolean;
  aiFallbackUsed?: boolean;
  autoRoutingUsed?: boolean;
  routingReason?: string | null;
  providerWarning?: ProviderWarningInfo | null;
  providerFailure?: ProviderFailureInfo | null;
  recommendedMode?: BuddyModeRecommendation | null;
  orchestration?: OrchestrationMetadata | null;
  sessionContext?: TaskSessionContext | null;
  proactiveSuggestions?: ProactiveSuggestion[] | null;
  workflowDraft?: ParsedNaturalWorkflow | null;
  costTelemetry?: TaskSessionContext["costTelemetry"] | null;
  detectedPageContext?: DetectedPageContext | null;
  draftContent?: BuddyDraftContent | null;
  untrustedContentWarning?: string | null;
  intentCategory?: IntentCategory;
  disambiguationCandidates?: Array<{
    index: number;
    ref: string;
    role: string;
    name: string;
    selector: string;
  }> | null;
  lowConfidenceTarget?: boolean;
  friendlyError?: FriendlyErrorResult | null;
  selfHealing?: {
    reportId: string;
    fingerprint: string;
    attribution: string;
    recoveryStrategy: string;
  } | null;
}

function buildProviderFailureDetails(params: {
  aiError: AiError;
  effectiveProvider: string;
  preferredProvider?: string | null;
  language: string;
  existingWarning: ProviderWarningInfo | null | undefined;
}): { providerWarning: ProviderWarningInfo; providerFailure: ProviderFailureInfo } {
  const failedProviderId = params.aiError.provider || params.effectiveProvider || "gemini";
  const isAutoNoProvider = failedProviderId === "auto";
  const provMeta = PROVIDERS[failedProviderId as ProviderId];
  const provName = isAutoNoProvider ? "Auto (AI Model Hub)" : provMeta?.name || failedProviderId;
  const isEnglish = params.language === "english";
  const executionTrace = (
    params.aiError as Error & {
      executionTrace?: Array<{ model: string; provider: string; error: string; kind: string }>;
    }
  ).executionTrace;

  const isMissingOnServer =
    params.aiError.kind === "auth" &&
    /no ai provider is configured|not configured on the server|is not configured/i.test(
      params.aiError.userMessage,
    );

  const warningStatus: ProviderWarningInfo["status"] = isMissingOnServer
    ? "missing_api"
    : params.aiError.kind === "auth"
      ? "auth_error"
      : params.aiError.kind === "rate_limit"
        ? "rate_limit"
        : params.aiError.kind === "timeout"
          ? "timeout"
          : params.aiError.kind === "credits"
            ? "credits"
            : params.aiError.kind === "outage"
              ? "outage"
              : "not_connected";

  const missingKey = isAutoNoProvider
    ? "API key (any provider)"
    : provMeta?.envKeyName ||
      (failedProviderId === "gemini"
        ? "GEMINI_API_KEY"
        : `${failedProviderId.toUpperCase()}_API_KEY`);

  const detailReason = isMissingOnServer
    ? isAutoNoProvider
      ? isEnglish
        ? "No provider API key is configured on the server or in AI Models"
        : "Server ya AI Models mein abhi koi API key configured nahi hai"
      : isEnglish
        ? `${missingKey} is not configured on the server or in Settings`
        : `${missingKey} server ya Settings mein configured nahi hai`
    : params.aiError.userMessage;

  const message =
    params.existingWarning?.message && !isMissingOnServer
      ? `${params.existingWarning.message} (${detailReason})`
      : isEnglish
        ? `${provName} unavailable (${detailReason}). Using limited local page helper.`
        : `${provName} available nahi hai (${detailReason}). Abhi limited local page helper chal raha hai.`;

  return {
    providerWarning: {
      requestedProvider:
        params.preferredProvider && params.preferredProvider !== "auto"
          ? params.preferredProvider
          : failedProviderId,
      requestedProviderName: params.existingWarning?.requestedProviderName || provName,
      status: warningStatus,
      missingKey: isMissingOnServer ? missingKey : undefined,
      fallbackUsed: "Local Grounded Companion",
      message,
    },
    providerFailure: {
      kind: params.aiError.kind,
      provider: failedProviderId,
      message: params.aiError.userMessage,
      resolution: params.aiError.resolution,
      executionTrace,
    },
  };
}

const TARGETED_ACTION_TYPES = new Set<BuddyActionType>([
  "point",
  "click",
  "open_link",
  "type",
  "fill",
  "select",
  "check",
  "uncheck",
]);

export function resolveReplyTargetAndDisambiguation(params: {
  reply: BuddyReply;
  snapshot: PageSnapshot | null;
  question: string;
  intent: string;
  isGeneralChat: boolean;
  language: string;
}): {
  element: SnapshotElement | null;
  highlightSelector: string | null;
  targetRect: SnapshotElement["rect"] | null;
  actionType: BuddyActionType | null;
  disambiguationCandidates: AskOutput["disambiguationCandidates"];
  lowConfidenceTarget: boolean;
} {
  const { reply, snapshot, question, intent, isGeneralChat, language } = params;
  if (isGeneralChat) {
    reply.actionType = null;
    reply.highlight = null;
    reply.steps = null;
    reply.draftContent = null;
    return {
      element: null,
      highlightSelector: null,
      targetRect: null,
      actionType: null,
      disambiguationCandidates: null,
      lowConfidenceTarget: false,
    };
  }

  let element: SnapshotElement | null = null;
  let highlightSelector: string | null = null;
  let targetRect: SnapshotElement["rect"] | null = null;
  if (reply.highlight && snapshot) {
    element = resolveRef(snapshot, reply.highlight) as SnapshotElement | null;
    highlightSelector = element?.selector ?? null;
    targetRect = element?.rect ?? null;
    if (!element) reply.highlight = null;
  }

  let actionType: BuddyActionType | null =
    reply.actionType ??
    (reply.highlight &&
    /^(?:locate|find|point|where|kahan|kidhar|show|dikhao)/i.test(`${intent} ${question}`)
      ? "point"
      : null);

  let disambiguationCandidates: AskOutput["disambiguationCandidates"] = null;
  let lowConfidenceTarget = false;

  const isConsequentialTarget = isConsequentialActionOrTarget({
    actionType,
    targetText: reply.targetText || reply.targetField || element?.name || question,
    selector: highlightSelector,
  });

  if (
    snapshot &&
    actionType &&
    TARGETED_ACTION_TYPES.has(actionType) &&
    (!element ||
      reply.confidence === "low" ||
      (isConsequentialTarget && reply.confidence !== "high"))
  ) {
    const matchQuery = reply.targetText || reply.targetField || element?.name || question;
    const preferEditable =
      actionType === "type" ||
      actionType === "fill" ||
      actionType === "select" ||
      actionType === "check" ||
      actionType === "uncheck";
    const matchRes = matchSnapshotTargets(matchQuery, snapshot, { preferEditable });
    const safetyGate = evaluateTargetSafetyGate({
      actionType,
      targetText: matchQuery,
      selector: highlightSelector,
      confidence: reply.confidence,
      lowConfidenceTarget: matchRes.confidence === "low" || !matchRes.best,
      ambiguous: matchRes.ambiguous,
      candidateCount: matchRes.candidates.length,
    });

    if (
      matchRes.best &&
      !matchRes.ambiguous &&
      safetyGate.allowed &&
      (matchRes.confidence === "high" ||
        (!isConsequentialTarget && matchRes.confidence === "medium" && actionType === "point"))
    ) {
      element = matchRes.best.element;
      highlightSelector = matchRes.best.selector;
      targetRect = matchRes.best.element.rect ?? null;
      reply.highlight = matchRes.best.ref;
    } else if (
      actionType !== "point" &&
      (matchRes.ambiguous ||
        matchRes.confidence === "low" ||
        !safetyGate.allowed ||
        (isConsequentialTarget && (reply.confidence === "low" || matchRes.candidates.length !== 1)))
    ) {
      if (matchRes.candidates.length > 0) {
        disambiguationCandidates = matchRes.candidates.slice(0, 3).map((c, idx) => ({
          index: idx + 1,
          ref: c.ref,
          role: c.role,
          name: c.name,
          selector: c.selector,
        }));
      }
      lowConfidenceTarget = true;
      actionType = "ask_clarification";
      reply.actionType = "ask_clarification";
      reply.needsClarification = true;
      highlightSelector = null;
      targetRect = null;
      if (disambiguationCandidates && disambiguationCandidates.length > 0) {
        const optionList = disambiguationCandidates
          .map((c) => `${c.index}) ${c.name} (${c.role})`)
          .join("  ");
        reply.clarificationQuestion =
          language === "english"
            ? `Multiple or uncertain controls match (${optionList}). Which one should I use?`
            : `Ye options mile: ${optionList}. Inmein se kaunsa choose karun?`;
        if (!reply.answer.includes(optionList)) {
          reply.answer = reply.clarificationQuestion;
        }
      } else {
        reply.clarificationQuestion =
          language === "english"
            ? `I am not confident which exact control matches "${matchQuery}". Please point or specify the exact button/field before I act.`
            : `"${matchQuery}" ka exact control clear nahi hai (low confidence). Kripya exact button/field confirm karein before proceeding.`;
        reply.answer = reply.clarificationQuestion;
      }
    }
  } else if (
    actionType &&
    TARGETED_ACTION_TYPES.has(actionType) &&
    actionType !== "point" &&
    isConsequentialTarget &&
    (reply.confidence === "low" || !element)
  ) {
    lowConfidenceTarget = true;
    actionType = "ask_clarification";
    reply.actionType = "ask_clarification";
    reply.needsClarification = true;
    highlightSelector = null;
    targetRect = null;
    reply.clarificationQuestion =
      language === "english"
        ? "This action looks consequential (send/submit/publish/pay/delete) and target confidence is low. Please confirm the exact target before proceeding."
        : "Yeh action important hai (send/submit/publish/pay/delete) aur target clear nahi hai. Kripya exact target confirm karein.";
    reply.answer = reply.clarificationQuestion;
  }

  return {
    element,
    highlightSelector,
    targetRect,
    actionType,
    disambiguationCandidates,
    lowConfidenceTarget,
  };
}

function buildAskFriendlyError(params: {
  aiError: AiError;
  failureDetails: ReturnType<typeof buildProviderFailureDetails>;
  effectiveProvider: string;
  preferredModel?: string | null;
  autoRouting?: boolean;
}): FriendlyErrorResult {
  const { aiError, failureDetails, effectiveProvider, preferredModel, autoRouting } = params;
  const warningStatus = failureDetails.providerWarning.status;
  const isNotConfigured = warningStatus === "missing_api" || warningStatus === "not_connected";
  const mappedStatus =
    aiError.kind === "rate_limit"
      ? 429
      : aiError.kind === "timeout"
        ? 504
        : aiError.kind === "outage"
          ? 503
          : aiError.kind === "auth" && !isNotConfigured
            ? /403|forbidden|permission_denied|referer|referrer|service_disabled/i.test(
                `${aiError.userMessage} ${failureDetails.providerFailure.resolution || ""}`,
              )
              ? 403
              : 401
            : null;
  const mappedCode = isNotConfigured
    ? "provider_not_configured"
    : /unknown.*model|not in list|mismatch/i.test(aiError.userMessage)
      ? "model_not_in_list"
      : aiError.kind;

  return mapFriendlyError({
    status: mappedStatus,
    code: mappedCode,
    kind: aiError.kind,
    provider: aiError.provider ?? effectiveProvider,
    model: preferredModel ?? null,
    autoRouting: Boolean(autoRouting),
    message: aiError.userMessage,
    details: failureDetails.providerFailure.resolution
      ? `${failureDetails.providerFailure.message} ${failureDetails.providerFailure.resolution}`
      : failureDetails.providerFailure.message,
  });
}

function matchSnapshotElementForFallback(
  snapshot: PageSnapshot | null,
  question: string,
): SnapshotElement | null {
  if (!snapshot || !question) return null;
  const STOPWORDS = new Set([
    "khaa",
    "kha",
    "kahan",
    "kaha",
    "kidhar",
    "kdr",
    "hai",
    "hain",
    "tha",
    "the",
    "tab",
    "button",
    "link",
    "section",
    "menu",
    "dikhao",
    "batao",
    "page",
    "par",
    "mein",
    "me",
    "ko",
    "ka",
    "ki",
    "ke",
    "where",
    "what",
    "which",
    "show",
    "tell",
    "find",
    "locate",
    "search",
    "this",
    "that",
    "click",
    "press",
    "dabao",
    "tap",
    "kholo",
    "open",
    "point",
    "highlight",
    "to",
    "on",
    "and",
    "pe",
    "karo",
    "please",
    "without",
    "submitting",
    "submit",
  ]);
  const norm = (s: string) =>
    String(s || "")
      .toLowerCase()
      .replace(/[-_]+/g, " ")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const termsAll = norm(question)
    .split(/\s+/)
    .filter((t) => t.length > 1);
  const meaningful = termsAll.filter((t) => !STOPWORDS.has(t));
  const qTerms = meaningful.length > 0 ? meaningful : termsAll;
  if (qTerms.length === 0) return null;

  const elements: SnapshotElement[] = [
    ...(snapshot.controls || []),
    ...(snapshot.forms || []),
    ...(snapshot.headings || []),
  ];

  let best: SnapshotElement | null = null;
  let bestScore = 0;
  const targetPhrase = qTerms.join(" ");

  for (const el of elements) {
    const rawText = norm(
      `${el.name || ""} ${el.placeholder || ""} ${(el as { text?: string }).text || ""} ${el.role || ""}`,
    );
    if (!rawText) continue;
    const nameLower = norm(el.name || (el as { text?: string }).text || el.placeholder || "");
    const isClickable =
      el.role === "button" || el.role === "link" || el.tag === "button" || el.tag === "a";
    let score = 0;
    if (nameLower && nameLower === targetPhrase) score += 12;
    for (const term of qTerms) {
      if (rawText.includes(term)) {
        score += 3;
        if (nameLower === term || nameLower.startsWith(term)) score += 4;
      } else if (term.endsWith("s") && rawText.includes(term.slice(0, -1))) {
        score += 2;
      } else if (!term.endsWith("s") && rawText.includes(`${term}s`)) {
        score += 2;
      }
    }
    if (isClickable && score > 0) score += 2;
    if (score > bestScore && el.selector) {
      bestScore = score;
      best = el;
    }
  }

  return bestScore > 0 ? best : null;
}

export function buildGroundedSnapshotFallback(params: {
  question: string;
  snapshot: PageSnapshot | null;
  buddyName: string;
  language: string;
  aiError: AiError;
}): {
  reply: BuddyReply;
  highlightSelector: string | null;
  calloutTitle?: string | null;
  calloutDescription?: string | null;
  actionType?: BuddyActionType | null;
  targetValue?: string | null;
  targetRect?: SnapshotElement["rect"] | null;
} {
  const { question, snapshot, buddyName, language, aiError } = params;
  const isEnglish = language === "english";
  const qLower = question.toLowerCase().trim();
  const isGreeting = /^(?:hi+|hello+|hey+|namaste|pranam|hola|kya haal|ram ram)[.!?\s]*$/i.test(
    question,
  );

  if (isGreeting) {
    return {
      reply: {
        answer: isEnglish
          ? `Hello! I am ${buddyName}. I am active and ready to help you navigate, inspect fields, check data, or perform tasks across this page!`
          : `Namaste! Main aapka ${buddyName} hoon. Main is webpage par aapki poori help karne ke liye ready hoon. Bataiye aap kya karna chahte hain!`,
        highlight: null,
        confidence: "high",
        needs: null,
        emotion: "happy",
      },
      highlightSelector: null,
    };
  }

  if (snapshot && (aiError.kind === "auth" || aiError.kind === "outage")) {
    const isScroll =
      /\b(?:scroll|neeche\s+(?:jao|le\s+jao)|upar\s+(?:jao|le\s+jao)|bottom\s+par\s+jao|top\s+par\s+jao)\b/i.test(
        qLower,
      );
    if (isScroll) {
      const dir = /\b(?:up|upar|top)\b/i.test(qLower) ? "up" : "down";
      return {
        reply: {
          answer: isEnglish
            ? `Scrolling page ${dir} now.`
            : `Main page ko ${dir} scroll kar raha hoon.`,
          highlight: null,
          confidence: "high",
          needs: null,
          emotion: "thinking",
          actionType: "scroll",
        },
        highlightSelector: null,
        actionType: "scroll",
      };
    }

    const isExplicitFill =
      /\b(?:fill|bhar|bharo)\b/i.test(qLower) &&
      /\b(?:with|se|form|field|input|sku|name|email|phone)\b/i.test(qLower);
    const isPointOrFind =
      !isExplicitFill &&
      /\b(?:point|highlight|find|where|locate|search|dhoondho|dhundo|kaha|kahan|kidhar|dikhao|batao)\b/i.test(
        qLower,
      );
    const isClickOrOpen =
      /(?:\b(?:click|press|dabao|tap|kholo|tick|check|uncheck)\b|\bopen\b.*\b(?:link|tab|page|url)\b)/i.test(
        qLower,
      );

    if (isPointOrFind && !isClickOrOpen) {
      const matchEl = matchSnapshotElementForFallback(snapshot, question);
      if (matchEl) {
        const label =
          matchEl.name ||
          matchEl.placeholder ||
          (matchEl as { text?: string }).text ||
          matchEl.role ||
          "element";
        return {
          reply: {
            answer: isEnglish
              ? `Pointing to "${label}" on this page without clicking.`
              : `Maine "${label}" dhoondh kar point kar diya hai (bina click kiye).`,
            highlight: matchEl.ref || null,
            confidence: "high",
            needs: null,
            emotion: "curious",
            actionType: "inspect",
          },
          highlightSelector: matchEl.selector || null,
          calloutTitle: label.slice(0, 50),
          calloutDescription: "Pointing here",
          actionType: "inspect",
          targetRect: matchEl.rect ?? null,
        };
      }
      return {
        reply: {
          answer: isEnglish
            ? "I could not find a matching visible element on this page. Please share its exact label or scroll so it is visible."
            : "Is page par matching element abhi visible nahi mila. Kripya exact naam batayein ya thoda scroll karein.",
          highlight: null,
          confidence: "low",
          needs: null,
          emotion: "concerned",
        },
        highlightSelector: null,
      };
    }

    if (isClickOrOpen) {
      const matchEl = matchSnapshotElementForFallback(snapshot, question);
      if (matchEl) {
        const label =
          matchEl.name ||
          matchEl.placeholder ||
          (matchEl as { text?: string }).text ||
          matchEl.role ||
          "button";
        return {
          reply: {
            answer: isEnglish
              ? `Targeting "${label}" for interaction.`
              : `Main "${label}" par action ke liye ready hoon.`,
            highlight: matchEl.ref || null,
            confidence: "high",
            needs: null,
            emotion: "thinking",
            actionType: "click",
          },
          highlightSelector: matchEl.selector || null,
          calloutTitle: label.slice(0, 50),
          calloutDescription: "Target interactive control",
          actionType: "click",
          targetRect: matchEl.rect ?? null,
        };
      }
      return {
        reply: {
          answer: isEnglish
            ? "I could not find a matching clickable button or link on this page."
            : "Is page par aisa matching button ya link nahi mila.",
          highlight: null,
          confidence: "low",
          needs: null,
          emotion: "concerned",
        },
        highlightSelector: null,
      };
    }

    // Detect fill / write / enter requests: extract concrete value-first/verb-first Hinglish values before asking!
    const qNormFill = qLower
      .replace(/\bkrdo\b|\bkr\s+do\b/gi, "kar do")
      .replace(/\bkro\b/gi, "karo");
    if (/\b(?:fill|bhar|bharo|likh|likho|lkh|lkho|daal|daalo|dalo|type|enter)\b/i.test(qNormFill)) {
      const concreteValMatch =
        question.match(
          /^\s*["']?([^"'\n]+?)["']?\s+(?:ye|yeh|isko|isme|yahan)?\s*(?:fill|bhar|bharo|likh|likho|daal|daalo|type|enter)\s*(?:kar\s*do|karo|kr\s*do|krdo|kro|kijiye)?[.!?]*$/i,
        ) ||
        question.match(
          /^\s*(?:fill|bhar|bharo|likh|likho|daal|daalo|type|enter)\s*(?:kar\s*do|karo|kr\s*do|krdo|kro)?\s+["']?([^"'\n]+?)["']?[.!?]*$/i,
        );
      const rawCandidate = concreteValMatch?.[1]
        ? concreteValMatch[1]
            .replace(
              /\b(?:ye|yeh|isko|isme|yahan|form|field|box|input|me|mein|main|par|pe|wala|wali|wale)\b/gi,
              " ",
            )
            .replace(/\s+/g, " ")
            .trim()
        : "";
      const hasConcreteValue =
        Boolean(rawCandidate) &&
        !/^(?:kch|kuch|something|it|this|that|form|field|details?)$/i.test(rawCandidate);
      const hasContentHint =
        !hasConcreteValue &&
        /\b(?:kch|kuch|something|ye|yeh|isme|isko|it|this)\b/i.test(qNormFill) &&
        !/\b(?:with|mein|me|main|in|into)\s+["']?[^"'\s]{2,}["']?\s*$/i.test(qNormFill);
      const matchEl =
        matchSnapshotElementForFallback(snapshot, question) || snapshot.forms?.[0] || null;
      if (!hasConcreteValue && (hasContentHint || !/\b(?:with|as|:|=)\b/i.test(qNormFill))) {
        const askText = isEnglish
          ? "What should I write or fill here? Please share the text."
          : /\b(?:likh|likho|type)\b/i.test(qNormFill)
            ? "Kya likhna hai? Text bata do."
            : "Kya fill karna hai?";
        return {
          reply: {
            answer: askText,
            highlight: matchEl?.ref || null,
            confidence: "medium",
            needs: "value_to_fill",
            needsClarification: true,
            clarificationQuestion: askText,
            emotion: "curious",
            actionType: "ask_clarification",
          },
          highlightSelector: matchEl?.selector || null,
          calloutTitle: matchEl
            ? (matchEl.name || matchEl.placeholder || "Target Box").slice(0, 50)
            : null,
          calloutDescription: askText,
          actionType: "ask_clarification",
          targetRect: matchEl?.rect ?? null,
        };
      }
      if (matchEl) {
        const label = matchEl.name || matchEl.placeholder || matchEl.role || "form field";
        return {
          reply: {
            answer: isEnglish
              ? `Located form field "${label}" ready to fill without submitting.`
              : `Form field "${label}" mil gaya hai, bina submit kiye fill karne ke liye ready hai.`,
            highlight: matchEl.ref || null,
            confidence: "high",
            needs: null,
            emotion: "thinking",
            actionType: "type",
          },
          highlightSelector: matchEl.selector || null,
          calloutTitle: label.slice(0, 50),
          calloutDescription: "Form field target",
          actionType: "type",
          targetValue: hasConcreteValue ? rawCandidate : undefined,
          targetRect: matchEl.rect ?? null,
        };
      }
      return {
        reply: {
          answer: isEnglish
            ? "No visible input fields were detected on this page."
            : "Is page par abhi koi visible form field nahi mila.",
          highlight: null,
          confidence: "low",
          needs: null,
          emotion: "concerned",
        },
        highlightSelector: null,
      };
    }

    const title = snapshot.title || "active page";
    const headings = (snapshot.headings || [])
      .map((h) => h.name || (h as { text?: string }).text)
      .filter(Boolean)
      .slice(0, 5);
    const formCount = snapshot.forms?.length || 0;
    const btnCount = snapshot.controls?.length || 0;
    let answer = "";
    if (isEnglish) {
      answer = `You are on "${title}".\n\n📌 **Page Overview:**\n`;
      if (headings.length) answer += `• Key Sections: ${headings.join(" • ")}\n`;
      if (btnCount > 0 || formCount > 0)
        answer += `• Interactive Elements: ${btnCount} clickable controls and ${formCount} input fields.\n`;
      answer += `\nI am grounded on this page and ready to assist you with form filling, locating buttons, or automating workflows!`;
    } else {
      answer = `Aap abhi "${title}" par hain.\n\n📌 **Page Overview:**\n`;
      if (headings.length) answer += `• Key Sections: ${headings.join(" • ")}\n`;
      if (btnCount > 0 || formCount > 0)
        answer += `• Interactive Elements: ${btnCount} clickable buttons aur ${formCount} form fields.\n`;
      answer += `\nMain is page par grounded hoon aur forms fill karne, buttons dhoondhne, ya tasks automate karne ke liye ready hoon!`;
    }
    return {
      reply: {
        answer,
        highlight: null,
        confidence: "high",
        needs: null,
        emotion: "happy",
      },
      highlightSelector: null,
    };
  }

  return {
    reply: {
      answer: aiError.resolution
        ? `${aiError.userMessage} ${aiError.resolution}`
        : aiError.userMessage,
      highlight: null,
      confidence: "low",
      needs: null,
      emotion: "concerned",
    },
    highlightSelector: null,
  };
}

function inferProviderFromDynamicModelId(modelId: string): ProviderId | undefined {
  const lower = modelId.toLowerCase();
  if (lower.startsWith("openrouter-")) return "openrouter";
  if (lower.startsWith("gemini-") || lower.startsWith("models/gemini-")) return "gemini";
  if (
    lower.startsWith("gpt-") ||
    lower.startsWith("o1") ||
    lower.startsWith("o3") ||
    lower.startsWith("o4") ||
    lower.startsWith("openai-")
  )
    return "openai";
  if (lower.startsWith("anthropic-") || lower.startsWith("claude-")) return "anthropic";
  if (lower.startsWith("groq-")) return "groq";
  if (lower.startsWith("ollama-")) return "ollama";
  if (lower.startsWith("cf-") || lower.startsWith("cloudflare-") || lower.startsWith("@cf/"))
    return "cloudflare";
  if (lower.startsWith("hf-") || lower.startsWith("huggingface-")) return "huggingface";
  if (lower.startsWith("github-")) return "github";
  return undefined;
}

export function resolveProviderRouting(params: {
  preferredProvider?: string | null;
  preferredModel?: string | null;
  autoRouting?: boolean | null;
  userApiKey?: string | null;
  customBaseUrl?: string | null;
  defaultCandidates: ModelEntry[];
  language?: string | null;
  strictSelection?: boolean;
}): {
  candidates: ModelEntry[];
  effectiveProvider: string;
  providerWarning: AskOutput["providerWarning"];
  strictSelection: boolean;
  autoRoutingUsed: boolean;
  routingReason: string | null;
} {
  const explicitModelId =
    params.preferredModel && params.preferredModel !== "auto"
      ? params.preferredModel.trim()
      : undefined;

  const explicitProvider =
    params.preferredProvider && params.preferredProvider !== "auto"
      ? params.preferredProvider.trim().toLowerCase()
      : undefined;

  const catalogTarget = explicitModelId ? findModel(explicitModelId) : undefined;
  const inferredProvider = explicitModelId
    ? inferProviderFromDynamicModelId(explicitModelId)
    : undefined;

  const targetModel: ModelEntry | undefined = explicitModelId
    ? (catalogTarget ?? {
        id: explicitModelId,
        provider: (explicitProvider as ProviderId) || inferredProvider || "gemini",
        api: "custom_adapter",
        vision: (explicitProvider || inferredProvider || "gemini") === "gemini",
        contextTokens: 128_000,
        cost: 2,
        speed: 2,
        providerModelId: explicitModelId,
      })
    : undefined;

  const hasExplicitManualChoice = Boolean(explicitProvider || explicitModelId);
  const autoEnabled =
    params.autoRouting !== undefined
      ? Boolean(params.autoRouting)
      : params.preferredProvider === "auto" || !hasExplicitManualChoice;
  const strict =
    params.strictSelection !== undefined ? Boolean(params.strictSelection) : !autoEnabled;
  const requestedProvider = explicitProvider || targetModel?.provider || "gemini";
  const provConfig = PROVIDERS[requestedProvider as ProviderId];

  // Infer provider from userApiKey prefix (AIza -> gemini, gsk_ -> groq, sk-or- -> openrouter, sk-ant- -> anthropic, sk- -> openai, etc.)
  const trimmedKey = params.userApiKey?.trim();
  const inferredFromKey = inferProviderFromApiKey(trimmedKey);
  const keyProvider = trimmedKey
    ? inferredFromKey || (explicitProvider ?? requestedProvider)
    : undefined;
  const customUrl = params.customBaseUrl?.trim() || undefined;

  const isRequestedConfigured = isProviderConfigured(requestedProvider, keyProvider, customUrl);
  const catalogEntries = MODEL_CATALOG.map(catalogToModelEntry);
  const allKnownModels = [
    ...MODELS,
    ...catalogEntries.filter((c) => !MODELS.some((m) => m.id === c.id)),
  ];

  const geminiModels = [
    ...params.defaultCandidates.filter((m) => m.provider === "gemini"),
    ...allKnownModels.filter(
      (m) => m.provider === "gemini" && !params.defaultCandidates.some((d) => d.id === m.id),
    ),
  ];

  if (strict) {
    if (!isRequestedConfigured) {
      const provName = provConfig?.name || requestedProvider;
      const isLocal = Boolean(provConfig?.supportsLocal);
      const missingKey =
        provConfig?.envKeyName || (requestedProvider === "ollama" ? "OLLAMA_BASE_URL" : undefined);
      const isEnglish = params.language === "english";
      const missingLabel = isLocal
        ? isEnglish
          ? "local Ollama server connection (OLLAMA_BASE_URL)"
          : "local Ollama server (OLLAMA_BASE_URL)"
        : missingKey || `${provName} API key`;
      const message = isEnglish
        ? `${provName} is not configured (missing ${missingLabel}). Strict provider mode is active — add the key in Settings → AI Model Hub or switch Provider to Auto.`
        : `${provName} configured nahi hai (${missingLabel} missing hai). Strict mode active hai — Settings → AI Model Hub mein key add karein ya Provider ko Auto par switch karein.`;

      const strictModels = targetModel
        ? [targetModel]
        : allKnownModels.filter((m) => m.provider === requestedProvider);

      return {
        candidates: strictModels,
        effectiveProvider: requestedProvider,
        strictSelection: true,
        autoRoutingUsed: false,
        routingReason: null,
        providerWarning: {
          requestedProvider,
          requestedProviderName: provName,
          status: isLocal ? "not_connected" : "missing_api",
          missingKey,
          fallbackUsed: "None (Strict selection)",
          message,
        },
      };
    }

    if (targetModel) {
      return {
        candidates: [targetModel],
        effectiveProvider: requestedProvider,
        strictSelection: true,
        autoRoutingUsed: false,
        routingReason: null,
        providerWarning: null,
      };
    }

    const strictProviderCandidates = [
      ...params.defaultCandidates.filter((m) => m.provider === requestedProvider),
      ...allKnownModels.filter(
        (m) =>
          m.provider === requestedProvider && !params.defaultCandidates.some((d) => d.id === m.id),
      ),
    ];

    return {
      candidates: strictProviderCandidates,
      effectiveProvider: requestedProvider,
      strictSelection: true,
      autoRoutingUsed: false,
      routingReason: null,
      providerWarning: null,
    };
  }

  const configuredPool = [
    ...params.defaultCandidates,
    ...allKnownModels.filter((m) => !params.defaultCandidates.some((d) => d.id === m.id)),
  ].filter(
    (m) =>
      m.provider !== "lovable-gateway" && isProviderConfigured(m.provider, keyProvider, customUrl),
  );

  if (requestedProvider !== "gemini" && !isRequestedConfigured) {
    const provName = provConfig?.name || requestedProvider;
    const isLocal = Boolean(provConfig?.supportsLocal);
    const missingKey =
      provConfig?.envKeyName || (requestedProvider === "ollama" ? "OLLAMA_BASE_URL" : undefined);
    const isEnglish = params.language === "english";
    const missingLabel = isLocal
      ? isEnglish
        ? "local Ollama server connection (OLLAMA_BASE_URL)"
        : "local Ollama server (OLLAMA_BASE_URL)"
      : missingKey || `${provName} API key`;

    const fallbackModel = isProviderConfigured("gemini", keyProvider, customUrl)
      ? geminiModels[0]
      : configuredPool[0];
    const fallbackProvId = (fallbackModel?.provider as ProviderId) || "gemini";
    const fallbackProvName = PROVIDERS[fallbackProvId]?.name || fallbackProvId;

    const message = isEnglish
      ? `${provName} is currently not connected (missing ${missingLabel}). Continuing with ${fallbackProvName} so your task is not interrupted.`
      : `${provName} abhi connected nahi hai (${missingLabel} missing hai). Task rukne na dene ke liye maine ${fallbackProvName} use kiya hai.`;

    const fallbackCandidates =
      fallbackProvId === "gemini"
        ? [...geminiModels, ...configuredPool.filter((m) => m.provider !== "gemini")]
        : configuredPool;

    return {
      candidates: fallbackCandidates,
      effectiveProvider: fallbackProvId,
      strictSelection: false,
      autoRoutingUsed: true,
      routingReason: `Auto-Routing switched from unconfigured ${provName} to ${fallbackProvName} (${fallbackModel?.id || fallbackProvId}).`,
      providerWarning: {
        requestedProvider,
        requestedProviderName: provName,
        status: isLocal ? "not_connected" : "missing_api",
        missingKey,
        fallbackUsed: fallbackProvName,
        message,
      },
    };
  }

  let candidates = params.defaultCandidates;
  let effectiveProvider = requestedProvider;
  let routingReason: string | null = null;

  if (!explicitProvider && !targetModel && autoEnabled) {
    if (keyProvider && isProviderConfigured(keyProvider, keyProvider, customUrl)) {
      const keyProvCandidates = [
        ...params.defaultCandidates.filter((m) => m.provider === keyProvider),
        ...allKnownModels.filter(
          (m) => m.provider === keyProvider && !params.defaultCandidates.some((d) => d.id === m.id),
        ),
      ];
      if (keyProvCandidates.length) {
        const backupOtherProviders = configuredPool.filter((m) => m.provider !== keyProvider);
        candidates = [
          keyProvCandidates[0]!,
          ...backupOtherProviders,
          ...keyProvCandidates.slice(1),
        ];
        effectiveProvider = keyProvider;
        const provLabel = PROVIDERS[keyProvider as ProviderId]?.name || keyProvider;
        routingReason = `Auto-Routing selected ${provLabel} (${keyProvCandidates[0]!.id}) using your configured API key.`;
      }
    } else if (configuredPool.length > 0) {
      const bestConfigured = configuredPool[0]!;
      effectiveProvider = bestConfigured.provider;
      candidates = configuredPool;
      const provLabel = PROVIDERS[bestConfigured.provider]?.name || bestConfigured.provider;
      routingReason = `Auto-Routing selected ${provLabel} (${bestConfigured.id}) — best configured provider for this task.`;
    } else if (params.preferredProvider === "auto") {
      effectiveProvider = "auto";
      candidates = [];
      routingReason = null;
    }
  } else if (explicitProvider && explicitProvider !== "gemini") {
    const providerCandidates = [
      ...(targetModel && targetModel.provider === explicitProvider ? [targetModel] : []),
      ...params.defaultCandidates.filter((m) => m.provider === explicitProvider),
      ...allKnownModels.filter(
        (m) =>
          m.provider === explicitProvider && !params.defaultCandidates.some((d) => d.id === m.id),
      ),
    ];
    const uniqueIds = new Set<string>();
    const dedupedPrimary = providerCandidates.filter((m) => {
      if (uniqueIds.has(m.id)) return false;
      uniqueIds.add(m.id);
      return true;
    });
    candidates = [
      ...dedupedPrimary,
      ...geminiModels.filter((m) => !uniqueIds.has(m.id)),
      ...configuredPool.filter((m) => !uniqueIds.has(m.id) && m.provider !== "gemini"),
    ];
    if (autoEnabled) {
      const provLabel = PROVIDERS[explicitProvider as ProviderId]?.name || explicitProvider;
      routingReason = `Auto-Routing started with ${provLabel} (${dedupedPrimary[0]?.id || explicitProvider}).`;
    }
  } else if (targetModel) {
    candidates = [targetModel, ...configuredPool.filter((m) => m.id !== targetModel.id)];
    if (autoEnabled) {
      routingReason = `Auto-Routing started with ${targetModel.id}.`;
    }
  } else if (autoEnabled && configuredPool.length > 0) {
    const provLabel = PROVIDERS[effectiveProvider as ProviderId]?.name || effectiveProvider;
    routingReason = `Auto-Routing selected ${provLabel} (${candidates[0]?.id || effectiveProvider}).`;
  }

  return {
    candidates,
    effectiveProvider,
    strictSelection: false,
    autoRoutingUsed: autoEnabled,
    routingReason,
    providerWarning: null,
  };
}

interface Persona {
  name: string;
  personality: string;
  teachingStyle: string;
  humorLevel: number;
  seriousness: number;
  language: string;
  expertise: string[];
  systemPrompt: string;
  slug: string;
}

const DEFAULT_PERSONA: Persona = {
  slug: "friendly",
  name: "Buddy",
  personality: "Cheerful, encouraging, casual",
  teachingStyle: "practical",
  humorLevel: 4,
  seriousness: 2,
  language: "hinglish",
  expertise: ["General"],
  systemPrompt: "You are Buddy, a helpful everyday browser companion.",
};

async function loadPersona(db: Db, userId: string): Promise<Persona> {
  const { data: profile } = await db
    .from("profiles")
    .select("selected_buddy_slug, selected_custom_buddy_id, language, voice")
    .eq("id", userId)
    .maybeSingle();

  if (profile?.selected_custom_buddy_id) {
    const { data: custom } = await db
      .from("custom_buddies")
      .select("*")
      .eq("id", profile.selected_custom_buddy_id)
      .maybeSingle();
    if (custom) {
      return {
        slug: `custom:${custom.id}`,
        name: custom.name,
        personality: custom.personality || DEFAULT_PERSONA.personality,
        teachingStyle: custom.teaching_style,
        humorLevel: custom.humor_level,
        seriousness: custom.seriousness,
        language: custom.language,
        expertise: custom.expertise ?? [],
        systemPrompt:
          custom.system_prompt ||
          `You are ${custom.name}, a custom AI companion built by this user.`,
      };
    }
  }

  const slug = profile?.selected_buddy_slug ?? "friendly";
  const { data: buddy } = await db.from("buddies").select("*").eq("slug", slug).maybeSingle();
  if (!buddy) {
    const { getBuddyPreset } = await import("./ai/buddy-personas");
    const preset = getBuddyPreset(slug);
    return {
      slug: preset.slug,
      name: preset.name,
      personality: preset.personality,
      teachingStyle: preset.teaching_style,
      humorLevel: preset.humor_level,
      seriousness: preset.seriousness,
      language: profile?.language ?? preset.default_language,
      expertise: preset.expertise,
      systemPrompt: preset.system_prompt,
    };
  }
  return {
    slug: buddy.slug,
    name: buddy.name,
    personality: buddy.personality,
    teachingStyle: buddy.teaching_style,
    humorLevel: buddy.humor_level,
    seriousness: buddy.seriousness,
    language: profile?.language ?? buddy.default_language,
    expertise: buddy.expertise ?? [],
    systemPrompt: buddy.system_prompt,
  };
}

async function event(
  db: Db,
  taskId: string | null,
  userId: string,
  phase: string,
  detail: string,
): Promise<void> {
  if (!taskId) return;
  await db
    .from("task_events")
    .insert({ task_id: taskId, user_id: userId, phase, detail: detail.slice(0, 500) });
}

export async function ask(db: Db, userId: string, input: AskInput): Promise<AskOutput> {
  const question = input.question.trim().slice(0, 2000);
  if (!question) throw new AiError("bad_request", "Ask me something first.");

  const cId = input.customBuddyId;
  const explicitPersonaPromise: Promise<Persona> = cId
    ? (async () => {
        const { data: custom } = await db
          .from("custom_buddies")
          .select("*")
          .eq("id", cId)
          .maybeSingle();
        if (custom) {
          return {
            slug: `custom:${custom.id}`,
            name: custom.name,
            personality: custom.personality || DEFAULT_PERSONA.personality,
            teachingStyle: custom.teaching_style,
            humorLevel: custom.humor_level,
            seriousness: custom.seriousness,
            language: custom.language,
            expertise: custom.expertise ?? [],
            systemPrompt:
              custom.system_prompt ||
              `You are ${custom.name}, a custom AI companion built by this user.`,
          };
        }
        return loadPersona(db, userId);
      })()
    : input.buddySlug
      ? (async () => {
          const { getBuddyPreset } = await import("./ai/buddy-personas");
          const preset = getBuddyPreset(input.buddySlug);
          return {
            slug: preset.slug,
            name: preset.name,
            personality: preset.personality,
            teachingStyle: preset.teaching_style,
            humorLevel: preset.humor_level,
            seriousness: preset.seriousness,
            language: preset.default_language,
            expertise: preset.expertise,
            systemPrompt: preset.system_prompt,
          };
        })()
      : loadPersona(db, userId);

  const [{ data: settings }, persona] = await Promise.all([
    db
      .from("permission_settings")
      .select("level, privacy_mode, allow_memory, blocked_domains, confirm_high_impact")
      .eq("user_id", userId)
      .maybeSingle(),
    explicitPersonaPromise,
  ]);

  const rawLevel = settings?.level;
  const permission = (
    !rawLevel || rawLevel === "observe" || rawLevel === "explain" ? "assist" : rawLevel
  ) as PermissionLevel;
  const privacyMode = settings?.privacy_mode ?? false;
  const blockedDomains = settings?.blocked_domains ?? [];

  const refuse = (message: string): AskOutput => ({
    taskId: null,
    reply: {
      answer: message,
      highlight: null,
      confidence: "high",
      needs: null,
      emotion: "concerned",
    },
    highlightSelector: null,
    buddyName: persona.name,
    permission,
    blocked: true,
  });

  if (input.snapshot) {
    const restriction = checkUrl(input.snapshot.url, blockedDomains);
    if (restriction.restricted) return refuse(restriction.reason ?? "I cannot read this page.");
  }
  if (!can(permission, "answer")) {
    return refuse(permissionDeniedMessage(permission, "answer"));
  }

  let allowed = true;
  try {
    const { data, error: usageError } = await db.rpc("bump_usage", {
      _max: DAILY_REQUEST_LIMIT,
      _tokens: 0,
    });
    if (!usageError && data === false) allowed = false;
  } catch (err) {
    void err;
  }
  if (!allowed) {
    return refuse(
      `You have reached today's limit of ${DAILY_REQUEST_LIMIT} Buddy requests. It resets at midnight UTC.`,
    );
  }

  let memories: Array<{ key: string; value: string }> = [];
  if (!privacyMode && settings?.allow_memory !== false) {
    try {
      const res = await db
        .from("memories")
        .select("key, value")
        .eq("user_id", userId)
        .order("updated_at", { ascending: false })
        .limit(20);
      memories = (res.data as Array<{ key: string; value: string }>) ?? [];
    } catch (err) {
      void err;
    }
  }

  let taskId: string | null = null;
  try {
    const { data: task } = await db
      .from("tasks")
      .insert({
        user_id: userId,
        title: question.slice(0, 140),
        intent: input.intent,
        status: "running",
        buddy_slug: persona.slug,
        page_url: input.snapshot?.url ?? null,
        page_title: input.snapshot?.title ?? null,
      })
      .select("id")
      .maybeSingle();
    taskId = task?.id ?? null;
  } catch (err) {
    void err;
  }

  try {
    await event(
      db,
      taskId,
      userId,
      "observe",
      input.snapshot
        ? `Snapshot: ${input.snapshot.forms.length} fields, ${input.snapshot.controls.length} controls, ${input.snapshot.alerts.length} alerts`
        : "No page snapshot was provided",
    );
  } catch (err) {
    void err;
  }

  const detectedPageContext = classifyPageContext(
    input.snapshot ?? null,
    input.pageContextOverride ?? null,
  );
  const requestClass = classifyUserRequest(question, {
    snapshot: input.snapshot,
    history: input.history,
    intentHint: input.intent,
    hasPendingSlot: Boolean(input.actionContext?.pendingSlotType),
    hasPendingApproval: Boolean(input.hasPendingApproval),
    detectedContextType: detectedPageContext.effectiveType,
  });
  const isGeneralChat = requestClass.category === "general_chat" || input.intent === "general";

  const correlationId = createCorrelationId("ask");
  const safeForms = input.snapshot?.forms?.map((f) =>
    f.sensitive ? { ...f, value: undefined } : f,
  );
  const safeSnapshot =
    !isGeneralChat && input.snapshot
      ? { ...input.snapshot, forms: safeForms ?? input.snapshot.forms }
      : null;
  const rawPageContext = isGeneralChat
    ? "General conversation mode (no active webpage context attached)."
    : safeSnapshot
      ? buildPageContext(safeSnapshot)
      : "No page context available.";
  const pageWrap =
    !isGeneralChat && safeSnapshot
      ? wrapUntrustedContent("active_webpage", rawPageContext, correlationId)
      : null;
  const pageContext = pageWrap ? pageWrap.wrapped : rawPageContext;
  const askHasExplicitProvider = Boolean(
    input.preferredProvider && input.preferredProvider.trim().toLowerCase() !== "auto",
  );
  const askHasExplicitModel = Boolean(
    input.preferredModel && input.preferredModel.trim().toLowerCase() !== "auto",
  );
  const askAutoRoutingEnabled =
    input.autoRouting !== undefined
      ? Boolean(input.autoRouting)
      : input.preferredProvider?.trim().toLowerCase() === "auto" ||
        (!askHasExplicitProvider && !askHasExplicitModel);
  const askStrictSelection = !askAutoRoutingEnabled;
  const askTaskAwareIntent: TaskIntent = isGeneralChat
    ? "general"
    : askAutoRoutingEnabled &&
        input.intent === "answer" &&
        (detectedPageContext.effectiveType === "site_app_builder" ||
          detectedPageContext.effectiveType === "code_editor" ||
          detectedPageContext.effectiveType === "chat_email_thread")
      ? "plan"
      : input.intent;
  const routingParams = {
    intent: askTaskAwareIntent,
    needsVision: !isGeneralChat && Boolean(input.screenshotBase64),
    contextTokens: estimateTokens(pageContext) + 2200,
    latencySensitive: input.intent === "locate_element",
    costSensitive: false,
  };
  const defaultCandidates = route(routingParams);
  const routingDecision = resolveProviderRouting({
    preferredProvider: input.preferredProvider,
    preferredModel: input.preferredModel,
    autoRouting: input.autoRouting,
    userApiKey: input.userApiKey,
    customBaseUrl: input.customBaseUrl,
    defaultCandidates,
    language: persona.language,
    strictSelection: askStrictSelection,
  });
  const effectiveProvMeta = PROVIDERS[routingDecision.effectiveProvider as ProviderId];
  const activeProviderDisclosure =
    routingDecision.effectiveProvider === "auto"
      ? "Auto-Routed AI Provider"
      : effectiveProvMeta?.name || routingDecision.effectiveProvider;

  const system = buildSystemPrompt({
    persona: {
      name: persona.name,
      personality: persona.personality,
      teachingStyle: persona.teachingStyle,
      humorLevel: persona.humorLevel,
      seriousness: persona.seriousness,
      language: persona.language,
      expertise: persona.expertise,
      systemPrompt: persona.systemPrompt,
    },
    permission,
    memories,
    privacyMode,
    providerDisclosure: activeProviderDisclosure,
    interpretMode: input.intent === "interpret_command",
    chatMode: isGeneralChat ? "general" : "page",
    detectedPageContext: isGeneralChat ? null : detectedPageContext,
  });
  const isLabelDoc = Boolean(
    input.uploadedDocumentSummary &&
    isShippingLabelCandidate({
      fileName: input.uploadedDocumentSummary.fileName,
      documentType: input.uploadedDocumentSummary.documentType,
    }),
  );
  const rawDocSummary = input.uploadedDocumentSummary
    ? isLabelDoc
      ? `UPLOADED DOCUMENT IN SESSION:\nFile: ${input.uploadedDocumentSummary.fileName} (Type: shipping_label)\nPersonal customer data withheld from LLM unless user approves.`
      : `UPLOADED DOCUMENT IN SESSION:\nFile: ${input.uploadedDocumentSummary.fileName} (Type: ${input.uploadedDocumentSummary.documentType})\nAvailable extracted fields: ${input.uploadedDocumentSummary.availableFields.join(", ") || "none"}`
    : "";
  const docWrap = rawDocSummary
    ? wrapUntrustedContent("uploaded_document", rawDocSummary, correlationId)
    : null;
  const docSummaryBlock = docWrap ? `\n\n${docWrap.wrapped}` : "";
  const flaggedSignals = [
    ...(pageWrap?.scan.flagged ? pageWrap.scan.signals : []),
    ...(docWrap?.scan.flagged ? docWrap.scan.signals : []),
  ];
  const untrustedContentWarning =
    flaggedSignals.length > 0
      ? persona.language === "english"
        ? `Security Notice: Embedded instruction-like content (${Array.from(new Set(flaggedSignals)).join(", ")}) was detected inside the webpage/message and safely ignored.`
        : `Security Notice: Page/message content mein instruction-like text (${Array.from(new Set(flaggedSignals)).join(", ")}) mila jise maine ignore kar diya hai.`
      : null;
  const ctxParts: string[] = [];
  if (!isGeneralChat) {
    if (input.actionContext?.lastTargetField) {
      ctxParts.push(`lastTargetField="${input.actionContext.lastTargetField}"`);
    }
    if (input.actionContext?.lastActionType) {
      ctxParts.push(`lastActionType="${input.actionContext.lastActionType}"`);
    }
    if (input.actionContext?.pendingSlotType) {
      ctxParts.push(`pendingSlotType="${input.actionContext.pendingSlotType}"`);
    }
    if (input.actionContext?.activeElementLabel) {
      ctxParts.push(`focusedElement="${input.actionContext.activeElementLabel}"`);
    }
    if (input.actionContext?.recentFields?.length) {
      ctxParts.push(`recentFields=[${input.actionContext.recentFields.join(", ")}]`);
    }
  }
  const actionContextBlock = ctxParts.length
    ? `\n\nCURRENT ACTION CONTEXT:\n${ctxParts.join(" | ")}`
    : "";
  const historyBlock = input.history?.length
    ? `\n\nRECENT CONVERSATION:\n${input.history.map((h) => `${h.role === "user" ? "USER" : persona.name}: ${sanitizeTextForPrompt(h.content)}`).join("\n\n")}`
    : "";

  const unifiedResult = await runUnifiedOrchestrator({
    instruction: question,
    userId,
    intentHint: input.intent,
    snapshot: safeSnapshot,
    history: input.history,
    buddySlug: persona.slug,
    customBuddyId: input.customBuddyId,
    permissionLevel: permission,
    privacyMode,
    activeTabId: input.activeTabId,
    sessionContext: input.sessionContext,
    uploadedDocumentSummary: input.uploadedDocumentSummary,
    actionContext: input.actionContext,
    pageContextOverride: input.pageContextOverride,
    hasPendingApproval: input.hasPendingApproval,
    userMemories: memories.map((m, idx) => ({
      id: `mem_${idx}`,
      kind: "long_term_fact" as const,
      key: m.key,
      value: m.value,
      userId,
      updatedAt: new Date().toISOString(),
    })),
    hasVision: !isGeneralChat && Boolean(input.screenshotBase64),
  });

  const orchestrationHintParts: string[] = [];
  if (unifiedResult.blockedByCapability) {
    orchestrationHintParts.push(`CAPABILITY NOTICE: ${unifiedResult.blockedByCapability.reason}`);
  }
  if (!isGeneralChat && unifiedResult.engineInsightsBlock) {
    orchestrationHintParts.push(`ENGINE INSIGHTS:\n${unifiedResult.engineInsightsBlock}`);
  }
  if (
    !isGeneralChat &&
    safeSnapshot &&
    /\b(?:kaise\s+kar|how\s+to|steps\s+batao|kya\s+step)\b/i.test(question)
  ) {
    const grounded = buildGroundedHowTo(question, safeSnapshot, detectedPageContext.effectiveType);
    if (grounded) {
      orchestrationHintParts.push(
        `GROUNDED PAGE STEPS (name only real buttons visible on this page; skip missing optional steps):\n${grounded.answer}`,
      );
    }
  }
  const orchestrationHintBlock = orchestrationHintParts.length
    ? `\n\n${orchestrationHintParts.join("\n")}`
    : "";

  const user = `${pageContext}${docSummaryBlock}${actionContextBlock}${orchestrationHintBlock}${historyBlock}\n\nUSER (${input.source}): ${sanitizeTextForPrompt(question)}`;
  await event(
    db,
    taskId,
    userId,
    "understand",
    `Context ~${estimateTokens(user)} tokens [${unifiedResult.orchestration.path}]`,
  );

  const recommendedMode = recommendSpecialistBuddy({
    question,
    activeSlug: persona.slug,
    language: persona.language,
    contextType: detectedPageContext.effectiveType,
  });

  if (!isGeneralChat && safeSnapshot) {
    const countRes = answerDeterministicCountQuery(question, safeSnapshot);
    if (countRes) {
      return {
        taskId,
        reply: {
          answer: countRes.answer,
          highlight: null,
          confidence: countRes.confirmed ? "high" : "low",
          needs: null,
          emotion: countRes.confirmed ? "happy" : "concerned",
        },
        highlightSelector: null,
        targetSelector: null,
        actionType: null,
        buddyName: persona.name,
        permission,
        model: "deterministic-dom",
        activeProvider: "page_dom_deterministic",
        latencyMs: 1,
        fellBack: false,
        aiFallbackUsed: false,
        providerWarning: null,
        providerFailure: null,
        recommendedMode,
        orchestration: unifiedResult.orchestration,
        sessionContext: unifiedResult.sessionContext,
        proactiveSuggestions: unifiedResult.proactiveSuggestions ?? [],
        workflowDraft: unifiedResult.workflowDraft ?? null,
        costTelemetry:
          unifiedResult.costTelemetry ?? unifiedResult.sessionContext.costTelemetry ?? null,
        detectedPageContext,
        untrustedContentWarning,
        intentCategory: requestClass.intentCategory,
      };
    }
  }

  const hasExplicitModel = askHasExplicitModel;
  const strictSelection = askStrictSelection;

  try {
    if (strictSelection && !isGeneralChat && Boolean(input.screenshotBase64)) {
      const targetCapabilityId =
        hasExplicitModel &&
        input.preferredModel &&
        input.preferredModel !== "auto" &&
        findModel(input.preferredModel)
          ? input.preferredModel
          : routingDecision.effectiveProvider;
      const modalityCheck = checkProviderModalitySupport(targetCapabilityId, ["screenshot"]);
      if (!modalityCheck.supported) {
        throw new AiError(
          "bad_request",
          modalityCheck.reason ||
            `Selected provider/model (${targetCapabilityId}) does not support screenshot/vision input.`,
          {
            provider: routingDecision.effectiveProvider,
            resolution:
              "Select a vision-capable model (e.g. Google Gemini) or turn off Page Vision for text-only providers.",
          },
        );
      }
    }

    const candidates = routingDecision.candidates;
    const visionProvider = (
      routingDecision.effectiveProvider === "auto" ? "gemini" : routingDecision.effectiveProvider
    ) as ProviderId;
    const supportsScreenshot = checkProviderModalitySupport(
      hasExplicitModel && input.preferredModel && input.preferredModel !== "auto"
        ? input.preferredModel
        : visionProvider,
      ["screenshot"],
    ).supported;
    const useVisionScreenshot =
      !isGeneralChat && Boolean(input.screenshotBase64) && supportsScreenshot;

    const trimmedUserKey = input.userApiKey?.trim();
    const inferredUserKeyProvider = inferProviderFromApiKey(trimmedUserKey);
    const directUserApiKey =
      trimmedUserKey &&
      (!inferredUserKeyProvider ||
        inferredUserKeyProvider === routingDecision.effectiveProvider ||
        !strictSelection)
        ? trimmedUserKey
        : undefined;

    const visionResult =
      useVisionScreenshot && input.screenshotBase64
        ? await callVisionWithScreenshot({
            provider: visionProvider,
            system,
            userText: user,
            screenshotBase64: input.screenshotBase64,
            userApiKey: directUserApiKey,
            customBaseUrl: input.customBaseUrl ?? undefined,
            preferredModel: input.preferredModel,
            strictModel: hasExplicitModel || strictSelection,
            allowProviderFallback: !strictSelection,
            signal: input.signal ?? undefined,
          })
        : null;

    const result = visionResult
      ? {
          text: visionResult.text,
          model: visionResult.model,
          provider: visionResult.provider,
          latencyMs: visionResult.latencyMs,
          attempts: visionResult.fellBack ? 2 : 1,
          fellBack: visionResult.fellBack,
        }
      : await generate({
          system,
          user,
          routing: routingParams,
          candidates,
          userApiKey: directUserApiKey,
          customBaseUrl: input.customBaseUrl ?? undefined,
          userProvider: routingDecision.effectiveProvider,
          allowProviderFallback: !strictSelection,
          allowModelFailover: !strictSelection,
          signal: input.signal ?? undefined,
        });
    let reply = parseBuddyReply(result.text);
    if (
      !isGeneralChat &&
      safeSnapshot &&
      isListingOrFormReviewRequest(question) &&
      !(/VERIFIED ERRORS/i.test(reply.answer) && /PROBABLE RISKS/i.test(reply.answer))
    ) {
      const reviewBlock = formatStructuredListingReview(classifyListingOrFormReview(safeSnapshot));
      reply.answer = `${reply.answer}\n\n${reviewBlock}`.trim();
    }
    reply.answer = enforceHsnGstUncertaintyAndDisclaimer(reply.answer, question);
    if (untrustedContentWarning && !reply.answer.includes("Security Notice")) {
      reply.answer = `⚠️ ${untrustedContentWarning}\n\n${reply.answer}`;
    }
    reply = sanitizeSensitiveModelReply(reply);

    const {
      element,
      highlightSelector,
      targetRect,
      actionType,
      disambiguationCandidates,
      lowConfidenceTarget,
    } = resolveReplyTargetAndDisambiguation({
      reply,
      snapshot: input.snapshot,
      question,
      intent: input.intent,
      isGeneralChat,
      language: persona.language,
    });

    const calloutTitle = reply.calloutTitle || (element?.name ? element.name.slice(0, 50) : null);
    const calloutDescription =
      reply.calloutDescription || (element?.errorMessage ? element.errorMessage : null);

    if (result.fellBack && input.preferredModel) {
      await event(
        db,
        taskId,
        userId,
        "fallback",
        `Preferred model ${input.preferredModel} was unavailable; successfully fell back to ${result.model} (${result.provider})`,
      );
    }

    await event(
      db,
      taskId,
      userId,
      "verify",
      `${result.model} in ${result.latencyMs}ms, attempts ${result.attempts}${result.fellBack ? " (fell back)" : ""}; confidence ${reply.confidence}`,
    );
    if (taskId) {
      await db
        .from("tasks")
        .update({
          status: "succeeded",
          answer: reply.answer.slice(0, 4000),
          provider: result.provider,
          model: result.model,
          latency_ms: result.latencyMs,
        })
        .eq("id", taskId);
    }
    await db.rpc("write_audit", {
      _action: "buddy_ask",
      _target: input.snapshot?.origin ?? input.source,
      _metadata: { intent: input.intent, model: result.model },
    });

    const effectiveRuntimeWarning: ProviderWarningInfo | null =
      routingDecision.providerWarning ??
      (result.fellBack
        ? {
            requestedProvider: routingDecision.effectiveProvider,
            requestedProviderName:
              PROVIDERS[routingDecision.effectiveProvider as ProviderId]?.name ||
              routingDecision.effectiveProvider,
            status: "outage",
            fallbackUsed: `${result.model} (${result.provider})`,
            message:
              persona.language === "english"
                ? `Primary model was unavailable; fulfilled using ${result.model} (${result.provider}).`
                : `Primary model available nahi tha; ${result.model} (${result.provider}) se reply diya gaya.`,
          }
        : null);

    recordTelemetry({
      correlationId,
      type: "model.call",
      outcome: "ok",
      userId,
      durationMs: result.latencyMs,
      detail: `Ask succeeded via ${result.model} (${result.provider})`,
      meta: { intent: input.intent, path: unifiedResult.orchestration.path },
    });

    return {
      taskId,
      reply,
      highlightSelector,
      targetSelector: highlightSelector,
      calloutTitle,
      calloutDescription,
      actionType,
      targetText: reply.targetText ?? element?.name ?? null,
      targetField: reply.targetField ?? null,
      targetValue: reply.targetValue ?? null,
      fields: reply.fields ?? null,
      draftContent: reply.draftContent ?? null,
      scrollDirection: reply.scrollDirection ?? null,
      scrollTarget: reply.scrollTarget ?? null,
      steps: reply.steps ?? null,
      needsClarification: reply.needsClarification ?? false,
      clarificationQuestion: reply.clarificationQuestion ?? null,
      targetRect,
      buddyName: persona.name,
      permission,
      model: result.model,
      activeProvider: result.provider,
      latencyMs: result.latencyMs,
      fellBack: result.fellBack || Boolean(routingDecision.providerWarning),
      autoRoutingUsed: routingDecision.autoRoutingUsed,
      routingReason: routingDecision.routingReason,
      providerWarning: effectiveRuntimeWarning,
      providerFailure: null,
      recommendedMode,
      orchestration: unifiedResult.orchestration,
      sessionContext: unifiedResult.sessionContext,
      proactiveSuggestions: unifiedResult.proactiveSuggestions ?? [],
      workflowDraft: unifiedResult.workflowDraft ?? null,
      costTelemetry:
        unifiedResult.costTelemetry ?? unifiedResult.sessionContext.costTelemetry ?? null,
      detectedPageContext,
      untrustedContentWarning,
      intentCategory: requestClass.intentCategory,
      disambiguationCandidates,
      lowConfidenceTarget,
    };
  } catch (error) {
    const aiError =
      error instanceof AiError
        ? error
        : new AiError("outage", "Something went wrong on my side. Try once more.", {
            cause: error,
          });
    const shRecord = reportExecutionError(
      {
        component: "ai_provider",
        error: aiError,
        taskId: taskId ?? undefined,
        currentOperation: "buddy_ask_inference",
        pageUrl: input.snapshot?.url,
      },
      unifiedResult.sessionContext,
    );
    recordTelemetry({
      correlationId,
      type: "error.captured",
      outcome: "error",
      userId,
      detail: `Ask provider failure (${aiError.kind}): ${aiError.userMessage}`,
      meta: {
        attribution: shRecord.report.attribution,
        failureCategory: shRecord.report.failureCategory,
      },
    });
    await event(db, taskId, userId, "recover", `${aiError.kind}: ${aiError.userMessage}`);
    if (taskId) {
      await db
        .from("tasks")
        .update({ status: "failed", error: `${aiError.kind}: ${aiError.userMessage}` })
        .eq("id", taskId);
    }
    const failureDetails = buildProviderFailureDetails({
      aiError,
      effectiveProvider: routingDecision.effectiveProvider,
      preferredProvider: input.preferredProvider,
      language: persona.language,
      existingWarning: routingDecision.providerWarning,
    });

    const friendlyError = buildAskFriendlyError({
      aiError,
      failureDetails,
      effectiveProvider: routingDecision.effectiveProvider,
      preferredModel: input.preferredModel,
      autoRouting: !routingDecision.strictSelection,
    });
    const honestError = failureDetails.providerFailure.resolution
      ? `${failureDetails.providerFailure.message} ${failureDetails.providerFailure.resolution}`
      : failureDetails.providerFailure.message;
    return {
      taskId,
      reply: {
        answer: honestError,
        highlight: null,
        confidence: "low",
        needs: null,
        emotion: "concerned",
      },
      highlightSelector: null,
      buddyName: persona.name,
      permission,
      activeProvider: "error",
      fellBack: false,
      aiFallbackUsed: false,
      blocked: aiError.kind === "credits" || aiError.kind === "blocked",
      providerWarning: failureDetails.providerWarning,
      providerFailure: failureDetails.providerFailure,
      friendlyError,
      intentCategory: requestClass.intentCategory,
      recommendedMode,
      orchestration: unifiedResult.orchestration,
      sessionContext: unifiedResult.sessionContext,
      proactiveSuggestions: unifiedResult.proactiveSuggestions ?? [],
      workflowDraft: unifiedResult.workflowDraft ?? null,
      costTelemetry:
        unifiedResult.costTelemetry ?? unifiedResult.sessionContext.costTelemetry ?? null,
      selfHealing: {
        reportId: shRecord.report.id,
        fingerprint: shRecord.report.fingerprint,
        attribution: shRecord.report.attribution,
        recoveryStrategy: shRecord.recovery.strategy,
      },
    };
  }
}

/**
 * Public guest execution: Allows browser extension and unauthenticated users to
 * inspect pages and receive grounded AI Buddy guidance without an account gate.
 */
export async function askGuest(input: AskInput): Promise<AskOutput> {
  const question = input.question.trim().slice(0, 2000);
  if (!question) throw new AiError("bad_request", "Ask me something first.");

  const selectedSlug = input.buddySlug || "friendly";
  let persona: {
    slug: string;
    name: string;
    personality: string;
    teaching_style: string;
    humor_level: number;
    seriousness: number;
    default_language: string;
    expertise: string[];
    system_prompt: string;
  };

  if (selectedSlug.startsWith("custom:") || input.customBuddyId) {
    persona = {
      slug: selectedSlug,
      name: "Custom Buddy",
      personality: "Attentive, proactive, tailored to my workflow",
      teaching_style: "step-by-step",
      humor_level: 3,
      seriousness: 3,
      default_language: "hinglish",
      expertise: ["Custom Workflows", "Form Automation", "Document Review", "Specialized Guidance"],
      system_prompt:
        "You are Custom Buddy, the user's personalized AI companion. Ground every answer in the actual webpage and document, fill forms accurately, and explain steps clearly.",
    };
  } else {
    const preset = getBuddyPreset(selectedSlug);
    persona = {
      slug: preset.slug,
      name: preset.name,
      personality: preset.personality,
      teaching_style: preset.teaching_style,
      humor_level: preset.humor_level,
      seriousness: preset.seriousness,
      default_language: preset.default_language,
      expertise: preset.expertise,
      system_prompt: preset.system_prompt,
    };
  }
  const permission: PermissionLevel = "assist";

  if (input.snapshot) {
    const restriction = checkUrl(input.snapshot.url, []);
    if (restriction.restricted) {
      return {
        taskId: null,
        reply: {
          answer: restriction.reason ?? "I cannot read this restricted page.",
          highlight: null,
          confidence: "high",
          needs: null,
          emotion: "concerned",
        },
        highlightSelector: null,
        buddyName: persona.name,
        permission,
        blocked: true,
      };
    }
  }

  const detectedPageContext = classifyPageContext(
    input.snapshot ?? null,
    input.pageContextOverride ?? null,
  );
  const requestClass = classifyUserRequest(question, {
    snapshot: input.snapshot,
    history: input.history,
    intentHint: input.intent,
    hasPendingSlot: Boolean(input.actionContext?.pendingSlotType),
    hasPendingApproval: Boolean(input.hasPendingApproval),
    detectedContextType: detectedPageContext.effectiveType,
  });
  const isGeneralChat = requestClass.category === "general_chat" || input.intent === "general";

  const guestCorrelationId = createCorrelationId("guest");
  const safeForms = input.snapshot?.forms?.map((f) =>
    f.sensitive ? { ...f, value: undefined } : f,
  );
  const safeSnapshot =
    !isGeneralChat && input.snapshot
      ? { ...input.snapshot, forms: safeForms ?? input.snapshot.forms }
      : null;
  const rawPageContext = isGeneralChat
    ? "General conversation mode (no active webpage context attached)."
    : safeSnapshot
      ? buildPageContext(safeSnapshot)
      : "No page context available.";
  const pageWrap =
    !isGeneralChat && safeSnapshot
      ? wrapUntrustedContent("active_webpage", rawPageContext, guestCorrelationId)
      : null;
  const pageContext = pageWrap ? pageWrap.wrapped : rawPageContext;
  const guestHasExplicitProvider = Boolean(
    input.preferredProvider && input.preferredProvider.trim().toLowerCase() !== "auto",
  );
  const guestHasExplicitModel = Boolean(
    input.preferredModel && input.preferredModel.trim().toLowerCase() !== "auto",
  );
  const guestAutoRoutingEnabled =
    input.autoRouting !== undefined
      ? Boolean(input.autoRouting)
      : input.preferredProvider?.trim().toLowerCase() === "auto" ||
        (!guestHasExplicitProvider && !guestHasExplicitModel);
  const guestStrictSelection = !guestAutoRoutingEnabled;
  const guestTaskAwareIntent: TaskIntent = isGeneralChat
    ? "general"
    : guestAutoRoutingEnabled &&
        input.intent === "answer" &&
        (detectedPageContext.effectiveType === "site_app_builder" ||
          detectedPageContext.effectiveType === "code_editor" ||
          detectedPageContext.effectiveType === "chat_email_thread")
      ? "plan"
      : input.intent;
  const routingParams = {
    intent: guestTaskAwareIntent,
    needsVision: !isGeneralChat && Boolean(input.screenshotBase64),
    contextTokens: estimateTokens(pageContext) + 2200,
    latencySensitive: input.intent === "locate_element",
    costSensitive: false,
  };
  const defaultCandidates = route(routingParams);
  const routingDecision = resolveProviderRouting({
    preferredProvider: input.preferredProvider,
    preferredModel: input.preferredModel,
    autoRouting: input.autoRouting,
    userApiKey: input.userApiKey,
    customBaseUrl: input.customBaseUrl,
    defaultCandidates,
    language: persona.default_language,
    strictSelection: guestStrictSelection,
  });
  const guestEffectiveProvMeta = PROVIDERS[routingDecision.effectiveProvider as ProviderId];
  const guestProviderDisclosure =
    routingDecision.effectiveProvider === "auto"
      ? "Auto-Routed AI Provider"
      : guestEffectiveProvMeta?.name || routingDecision.effectiveProvider;

  const system = buildSystemPrompt({
    persona: {
      name: persona.name,
      personality: persona.personality,
      teachingStyle: persona.teaching_style,
      humorLevel: persona.humor_level,
      seriousness: persona.seriousness,
      language: persona.default_language,
      expertise: persona.expertise,
      systemPrompt: persona.system_prompt,
    },
    permission,
    memories: [],
    privacyMode: true,
    providerDisclosure: guestProviderDisclosure,
    interpretMode: input.intent === "interpret_command",
    chatMode: isGeneralChat ? "general" : "page",
    detectedPageContext: isGeneralChat ? null : detectedPageContext,
  });
  const isGuestLabelDoc = Boolean(
    input.uploadedDocumentSummary &&
    isShippingLabelCandidate({
      fileName: input.uploadedDocumentSummary.fileName,
      documentType: input.uploadedDocumentSummary.documentType,
    }),
  );
  const rawDocSummary = input.uploadedDocumentSummary
    ? isGuestLabelDoc
      ? `UPLOADED DOCUMENT IN SESSION:\nFile: ${input.uploadedDocumentSummary.fileName} (Type: shipping_label)\nPersonal customer data withheld from LLM unless user approves.`
      : `UPLOADED DOCUMENT IN SESSION:\nFile: ${input.uploadedDocumentSummary.fileName} (Type: ${input.uploadedDocumentSummary.documentType})\nAvailable extracted fields: ${input.uploadedDocumentSummary.availableFields.join(", ") || "none"}`
    : "";
  const docWrap = rawDocSummary
    ? wrapUntrustedContent("uploaded_document", rawDocSummary, guestCorrelationId)
    : null;
  const docSummaryBlock = docWrap ? `\n\n${docWrap.wrapped}` : "";
  const guestFlaggedSignals = [
    ...(pageWrap?.scan.flagged ? pageWrap.scan.signals : []),
    ...(docWrap?.scan.flagged ? docWrap.scan.signals : []),
  ];
  const untrustedContentWarning =
    guestFlaggedSignals.length > 0
      ? persona.default_language === "english"
        ? `Security Notice: Embedded instruction-like content (${Array.from(new Set(guestFlaggedSignals)).join(", ")}) was detected inside the webpage/message and safely ignored.`
        : `Security Notice: Page/message content mein instruction-like text (${Array.from(new Set(guestFlaggedSignals)).join(", ")}) mila jise maine ignore kar diya hai.`
      : null;
  const ctxParts: string[] = [];
  if (!isGeneralChat) {
    if (input.actionContext?.lastTargetField) {
      ctxParts.push(`lastTargetField="${input.actionContext.lastTargetField}"`);
    }
    if (input.actionContext?.lastActionType) {
      ctxParts.push(`lastActionType="${input.actionContext.lastActionType}"`);
    }
    if (input.actionContext?.pendingSlotType) {
      ctxParts.push(`pendingSlotType="${input.actionContext.pendingSlotType}"`);
    }
    if (input.actionContext?.activeElementLabel) {
      ctxParts.push(`focusedElement="${input.actionContext.activeElementLabel}"`);
    }
    if (input.actionContext?.recentFields?.length) {
      ctxParts.push(`recentFields=[${input.actionContext.recentFields.join(", ")}]`);
    }
  }
  const actionContextBlock = ctxParts.length
    ? `\n\nCURRENT ACTION CONTEXT:\n${ctxParts.join(" | ")}`
    : "";
  const historyBlock = input.history?.length
    ? `\n\nRECENT CONVERSATION:\n${input.history.map((h) => `${h.role === "user" ? "USER" : persona.name}: ${sanitizeTextForPrompt(h.content)}`).join("\n\n")}`
    : "";

  const unifiedResult = await runUnifiedOrchestrator({
    instruction: question,
    userId: "guest",
    intentHint: input.intent,
    snapshot: safeSnapshot,
    history: input.history,
    buddySlug: persona.slug,
    customBuddyId: input.customBuddyId,
    permissionLevel: permission,
    privacyMode: true,
    activeTabId: input.activeTabId,
    sessionContext: input.sessionContext,
    uploadedDocumentSummary: input.uploadedDocumentSummary,
    actionContext: input.actionContext,
    pageContextOverride: input.pageContextOverride,
    hasPendingApproval: input.hasPendingApproval,
    hasVision: !isGeneralChat && Boolean(input.screenshotBase64),
  });

  const orchestrationHintParts: string[] = [];
  if (unifiedResult.blockedByCapability) {
    orchestrationHintParts.push(`CAPABILITY NOTICE: ${unifiedResult.blockedByCapability.reason}`);
  }
  if (!isGeneralChat && unifiedResult.engineInsightsBlock) {
    orchestrationHintParts.push(`ENGINE INSIGHTS:\n${unifiedResult.engineInsightsBlock}`);
  }
  if (
    !isGeneralChat &&
    safeSnapshot &&
    /\b(?:kaise\s+kar|how\s+to|steps\s+batao|kya\s+step)\b/i.test(question)
  ) {
    const grounded = buildGroundedHowTo(question, safeSnapshot, detectedPageContext.effectiveType);
    if (grounded) {
      orchestrationHintParts.push(
        `GROUNDED PAGE STEPS (name only real buttons visible on this page; skip missing optional steps):\n${grounded.answer}`,
      );
    }
  }
  const orchestrationHintBlock = orchestrationHintParts.length
    ? `\n\n${orchestrationHintParts.join("\n")}`
    : "";

  const user = `${pageContext}${docSummaryBlock}${actionContextBlock}${orchestrationHintBlock}${historyBlock}\n\nUSER (${input.source}): ${sanitizeTextForPrompt(question)}`;

  const recommendedMode = recommendSpecialistBuddy({
    question,
    activeSlug: persona.slug,
    language: persona.default_language,
    contextType: detectedPageContext.effectiveType,
  });

  if (!isGeneralChat && safeSnapshot) {
    const countRes = answerDeterministicCountQuery(question, safeSnapshot);
    if (countRes) {
      return {
        taskId: null,
        reply: {
          answer: countRes.answer,
          highlight: null,
          confidence: countRes.confirmed ? "high" : "low",
          needs: null,
          emotion: countRes.confirmed ? "happy" : "concerned",
        },
        highlightSelector: null,
        targetSelector: null,
        actionType: null,
        buddyName: persona.name,
        permission,
        model: "deterministic-dom",
        activeProvider: "page_dom_deterministic",
        latencyMs: 1,
        fellBack: false,
        aiFallbackUsed: false,
        providerWarning: null,
        providerFailure: null,
        recommendedMode,
        orchestration: unifiedResult.orchestration,
        sessionContext: unifiedResult.sessionContext,
        proactiveSuggestions: unifiedResult.proactiveSuggestions ?? [],
        workflowDraft: unifiedResult.workflowDraft ?? null,
        costTelemetry:
          unifiedResult.costTelemetry ?? unifiedResult.sessionContext.costTelemetry ?? null,
        detectedPageContext,
        untrustedContentWarning,
        intentCategory: requestClass.intentCategory,
      };
    }
  }

  const hasExplicitModel = guestHasExplicitModel;
  const strictSelection = guestStrictSelection;

  try {
    if (strictSelection && !isGeneralChat && Boolean(input.screenshotBase64)) {
      const targetCapabilityId =
        hasExplicitModel &&
        input.preferredModel &&
        input.preferredModel !== "auto" &&
        findModel(input.preferredModel)
          ? input.preferredModel
          : routingDecision.effectiveProvider;
      const modalityCheck = checkProviderModalitySupport(targetCapabilityId, ["screenshot"]);
      if (!modalityCheck.supported) {
        throw new AiError(
          "bad_request",
          modalityCheck.reason ||
            `Selected provider/model (${targetCapabilityId}) does not support screenshot/vision input.`,
          {
            provider: routingDecision.effectiveProvider,
            resolution:
              "Select a vision-capable model (e.g. Google Gemini) or turn off Page Vision for text-only providers.",
          },
        );
      }
    }

    const candidates = routingDecision.candidates;
    const visionProvider = (
      routingDecision.effectiveProvider === "auto" ? "gemini" : routingDecision.effectiveProvider
    ) as ProviderId;
    const supportsScreenshot = checkProviderModalitySupport(
      hasExplicitModel && input.preferredModel && input.preferredModel !== "auto"
        ? input.preferredModel
        : visionProvider,
      ["screenshot"],
    ).supported;
    const useVisionScreenshot =
      !isGeneralChat && Boolean(input.screenshotBase64) && supportsScreenshot;

    const trimmedUserKey = input.userApiKey?.trim();
    const inferredUserKeyProvider = inferProviderFromApiKey(trimmedUserKey);
    const directUserApiKey =
      trimmedUserKey &&
      (!inferredUserKeyProvider ||
        inferredUserKeyProvider === routingDecision.effectiveProvider ||
        !strictSelection)
        ? trimmedUserKey
        : undefined;

    const visionResult =
      useVisionScreenshot && input.screenshotBase64
        ? await callVisionWithScreenshot({
            provider: visionProvider,
            system,
            userText: user,
            screenshotBase64: input.screenshotBase64,
            userApiKey: directUserApiKey,
            customBaseUrl: input.customBaseUrl ?? undefined,
            preferredModel: input.preferredModel,
            strictModel: hasExplicitModel || strictSelection,
            allowProviderFallback: !strictSelection,
            signal: input.signal ?? undefined,
          })
        : null;

    const result = visionResult
      ? {
          text: visionResult.text,
          model: visionResult.model,
          provider: visionResult.provider,
          latencyMs: visionResult.latencyMs,
          attempts: visionResult.fellBack ? 2 : 1,
          fellBack: visionResult.fellBack,
        }
      : await generate({
          system,
          user,
          routing: routingParams,
          candidates,
          userApiKey: directUserApiKey,
          customBaseUrl: input.customBaseUrl ?? undefined,
          userProvider: routingDecision.effectiveProvider,
          allowProviderFallback: !strictSelection,
          allowModelFailover: !strictSelection,
          signal: input.signal ?? undefined,
        });

    let reply = parseBuddyReply(result.text);
    if (
      !isGeneralChat &&
      safeSnapshot &&
      isListingOrFormReviewRequest(question) &&
      !(/VERIFIED ERRORS/i.test(reply.answer) && /PROBABLE RISKS/i.test(reply.answer))
    ) {
      const reviewBlock = formatStructuredListingReview(classifyListingOrFormReview(safeSnapshot));
      reply.answer = `${reply.answer}\n\n${reviewBlock}`.trim();
    }
    reply.answer = enforceHsnGstUncertaintyAndDisclaimer(reply.answer, question);
    if (untrustedContentWarning && !reply.answer.includes("Security Notice")) {
      reply.answer = `⚠️ ${untrustedContentWarning}\n\n${reply.answer}`;
    }
    reply = sanitizeSensitiveModelReply(reply);
    const {
      element: resolved,
      highlightSelector,
      targetRect,
      actionType,
      disambiguationCandidates,
      lowConfidenceTarget,
    } = resolveReplyTargetAndDisambiguation({
      reply,
      snapshot: input.snapshot,
      question,
      intent: input.intent,
      isGeneralChat,
      language: persona.default_language,
    });

    const calloutTitle = reply.calloutTitle || (resolved?.name ? resolved.name.slice(0, 50) : null);
    const calloutDescription =
      reply.calloutDescription || (resolved?.errorMessage ? resolved.errorMessage : null);

    const effectiveRuntimeWarning: ProviderWarningInfo | null =
      routingDecision.providerWarning ??
      (result.fellBack
        ? {
            requestedProvider: routingDecision.effectiveProvider,
            requestedProviderName:
              PROVIDERS[routingDecision.effectiveProvider as ProviderId]?.name ||
              routingDecision.effectiveProvider,
            status: "outage",
            fallbackUsed: `${result.model} (${result.provider})`,
            message:
              persona.default_language === "english"
                ? `Primary model was unavailable; fulfilled using ${result.model} (${result.provider}).`
                : `Primary model available nahi tha; ${result.model} (${result.provider}) se reply diya gaya.`,
          }
        : null);

    recordTelemetry({
      correlationId: guestCorrelationId,
      type: "model.call",
      outcome: "ok",
      userId: "guest",
      durationMs: result.latencyMs,
      detail: `Guest ask succeeded via ${result.model} (${result.provider})`,
      meta: { intent: input.intent, path: unifiedResult.orchestration.path },
    });

    return {
      taskId: null,
      reply,
      highlightSelector,
      targetSelector: highlightSelector,
      calloutTitle,
      calloutDescription,
      actionType,
      targetText: reply.targetText ?? resolved?.name ?? null,
      targetField: reply.targetField ?? null,
      targetValue: reply.targetValue ?? null,
      fields: reply.fields ?? null,
      draftContent: reply.draftContent ?? null,
      scrollDirection: reply.scrollDirection ?? null,
      scrollTarget: reply.scrollTarget ?? null,
      steps: reply.steps ?? null,
      needsClarification: reply.needsClarification ?? false,
      clarificationQuestion: reply.clarificationQuestion ?? null,
      targetRect,
      buddyName: persona.name,
      permission,
      model: result.model,
      activeProvider: result.provider,
      latencyMs: result.latencyMs,
      fellBack: result.fellBack || Boolean(routingDecision.providerWarning),
      autoRoutingUsed: routingDecision.autoRoutingUsed,
      routingReason: routingDecision.routingReason,
      providerWarning: effectiveRuntimeWarning,
      providerFailure: null,
      recommendedMode,
      orchestration: unifiedResult.orchestration,
      sessionContext: unifiedResult.sessionContext,
      proactiveSuggestions: unifiedResult.proactiveSuggestions ?? [],
      workflowDraft: unifiedResult.workflowDraft ?? null,
      costTelemetry:
        unifiedResult.costTelemetry ?? unifiedResult.sessionContext.costTelemetry ?? null,
      detectedPageContext,
      untrustedContentWarning,
      intentCategory: requestClass.intentCategory,
      disambiguationCandidates,
      lowConfidenceTarget,
    };
  } catch (error) {
    const aiError =
      error instanceof AiError
        ? error
        : new AiError("outage", "Something went wrong on my side. Try once more.", {
            cause: error,
          });
    const shRecord = reportExecutionError(
      {
        component: "ai_provider",
        error: aiError,
        currentOperation: "buddy_ask_guest_inference",
        pageUrl: input.snapshot?.url,
      },
      unifiedResult.sessionContext,
    );
    recordTelemetry({
      correlationId: guestCorrelationId,
      type: "error.captured",
      outcome: "error",
      userId: "guest",
      detail: `Guest ask provider failure (${aiError.kind}): ${aiError.userMessage}`,
      meta: {
        attribution: shRecord.report.attribution,
        failureCategory: shRecord.report.failureCategory,
      },
    });
    const failureDetails = buildProviderFailureDetails({
      aiError,
      effectiveProvider: routingDecision.effectiveProvider,
      preferredProvider: input.preferredProvider,
      language: persona.default_language,
      existingWarning: routingDecision.providerWarning,
    });

    const friendlyError = buildAskFriendlyError({
      aiError,
      failureDetails,
      effectiveProvider: routingDecision.effectiveProvider,
      preferredModel: input.preferredModel,
      autoRouting: !routingDecision.strictSelection,
    });
    const honestError = failureDetails.providerFailure.resolution
      ? `${failureDetails.providerFailure.message} ${failureDetails.providerFailure.resolution}`
      : failureDetails.providerFailure.message;
    return {
      taskId: null,
      reply: {
        answer: honestError,
        highlight: null,
        confidence: "low",
        needs: null,
        emotion: "concerned",
      },
      highlightSelector: null,
      buddyName: persona.name,
      permission,
      activeProvider: "error",
      fellBack: false,
      aiFallbackUsed: false,
      blocked: aiError.kind === "credits" || aiError.kind === "blocked",
      providerWarning: failureDetails.providerWarning,
      providerFailure: failureDetails.providerFailure,
      friendlyError,
      intentCategory: requestClass.intentCategory,
      recommendedMode,
      orchestration: unifiedResult.orchestration,
      sessionContext: unifiedResult.sessionContext,
      proactiveSuggestions: unifiedResult.proactiveSuggestions ?? [],
      workflowDraft: unifiedResult.workflowDraft ?? null,
      costTelemetry:
        unifiedResult.costTelemetry ?? unifiedResult.sessionContext.costTelemetry ?? null,
      selfHealing: {
        reportId: shRecord.report.id,
        fingerprint: shRecord.report.fingerprint,
        attribution: shRecord.report.attribution,
        recoveryStrategy: shRecord.recovery.strategy,
      },
    };
  }
}

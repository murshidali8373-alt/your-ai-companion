/**
 * Smart Intent Classifier for AI Buddy.
 * Separates independent general chatbot questions from active-page analysis and browser automation commands,
 * while supporting seamless chat-to-action transitions within the same conversation.
 */

import { classifyPageContext, type PageContextType } from "@/shared/page-context-classifier";
import type { PageSnapshot } from "@/shared/page-snapshot";

export type RequestCategory =
  "general_chat" | "page_analysis" | "browser_action" | "mixed_reason_and_action";

export type IntentCategory = "chat" | "explain" | "act" | "mixed";

export function toIntentCategory(category: RequestCategory): IntentCategory {
  switch (category) {
    case "general_chat":
      return "chat";
    case "page_analysis":
      return "explain";
    case "browser_action":
      return "act";
    case "mixed_reason_and_action":
      return "mixed";
  }
}

export interface ClassifyRequestContext {
  snapshot?: { url?: string; title?: string } | PageSnapshot | null;
  history?: Array<{ role: string; content: string }> | null;
  intentHint?: string | null;
  detachPage?: boolean;
  hasPendingSlot?: boolean;
  hasPendingDisambiguation?: boolean;
  hasActiveFormSession?: boolean;
  hasPendingApproval?: boolean;
  detectedContextType?: PageContextType | null;
}

export interface RequestClassification {
  category: RequestCategory;
  intentCategory: IntentCategory;
  includePageContext: boolean;
  reason: string;
}

const EXPLICIT_ACTION_RE =
  /(?:\b(?:click|press|tap|dabao|daba\s*do|open|kholo|khol\s*do|find|locate|where\s+is|kahan\s+hai|kaha\s+hai|kidhar|point\s+(?:to|at|karo)|highlight|fill|bharo|bhar\s*do|daalo|daal\s*do|dalo|type\s+(?:karo|kro|in|into|here)|likho|likh\s*do|scroll|neeche\s+jao|upar\s+jao|download|select|choose|tick|check|uncheck|submit|sbmit|send|bhej\s*do|bhejo|navigate|go\s+to|search\s+(?:on|par|pe|for)|dhundo|dhoondho|khojo|next\s+field|agla\s+field|doosre\s+wale|dusre\s+wale|alternate\s+method|doosre\s+method|dusre\s+method|login\s+(?:karwao|karwa\s*do)|account\s+(?:banao|bana\s*do)|process\s+(?:start|shuru))\b|(?:भेजो|खोलो|खोजो|ढूंढो|लिखो|डालो|भरो|सबमिट|दबाओ))/i;

const EXPLICIT_PAGE_REF_RE =
  /(?:\b(?:this\s+page|current\s+page|active\s+page|this\s+webpage|webpage|website\s+par|is\s+page|ye\s+page|yeh\s+page|page\s+(?:par|pe|pr|mein|me|kya|explain|summary|summarize|overview|errors?|issues?|alerts?|headings?|links?|buttons?|forms?|tables?)|on\s+this\s+screen|screen\s+(?:par|pe)|visible\s+(?:here|on\s+page)|is\s+form|ye\s+form|this\s+form|these\s+products?|this\s+product|ye\s+product|in\s+dono|compare\s+these|these\s+items|is\s+table|this\s+table|duplicate\s+entries|rto\s+orders?|orders?\s+tab|is\s+button|this\s+button|is\s+field|ismein|isme|isko|yahan|yaha|here\s+on|ord-\d+|is\s+thread|this\s+thread|this\s+email|ye\s+email|is\s+portal|this\s+portal|this\s+builder|ye\s+builder)\b)/i;

const GENERAL_KNOWLEDGE_RE =
  /^(?:hi+|hello+|hey+|namaste|pranam|hola|how\s+are\s+you|kaise\s+ho|kya\s+haal|what\s+is|who\s+(?:is|was|are|were)|explain|define|tell\s+me\s+about|write\s+(?:a|an|me)?|draft\s+(?:a|an)?|give\s+me|suggest|compare\s+(?!these\b|this\b)|difference\s+between|how\s+(?:does|do|to|can\s+i)|why\s+(?:is|do|does|are)|translate|summarize\s+(?!this\s+page|the\s+page)|matlab\s+kya|kya\s+hota\s+hai|kya\s+hai\b)/i;

function classifyResult(
  category: RequestCategory,
  includePageContext: boolean,
  reason: string,
): RequestClassification {
  return {
    category,
    intentCategory: toIntentCategory(category),
    includePageContext,
    reason,
  };
}

export function classifyUserRequest(
  rawQuestion: string,
  ctx: ClassifyRequestContext = {},
): RequestClassification {
  const question = String(rawQuestion || "").trim();
  const qLower = question.toLowerCase();

  if (ctx.detachPage || ctx.intentHint === "general") {
    return classifyResult(
      "general_chat",
      false,
      ctx.detachPage ? "page_vision_off" : "explicit_general_intent",
    );
  }

  if (
    ctx.hasPendingSlot ||
    ctx.hasPendingDisambiguation ||
    ctx.hasActiveFormSession ||
    ctx.hasPendingApproval
  ) {
    return classifyResult("browser_action", true, "active_conversational_task_state");
  }

  if (
    ctx.intentHint === "interpret_command" ||
    ctx.intentHint === "browser_action" ||
    ctx.intentHint === "plan" ||
    ctx.intentHint === "locate_element"
  ) {
    return classifyResult("browser_action", true, `intent_hint_${ctx.intentHint}`);
  }

  if (ctx.intentHint === "explain_page" || ctx.intentHint === "visual_inspect") {
    return classifyResult("page_analysis", true, `intent_hint_${ctx.intentHint}`);
  }

  const effectiveContext: PageContextType =
    ctx.detectedContextType ??
    (ctx.snapshot && "forms" in ctx.snapshot
      ? classifyPageContext(ctx.snapshot as PageSnapshot).effectiveType
      : "unknown");

  const hasExplicitAction = EXPLICIT_ACTION_RE.test(qLower);
  const hasExplicitPageRef = EXPLICIT_PAGE_REF_RE.test(qLower);

  // Pure casual greetings/small talk must stay "chat" even on work surfaces
  if (
    !hasExplicitAction &&
    !hasExplicitPageRef &&
    /^(?:hi+|hello+|hey+|namaste|pranam|hola|how\s+are\s+you|kaise\s+ho|kya\s+haal|thanks|thank\s+you|shukriya|good\s+(?:morning|afternoon|evening|night))[.!?\s]*$/i.test(
      qLower,
    )
  ) {
    return classifyResult("general_chat", false, "small_talk_greeting");
  }

  // Pure page explanation requests (without action/draft/form-guidance verbs) should return "explain"
  if (
    !hasExplicitAction &&
    hasExplicitPageRef &&
    /\b(?:explain|summarize|summary|overview|describe|samjhao|batao)\b/i.test(qLower) &&
    !/\b(?:draft|reply|send|fill|bhar|bhej|likh|prompt|build|banao|create|fix|edit|write|type|click|open|dikhao|point|highlight|step|guide|next|otp|captcha|login)\b/i.test(
      qLower,
    )
  ) {
    return classifyResult("page_analysis", true, "page_explanation_request");
  }

  // Context-grounded Scenario A-E requests on live interactive work surfaces must NOT drop snapshot!
  const isWorkSurfaceGoal =
    effectiveContext !== "unknown" &&
    ((effectiveContext === "site_app_builder" &&
      /\b(?:website|app|prompt|build|create|banwani|banao|design|preview|generate|iska|isko)\b/i.test(
        qLower,
      )) ||
      (effectiveContext === "ai_chat_interface" &&
        /\b(?:ask|prompt|question|poochh?[oa]?|puchh?[oa]?|compar(?:e|ison)|send|bhej|likh|summarize|samjhao|jawab|answer|reply)\b/i.test(
          qLower,
        )) ||
      (effectiveContext === "chat_email_thread" &&
        /\b(?:reply|draft|email|message|thread|mail|jawab|bhej|likh|summarize|read|padho)\b/i.test(
          qLower,
        )) ||
      ((effectiveContext === "government_tax_portal" ||
        effectiveContext === "seller_listing_panel" ||
        effectiveContext === "code_editor" ||
        effectiveContext === "generic_form") &&
        /\b(?:field|form|next|step|otp|captcha|login|gst|aadhaar|pan|listing|order|sku|file|code|pr|error|explain|guide|batao|samjhao|check|review)\b/i.test(
          qLower,
        )));

  if (isWorkSurfaceGoal) {
    return classifyResult("mixed_reason_and_action", true, `context_grounded_${effectiveContext}`);
  }

  // Mixed queries: e.g., "Compare these two products and pick the better one" or "Explain this error and fix the field"
  if (
    hasExplicitPageRef &&
    (/\b(?:compare|better|recommend|suggest|difference|why|explain|advice|best)\b/i.test(qLower) ||
      hasExplicitAction)
  ) {
    return classifyResult(
      hasExplicitAction ? "mixed_reason_and_action" : "page_analysis",
      true,
      hasExplicitAction ? "page_ref_plus_action" : "page_ref_plus_reasoning",
    );
  }

  if (hasExplicitAction) {
    // Distinguish general writing ("write an email", "explain GST", "write a python script") from browser actions
    const isCreativeWritingOnly =
      /\b(?:write|draft|compose)\s+(?:a|an|me)?\s*(?:professional\s+)?(?:email|letter|essay|poem|story|post|caption|code|script|sql|function|message|reply|bio)\b/i.test(
        qLower,
      ) &&
      !hasExplicitPageRef &&
      effectiveContext !== "chat_email_thread" &&
      effectiveContext !== "site_app_builder" &&
      effectiveContext !== "ai_chat_interface";
    if (!isCreativeWritingOnly) {
      return classifyResult("browser_action", true, "explicit_browser_action_verb");
    }
  }

  if (hasExplicitPageRef) {
    return classifyResult("page_analysis", true, "explicit_page_reference");
  }

  // Short deictic follow-ups when previous assistant turn was clearly about the page/action
  const lastAssistant = Array.isArray(ctx.history)
    ? [...ctx.history].reverse().find((h) => h.role === "assistant")?.content || ""
    : "";
  const isFollowUpDeictic =
    /^(?:and\s+)?(?:ab|now|then|uske\s+baad|next|what\s+about\s+that|why\s+is\s+it|how\s+to\s+fix\s+it|is\s+that\s+good)\b/i.test(
      qLower,
    );
  const prevWasPageGrounded =
    Boolean(lastAssistant) &&
    /\b(?:highlighted|clicked|filled|orders?\s+tab|active\s+page|form\s+field|selector|element)\b/i.test(
      lastAssistant,
    );

  if (isFollowUpDeictic && prevWasPageGrounded) {
    return classifyResult("mixed_reason_and_action", true, "page_grounded_followup");
  }

  if (GENERAL_KNOWLEDGE_RE.test(qLower) || !hasExplicitPageRef) {
    return classifyResult("general_chat", false, "independent_general_question");
  }

  return classifyResult("general_chat", false, "default_general_chat");
}

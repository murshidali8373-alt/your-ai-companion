/**
 * GENERIC LIVE-PAGE CONTEXT CLASSIFIER (Task 1)
 *
 * Classifies any webpage into one of 8 universal work contexts strictly from
 * DOM/URL/title/form/control signals — never from hardcoded brand/site names.
 * Supports explicit user override when the user corrects Buddy in the side panel.
 */

import type { PageSnapshot } from "./page-snapshot";

export type PageContextType =
  | "seller_listing_panel"
  | "government_tax_portal"
  | "chat_email_thread"
  | "ai_chat_interface"
  | "site_app_builder"
  | "code_editor"
  | "generic_form"
  | "unknown";

export interface PageContextLabelInfo {
  type: PageContextType;
  labelEn: string;
  labelHi: string;
  shortTag: string;
}

export const PAGE_CONTEXT_LABELS: Record<PageContextType, PageContextLabelInfo> = {
  seller_listing_panel: {
    type: "seller_listing_panel",
    labelEn: "Seller / Listing Panel",
    labelHi: "seller / listing panel",
    shortTag: "Seller Panel",
  },
  government_tax_portal: {
    type: "government_tax_portal",
    labelEn: "Government / Tax Portal",
    labelHi: "government / tax portal",
    shortTag: "Gov / Tax Portal",
  },
  chat_email_thread: {
    type: "chat_email_thread",
    labelEn: "Chat / Email Thread",
    labelHi: "chat / email thread",
    shortTag: "Chat / Email",
  },
  ai_chat_interface: {
    type: "ai_chat_interface",
    labelEn: "AI Chat Interface",
    labelHi: "AI chat interface",
    shortTag: "AI Chat",
  },
  site_app_builder: {
    type: "site_app_builder",
    labelEn: "Website / App Builder",
    labelHi: "website / app builder",
    shortTag: "Site / App Builder",
  },
  code_editor: {
    type: "code_editor",
    labelEn: "Code Editor / Repository",
    labelHi: "code editor / repository",
    shortTag: "Code / Repo",
  },
  generic_form: {
    type: "generic_form",
    labelEn: "Generic Form",
    labelHi: "form page",
    shortTag: "Form",
  },
  unknown: {
    type: "unknown",
    labelEn: "General Webpage",
    labelHi: "general webpage",
    shortTag: "General",
  },
};

export interface DetectedPageContext {
  detectedType: PageContextType;
  effectiveType: PageContextType;
  overriddenByUser: boolean;
  confidence: "high" | "medium" | "low";
  labelEn: string;
  labelHi: string;
  bannerTextHi: string;
  bannerTextEn: string;
  signals: string[];
  hasLoginOrOtpOrCaptcha: boolean;
  hasPasswordOrOtpField: boolean;
  recommendedActionMode:
    "draft_fill_send" | "explain_point_guide" | "form_fill_assist" | "extract_review" | "general";
}

function collectSignalsText(snapshot: PageSnapshot) {
  const url = String(snapshot.url || "");
  const title = String(snapshot.title || "");
  const text = String(snapshot.text || "");
  const headings = (snapshot.headings || []).map((h) => h.name || "").join(" ");
  const formText = (snapshot.forms || [])
    .map((f) => [f.name, f.placeholder, f.ariaLabel, f.role, f.tag].filter(Boolean).join(" "))
    .join(" ");
  const controlText = (snapshot.controls || [])
    .map((c) => [c.name, c.ariaLabel, c.role, c.tag, c.title].filter(Boolean).join(" "))
    .join(" ");
  const alertText = (snapshot.alerts || []).map((a) => a.name || "").join(" ");
  const combined = `${url}\n${title}\n${headings}\n${formText}\n${controlText}\n${text.slice(0, 3500)}`;

  return {
    url: url.toLowerCase(),
    title: title.toLowerCase(),
    headings: headings.toLowerCase(),
    formText: formText.toLowerCase(),
    controlText: controlText.toLowerCase(),
    alertText: alertText.toLowerCase(),
    text: text.slice(0, 4000).toLowerCase(),
    combined: combined.toLowerCase(),
  };
}

export function isValidPageContextType(val: unknown): val is PageContextType {
  return typeof val === "string" && val in PAGE_CONTEXT_LABELS;
}

export function buildContextBannerText(
  effectiveType: PageContextType,
  language: "hinglish" | "english" = "hinglish",
): string {
  const info = PAGE_CONTEXT_LABELS[effectiveType] ?? PAGE_CONTEXT_LABELS.unknown;
  return language === "english"
    ? `I understand this page as ${info.labelEn}`
    : `Main yeh page ${info.labelHi} jaisa samajh raha hoon`;
}

/**
 * Pure signal-based page context classifier.
 * Deliberately relies on structural UI/DOM signals rather than brand/site names.
 */
export function classifyPageContext(
  snapshot: PageSnapshot | null | undefined,
  userOverride?: PageContextType | null,
): DetectedPageContext {
  const validOverride = isValidPageContextType(userOverride) ? userOverride : null;

  if (!snapshot) {
    const effective = validOverride ?? "unknown";
    const info = PAGE_CONTEXT_LABELS[effective];
    return {
      detectedType: "unknown",
      effectiveType: effective,
      overriddenByUser: Boolean(validOverride),
      confidence: "low",
      labelEn: info.labelEn,
      labelHi: info.labelHi,
      bannerTextHi: buildContextBannerText(effective, "hinglish"),
      bannerTextEn: buildContextBannerText(effective, "english"),
      signals: validOverride ? ["user_override"] : [],
      hasLoginOrOtpOrCaptcha: false,
      hasPasswordOrOtpField: false,
      recommendedActionMode: "general",
    };
  }

  const s = collectSignalsText(snapshot);
  const forms = snapshot.forms || [];
  const controls = snapshot.controls || [];
  const hasTextareaOrRichInput =
    forms.some(
      (f) =>
        f.role === "textarea" ||
        f.tag === "textarea" ||
        f.controlFramework === "contenteditable" ||
        f.controlFramework === "prosemirror" ||
        f.controlFramework === "quill",
    ) || Boolean(snapshot.richTextEditors?.length);

  const hasSendOrSubmitControl = controls.some((c) =>
    /\b(?:send|submit|post|reply|bhejo|run|generate|build|ask)\b/i.test(
      `${c.name || ""} ${c.ariaLabel || ""} ${c.title || ""}`,
    ),
  );

  const hasPasswordOrOtpField = forms.some(
    (f) =>
      f.sensitive ||
      /\b(?:password|passwd|otp|one[\s_-]?time|pin|cvv|captcha|verification\s*code)\b/i.test(
        `${f.name || ""} ${f.placeholder || ""} ${f.ariaLabel || ""}`,
      ),
  );

  const hasLoginOrOtpOrCaptcha =
    hasPasswordOrOtpField ||
    /\b(?:enter\s+otp|verify\s+otp|resend\s+otp|captcha|security\s+code|enter\s+captcha|sign\s*in\s+to\s+continue|mobile\s+otp|aadhaar\s+otp|login\s+with\s+otp)\b/i.test(
      s.combined,
    );

  // Score each context type purely by structural & domain signals
  const scores: Record<
    Exclude<PageContextType, "generic_form" | "unknown">,
    { score: number; signals: string[] }
  > = {
    government_tax_portal: { score: 0, signals: [] },
    seller_listing_panel: { score: 0, signals: [] },
    site_app_builder: { score: 0, signals: [] },
    chat_email_thread: { score: 0, signals: [] },
    ai_chat_interface: { score: 0, signals: [] },
    code_editor: { score: 0, signals: [] },
  };

  // 1. Government / Tax Portal signals (structural portal cues, tax/ID fields, no brand reliance)
  if (/\.gov(?:\.[a-z]{2})?\b|\/e-?filing\b|\/taxpayer\b|\/citizen\b/i.test(s.url)) {
    scores.government_tax_portal.score += 3;
    scores.government_tax_portal.signals.push("gov_portal_url");
  }
  if (
    /\b(?:gstin|gstr[-\s]?\d|taxpayer|challan|arn\b|assessment\s*year|financial\s*year|return\s*filing|e-?way\s*bill|aadhaar|uidai|enrolment\s*id|pan\s*number|tan\b|passport\s*seva|driving\s*licen[cs]e|parivahan)\b/i.test(
      s.combined,
    )
  ) {
    scores.government_tax_portal.score += 3;
    scores.government_tax_portal.signals.push("tax_or_citizen_id_fields");
  }
  if (
    /\b(?:ministry\s+of|government\s+of|official\s+portal|verify\s+captcha|digilocker|portal\s+login)\b/i.test(
      s.combined,
    )
  ) {
    scores.government_tax_portal.score += 2;
    scores.government_tax_portal.signals.push("official_portal_cues");
  }

  // 2. Seller / Listing Panel signals
  if (
    /\b(?:sku|catalog|catalogue|inventory|sub[-\s]?order|shipment|ready\s+to\s+ship|dispatch|manifest|settlement|return\s+rate|rto|hsn\s*code|mrp|listing\s*(?:id|price|status))\b/i.test(
      s.combined,
    )
  ) {
    scores.seller_listing_panel.score += 3;
    scores.seller_listing_panel.signals.push("catalog_sku_order_signals");
  }
  if (
    /\b(?:seller\s*(?:panel|dashboard|hub|central)|supplier\s*panel|add\s*product|bulk\s*upload|orders?\s*tab|pending\s*orders?)\b/i.test(
      s.combined,
    )
  ) {
    scores.seller_listing_panel.score += 2;
    scores.seller_listing_panel.signals.push("seller_operations_controls");
  }

  // 3. Site / App Builder signals
  const hasBuilderPromptInput = forms.some((f) =>
    /\b(?:describe\s+(?:(?:your|the|a)\s+)?(?:app|website|site|ui|project)|build\s+(?:(?:an?|your|the)\s+)?(?:app|website|site|ui|landing\s+page)|what\s+(?:do\s+you\s+want|would\s+you\s+like)\s+to\s+build|enter\s+your\s+prompt|app\s+idea)\b/i.test(
      `${f.name || ""} ${f.placeholder || ""} ${f.ariaLabel || ""}`,
    ),
  );
  if (hasBuilderPromptInput) {
    scores.site_app_builder.score += 4;
    scores.site_app_builder.signals.push("app_builder_prompt_input");
  }
  if (
    /\b(?:preview|publish|deploy|live\s*preview|workspace|sandbox|generate\s+(?:app|site|website|ui|code)|visual\s*edit|build\s+(?:website|app)|(?:website|app)\s*(?:&\s*app\s*)?builder|export\s+code|components?)\b/i.test(
      `${s.controlText} ${s.headings} ${s.title}`,
    ) &&
    (hasTextareaOrRichInput || hasSendOrSubmitControl)
  ) {
    scores.site_app_builder.score += 3;
    scores.site_app_builder.signals.push("builder_preview_deploy_controls");
  }

  // 4. Chat / Email Thread signals
  const hasEmailHeaderSignals =
    /\b(?:subject|inbox|sent\s+mail|drafts|reply\s+all|forward|compose|cc\b|bcc\b|recipient|from:|to:)\b/i.test(
      `${s.formText} ${s.controlText} ${s.headings}`,
    );
  const hasThreadStructure =
    /\b(?:reply|replied|thread|unread|last\s+seen|typing|yesterday|today\s+at|sent\s+\d|message\s+history|conversation)\b/i.test(
      s.combined,
    ) &&
    (hasTextareaOrRichInput ||
      forms.some((f) =>
        /\b(?:reply|message|compose|write\s+a\s+message|type\s+a\s+message)\b/i.test(
          `${f.name || ""} ${f.placeholder || ""} ${f.ariaLabel || ""}`,
        ),
      ));
  if (hasEmailHeaderSignals) {
    scores.chat_email_thread.score += 3;
    scores.chat_email_thread.signals.push("email_compose_reply_headers");
  }
  if (hasThreadStructure) {
    scores.chat_email_thread.score += 2;
    scores.chat_email_thread.signals.push("thread_reply_input");
  }

  // 5. AI Chat Interface signals (prompt box + send/regenerate/stop/model cues, NOT email inbox or strong builder)
  const hasAiPromptField = forms.some((f) =>
    /\b(?:ask\s+anything|ask\s+(?:me|a\s+question)|message\s+assistant|prompt|type\s+your\s+question|chat\s+input|new\s+prompt)\b/i.test(
      `${f.name || ""} ${f.placeholder || ""} ${f.ariaLabel || ""}`,
    ),
  );
  const hasAiControlSignals =
    /\b(?:new\s+chat|regenerate|stop\s+generating|copy\s+response|reasoning|thinking|web\s+search|attach\s+files|choose\s+model|temporary\s+chat)\b/i.test(
      `${s.controlText} ${s.headings} ${s.title}`,
    );
  if (
    hasAiPromptField &&
    !hasEmailHeaderSignals &&
    !(scores.site_app_builder.score >= 4 && !hasAiControlSignals)
  ) {
    scores.ai_chat_interface.score += 3;
    scores.ai_chat_interface.signals.push("ai_prompt_input");
  }
  if (
    hasAiControlSignals &&
    (hasTextareaOrRichInput || hasSendOrSubmitControl) &&
    !hasEmailHeaderSignals
  ) {
    scores.ai_chat_interface.score += 3;
    scores.ai_chat_interface.signals.push("ai_chat_controls");
  }

  // 6. Code Editor / Repository signals
  if (
    /\b(?:pull\s+request|commits?|branch(?:es)?|diff|repository|code\s+review|issues|actions|source\s+control|terminal|console|file\s+explorer|package\.json|tsconfig|line\s+\d+)\b/i.test(
      `${s.controlText} ${s.headings} ${s.title} ${s.text.slice(0, 1500)}`,
    )
  ) {
    scores.code_editor.score += 3;
    scores.code_editor.signals.push("repo_or_editor_controls");
  }
  if (/\/(?:blob|tree|pull|commit|issues|editor|workspace)\b/i.test(s.url)) {
    scores.code_editor.score += 2;
    scores.code_editor.signals.push("code_path_structure");
  }

  // Pick strongest match
  let detectedType: PageContextType = "unknown";
  let bestScore = 0;
  let bestSignals: string[] = [];

  for (const [key, entry] of Object.entries(scores) as Array<
    [Exclude<PageContextType, "generic_form" | "unknown">, { score: number; signals: string[] }]
  >) {
    if (entry.score > bestScore) {
      bestScore = entry.score;
      detectedType = key;
      bestSignals = entry.signals;
    }
  }

  if (bestScore < 2) {
    if (forms.length >= 1) {
      detectedType = "generic_form";
      bestSignals = [`form_fields(${forms.length})`];
      bestScore = 2;
    } else {
      detectedType = "unknown";
      bestSignals = [];
    }
  }

  const effectiveType = validOverride ?? detectedType;
  const info = PAGE_CONTEXT_LABELS[effectiveType];
  const confidence: DetectedPageContext["confidence"] =
    bestScore >= 4 ? "high" : bestScore >= 2 ? "medium" : "low";

  let recommendedActionMode: DetectedPageContext["recommendedActionMode"] = "general";
  if (
    effectiveType === "site_app_builder" ||
    effectiveType === "ai_chat_interface" ||
    effectiveType === "chat_email_thread"
  ) {
    recommendedActionMode = "draft_fill_send";
  } else if (effectiveType === "government_tax_portal") {
    recommendedActionMode = "explain_point_guide";
  } else if (effectiveType === "generic_form") {
    recommendedActionMode = "form_fill_assist";
  } else if (effectiveType === "seller_listing_panel" || effectiveType === "code_editor") {
    recommendedActionMode = "extract_review";
  }

  return {
    detectedType,
    effectiveType,
    overriddenByUser: Boolean(validOverride && validOverride !== detectedType),
    confidence,
    labelEn: info.labelEn,
    labelHi: info.labelHi,
    bannerTextHi: buildContextBannerText(effectiveType, "hinglish"),
    bannerTextEn: buildContextBannerText(effectiveType, "english"),
    signals: validOverride ? [...bestSignals, `user_override:${validOverride}`] : bestSignals,
    hasLoginOrOtpOrCaptcha,
    hasPasswordOrOtpField,
    recommendedActionMode,
  };
}

export function isInteractiveWorkContext(contextType: PageContextType | null | undefined): boolean {
  return Boolean(contextType && contextType !== "unknown");
}

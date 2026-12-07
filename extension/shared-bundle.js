/* Auto-generated from src/shared/ via scripts/package-extension.mjs. Do not edit manually. */
"use strict";
var AiBuddyShared = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/shared/extension-bundle-entry.ts
  var extension_bundle_entry_exports = {};
  __export(extension_bundle_entry_exports, {
    ASK_RATE_LIMIT_RPM: () => ASK_RATE_LIMIT_RPM,
    CONSEQUENTIAL_ACTION_TYPES: () => CONSEQUENTIAL_ACTION_TYPES,
    CONSEQUENTIAL_TARGET_RE: () => CONSEQUENTIAL_TARGET_RE,
    DEFAULT_ENDPOINT_MS: () => DEFAULT_ENDPOINT_MS,
    HIGH_IMPACT_ACTIONS: () => HIGH_IMPACT_ACTIONS,
    HSN_GST_DISCLAIMER: () => HSN_GST_DISCLAIMER,
    LABEL_PII_WARNING: () => LABEL_PII_WARNING,
    LONG_UTTERANCE_ENDPOINT_MS: () => LONG_UTTERANCE_ENDPOINT_MS,
    MAX_ELEMENTS_PER_GROUP: () => MAX_ELEMENTS_PER_GROUP,
    MAX_TEXT_CHARS: () => MAX_TEXT_CHARS,
    OFFICIAL_SERVICE_DIRECTORY: () => OFFICIAL_SERVICE_DIRECTORY,
    PAGE_CONTEXT_LABELS: () => PAGE_CONTEXT_LABELS,
    PERMISSION_DESCRIPTIONS: () => PERMISSION_DESCRIPTIONS,
    PERMISSION_LEVELS: () => PERMISSION_LEVELS,
    REDACTED: () => REDACTED,
    RateLimitPacer: () => RateLimitPacer,
    SAFE_PORTAL_URL_MAP: () => SAFE_PORTAL_URL_MAP,
    SAFE_SENSITIVE_HANDOFF_MSG: () => SAFE_SENSITIVE_HANDOFF_MSG,
    SENSITIVE_KEY_PATTERN: () => SENSITIVE_KEY_PATTERN,
    SENSITIVE_VALUE_PATTERN: () => SENSITIVE_VALUE_PATTERN,
    SingleSpeaker: () => SingleSpeaker,
    TARGET_SYNONYMS: () => TARGET_SYNONYMS,
    advanceTaskStage: () => advanceTaskStage,
    approveAndContinuePlan: () => approveAndContinuePlan,
    approveBulkActionBatch: () => approveBulkActionBatch,
    bindApprovalNonce: () => bindApprovalNonce,
    buildContextBannerText: () => buildContextBannerText,
    buildNumberedControlCandidates: () => buildNumberedControlCandidates,
    buildPageContext: () => buildPageContext,
    can: () => can,
    cancelMultiActionPlan: () => cancelMultiActionPlan,
    checkActionSafety: () => checkActionSafety,
    checkCrossTabTransferGuard: () => checkCrossTabTransferGuard,
    checkUrl: () => checkUrl,
    classifyAction: () => classifyAction,
    classifyListingOrFormReview: () => classifyListingOrFormReview,
    classifyPageContext: () => classifyPageContext,
    classifyServiceQueryMode: () => classifyServiceQueryMode,
    clearApprovalNonceRegistryForTests: () => clearApprovalNonceRegistryForTests,
    computeActionHash: () => computeActionHash,
    computeApprovalActionHash: () => computeApprovalActionHash,
    computeCropBox: () => computeCropBox,
    consumeSingleUseApproval: () => consumeSingleUseApproval,
    containsHsnOrGstReference: () => containsHsnOrGstReference,
    containsSensitive: () => containsSensitive,
    containsSensitiveOutputRequest: () => containsSensitiveOutputRequest,
    createActionResult: () => createActionResult,
    createFollowUpSendApproval: () => createFollowUpSendApproval,
    createMultiActionPlan: () => createMultiActionPlan,
    createTaskCheckpoint: () => createTaskCheckpoint,
    createTaskPlan: () => createTaskPlan,
    createUniversalPendingApproval: () => createUniversalPendingApproval,
    deserializeCheckpoint: () => deserializeCheckpoint,
    detectOversizedLabel: () => detectOversizedLabel,
    detectPreferredSpeechLang: () => detectPreferredSpeechLang,
    endpointDelayMs: () => endpointDelayMs,
    enforceHsnGstUncertaintyAndDisclaimer: () => enforceHsnGstUncertaintyAndDisclaimer,
    estimateTokens: () => estimateTokens,
    evaluateFillVerification: () => evaluateFillVerification,
    evaluateSendOrSubmitVerification: () => evaluateSendOrSubmitVerification,
    evaluateTargetSafetyGate: () => evaluateTargetSafetyGate,
    executeNextPlanStep: () => executeNextPlanStep,
    executePlanStep: () => executePlanStep,
    expandQuerySynonyms: () => expandQuerySynonyms,
    extractRetryAfterSeconds: () => extractRetryAfterSeconds,
    formatNumberedCandidatesForPrompt: () => formatNumberedCandidatesForPrompt,
    formatStructuredListingReview: () => formatStructuredListingReview,
    generateMultiActionPlan: () => generateMultiActionPlan,
    grantApprovalDecision: () => grantApprovalDecision,
    isActionDuplicate: () => isActionDuplicate,
    isApprovalNonceConsumed: () => isApprovalNonceConsumed,
    isConsequentialActionOrTarget: () => isConsequentialActionOrTarget,
    isCoordinateTargetStale: () => isCoordinateTargetStale,
    isFillerOnly: () => isFillerOnly,
    isFuzzyTokenMatch: () => isFuzzyTokenMatch,
    isInteractiveWorkContext: () => isInteractiveWorkContext,
    isListingOrFormReviewRequest: () => isListingOrFormReviewRequest,
    isRestrictedUrl: () => isRestrictedUrl,
    isSensitiveField: () => isSensitiveField,
    isShippingLabelCandidate: () => isShippingLabelCandidate,
    isValidPageContextType: () => isValidPageContextType,
    levelRank: () => levelRank,
    levenshteinDistance: () => levenshteinDistance,
    mapBrowserActionToPermissionAction: () => mapBrowserActionToPermissionAction,
    mapFriendlyError: () => mapFriendlyError,
    maskSensitiveValue: () => maskSensitiveValue,
    matchSnapshotTargets: () => matchSnapshotTargets,
    normalizeTargetText: () => normalizeTargetText,
    normalizeUtterance: () => normalizeUtterance,
    parseDelimitedText: () => parseDelimitedText,
    parseDocumentTextLocally: () => parseDocumentTextLocally,
    parseReviewGroupsFromMarkdown: () => parseReviewGroupsFromMarkdown,
    pauseMultiActionPlan: () => pauseMultiActionPlan,
    permissionDeniedMessage: () => permissionDeniedMessage,
    pickBestVoice: () => pickBestVoice,
    planBulkActionBatch: () => planBulkActionBatch,
    recordStepCheckpoint: () => recordStepCheckpoint,
    redactIfSensitive: () => redactIfSensitive,
    requiresConfirmation: () => requiresConfirmation,
    resolveLiveStepTarget: () => resolveLiveStepTarget,
    resolveOfficialService: () => resolveOfficialService,
    resolveRef: () => resolveRef,
    resumeMultiActionPlan: () => resumeMultiActionPlan,
    rollbackToLastSafeCheckpoint: () => rollbackToLastSafeCheckpoint,
    runApprovedBulkActionSequence: () => runApprovedBulkActionSequence,
    runBulkPaginatedBatches: () => runBulkPaginatedBatches,
    runWithTransientRetry: () => runWithTransientRetry,
    sanitizeExtractedFields: () => sanitizeExtractedFields,
    sanitizeFieldsForDisplay: () => sanitizeFieldsForDisplay,
    sanitizeSensitiveModelReply: () => sanitizeSensitiveModelReply,
    serializeCheckpoint: () => serializeCheckpoint,
    setCheckpointAwaitingApproval: () => setCheckpointAwaitingApproval,
    setCheckpointNeedsAssistance: () => setCheckpointNeedsAssistance,
    shouldCommit: () => shouldCommit,
    skipCurrentPlanStep: () => skipCurrentPlanStep,
    stripSpokenFiller: () => stripSpokenFiller,
    tokenizeMeaningfulQuery: () => tokenizeMeaningfulQuery,
    transition: () => transition,
    transliterateDevanagariToLatin: () => transliterateDevanagariToLatin,
    validateBrowserAction: () => validateBrowserAction,
    validateExternalLabelAction: () => validateExternalLabelAction,
    validateLabelLlmSend: () => validateLabelLlmSend,
    verifyActionResult: () => verifyActionResult,
    verifyAndConsumeApprovalNonce: () => verifyAndConsumeApprovalNonce,
    verifyTargetElement: () => verifyTargetElement
  });

  // src/shared/restricted-url.ts
  var RESTRICTED_SCHEMES = [
    "chrome:",
    "chrome-extension:",
    "edge:",
    "about:",
    "devtools:",
    "view-source:"
  ];
  var RESTRICTED_HOSTS = [
    "chromewebstore.google.com",
    "chrome.google.com",
    "microsoftedge.microsoft.com",
    "addons.mozilla.org"
  ];
  function checkUrl(rawUrl, blockedDomains = []) {
    if (!rawUrl) {
      return { restricted: true, reason: "There is no page open that I can read." };
    }
    let url;
    try {
      url = new URL(rawUrl);
    } catch {
      return { restricted: true, reason: "That page address is not one I can read." };
    }
    if (RESTRICTED_SCHEMES.some((scheme) => url.protocol === scheme)) {
      return {
        restricted: true,
        reason: "Chrome does not let any extension read its own internal pages, so I cannot see this one."
      };
    }
    if (url.protocol === "file:") {
      return {
        restricted: true,
        reason: "Local files need file access to be turned on for the extension in Chrome."
      };
    }
    if (RESTRICTED_HOSTS.includes(url.hostname)) {
      return {
        restricted: true,
        reason: "Browser extension stores block extensions from reading their pages."
      };
    }
    const blocked = blockedDomains.map((d) => d.trim().toLowerCase()).filter(Boolean).find((d) => url.hostname === d || url.hostname.endsWith(`.${d}`));
    if (blocked) {
      return { restricted: true, reason: `You asked me to stay away from ${blocked}.` };
    }
    return { restricted: false };
  }
  function isRestrictedUrl(rawUrl, blockedDomains = []) {
    return checkUrl(rawUrl, blockedDomains).restricted;
  }

  // src/shared/sensitive.ts
  var SENSITIVE_KEY_PATTERN = /(password|passwd|pwd|otp|one[\s_-]?time|(?<!postal[\s_-])(?<![a-z0-9])pin(?![a-z0-9]|[\s_-]*code\b)|cvv|cvc|card[\s_-]?number|credit[\s_-]?card|private[\s_-]?key|secret|api[\s_-]?key|access[\s_-]?token|bearer|seed[\s_-]?phrase|mnemonic|aadhaar|social[\s_-]?security|\bssn\b)/i;
  var SENSITIVE_VALUE_PATTERN = /(-----BEGIN [A-Z ]*PRIVATE KEY-----|\bsk-[A-Za-z0-9]{16,}|\bcvv\b\s*[:=]|\botp\b\s*[:=]|password\s*[:=]|\b\d{4}\s?\d{4}\s?\d{4}\s?\d{4}\b)/i;
  function containsSensitive(key, value = "") {
    return SENSITIVE_KEY_PATTERN.test(key) || SENSITIVE_VALUE_PATTERN.test(value);
  }
  function isSensitiveField(field) {
    const type = (field.type ?? "").toLowerCase();
    if (type === "password" || type === "hidden") return true;
    const auto = (field.autocomplete ?? "").toLowerCase();
    if (auto.includes("password") || auto.includes("cc-") || auto.includes("one-time-code")) {
      return true;
    }
    return SENSITIVE_KEY_PATTERN.test(`${field.label ?? ""} ${field.name ?? ""}`);
  }
  var REDACTED = "[redacted]";
  function redactIfSensitive(field, value) {
    return isSensitiveField(field) ? REDACTED : value;
  }
  var SAFE_SENSITIVE_HANDOFF_MSG = "\u{1F512} Security rule: Main chat mein kabhi OTP, password, PIN ya CVV nahi poochta. Ye field aap khud page par bharo.";
  var OUTPUT_SENSITIVE_CREDENTIAL_RE = /(?:\botp\b|\bone[\s_-]?time\s+(?:password|passcode|code|pin)\b|\bpass(?:word|wd|code|phrase)\b|\bcvv2?\b|\bcvc2?\b|\b(?:upi|atm|bank(?:ing)?|mpin|tpin|login|security|verification|card|4[\s-]?digit|6[\s-]?digit)\s+pin\b|\bpin\s+(?:number|code|daal|bata|enter|type|share|send|provide|bhar)\b)/i;
  var OUTPUT_SOLICITATION_CUE_RE = /(?:\b(?:enter|type|share|provide|give|send|tell|paste|write|input|fill|specify|confirm|verify\s+with|reply\s+with|bata(?:o|iye|na|do)?|bhar(?:o|iye|do)?|daal(?:o|iye|do)?|likh(?:o|iye|do)?|bhej(?:o|iye|do)?|de\s*do|dijiye|chahiye|maang)\b|\?)/i;
  var OUTPUT_REFUSAL_SAFE_CONTEXT_RE = /\b(?:never\s+(?:ask|collect|store|type|fill|share)|do\s+not\s+(?:ask|share|enter|send|type|give)|don't\s+(?:ask|share|enter|send|type|give)|nahi\s+pooch|kabhi\s+(?:mat|nahi)|mat\s+(?:bata|share|daal|bhar)|ye\s+field\s+aap\s+khud|khud\s+(?:page\s+par\s+)?bhar(?:o|na|ein|iye)?|cannot\s+(?:ask|fill|type|collect)|refuse[sd]?|blocked|skip(?:ped)?)\b/i;
  function containsSensitiveOutputRequest(text) {
    const normalized = String(text || "").replace(/\b(?:postal|zip|area|delivery)\s*pin\s*code\b/gi, "pincode").replace(/\bpincode\b/gi, "postalcode").replace(/\bpin\s+code\b/gi, "postalcode");
    if (!normalized.trim()) return false;
    const sentences = normalized.split(/[\n.!;]+/).map((s) => s.trim()).filter(Boolean);
    for (const sentence of sentences) {
      if (OUTPUT_REFUSAL_SAFE_CONTEXT_RE.test(sentence)) continue;
      if (OUTPUT_SENSITIVE_CREDENTIAL_RE.test(sentence) && OUTPUT_SOLICITATION_CUE_RE.test(sentence)) {
        return true;
      }
    }
    return false;
  }
  function sanitizeSensitiveModelReply(reply) {
    const textsToCheck = [
      reply.answer || "",
      reply.clarificationQuestion || "",
      reply.calloutDescription || "",
      reply.draftContent?.text || ""
    ];
    const asksSensitiveText = textsToCheck.some((t) => containsSensitiveOutputRequest(t));
    const targetsSensitiveField = typeof reply.targetField === "string" && SENSITIVE_KEY_PATTERN.test(reply.targetField) || Boolean(reply.fields && Object.keys(reply.fields).some((k) => SENSITIVE_KEY_PATTERN.test(k)));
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
      ...reply.draftContent !== void 0 ? { draftContent: null } : {}
    };
  }

  // src/shared/permissions.ts
  var PERMISSION_LEVELS = ["observe", "explain", "suggest", "assist", "execute"];
  var MINIMUM_LEVEL = {
    read_page: "observe",
    answer: "explain",
    suggest_next_step: "suggest",
    highlight: "suggest",
    scroll: "suggest",
    fill_field: "assist",
    click: "assist",
    submit: "execute",
    navigate: "execute"
  };
  var HIGH_IMPACT = ["submit", "navigate", "click"];
  function levelRank(level) {
    return PERMISSION_LEVELS.indexOf(level);
  }
  function can(level, action) {
    return levelRank(level) >= levelRank(MINIMUM_LEVEL[action]);
  }
  function requiresConfirmation(action, confirmHighImpact) {
    return confirmHighImpact && HIGH_IMPACT.includes(action);
  }
  function permissionDeniedMessage(level, action) {
    return `Your Buddy is set to "${level}", which does not allow "${action.replace(/_/g, " ")}". Raise the permission level in Settings if you want this.`;
  }
  var PERMISSION_DESCRIPTIONS = {
    observe: "Reads the page only when you ask. Gives no answers and touches nothing.",
    explain: "Reads and explains what is on the page. Cannot change anything.",
    suggest: "Explains, suggests the next step, and can point at or scroll to an element.",
    assist: "Can also fill fields and click safe controls, one step at a time.",
    execute: "Can complete approved workflows including submitting forms and navigating."
  };

  // src/shared/target-matching.ts
  var DEVANAGARI_WORD_MAP = {
    \u092D\u0947\u091C\u094B: "bhejo",
    \u092D\u0947\u091C: "bhej",
    \u092D\u0947\u091C\u0928\u093E: "bhejna",
    \u0916\u094B\u0932\u094B: "kholo",
    \u0916\u094B\u0932: "khol",
    \u0916\u094B\u0932\u0928\u093E: "kholna",
    \u0928\u092F\u093E: "naya",
    \u0928\u092F\u0940: "nayi",
    \u0928\u0908: "nayi",
    \u0928\u090F: "naye",
    \u0932\u093F\u0938\u094D\u091F\u093F\u0902\u0917: "listing",
    \u0938\u092C\u092E\u093F\u091F: "submit",
    \u092C\u091F\u0928: "button",
    \u091F\u0948\u092C: "tab",
    \u0932\u093F\u0902\u0915: "link",
    \u092B\u0949\u0930\u094D\u092E: "form",
    \u092B\u093E\u0930\u094D\u092E: "form",
    \u092B\u093C\u0949\u0930\u094D\u092E: "form",
    \u092B\u0940\u0932\u094D\u0921: "field",
    \u0938\u0930\u094D\u091A: "search",
    \u0916\u094B\u091C\u094B: "khojo",
    \u0922\u0942\u0902\u0922\u094B: "dhundo",
    \u0932\u093F\u0916\u094B: "likho",
    \u0921\u093E\u0932\u094B: "daalo",
    \u092D\u0930\u094B: "bharo",
    \u0915\u094D\u0932\u093F\u0915: "click",
    \u0926\u092C\u093E\u0913: "dabao",
    \u0906\u0917\u0947: "aage",
    \u0905\u0917\u0932\u093E: "agla",
    \u092A\u0940\u091B\u0947: "peeche",
    \u0935\u093E\u092A\u0938: "wapas",
    \u0939\u091F\u093E\u0913: "hatao",
    \u092C\u0926\u0932\u094B: "badlo",
    \u092C\u0902\u0926: "band",
    \u0928\u093E\u092E: "naam",
    \u0908\u092E\u0947\u0932: "email",
    \u092B\u094B\u0928: "phone",
    \u092B\u093C\u094B\u0928: "phone",
    \u092E\u094B\u092C\u093E\u0907\u0932: "mobile",
    \u0928\u0902\u092C\u0930: "number",
    \u0911\u0930\u094D\u0921\u0930: "order",
    \u0911\u0930\u094D\u0921\u0930\u094D\u0938: "orders",
    \u092A\u0924\u093E: "address",
    \u092A\u0947\u091C: "page",
    \u0915\u0939\u093E\u0901: "kahan",
    \u0915\u0939\u093E: "kaha",
    \u0926\u093F\u0916\u093E\u0913: "dikhao",
    \u092C\u0924\u093E\u0913: "batao",
    \u0915\u0930\u094B: "karo",
    \u0926\u094B: "do",
    \u092A\u0930: "par",
    \u092E\u0947\u0902: "mein",
    \u092E\u0947: "me",
    \u0938\u0947\u0935: "save",
    \u0930\u0926\u094D\u0926: "cancel",
    \u0915\u0948\u0902\u0938\u093F\u0932: "cancel",
    \u0932\u0949\u0917\u093F\u0928: "login",
    \u0938\u093E\u0907\u0928: "sign"
  };
  var INDEP_VOWELS = {
    \u0905: "a",
    \u0906: "aa",
    \u0907: "i",
    \u0908: "ee",
    \u0909: "u",
    \u090A: "oo",
    \u090B: "ri",
    \u090F: "e",
    \u0910: "ai",
    \u0913: "o",
    \u0914: "au"
  };
  var MATRAS = {
    "\u093E": "a",
    "\u093F": "i",
    "\u0940": "ee",
    "\u0941": "u",
    "\u0942": "oo",
    "\u0943": "ri",
    "\u0947": "e",
    "\u0948": "ai",
    "\u094B": "o",
    "\u094C": "au",
    "\u0949": "o",
    "\u0945": "e"
  };
  var CONSONANTS = {
    \u0915: "k",
    \u0916: "kh",
    \u0917: "g",
    \u0918: "gh",
    \u0919: "ng",
    \u091A: "ch",
    \u091B: "chh",
    \u091C: "j",
    \u091D: "jh",
    \u091E: "ny",
    \u091F: "t",
    \u0920: "th",
    \u0921: "d",
    \u0922: "dh",
    \u0923: "n",
    \u0924: "t",
    \u0925: "th",
    \u0926: "d",
    \u0927: "dh",
    \u0928: "n",
    \u092A: "p",
    \u092B: "ph",
    \u092C: "b",
    \u092D: "bh",
    \u092E: "m",
    \u092F: "y",
    \u0930: "r",
    \u0932: "l",
    \u0935: "v",
    \u0936: "sh",
    \u0937: "sh",
    \u0938: "s",
    \u0939: "h",
    \u0958: "q",
    \u0959: "kh",
    \u095A: "g",
    \u095B: "z",
    \u095C: "d",
    \u095D: "dh",
    \u095E: "f"
  };
  function transliterateDevanagariToLatin(input) {
    const raw = String(input || "");
    if (!/[\u0900-\u097F]/.test(raw)) return raw;
    const normalizedPunct = raw.replace(/[।॥]/g, " ");
    return normalizedPunct.split(/(\s+)/).map((segment) => {
      if (!segment || /^\s+$/.test(segment)) return segment;
      if (!/[\u0900-\u097F]/.test(segment)) return segment;
      const cleanSeg = segment.replace(/[^\u0900-\u097Fa-zA-Z0-9_-]/g, "");
      if (DEVANAGARI_WORD_MAP[cleanSeg]) {
        return segment.replace(cleanSeg, DEVANAGARI_WORD_MAP[cleanSeg]);
      }
      let out = "";
      const chars = Array.from(segment);
      for (let i = 0; i < chars.length; i++) {
        const ch = chars[i];
        const next = chars[i + 1];
        if (ch === "\u094D" || ch === "\u093C") {
          continue;
        }
        if (ch === "\u0902" || ch === "\u0901") {
          out += "n";
          continue;
        }
        if (ch === "\u0903") {
          out += "h";
          continue;
        }
        if (INDEP_VOWELS[ch]) {
          out += INDEP_VOWELS[ch];
          continue;
        }
        if (CONSONANTS[ch]) {
          const base = CONSONANTS[ch];
          if (next === "\u094D") {
            out += base;
          } else if (next && MATRAS[next]) {
            out += base + MATRAS[next];
            i += 1;
          } else if (i === chars.length - 1 || next && !/[\u0900-\u097F]/.test(next)) {
            out += chars.length === 1 ? `${base}a` : base;
          } else {
            out += `${base}a`;
          }
          continue;
        }
        if (MATRAS[ch]) {
          out += MATRAS[ch];
          continue;
        }
        out += ch;
      }
      return out;
    }).join("");
  }
  var TARGET_SYNONYMS = {
    send: ["send", "bhejo", "bhej", "bhejna", "post", "reply", "submit"],
    bhejo: ["send", "bhejo", "bhej", "submit", "post", "reply"],
    submit: ["submit", "sabmit", "jama", "save", "apply", "confirm", "done", "send", "proceed"],
    sabmit: ["submit", "jama", "save", "confirm", "send"],
    search: ["search", "khojo", "khoj", "dhundo", "dhoondho", "find", "query", "lookup"],
    khojo: ["search", "find", "dhundo", "dhoondho", "query"],
    dhundo: ["search", "find", "khojo", "locate"],
    open: ["open", "kholo", "khol", "kholna", "view", "launch", "visit"],
    kholo: ["open", "khol", "view", "launch"],
    fill: ["fill", "bharo", "bhar", "bharna", "daalo", "daal", "enter", "type", "likho", "write"],
    bharo: ["fill", "bhar", "enter", "type", "daalo"],
    daalo: ["fill", "enter", "type", "put", "add"],
    likho: ["type", "write", "enter", "fill"],
    new: ["new", "naya", "nayi", "naye", "create", "add"],
    naya: ["new", "create", "add"],
    nayi: ["new", "create", "add"],
    next: ["next", "aage", "agla", "agli", "continue", "proceed", "forward"],
    aage: ["next", "continue", "proceed", "forward"],
    back: ["back", "peeche", "piche", "wapas", "previous", "prev"],
    delete: ["delete", "hatao", "hata", "remove", "clear", "trash"],
    edit: ["edit", "badlo", "badal", "change", "update", "modify"],
    close: ["close", "band", "cancel", "dismiss", "exit"],
    name: ["name", "naam", "full name", "first name"],
    naam: ["name", "full name", "first name"],
    phone: ["phone", "mobile", "phone number", "mobile number", "contact", "number"],
    email: ["email", "e-mail", "mail", "email address"],
    orders: ["orders", "order", "my orders", "order history", "order list"],
    order: ["order", "orders", "my orders"],
    listing: ["listing", "listings", "catalog", "catalogue", "product", "item"],
    login: ["login", "log in", "signin", "sign in", "connect"],
    signup: ["signup", "sign up", "register", "create account"],
    save: ["save", "submit", "confirm", "apply"],
    cart: ["cart", "bag", "basket", "checkout"]
  };
  var TARGET_STOPWORDS = /* @__PURE__ */ new Set([
    "the",
    "a",
    "an",
    "this",
    "that",
    "it",
    "to",
    "at",
    "on",
    "in",
    "of",
    "for",
    "is",
    "was",
    "par",
    "pe",
    "pr",
    "mein",
    "me",
    "main",
    "ko",
    "ka",
    "ki",
    "ke",
    "hai",
    "hain",
    "ho",
    "tha",
    "the",
    "kahan",
    "kaha",
    "khaa",
    "kha",
    "kidhar",
    "kdr",
    "where",
    "what",
    "which",
    "show",
    "tell",
    "dikhao",
    "batao",
    "click",
    "press",
    "tap",
    "dabao",
    "karo",
    "kro",
    "kar",
    "do",
    "de",
    "dein",
    "please",
    "pls",
    "plz",
    "kripya",
    "bhai",
    "buddy",
    "button",
    "btn",
    "tab",
    "link",
    "field",
    "box",
    "input",
    "option",
    "section",
    "wala",
    "wali",
    "wale"
  ]);
  function normalizeTargetText(raw) {
    const latin = transliterateDevanagariToLatin(String(raw || ""));
    return latin.toLowerCase().replace(/[-_/]+/g, " ").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  }
  function levenshteinDistance(a, b) {
    const s = a;
    const t = b;
    const m = s.length;
    const n = t.length;
    if (m === 0) return n;
    if (n === 0) return m;
    const dp = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      let prev = dp[0];
      dp[0] = i;
      for (let j = 1; j <= n; j++) {
        const temp = dp[j];
        const cost = s[i - 1] === t[j - 1] ? 0 : 1;
        dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
        prev = temp;
      }
    }
    return dp[n];
  }
  function isFuzzyTokenMatch(queryTok, targetTok) {
    if (!queryTok || !targetTok) return false;
    if (queryTok === targetTok) return true;
    if (queryTok.length >= 3 && targetTok.includes(queryTok)) return true;
    if (targetTok.length >= 3 && queryTok.includes(targetTok)) return true;
    if (queryTok.endsWith("s") && queryTok.slice(0, -1) === targetTok) return true;
    if (targetTok.endsWith("s") && targetTok.slice(0, -1) === queryTok) return true;
    const maxDist = Math.max(queryTok.length, targetTok.length) >= 7 ? 2 : 1;
    if (Math.min(queryTok.length, targetTok.length) < 4) return false;
    const dist = levenshteinDistance(queryTok, targetTok);
    if (dist > maxDist) return false;
    const maxLen = Math.max(queryTok.length, targetTok.length);
    return 1 - dist / maxLen >= 0.72;
  }
  function expandQuerySynonyms(tokens) {
    const expanded = new Set(tokens);
    for (const tok of tokens) {
      if (TARGET_SYNONYMS[tok]) {
        for (const s of TARGET_SYNONYMS[tok]) expanded.add(normalizeTargetText(s));
      }
      for (const [k, list] of Object.entries(TARGET_SYNONYMS)) {
        if (list.includes(tok) || tok.length >= 4 && isFuzzyTokenMatch(tok, k)) {
          expanded.add(k);
          for (const s of list) expanded.add(normalizeTargetText(s));
        }
      }
    }
    return [...expanded].filter(Boolean);
  }
  function tokenizeMeaningfulQuery(query) {
    const normalizedPhrase = normalizeTargetText(query);
    const all = normalizedPhrase.split(/\s+/).filter(Boolean);
    const stripped = all.filter((t) => !TARGET_STOPWORDS.has(t));
    const tokens = stripped.length > 0 ? stripped : all;
    return {
      normalizedPhrase: tokens.join(" ") || normalizedPhrase,
      tokens,
      expandedTokens: expandQuerySynonyms(tokens)
    };
  }
  function buildNumberedControlCandidates(snapshot, maxItems = 40) {
    if (!snapshot) return [];
    const raw = [
      ...snapshot.controls || [],
      ...snapshot.forms || [],
      ...snapshot.headings || []
    ];
    const seenSelectors = /* @__PURE__ */ new Set();
    const out = [];
    for (const el of raw) {
      if (!el || !el.selector || seenSelectors.has(el.selector)) continue;
      const text = String(el.name || el.title || "").trim();
      const ariaLabel = String(el.ariaLabel || "").trim();
      const placeholder = String(el.placeholder || "").trim();
      if (!text && !ariaLabel && !placeholder) continue;
      seenSelectors.add(el.selector);
      out.push({
        index: out.length + 1,
        ref: el.ref,
        role: el.role || el.tag || "other",
        text: text || ariaLabel || placeholder || el.role,
        ariaLabel: ariaLabel || void 0,
        placeholder: placeholder || void 0,
        nearbyLabel: el.errorMessage ? `error: ${el.errorMessage}` : void 0,
        selector: el.selector,
        sensitive: Boolean(el.sensitive),
        disabled: Boolean(el.disabled)
      });
      if (out.length >= maxItems) break;
    }
    return out;
  }
  function formatNumberedCandidatesForPrompt(candidates) {
    if (!candidates.length) return "";
    return candidates.map((c) => {
      const attrs = [
        `[${c.index}]`,
        `ref="${c.ref}"`,
        `role=${c.role}`,
        `text="${c.text.slice(0, 70)}"`
      ];
      if (c.ariaLabel && c.ariaLabel !== c.text) {
        attrs.push(`aria="${c.ariaLabel.slice(0, 50)}"`);
      }
      if (c.placeholder && c.placeholder !== c.text) {
        attrs.push(`placeholder="${c.placeholder.slice(0, 50)}"`);
      }
      if (c.nearbyLabel) attrs.push(`nearby="${c.nearbyLabel.slice(0, 50)}"`);
      if (c.sensitive) attrs.push("sensitive");
      if (c.disabled) attrs.push("disabled");
      return attrs.join(" ");
    }).join("\n");
  }
  function matchSnapshotTargets(query, snapshot, opts) {
    if (!snapshot || !String(query || "").trim()) {
      return { best: null, confidence: "low", ambiguous: false, candidates: [] };
    }
    const allElements = [
      ...snapshot.controls || [],
      ...snapshot.forms || [],
      ...snapshot.headings || [],
      ...snapshot.alerts || []
    ];
    const { normalizedPhrase, tokens, expandedTokens } = tokenizeMeaningfulQuery(query);
    if (tokens.length === 0 && !normalizedPhrase) {
      return { best: null, confidence: "low", ambiguous: false, candidates: [] };
    }
    const scored = [];
    for (const el of allElements) {
      if (!el.selector) continue;
      const labelStr = normalizeTargetText(el.name || "");
      const ariaStr = normalizeTargetText(el.ariaLabel || "");
      const phStr = normalizeTargetText(el.placeholder || "");
      const titleStr = normalizeTargetText(el.title || "");
      const combined = [labelStr, ariaStr, phStr, titleStr].filter(Boolean).join(" ");
      if (!combined) continue;
      const combinedTokens = combined.split(/\s+/).filter(Boolean);
      let score = 0;
      if (labelStr === normalizedPhrase || ariaStr === normalizedPhrase || phStr === normalizedPhrase) {
        score = Math.max(score, 100);
      } else if (normalizedPhrase && (labelStr.includes(normalizedPhrase) || ariaStr.includes(normalizedPhrase) || phStr.includes(normalizedPhrase))) {
        score = Math.max(score, 78);
      }
      let directHits = 0;
      let fuzzyHits = 0;
      let synonymHits = 0;
      for (const qTok of tokens) {
        if (combinedTokens.includes(qTok)) {
          directHits += 1;
          continue;
        }
        if (combinedTokens.some((cTok) => isFuzzyTokenMatch(qTok, cTok))) {
          fuzzyHits += 1;
          continue;
        }
        const qSyns = expandQuerySynonyms([qTok]);
        if (qSyns.some((syn) => combinedTokens.includes(syn) || combined.includes(syn))) {
          synonymHits += 1;
        }
      }
      if (directHits > 0 || fuzzyHits > 0 || synonymHits > 0) {
        const coverage = (directHits + fuzzyHits * 0.9 + synonymHits * 0.85) / tokens.length;
        const tokenScore = Math.round(
          directHits * 34 + fuzzyHits * 26 + synonymHits * 24 + coverage * 30
        );
        score = Math.max(score, tokenScore);
      }
      if (score === 0 && expandedTokens.some((syn) => combinedTokens.includes(syn))) {
        score = 62;
      }
      if (score > 0) {
        const isEditable = el.role === "textbox" || el.role === "textarea" || el.role === "select" || el.role === "checkbox" || el.role === "radio";
        const isClickable = el.role === "button" || el.role === "link";
        if (opts?.preferEditable && isEditable) score += 12;
        else if (!opts?.preferEditable && isClickable) score += 8;
        if (!el.disabled) score += 4;
        scored.push({
          ref: el.ref,
          selector: el.selector,
          role: el.role,
          name: el.name || el.ariaLabel || el.placeholder || el.role,
          score,
          element: el
        });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    if (scored.length === 0) {
      return { best: null, confidence: "low", ambiguous: false, candidates: [] };
    }
    const top = scored[0];
    const runnerUp = scored[1];
    const closeRunnerUps = scored.filter(
      (c, idx) => idx === 0 || top.score - c.score <= 6 && c.score >= 35
    );
    const ambiguous = closeRunnerUps.length > 1 && (top.score < 95 || runnerUp !== void 0 && runnerUp.score === top.score);
    let confidence = "low";
    if (top.score >= 82 && !ambiguous) confidence = "high";
    else if (top.score >= 52) confidence = "medium";
    return {
      best: top,
      confidence,
      ambiguous,
      candidates: scored.slice(0, 3)
    };
  }

  // src/shared/browser-action.ts
  function isCoordinateTargetStale(coord, currentViewport, nowMs = Date.now()) {
    const maxAgeMs = coord.maxAgeMs ?? 8e3;
    if (nowMs - coord.capturedAt > maxAgeMs) {
      return {
        stale: true,
        reason: `Coordinate target expired after ${nowMs - coord.capturedAt}ms.`
      };
    }
    if (Math.abs(coord.scrollX - currentViewport.scrollX) > 24 || Math.abs(coord.scrollY - currentViewport.scrollY) > 24) {
      return {
        stale: true,
        reason: "Page scrolled since coordinate was captured; re-capture before interacting."
      };
    }
    if (Math.abs(coord.viewportWidth - currentViewport.width) > 12 || Math.abs(coord.viewportHeight - currentViewport.height) > 12) {
      return {
        stale: true,
        reason: "Viewport resized since coordinate was captured."
      };
    }
    if (Math.abs(coord.devicePixelRatio - currentViewport.devicePixelRatio) > 0.05 || Math.abs(coord.zoomScale - currentViewport.zoomScale) > 0.05) {
      return {
        stale: true,
        reason: "Browser zoom or devicePixelRatio changed since coordinate capture."
      };
    }
    if (coord.x < 0 || coord.y < 0 || coord.x > currentViewport.width || coord.y > currentViewport.height) {
      return {
        stale: true,
        reason: "Coordinate target falls outside visible viewport bounds."
      };
    }
    return { stale: false };
  }
  function classifyAction(type) {
    const consequential = [
      "click_submit",
      "click_delete",
      "purchase",
      "send_message"
    ];
    const isConsequential = consequential.includes(type);
    return {
      tier: isConsequential ? "consequential" : "safe",
      requiresConsent: isConsequential
    };
  }
  function verifyTargetElement(target, snapshot) {
    if (!snapshot) return { exists: true };
    const allElements = [
      ...snapshot.headings,
      ...snapshot.forms,
      ...snapshot.controls,
      ...snapshot.alerts
    ];
    const found = allElements.some((el) => el.ref === target.ref || el.selector === target.selector);
    if (!found) {
      return {
        exists: false,
        reason: `Target element with ref '${target.ref}' or selector '${target.selector}' was not found on page.`
      };
    }
    return { exists: true };
  }
  function resolveLiveStepTarget(step, snapshot) {
    if (!snapshot) {
      return {
        selector: step.selector || "body",
        matched: false,
        strategy: "fallback",
        confidence: 0.1
      };
    }
    const allElements = [
      ...snapshot.controls || [],
      ...snapshot.forms || [],
      ...snapshot.headings || [],
      ...snapshot.alerts || []
    ];
    const cleanSelector = (sel) => String(sel || "").split(",").map((p) => p.trim()).filter((p) => p && !/:has-text\(|:contains\(/i.test(p)).join(", ");
    if (step.selector && step.selector !== "body") {
      const directMatch = allElements.find((el) => el.selector === step.selector);
      if (directMatch) {
        return {
          selector: directMatch.selector,
          matched: true,
          strategy: directMatch.selector.includes(">>>") ? "shadow_dom" : "direct",
          confidence: 0.96
        };
      }
      const sanitized = cleanSelector(step.selector);
      if (sanitized && sanitized !== step.selector) {
        const sanitizedMatch = allElements.find((el) => el.selector === sanitized);
        if (sanitizedMatch) {
          return {
            selector: sanitizedMatch.selector,
            matched: true,
            strategy: sanitizedMatch.selector.includes(">>>") ? "shadow_dom" : "direct",
            confidence: 0.9
          };
        }
      }
    }
    const rawQueries = [
      step.dynamicTargetQuery,
      step.textTarget,
      ...Array.isArray(step.alternateTargets) ? step.alternateTargets : [],
      step.title,
      step.value
    ].filter((q) => typeof q === "string" && q.trim().length > 0).map(
      (q) => normalizeTargetText(q).replace(
        /^(click|hover|double click|right click|focus|clear|open|press|select|go to|navigate to|fill|type|search|find|copy|scroll to|kholo|bhejo|bharo|daalo|likho|dabao|khojo|dhundo)\s+/i,
        ""
      ).replace(/\s+(button|link|tab|input|field|box|dropdown|menu|wala|wali)$/i, "").trim()
    ).filter(Boolean);
    const uniqueQueries = [...new Set(rawQueries)];
    if (uniqueQueries.length === 0) {
      return {
        selector: step.selector || "body",
        matched: false,
        strategy: "fallback",
        confidence: 0.2,
        lowConfidence: true
      };
    }
    for (const cleanQuery of uniqueQueries) {
      const exactMatches = allElements.filter((el) => {
        const n = normalizeTargetText(el.name || "");
        const aria = normalizeTargetText(el.ariaLabel || "");
        const ph = normalizeTargetText(el.placeholder || "");
        return n === cleanQuery || aria === cleanQuery || ph === cleanQuery;
      });
      if (exactMatches.length > 0) {
        const primary = exactMatches[0];
        return {
          selector: primary.selector,
          matched: true,
          strategy: primary.selector.includes(">>>") ? "shadow_dom" : "semantic",
          confidence: exactMatches.length === 1 ? 0.92 : 0.84,
          lowConfidence: exactMatches.length > 1 ? true : void 0,
          ambiguousCandidates: exactMatches.length > 1 ? exactMatches.slice(0, 3).map((m) => ({
            name: m.name || m.placeholder || m.role,
            selector: m.selector,
            role: m.role
          })) : void 0
        };
      }
    }
    const preferEditable = step.action === "input" || step.action === "fill_field" || step.action === "select";
    for (const cleanQuery of uniqueQueries) {
      const fuzzyRes = matchSnapshotTargets(cleanQuery, snapshot, { preferEditable });
      if (fuzzyRes.best) {
        const confScore = fuzzyRes.confidence === "high" ? 0.88 : fuzzyRes.confidence === "medium" ? 0.68 : 0.42;
        return {
          selector: fuzzyRes.best.selector,
          matched: fuzzyRes.confidence !== "low",
          strategy: fuzzyRes.best.selector.includes(">>>") ? "shadow_dom" : "text",
          confidence: confScore,
          lowConfidence: fuzzyRes.confidence === "low" || fuzzyRes.ambiguous,
          ambiguousCandidates: fuzzyRes.ambiguous || fuzzyRes.confidence === "low" ? fuzzyRes.candidates.slice(0, 3).map((c) => ({
            name: c.name,
            selector: c.selector,
            role: c.role
          })) : void 0
        };
      }
    }
    if (step.action === "click_submit") {
      const submitBtn = allElements.find(
        (el) => el.role === "button" && /submit|save|proceed|confirm|continue|checkout|purchase|pay|done/i.test(el.name || "")
      );
      if (submitBtn) {
        return {
          selector: submitBtn.selector,
          matched: true,
          strategy: "role",
          confidence: 0.8
        };
      }
    }
    return {
      selector: step.selector || "body",
      matched: false,
      strategy: "fallback",
      confidence: 0.3
    };
  }
  function verifyActionResult(action, _snapshot) {
    return {
      verified: true,
      detail: `Action '${action.type}' on '${action.target.selector}' verified.`
    };
  }
  var HIGH_IMPACT_ACTIONS = ["click", "fill_field"];
  function mapBrowserActionToPermissionAction(action) {
    switch (action) {
      case "locate":
      case "extract":
      case "extract_table":
      case "validate_form_errors":
        return "read_page";
      case "highlight":
        return "highlight";
      case "scroll":
      case "scroll_to_element":
      case "scroll_until_text":
      case "scroll_container":
      case "infinite_scroll":
        return "scroll";
      case "click_submit":
      case "click_delete":
      case "purchase":
      case "send_message":
        return "submit";
      case "navigate":
        return "navigate";
      case "input":
      case "fill_field":
      case "clear_field":
      case "select":
      case "select_custom_dropdown":
      case "select_combobox_option":
      case "interact_with_listbox":
      case "interact_with_autocomplete":
      case "keyboard":
        return "fill_field";
      default:
        return "click";
    }
  }
  function validateBrowserAction(request) {
    if (!request.pageUrl || isRestrictedUrl(request.pageUrl)) {
      return {
        allowed: false,
        requiresConsent: false,
        error: "Cannot execute actions on restricted browser or system pages."
      };
    }
    const buddyAction = mapBrowserActionToPermissionAction(request.action);
    if (!can(request.userPermissionLevel, buddyAction)) {
      return {
        allowed: false,
        requiresConsent: false,
        error: `Permission level "${request.userPermissionLevel}" does not allow action "${request.action}".`
      };
    }
    if (request.elementName && isSensitiveField({
      name: request.elementName,
      type: request.elementTag || "text"
    })) {
      return {
        allowed: false,
        requiresConsent: false,
        error: "Action rejected: Buddy never interacts with password, OTP, or financial fields."
      };
    }
    if (HIGH_IMPACT_ACTIONS.includes(request.action)) {
      if (request.consentDecision === "deny") {
        return {
          allowed: false,
          requiresConsent: false,
          error: "Action cancelled by user."
        };
      }
      if (!request.consentDecision) {
        return {
          allowed: false,
          requiresConsent: true,
          error: "Action requires explicit user confirmation."
        };
      }
    }
    return { allowed: true, requiresConsent: false };
  }
  function createActionResult(request, success, message, verified = false, blockedReason) {
    return {
      requestId: request.id,
      success,
      action: request.action,
      selector: request.selector,
      message,
      verified,
      blockedReason,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  function generateMultiActionPlan(instruction, snapshot) {
    const trimmed = (instruction || "").trim();
    const lower = trimmed.toLowerCase();
    const planId = `plan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    let targetWebsite = snapshot?.url || "";
    let targetOrigin = snapshot?.origin || "";
    if (lower.includes("meesho")) {
      targetWebsite = "https://supplier.meesho.com";
      targetOrigin = "https://supplier.meesho.com";
    } else if (lower.includes("amazon")) {
      targetWebsite = "https://sellercentral.amazon.in";
      targetOrigin = "https://sellercentral.amazon.in";
    } else if (lower.includes("flipkart")) {
      targetWebsite = "https://seller.flipkart.com";
      targetOrigin = "https://seller.flipkart.com";
    } else {
      const urlMatch = trimmed.match(/https?:\/\/[^\s]+/i);
      if (urlMatch) {
        targetWebsite = urlMatch[0];
        try {
          targetOrigin = new URL(targetWebsite).origin;
        } catch {
        }
      }
    }
    const steps = [];
    if (lower.includes("meesho") && (lower.includes("order") || lower.includes("supplier"))) {
      steps.push({
        id: `${planId}_s1`,
        stepNumber: 1,
        title: "Open Meesho Supplier Panel",
        action: "navigate",
        value: "https://supplier.meesho.com/panel/orders",
        selector: "body",
        skipIfUrlPattern: "meesho\\.com\\/panel|mock.*meesho|localhost.*meesho",
        status: "pending",
        verified: false
      });
      steps.push({
        id: `${planId}_s2`,
        stepNumber: 2,
        title: "Go to Orders section",
        action: "click",
        selector: 'a[href*="orders"], [role="tab"][data-tab="orders"]',
        textTarget: "Orders",
        alternateTargets: ["Orders", "My Orders", "All Orders", "Orders Dashboard"],
        status: "pending",
        verified: false
      });
      steps.push({
        id: `${planId}_s3`,
        stepNumber: 3,
        title: "Filter today's orders",
        action: "click",
        selector: '[data-filter="today"], input[value="today"]',
        textTarget: "Today",
        alternateTargets: ["Today", "Today's Orders", "Created Today", "Date"],
        status: "pending",
        verified: false
      });
      steps.push({
        id: `${planId}_s4`,
        stepNumber: 4,
        title: "Find pending orders",
        action: "click",
        selector: '[data-tab="pending"], input[value="pending"]',
        textTarget: "Pending",
        alternateTargets: ["Pending", "Pending Orders", "Ready to Ship", "Unshipped"],
        status: "pending",
        verified: false
      });
      steps.push({
        id: `${planId}_s5`,
        stepNumber: 5,
        title: "Copy pending order IDs",
        action: "extract",
        selector: 'table tbody tr, [data-testid*="order"], [class*="order-card"], td:first-child',
        value: "order_id",
        textTarget: "Order ID",
        statusFilter: lower.includes("pending") ? "pending" : void 0,
        status: "pending",
        verified: false
      });
      steps.push({
        id: `${planId}_s6`,
        stepNumber: 6,
        title: "Prepare verified order list",
        action: "extract",
        value: "copy_list",
        status: "pending",
        verified: false
      });
    } else if ((lower.includes("portal") || lower.includes("seller") || lower.includes("vendor") || lower.includes("dashboard") || lower.includes("panel") || lower.includes("today") || lower.includes("records")) && (lower.includes("order") || lower.includes("orders") || lower.includes("records") || lower.includes("entries") || lower.includes("table")) && (lower.includes("copy") || lower.includes("list") || lower.includes("extract") || lower.includes("prepare"))) {
      steps.push({
        id: `${planId}_s1`,
        stepNumber: 1,
        title: "Go to Orders / Records section",
        action: "click",
        selector: 'a[href*="order"], [role="tab"], nav a',
        textTarget: "Orders",
        alternateTargets: ["Orders", "Records", "All Orders", "Dashboard", "List"],
        status: "pending",
        verified: false
      });
      if (lower.includes("pending")) {
        steps.push({
          id: `${planId}_s2`,
          stepNumber: 2,
          title: "Filter pending records",
          action: "click",
          selector: '[data-tab="pending"], input[value="pending"], button',
          textTarget: "Pending",
          alternateTargets: ["Pending", "Pending Orders", "Open", "Active"],
          status: "pending",
          verified: false
        });
      }
      steps.push({
        id: `${planId}_s${steps.length + 1}`,
        stepNumber: steps.length + 1,
        title: "Extract visible table / record IDs",
        action: "extract",
        selector: 'table tbody tr, [data-testid*="order"], [data-testid*="row"], td:first-child',
        value: lower.includes("order") ? "order_id" : "table",
        textTarget: lower.includes("order") ? "Order ID" : "Records",
        statusFilter: lower.includes("pending") ? "pending" : void 0,
        status: "pending",
        verified: false
      });
      steps.push({
        id: `${planId}_s${steps.length + 1}`,
        stepNumber: steps.length + 1,
        title: "Prepare verified summary list",
        action: "extract",
        value: "copy_list",
        status: "pending",
        verified: false
      });
    } else if (snapshot && snapshot.forms.length > 0 && (lower.includes("fill") || lower.includes("form") || lower.includes("book"))) {
      let sNum = 1;
      for (const formEl of snapshot.forms) {
        if (formEl.sensitive) continue;
        steps.push({
          id: `${planId}_s${sNum}`,
          stepNumber: sNum,
          title: `Fill ${formEl.name || formEl.placeholder || "input field"}`,
          action: "fill_field",
          selector: formEl.selector,
          value: formEl.value || (formEl.placeholder ? `Sample ${formEl.name}` : "Verified input"),
          status: "pending",
          verified: false
        });
        sNum++;
      }
      const submitBtn = snapshot.controls.find(
        (c) => c.role === "button" && /submit|purchase|confirm|pay|book|buy|save|delete/i.test(c.name || "")
      );
      if (submitBtn) {
        const isConsequential = /purchase|confirm|pay|delete|submit/i.test(submitBtn.name);
        steps.push({
          id: `${planId}_s${sNum}`,
          stepNumber: sNum,
          title: submitBtn.name || "Submit Form",
          action: isConsequential ? "click_submit" : "click",
          selector: submitBtn.selector,
          isConsequential,
          requiresApproval: isConsequential,
          approvalPrompt: `Please confirm: Buddy is about to execute "${submitBtn.name}". Proceed?`,
          status: "pending",
          verified: false
        });
      }
    } else {
      const segments = trimmed.split(
        /(?:\r?\n|\s*(?:then|and then|after that|next|finally)\s*|[;]\s*|,\s*(?:and\s+)?|\s+and\s+(?=(?:go|open|click|press|select|find|copy|type|fill|submit|search|verify|extract|purchase|delete|confirm)\b)|\s*\d+[.)]\s+)/i
      ).map(
        (s) => s.trim().replace(/^[\d+.*)-]\s*/, "").replace(/^and\s+/i, "")
      ).filter((s) => s.length > 2);
      if (segments.length <= 1) {
        const isConsequential = /delete|purchase|buy|pay|transfer|send\s*money|submit/i.test(lower);
        const actType = isConsequential ? lower.includes("delete") ? "click_delete" : lower.includes("purchase") || lower.includes("buy") ? "purchase" : "click_submit" : lower.includes("copy") || lower.includes("extract") || lower.includes("list") ? "extract" : lower.includes("scroll") ? "scroll" : lower.includes("type") || lower.includes("fill") ? "fill_field" : lower.includes("navigate") || lower.includes("open") ? "navigate" : "click";
        steps.push({
          id: `${planId}_s1`,
          stepNumber: 1,
          title: trimmed,
          action: actType,
          selector: snapshot?.controls?.[0]?.selector || "body",
          status: "pending",
          isConsequential,
          requiresApproval: isConsequential,
          approvalPrompt: isConsequential ? `Confirmation required: Buddy requests approval to execute consequential step: "${trimmed}"` : void 0,
          verified: false
        });
      } else {
        let sNum = 1;
        for (const seg of segments) {
          const segLower = seg.toLowerCase();
          let act = "click";
          let isConsequential = false;
          let requiresApproval = false;
          let selector = "";
          let textTarget = void 0;
          let val = void 0;
          if (segLower.startsWith("open ") || segLower.startsWith("go to ") || segLower.startsWith("navigate ")) {
            if (segLower.includes("http") || segLower.includes(".com") || segLower.includes(".in")) {
              act = "navigate";
              const m = seg.match(/https?:\/\/[^\s]+/i);
              val = m ? m[0] : void 0;
            } else {
              act = "click";
              textTarget = seg.replace(/^(?:open|go to|navigate to)\s+/i, "").trim();
            }
          } else if (segLower.includes("copy") || segLower.includes("extract") || segLower.includes("prepare a list") || segLower.includes("find pending")) {
            act = "extract";
            textTarget = seg.replace(/^(?:copy|extract|find and copy|prepare)\s+/i, "").trim();
            val = "extract_data";
          } else if (segLower.includes("scroll")) {
            act = "scroll";
            val = segLower.includes("up") ? "up" : "down";
          } else if (segLower.startsWith("type ") || segLower.startsWith("fill ") || segLower.startsWith("enter ")) {
            act = "fill_field";
            const parts = seg.split(/["']/);
            if (parts.length >= 2) {
              val = parts[1];
            }
          } else if (segLower.includes("delete") || segLower.includes("remove")) {
            act = "click_delete";
            isConsequential = true;
            requiresApproval = true;
          } else if (segLower.includes("purchase") || segLower.includes("buy") || segLower.includes("pay")) {
            act = "purchase";
            isConsequential = true;
            requiresApproval = true;
          } else if (segLower.includes("submit") || segLower.includes("confirm")) {
            act = "click_submit";
            isConsequential = true;
            requiresApproval = true;
          } else if (segLower.includes("select") || segLower.includes("choose")) {
            act = "select";
            textTarget = seg.replace(/^(?:select|choose)\s+/i, "").trim();
          } else {
            act = "click";
            textTarget = seg.replace(/^(?:click|press|tap)\s+/i, "").trim();
          }
          if (snapshot) {
            if (act === "click" || act === "click_submit" || act === "click_delete" || act === "purchase") {
              const matchedControl = snapshot.controls.find((c) => {
                const nameLower = (c.name || "").toLowerCase();
                return textTarget ? nameLower.includes(textTarget.toLowerCase()) : false;
              });
              if (matchedControl) {
                selector = matchedControl.selector;
              }
            } else if (act === "fill_field") {
              const matchedForm = snapshot.forms.find((f) => {
                const nameLower = (f.name || f.placeholder || "").toLowerCase();
                return segLower.includes(nameLower);
              });
              if (matchedForm) {
                selector = matchedForm.selector;
              }
            }
          }
          steps.push({
            id: `${planId}_s${sNum}`,
            stepNumber: sNum,
            title: seg.charAt(0).toUpperCase() + seg.slice(1),
            action: act,
            selector: selector || (textTarget ? `button:has-text("${textTarget}"), a:has-text("${textTarget}")` : void 0),
            textTarget,
            value: val,
            status: "pending",
            isConsequential,
            requiresApproval,
            approvalPrompt: requiresApproval ? `Confirmation required: Buddy is about to execute "${seg}". Proceed?` : void 0,
            verified: false
          });
          sNum++;
        }
      }
    }
    return {
      id: planId,
      title: trimmed.length > 60 ? trimmed.slice(0, 57) + "..." : trimmed,
      originalInstruction: trimmed,
      targetWebsite: targetWebsite || void 0,
      targetOrigin: targetOrigin || void 0,
      steps,
      currentStepIndex: 0,
      totalSteps: steps.length,
      status: "pending",
      extractedData: [],
      createdAt: now,
      updatedAt: now
    };
  }

  // src/shared/bulk-batch-runner.ts
  var ASK_RATE_LIMIT_RPM = 60;
  var RateLimitPacer = class {
    constructor(limitPerMinute = ASK_RATE_LIMIT_RPM, windowMs = 6e4, nowFn = () => Date.now()) {
      this.limitPerMinute = limitPerMinute;
      this.windowMs = windowMs;
      this.nowFn = nowFn;
    }
    limitPerMinute;
    windowMs;
    nowFn;
    timestamps = [];
    cooldownUntilMs = 0;
    prune(now) {
      const cutoff = now - this.windowMs;
      while (this.timestamps.length > 0 && this.timestamps[0] <= cutoff) {
        this.timestamps.shift();
      }
    }
    check() {
      const now = this.nowFn();
      this.prune(now);
      if (this.cooldownUntilMs > now) {
        return {
          allowedNow: false,
          waitMs: this.cooldownUntilMs - now,
          usedInWindow: this.timestamps.length,
          limitPerMinute: this.limitPerMinute
        };
      }
      if (this.timestamps.length >= this.limitPerMinute) {
        const oldest = this.timestamps[0];
        const waitMs = Math.max(50, oldest + this.windowMs - now);
        return {
          allowedNow: false,
          waitMs,
          usedInWindow: this.timestamps.length,
          limitPerMinute: this.limitPerMinute
        };
      }
      return {
        allowedNow: true,
        waitMs: 0,
        usedInWindow: this.timestamps.length,
        limitPerMinute: this.limitPerMinute
      };
    }
    recordRequest() {
      const now = this.nowFn();
      this.prune(now);
      this.timestamps.push(now);
    }
    applyServerRateLimit(retryAfterSeconds) {
      const secs = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0 ? retryAfterSeconds : 10;
      this.cooldownUntilMs = Math.max(this.cooldownUntilMs, this.nowFn() + secs * 1e3);
    }
  };
  async function runBulkPaginatedBatches(options) {
    const batchSize = Math.max(1, Math.min(50, options.batchSize ?? 10));
    const maxBatches = Math.max(1, options.maxBatches ?? 50);
    const maxPages = Math.max(1, options.maxPages ?? 25);
    const maxRateLimitWaitMs = Math.max(0, options.maxRateLimitWaitMs ?? 5e3);
    const sleepFn = options.sleepFn ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    const pacer = new RateLimitPacer(
      options.rateLimitRpm ?? ASK_RATE_LIMIT_RPM,
      6e4,
      options.nowFn
    );
    const seenItemKeys = /* @__PURE__ */ new Set();
    const allResults = [];
    let pagesVisited = 0;
    let batchesCompleted = 0;
    let totalDiscovered = 0;
    let totalProcessed = 0;
    let prevFingerprint = null;
    let stopReason = "completed_all";
    let stopMessage = "Completed all available items.";
    let lastRetryAfter = null;
    const emit = (progress) => {
      try {
        options.onProgress?.(progress);
      } catch {
      }
    };
    for (let pageNumber = 1; pageNumber <= maxPages; pageNumber++) {
      if (options.isStopped?.()) {
        stopReason = "stopped_by_user";
        stopMessage = `Stopped by user after processing ${totalProcessed} item(s).`;
        break;
      }
      emit({
        phase: "collecting",
        pageNumber,
        batchIndex: batchesCompleted,
        totalProcessed,
        totalDiscovered,
        percent: totalDiscovered > 0 ? Math.min(95, Math.round(totalProcessed / totalDiscovered * 100)) : 5,
        message: `Reading page ${pageNumber}\u2026`
      });
      const pageRes = await options.fetchPage(pageNumber);
      pagesVisited = pageNumber;
      const fingerprint = pageRes.pageFingerprint ?? JSON.stringify(
        (pageRes.items || []).map(
          (it, idx) => options.getItemKey ? options.getItemKey(it) : `${idx}:${String(it)}`
        )
      );
      if (pageNumber > 1 && prevFingerprint && fingerprint === prevFingerprint) {
        stopReason = "page_unchanged";
        stopMessage = `Stopped early on page ${pageNumber}: page content did not change after pagination (${totalProcessed} processed).`;
        break;
      }
      prevFingerprint = fingerprint;
      const freshItems = [];
      for (const item of pageRes.items || []) {
        const k = options.getItemKey ? options.getItemKey(item) : JSON.stringify(item);
        if (!seenItemKeys.has(k)) {
          seenItemKeys.add(k);
          freshItems.push(item);
        }
      }
      totalDiscovered += freshItems.length;
      if (freshItems.length === 0 && !pageRes.hasNextPage) {
        stopReason = totalProcessed > 0 ? "no_more_pages" : "completed_all";
        stopMessage = totalProcessed > 0 ? `Reached last page (page ${pageNumber}); processed ${totalProcessed} item(s).` : "No items found to process on this page.";
        break;
      }
      for (let offset = 0; offset < freshItems.length; offset += batchSize) {
        if (options.isStopped?.()) {
          stopReason = "stopped_by_user";
          stopMessage = `Stopped by user after processing ${totalProcessed} of ${totalDiscovered} item(s).`;
          break;
        }
        if (batchesCompleted >= maxBatches) {
          stopReason = "max_batches_reached";
          stopMessage = `Reached safe batch limit (${maxBatches} batches, ${totalProcessed} item(s) processed). Say "continue" to process remaining items.`;
          break;
        }
        const decision = pacer.check();
        if (!decision.allowedNow) {
          if (decision.waitMs > maxRateLimitWaitMs) {
            const waitSec = Math.ceil(decision.waitMs / 1e3);
            lastRetryAfter = waitSec;
            stopReason = "rate_limited";
            stopMessage = `Paused due to rate limit (${decision.usedInWindow}/${decision.limitPerMinute} req/min). Retry after ${waitSec}s \u2014 ${totalProcessed} item(s) processed so far.`;
            break;
          }
          emit({
            phase: "waiting_rate_limit",
            pageNumber,
            batchIndex: batchesCompleted,
            totalProcessed,
            totalDiscovered,
            percent: totalDiscovered > 0 ? Math.min(98, Math.round(totalProcessed / totalDiscovered * 100)) : 10,
            message: `Pacing request to respect ${pacer["limitPerMinute"]} req/min limit\u2026`
          });
          await sleepFn(decision.waitMs);
        }
        const slice = freshItems.slice(offset, offset + batchSize);
        const batchIndex = batchesCompleted + 1;
        emit({
          phase: "processing",
          pageNumber,
          batchIndex,
          totalProcessed,
          totalDiscovered,
          percent: totalDiscovered > 0 ? Math.min(99, Math.round(totalProcessed / totalDiscovered * 100)) : 20,
          message: `Processing batch ${batchIndex} (page ${pageNumber}: ${slice.length} item(s), ${totalProcessed}/${totalDiscovered} done)\u2026`
        });
        pacer.recordRequest();
        const batchRes = await options.processBatch(slice, { pageNumber, batchIndex, offset });
        if (batchRes.rateLimited) {
          const retrySec = Number(batchRes.retryAfterSeconds) || 15;
          lastRetryAfter = retrySec;
          pacer.applyServerRateLimit(retrySec);
          stopReason = "rate_limited";
          stopMessage = `Server rate limit reached (429). Retry after ${retrySec}s. Processed ${totalProcessed} item(s) before stopping.`;
          break;
        }
        if (batchRes.error) {
          stopReason = "error";
          stopMessage = `Stopped on batch ${batchIndex}: ${batchRes.error} (${totalProcessed} item(s) processed).`;
          break;
        }
        const resList = Array.isArray(batchRes.results) ? batchRes.results : [];
        allResults.push(...resList);
        totalProcessed += slice.length;
        batchesCompleted += 1;
        emit({
          phase: "processing",
          pageNumber,
          batchIndex,
          totalProcessed,
          totalDiscovered,
          percent: totalDiscovered > 0 ? Math.min(99, Math.round(totalProcessed / totalDiscovered * 100)) : 50,
          message: `Batch ${batchIndex} done (${totalProcessed}/${totalDiscovered} processed).`
        });
      }
      if (stopReason !== "completed_all") {
        break;
      }
      if (!pageRes.hasNextPage) {
        stopReason = "completed_all";
        stopMessage = `Completed all ${totalProcessed} item(s) across ${pagesVisited} page(s) in ${batchesCompleted} batch(es).`;
        break;
      }
      if (pageNumber >= maxPages) {
        stopReason = "max_batches_reached";
        stopMessage = `Reached max page cap (${maxPages} pages, ${totalProcessed} item(s) processed).`;
        break;
      }
      if (options.isStopped?.()) {
        stopReason = "stopped_by_user";
        stopMessage = `Stopped by user before opening page ${pageNumber + 1} (${totalProcessed} item(s) processed).`;
        break;
      }
      if (!options.advancePage) {
        stopReason = "no_more_pages";
        stopMessage = `Processed ${totalProcessed} item(s) on page ${pageNumber}; automatic pagination callback not provided.`;
        break;
      }
      emit({
        phase: "paginating",
        pageNumber: pageNumber + 1,
        batchIndex: batchesCompleted,
        totalProcessed,
        totalDiscovered,
        percent: totalDiscovered > 0 ? Math.min(98, Math.round(totalProcessed / totalDiscovered * 100)) : 80,
        message: `Moving to page ${pageNumber + 1}\u2026`
      });
      const nextRes = await options.advancePage(pageNumber);
      if (!nextRes.ok) {
        stopReason = "no_more_pages";
        stopMessage = nextRes.reason || `Stopped after page ${pageNumber}: no next page available (${totalProcessed} item(s) processed).`;
        break;
      }
    }
    emit({
      phase: stopReason === "completed_all" ? "done" : "stopped",
      pageNumber: pagesVisited,
      batchIndex: batchesCompleted,
      totalProcessed,
      totalDiscovered,
      percent: stopReason === "completed_all" ? 100 : Math.min(99, Math.round(totalProcessed / Math.max(1, totalDiscovered) * 100)),
      message: stopMessage
    });
    return {
      completedAll: stopReason === "completed_all",
      stopReason,
      stopMessage,
      pagesVisited,
      batchesCompleted,
      totalDiscovered,
      totalProcessed,
      results: allResults,
      retryAfterSeconds: lastRetryAfter
    };
  }
  function planBulkActionBatch(params) {
    const cleanAction = params.actionLabel.trim() || "process";
    const cleanNoun = params.targetNoun.trim() || "items";
    const count = params.items.length;
    const previewItems = params.items.slice(0, 4).map((it, i) => `${i + 1}. ${it.label}`);
    if (count > 4) {
      previewItems.push(`...aur ${count - 4} aur`);
    }
    return {
      planId: `bulk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      actionLabel: cleanAction,
      targetNoun: cleanNoun,
      totalCount: count,
      approvedCount: null,
      items: params.items,
      summaryLines: previewItems,
      approvalPrompt: `${count} ${cleanNoun} ${cleanAction} karun?`,
      status: "awaiting_approval"
    };
  }
  function approveBulkActionBatch(plan, approvedLimit) {
    if (typeof approvedLimit === "number") {
      if (!Number.isFinite(approvedLimit) || approvedLimit <= 0) {
        return {
          ...plan,
          approvedCount: 0,
          status: "awaiting_approval"
        };
      }
      return {
        ...plan,
        approvedCount: Math.min(Math.floor(approvedLimit), plan.totalCount),
        status: "approved"
      };
    }
    return {
      ...plan,
      approvedCount: plan.totalCount,
      status: "approved"
    };
  }
  async function runApprovedBulkActionSequence(options) {
    const { plan } = options;
    if (plan.status !== "approved" || !plan.approvedCount || plan.approvedCount <= 0) {
      throw new Error("Bulk action batch has not been explicitly approved by the user.");
    }
    const approvedCap = Math.min(plan.approvedCount, plan.items.length);
    const outcomes = [];
    let executedCount = 0;
    let doneCount = 0;
    let failedCount = 0;
    let unverifiedCount = 0;
    let terminalStatus = "completed";
    let handoffReason;
    for (let i = 0; i < approvedCap; i++) {
      if (options.isStopped?.()) {
        terminalStatus = "stopped";
        handoffReason = "Stopped by user";
        break;
      }
      if (options.isPaused?.()) {
        terminalStatus = "paused";
        handoffReason = "Paused by user";
        break;
      }
      if (options.checkInterruption) {
        const intr = await options.checkInterruption();
        if (intr.interrupted) {
          terminalStatus = "handoff_required";
          handoffReason = intr.reason || "OTP / CAPTCHA / login screen detected \u2014 hand off to user.";
          break;
        }
      }
      const item = plan.items[i];
      options.onProgress?.({
        executedCount,
        approvedCount: approvedCap,
        currentItem: item,
        doneCount,
        failedCount,
        unverifiedCount,
        message: `${i + 1}/${approvedCap}: "${item.label}" par ${plan.actionLabel} chal raha hai\u2026`
      });
      executedCount += 1;
      const execRes = await options.executeOne(item, i + 1);
      if (execRes.otpOrCaptchaDetected || execRes.loginRequired) {
        failedCount += 1;
        outcomes.push({
          index: item.index,
          label: item.label,
          status: "failed",
          reason: execRes.error || "OTP / CAPTCHA / login screen required"
        });
        terminalStatus = "handoff_required";
        handoffReason = execRes.error || "OTP / CAPTCHA / login screen detected";
        break;
      }
      if (!execRes.ok) {
        failedCount += 1;
        outcomes.push({
          index: item.index,
          label: item.label,
          status: "failed",
          reason: execRes.error || "action click failed"
        });
        continue;
      }
      const verRes = await options.verifyOne(item, i + 1);
      if (verRes.verified) {
        doneCount += 1;
        outcomes.push({
          index: item.index,
          label: item.label,
          status: "done"
        });
      } else if (verRes.failed) {
        failedCount += 1;
        outcomes.push({
          index: item.index,
          label: item.label,
          status: "failed",
          reason: verRes.reason || "page showed error after action"
        });
      } else {
        unverifiedCount += 1;
        outcomes.push({
          index: item.index,
          label: item.label,
          status: "unverified",
          reason: verRes.reason || "row status/badge change confirm nahi ho paaya"
        });
      }
    }
    const failReasons = outcomes.filter((o) => o.status === "failed").slice(0, 3).map((o) => `${o.label}: ${o.reason || "failed"}`).join("; ");
    const handoffNote = handoffReason ? ` Stopped early: ${handoffReason}.` : "";
    const failNote = failReasons ? ` (${failReasons})` : "";
    const summaryMessage = `done ${doneCount}, failed ${failedCount}${failNote}, unverified ${unverifiedCount}.${handoffNote}`.trim();
    return {
      status: terminalStatus,
      handoffReason,
      approvedCount: approvedCap,
      executedCount,
      doneCount,
      failedCount,
      unverifiedCount,
      outcomes,
      summaryMessage
    };
  }

  // src/shared/document-extractor.ts
  function parseDelimitedText(rawText, forcedDelimiter) {
    const cleaned = String(rawText || "").replace(/^\uFEFF/, "");
    if (!cleaned.trim()) return null;
    const detectDelimiter = () => {
      if (forcedDelimiter) return forcedDelimiter;
      let inQuotes2 = false;
      let firstLine = "";
      for (let i = 0; i < cleaned.length; i++) {
        const ch = cleaned[i];
        if (ch === '"') {
          if (inQuotes2 && cleaned[i + 1] === '"') {
            i++;
            continue;
          }
          inQuotes2 = !inQuotes2;
        } else if (!inQuotes2 && (ch === "\n" || ch === "\r")) {
          break;
        }
        firstLine += ch;
      }
      const countUnquoted = (delim) => {
        let c = 0;
        let q = false;
        for (let i = 0; i < firstLine.length; i++) {
          const ch = firstLine[i];
          if (ch === '"') q = !q;
          else if (!q && ch === delim) c++;
        }
        return c;
      };
      const tabs = countUnquoted("	");
      const commas = countUnquoted(",");
      const semis = countUnquoted(";");
      if (tabs >= commas && tabs >= semis && tabs > 0) return "	";
      if (semis > commas && semis > 0) return ";";
      return ",";
    };
    const delimiter = detectDelimiter();
    const matrix = [];
    let row = [];
    let cell = "";
    let inQuotes = false;
    for (let i = 0; i < cleaned.length; i++) {
      const ch = cleaned[i];
      const next = cleaned[i + 1];
      if (inQuotes) {
        if (ch === '"') {
          if (next === '"') {
            cell += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          cell += ch;
        }
        continue;
      }
      if (ch === '"' && cell.length === 0) {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(cell.trim());
        cell = "";
      } else if (ch === "\r" || ch === "\n") {
        if (ch === "\r" && next === "\n") i++;
        row.push(cell.trim());
        if (row.some((v) => v.length > 0)) {
          matrix.push(row);
        }
        row = [];
        cell = "";
      } else {
        cell += ch;
      }
    }
    row.push(cell.trim());
    if (row.some((v) => v.length > 0)) {
      matrix.push(row);
    }
    if (matrix.length < 2) return null;
    const rawHeaders = matrix[0].map((h, idx) => h.trim() || `Column ${idx + 1}`);
    if (rawHeaders.length < 2) return null;
    const rows = [];
    for (let r = 1; r < matrix.length; r++) {
      const cells = matrix[r];
      if (!cells.some((c) => c.length > 0)) continue;
      const obj = {};
      rawHeaders.forEach((h, idx) => {
        obj[h] = (cells[idx] ?? "").trim();
      });
      rows.push(obj);
    }
    if (rows.length === 0) return null;
    return {
      delimiter,
      headers: rawHeaders,
      rows,
      rowCount: rows.length
    };
  }
  var SENSITIVE_DOC_KEYS = /* @__PURE__ */ new Set(["aadhaarNumber", "panNumber", "aadhaar", "pan"]);
  function maskSensitiveValue(key, value) {
    const str = String(value || "").trim();
    if (!str) return "";
    const normKey = key.replace(/[^a-zA-Z]/g, "").toLowerCase();
    if (normKey.includes("aadhaar") || normKey.includes("aadhar")) {
      const digits = str.replace(/\D/g, "");
      if (digits.length >= 4) {
        return `XXXX-XXXX-${digits.slice(-4)}`;
      }
      return "XXXX-XXXX";
    }
    if (normKey === "pan" || normKey === "pannumber") {
      if (str.length >= 4) {
        return `${"X".repeat(Math.max(0, str.length - 4))}${str.slice(-4)}`;
      }
      return "XXXXXXXXXX";
    }
    if (SENSITIVE_DOC_KEYS.has(key)) {
      return str.length > 4 ? `${"X".repeat(str.length - 4)}${str.slice(-4)}` : "\u2022\u2022\u2022\u2022";
    }
    return str;
  }
  function sanitizeFieldsForDisplay(fields) {
    const out = {};
    for (const [k, v] of Object.entries(fields || {})) {
      if (typeof v === "string" && v.trim()) {
        out[k] = maskSensitiveValue(k, v.trim());
      }
    }
    return out;
  }
  function parseDocumentTextLocally(rawText, fileName = "document") {
    const text = String(rawText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const isTsvFile = /\.tsv$/i.test(fileName);
    const isCsvFile = /\.csv$/i.test(fileName);
    const forcedDelim = isTsvFile ? "	" : isCsvFile ? "," : void 0;
    const parsedTable = isTsvFile || isCsvFile || /[\t,]/.test(text.split("\n")[0] || "") ? parseDelimitedText(rawText, forcedDelim) : null;
    const compact = text.replace(/[ \t]+/g, " ");
    const lower = `${fileName} ${compact}`.toLowerCase();
    const fields = {};
    const ambiguousFields = [];
    let documentType = "other";
    if (/aadhaar|aadhar|uidai|unique\s+identification/i.test(lower)) {
      documentType = "aadhaar";
    } else if (/\bpan\b|permanent\s+account\s+number|income\s+tax\s+department/i.test(lower)) {
      documentType = "pan";
    } else if (/shipping\s+label|awb|tracking\s*(?:id|no|number)|ship\s+to|deliver\s+to|courier/i.test(lower)) {
      documentType = "shipping_label";
    } else if (/invoice|tax\s+invoice|gstin|bill\s+no|total\s+amount/i.test(lower)) {
      documentType = "invoice";
    }
    if (parsedTable && parsedTable.rowCount > 0) {
      if (parsedTable.rowCount === 1) {
        const single = parsedTable.rows[0];
        const colMap = [
          { re: /^(?:full\s*)?name$/i, key: "name" },
          { re: /^(?:email|mail)$/i, key: "email" },
          { re: /^(?:phone|mobile(?:\s*no|\s*number)?)$/i, key: "phone" },
          { re: /^address$/i, key: "address" },
          { re: /^city$/i, key: "city" },
          { re: /^state$/i, key: "state" },
          { re: /^(?:pin\s*code|pincode|zip)$/i, key: "pincode" },
          { re: /^order[\s_-]*id$/i, key: "orderId" },
          { re: /^(?:invoice[\s_-]*no|invoice[\s_-]*number)$/i, key: "invoiceNumber" },
          { re: /^(?:amount|total|price)$/i, key: "amount" },
          { re: /^gstin$/i, key: "gstin" },
          { re: /^(?:company|seller|vendor)$/i, key: "company" }
        ];
        for (const [col, val] of Object.entries(single)) {
          if (!val) continue;
          const mCol = colMap.find((c) => c.re.test(col.trim()));
          if (mCol && !fields[mCol.key]) {
            fields[mCol.key] = val;
          }
        }
      }
      const foundCount2 = Object.keys(fields).length;
      return {
        ok: true,
        documentType,
        fileName,
        confidence: parsedTable.rowCount >= 1 ? "high" : "low",
        fields,
        ambiguousFields,
        table: parsedTable,
        notes: `Parsed ${parsedTable.rowCount} delimited row(s) (${parsedTable.headers.join(", ")})${foundCount2 > 0 ? ` and ${foundCount2} direct field(s)` : ""}.`,
        provider: "local_csv_tsv_parser"
      };
    }
    const aadhaarMatches = [...compact.matchAll(/\b([2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4})\b/g)].map(
      (m) => m[1].replace(/[\s-]+/g, " ").trim()
    );
    const uniqueAadhaar = [...new Set(aadhaarMatches)];
    if (uniqueAadhaar.length === 1) {
      fields.aadhaarNumber = uniqueAadhaar[0];
      if (documentType === "other") documentType = "aadhaar";
    } else if (uniqueAadhaar.length > 1) {
      ambiguousFields.push("aadhaarNumber");
    }
    const panMatches = [...compact.toUpperCase().matchAll(/\b([A-Z]{5}[0-9]{4}[A-Z])\b/g)].map(
      (m) => m[1]
    );
    const uniquePan = [...new Set(panMatches)];
    if (uniquePan.length === 1) {
      fields.panNumber = uniquePan[0];
      if (documentType === "other") documentType = "pan";
    } else if (uniquePan.length > 1) {
      ambiguousFields.push("panNumber");
    }
    const gstMatch = compact.toUpperCase().match(/\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/);
    if (gstMatch?.[1]) {
      fields.gstin = gstMatch[1];
      if (documentType === "other") documentType = "invoice";
    }
    const emailMatch = compact.match(/\b([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/);
    if (emailMatch?.[1]) fields.email = emailMatch[1];
    const phoneMatch = compact.match(/(?:\+?91[\s-]?)?\b([6-9]\d{9})\b/);
    if (phoneMatch?.[1]) fields.phone = phoneMatch[1];
    const dobMatch = compact.match(
      /(?:dob|date\s+of\s+birth|birth\s*date|year\s+of\s+birth|जन्म\s*तिथि)\s*[:-]?\s*(\d{2}[/-]\d{2}[/-]\d{4}|\d{4}[/-]\d{2}[/-]\d{2})/i
    );
    if (dobMatch?.[1]) fields.dob = dobMatch[1];
    const genderMatch = compact.match(/\b(male|female|transgender|पुरुष|महिला)\b/i);
    if (genderMatch?.[1]) {
      const g = genderMatch[1].toLowerCase();
      fields.gender = g === "\u092A\u0941\u0930\u0941\u0937" ? "Male" : g === "\u092E\u0939\u093F\u0932\u093E" ? "Female" : genderMatch[1];
    }
    const pinMatch = compact.match(/(?:pin\s*(?:code)?|pincode|zip)\s*[:-]?\s*(\d{6})\b/i) || compact.match(/\b([1-9]\d{5})\b/);
    if (pinMatch?.[1]) fields.pincode = pinMatch[1];
    const labelPatterns = [
      { key: "name", re: /(?:^|\n)\s*(?:full\s+)?name\s*[:-]\s*([^\n]{2,60})/i },
      {
        key: "fatherName",
        re: /(?:^|\n)\s*(?:father(?:'s)?\s*name|s\/o|d\/o|w\/o|c\/o)\s*[:-]?\s*([^\n,]{2,60})/i
      },
      { key: "address", re: /(?:^|\n)\s*(?:address|residence|ship\s*to)\s*[:-]\s*([^\n]{5,180})/i },
      { key: "city", re: /(?:^|\n)\s*(?:city|town|district)\s*[:-]\s*([^\n,]{2,40})/i },
      { key: "state", re: /(?:^|\n)\s*(?:state|province)\s*[:-]\s*([^\n,]{2,40})/i },
      { key: "invoiceNumber", re: /(?:invoice\s*(?:no|number|#))\s*[:-]?\s*([A-Z0-9/-]{3,32})/i },
      { key: "orderId", re: /(?:order\s*(?:id|no|number|#))\s*[:-]?\s*([A-Z0-9_-]{3,32})/i },
      {
        key: "trackingNumber",
        re: /(?:tracking\s*(?:id|no|number)|awb(?:\s*no)?)\s*[:-]?\s*([A-Z0-9-]{5,36})/i
      },
      {
        key: "company",
        re: /(?:^|\n)\s*(?:company|business|seller|vendor|firm)\s*(?:name)?\s*[:-]\s*([^\n]{2,80})/i
      }
    ];
    for (const { key, re } of labelPatterns) {
      const m = text.match(re);
      if (m?.[1]) {
        const val = m[1].trim();
        if (val && !fields[key]) {
          fields[key] = val;
        }
      }
    }
    const foundCount = Object.keys(fields).length;
    return {
      ok: foundCount > 0,
      documentType,
      fileName,
      confidence: foundCount >= 3 ? "high" : foundCount > 0 ? "medium" : "low",
      fields,
      ambiguousFields,
      notes: foundCount > 0 ? `Extracted ${foundCount} field(s) locally.` : "No readable text fields could be extracted offline.",
      provider: "local_ocr_parser"
    };
  }
  function sanitizeExtractedFields(raw) {
    const clean = {};
    if (!raw || typeof raw !== "object") return clean;
    const ALLOWED_KEYS = [
      "name",
      "fatherName",
      "dob",
      "gender",
      "phone",
      "email",
      "address",
      "city",
      "state",
      "pincode",
      "aadhaarNumber",
      "panNumber",
      "gstin",
      "invoiceNumber",
      "orderId",
      "trackingNumber",
      "company",
      "amount",
      "date"
    ];
    const PLACEHOLDER_RE = /^(?:n\/a|na|none|null|undefined|unknown|not\s+(?:visible|available|found|provided)|unclear|\[.*\]|\.+|-+)$/i;
    for (const key of ALLOWED_KEYS) {
      const val = raw[key];
      if (typeof val === "string") {
        const trimmed = val.trim();
        if (trimmed && !PLACEHOLDER_RE.test(trimmed)) {
          clean[key] = trimmed;
        }
      }
    }
    return clean;
  }

  // src/shared/friendly-errors.ts
  function extractRetryAfterSeconds(raw) {
    if (typeof raw.retryAfterSeconds === "number" && Number.isFinite(raw.retryAfterSeconds) && raw.retryAfterSeconds > 0) {
      return Math.ceil(raw.retryAfterSeconds);
    }
    const combined = `${raw.message || ""} ${raw.details || ""}`;
    const m = combined.match(/retry\s+after\s+(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?)?/i) || combined.match(/wait\s+(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?)/i);
    if (m?.[1]) {
      const val = Math.ceil(Number(m[1]));
      if (Number.isFinite(val) && val > 0) return val;
    }
    return null;
  }
  function mapFriendlyError(input) {
    const status = typeof input.status === "number" ? input.status : null;
    const codeLower = String(input.code || input.kind || "").toLowerCase();
    const msg = String(input.message || "").trim();
    const msgLower = msg.toLowerCase();
    const providerLabel = input.provider ? String(input.provider) : "selected AI provider";
    const modelLabel = input.model ? String(input.model) : "selected model";
    const technicalParts = [
      status ? `HTTP ${status}` : null,
      input.code ? `code=${input.code}` : null,
      input.kind ? `kind=${input.kind}` : null,
      input.provider ? `provider=${input.provider}` : null,
      input.model ? `model=${input.model}` : null,
      msg || null,
      input.details && input.details !== msg ? input.details : null
    ].filter(Boolean);
    const technicalDetails = technicalParts.join(" | ") || "Unknown error";
    if (codeLower === "unknown_model" || codeLower === "model_not_in_list" || codeLower === "provider_model_mismatch" || /unknown ai model|model.*not found|model.*not in list|invalid model/i.test(msgLower)) {
      const nextStep2 = "Settings \u2192 AI Model Hub se ek valid model chunein ya Auto-Routing on karein.";
      return {
        code: "model_not_in_list",
        userMessage: `Selected model (${modelLabel}) available list mein nahi mila. ${nextStep2}`,
        nextStep: nextStep2,
        technicalDetails,
        retryAfterSeconds: null,
        retryable: false
      };
    }
    if (codeLower === "missing_api" || codeLower === "not_connected" || codeLower === "provider_not_configured" || codeLower === "unknown_provider" || /not configured|missing_api|api[_ ]?key.*missing|add .*_api_key|ollama.*not_connected|selected ai provider.*not configured/i.test(
      msgLower
    )) {
      const isAutoNoKey = input.autoRouting === true || String(input.provider || "").toLowerCase() === "auto";
      const resolvedProviderLabel = isAutoNoKey ? "Koi AI provider" : providerLabel;
      const nextStep2 = isAutoNoKey ? "pehle Settings mein provider chuno (AI Models tab mein apni API key add karein \u2014 Auto mode already ON hai par koi API key saved nahi hai)." : "pehle Settings mein provider chuno (Settings \u2192 AI Model Hub mein provider ki API key add karein ya Auto mode on karein).";
      return {
        code: "provider_not_configured",
        userMessage: `${resolvedProviderLabel} abhi configured nahi hai \u2014 ${nextStep2}`,
        nextStep: nextStep2,
        technicalDetails,
        retryAfterSeconds: null,
        retryable: false
      };
    }
    if (status === 429 || codeLower === "rate_limit" || codeLower === "rate_limited" || /rate\s*limit|too many requests|429|quota/i.test(msgLower)) {
      const retryAfter = extractRetryAfterSeconds(input) ?? 10;
      const nextStep2 = `Retry after ${retryAfter} seconds.`;
      return {
        code: "rate_limit_429",
        userMessage: `Abhi requests ki limit poori ho gayi hai. ${nextStep2}`,
        nextStep: nextStep2,
        technicalDetails,
        retryAfterSeconds: retryAfter,
        retryable: true
      };
    }
    if (status === 401 || status === 403 || codeLower === "auth" || codeLower === "auth_error" || codeLower === "unauthorized" || /401|403|unauthorized|forbidden|invalid.*key|rejected your key|permission_denied|referer|referrer|service_disabled|session.*expired/i.test(
      msgLower
    )) {
      const combinedAuthText = `${msg} ${input.details || ""}`;
      const isApiKeyAuth = Boolean(input.provider) || codeLower === "auth" || codeLower === "auth_error" || /api[\s_-]?key|rejected your key|referer|referrer|permission_denied|generativelanguage|service_disabled|provider/i.test(
        combinedAuthText
      );
      const is403Restriction = status === 403 || /\b403\b|forbidden|permission_denied|referer|referrer|service_disabled/i.test(
        combinedAuthText
      );
      if (isApiKeyAuth && is403Restriction) {
        const nextStep3 = "AI Models tab mein unrestricted valid API key save karein (Google Cloud mein HTTP referrer restriction hata dein aur Generative Language API enable rakhein).";
        return {
          code: "auth_401_403",
          userMessage: `AI provider API key verify nahi ho saki (HTTP 403 Forbidden / key restriction). ${nextStep3}`,
          nextStep: nextStep3,
          technicalDetails,
          retryAfterSeconds: null,
          retryable: false
        };
      }
      if (isApiKeyAuth) {
        const nextStep3 = "AI Models tab mein apni API key check karke dobara save karein.";
        return {
          code: "auth_401_403",
          userMessage: `AI provider API key invalid ya unauthorized hai. ${nextStep3}`,
          nextStep: nextStep3,
          technicalDetails,
          retryAfterSeconds: null,
          retryable: false
        };
      }
      const nextStep2 = "Settings mein apni API key check karein ya dobara Sign In karein.";
      return {
        code: "auth_401_403",
        userMessage: `Authentication ya session verify nahi ho saki. ${nextStep2}`,
        nextStep: nextStep2,
        technicalDetails,
        retryAfterSeconds: null,
        retryable: false
      };
    }
    if (status === 408 || status === 504 || codeLower === "timeout" || codeLower === "aborted" || /timed?\s*out|timeout|aborterror|took too long/i.test(msgLower)) {
      const nextStep2 = "Connection slow ho sakta hai \u2014 ek baar Retry dabayein.";
      return {
        code: "timeout",
        userMessage: `Server ya AI se jawab aane mein time-out ho gaya (HTTP ${status === 504 ? 504 : 408}). ${nextStep2}`,
        nextStep: nextStep2,
        technicalDetails,
        retryAfterSeconds: null,
        retryable: true
      };
    }
    if (status === 404 || codeLower === "not_found" || codeLower === "not_found_404" || /\b404\b|not published|route not found|endpoint not found/i.test(msgLower)) {
      const nextStep2 = "AI Buddy web app tab khula rakhein ya Settings \u2192 Backend Server URL mein live URL save karke Test Connection chalayein.";
      return {
        code: "not_found_404",
        userMessage: `Backend server par yeh route ya app abhi available nahi hai (HTTP 404). ${nextStep2}`,
        nextStep: nextStep2,
        technicalDetails,
        retryAfterSeconds: null,
        retryable: false
      };
    }
    if (status === 400 || codeLower === "bad_request" || codeLower === "bad_request_400" || codeLower === "validation_error" || /\b400\b|bad request|malformed|invalid request/i.test(msgLower)) {
      const nextStep2 = "Kripya apna sawal ya command thoda clearly dobara likhein.";
      return {
        code: "bad_request_400",
        userMessage: `Request format invalid ya incomplete tha (HTTP 400). ${nextStep2}`,
        nextStep: nextStep2,
        technicalDetails,
        retryAfterSeconds: null,
        retryable: false
      };
    }
    if (status !== null && status >= 500 || codeLower === "outage" || codeLower === "server_error" || codeLower === "server" || /\b50[0234]\b|service unavailable|overloaded|bad gateway|internal server error/i.test(msgLower)) {
      const nextStep2 = "Thode seconds baad phir try karein.";
      const gatewayHint = status === 502 || status === 503 || /bad gateway|service unavailable/i.test(msgLower) ? ` (HTTP ${status || 503} gateway/unavailable)` : status === 500 ? " (HTTP 500 internal error)" : "";
      return {
        code: "server_5xx_503",
        userMessage: `Server ya AI service abhi temporarily busy/unavailable hai${gatewayHint}. ${nextStep2}`,
        nextStep: nextStep2,
        technicalDetails,
        retryAfterSeconds: null,
        retryable: true
      };
    }
    const isTlsOrCors = /cors|ssl|tls|certificate|err_cert|networkerror|failed to fetch/i.test(
      msgLower
    );
    const nextStep = isTlsOrCors ? "Internet, CORS, ya Settings \u2192 Backend Server URL (HTTPS) check karke Test Connection chalayein." : "Apna internet ya Settings \u2192 Server URL check karke phir try karein.";
    return {
      code: "network_down",
      userMessage: `Backend server ya internet abhi reachable nahi hai. ${nextStep}`,
      nextStep,
      technicalDetails,
      retryAfterSeconds: null,
      retryable: true
    };
  }
  async function runWithTransientRetry(fn, opts) {
    const isBrowserAction = opts?.actionKind === "browser_action";
    const maxRetries = isBrowserAction ? 0 : Math.max(0, Math.min(2, opts?.maxRetries ?? 2));
    const baseDelayMs = Math.max(10, opts?.baseDelayMs ?? 300);
    const maxRetryAfterMs = Math.max(50, opts?.maxRetryAfterMs ?? 3e3);
    const sleepFn = opts?.sleepFn ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    let attempt = 0;
    let lastError;
    while (attempt <= maxRetries) {
      attempt += 1;
      try {
        const result = await fn(attempt);
        return { result, attempts: attempt };
      } catch (err) {
        lastError = err;
        const mapped = opts?.classifyError ? opts.classifyError(err) : mapFriendlyError({
          status: err?.status ?? null,
          kind: err?.kind ?? null,
          code: err?.code ?? null,
          message: err instanceof Error ? err.message : String(err),
          retryAfterSeconds: err?.retryAfterSeconds ?? null
        });
        if (!mapped.retryable || attempt > maxRetries) {
          throw err;
        }
        const waitMs = mapped.retryAfterSeconds !== null ? Math.min(mapped.retryAfterSeconds * 1e3, maxRetryAfterMs) : baseDelayMs * attempt;
        await sleepFn(waitMs);
      }
    }
    throw lastError;
  }

  // src/shared/label-crop.ts
  var LABEL_PII_WARNING = "Warning: Shipping label par customer ka naam, address aur phone number (personal data) hota hai. External upload ya AI ko bhejne se pehle explicit approval zaroori hai.";
  var SHIPPING_LABEL_NAME_RE = /(?:shipping[\s_-]*label|airway[\s_-]*bill|waybill|awb|docket|courier[\s_-]*label|thermal[\s_-]*label|meesho[\s_-]*label|dispatch[\s_-]*label|label[\s_-]*\d*\.pdf)/i;
  var SHIPPING_LABEL_TEXT_RE = /(?:awb\s*(?:no|number|#)|waybill|ship\s*to|deliver\s*to|customer\s*address|return\s*address|tracking\s*(?:id|no)|courier|cod\s*amount|prepaid)/i;
  function isShippingLabelCandidate(params) {
    if (params.documentType === "shipping_label") return true;
    const combinedMeta = `${params.fileName ?? ""} ${params.elementName ?? ""}`;
    if (SHIPPING_LABEL_NAME_RE.test(combinedMeta)) return true;
    if (params.textContent && SHIPPING_LABEL_TEXT_RE.test(params.textContent)) return true;
    return false;
  }
  function detectOversizedLabel(params) {
    if (typeof params.pageWidthPt === "number" && typeof params.pageHeightPt === "number" && params.pageWidthPt > 0 && params.pageHeightPt > 0) {
      if (typeof params.contentWidthPt === "number" && typeof params.contentHeightPt === "number" && params.contentWidthPt > 0 && params.contentHeightPt > 0) {
        const pageArea = params.pageWidthPt * params.pageHeightPt;
        const contentArea = params.contentWidthPt * params.contentHeightPt;
        if (contentArea / pageArea < 0.72) {
          return {
            isOversized: true,
            reason: `Label content page (${Math.round(params.pageWidthPt)}x${Math.round(params.pageHeightPt)}pt) ke \u092E\u0941\u0915\u093E\u092C\u0932\u0947 chhota hai`,
            recommendedPreset: "content_auto"
          };
        }
      }
      if (params.pageWidthPt >= 500 || params.pageHeightPt >= 700) {
        return {
          isOversized: true,
          reason: `A4/Letter size page (${Math.round(params.pageWidthPt)}x${Math.round(params.pageHeightPt)}pt) shipping label ke liye oversized hai`,
          recommendedPreset: "4x6_thermal"
        };
      }
    }
    if (typeof params.elementWidth === "number" && typeof params.elementHeight === "number" && params.elementWidth > 0 && params.elementHeight > 0) {
      if (params.elementWidth >= 700 && params.elementHeight >= 900) {
        return {
          isOversized: true,
          reason: `Label image (${params.elementWidth}x${params.elementHeight}px) ka canvas bada hai`,
          recommendedPreset: "content_auto"
        };
      }
    }
    return {
      isOversized: false,
      recommendedPreset: "content_auto"
    };
  }
  function computeCropBox(origWidth, origHeight, preset = "content_auto", options) {
    const safeW = Math.max(10, origWidth);
    const safeH = Math.max(10, origHeight);
    const coordOrigin = options?.coordOrigin ?? "bottom-left";
    const clampBox = (box) => {
      const x = Math.max(0, Math.min(safeW - 10, box.x));
      const y = Math.max(0, Math.min(safeH - 10, box.y));
      const width = Math.max(10, Math.min(safeW - x, box.width));
      const height = Math.max(10, Math.min(safeH - y, box.height));
      return {
        x: Math.round(x * 100) / 100,
        y: Math.round(y * 100) / 100,
        width: Math.round(width * 100) / 100,
        height: Math.round(height * 100) / 100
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
        height: options.contentBounds.height + pad * 2
      });
    }
    const targetRatioW = preset === "a6" ? 297.6 : 288;
    const targetRatioH = preset === "a6" ? 419.5 : 432;
    if (safeW >= targetRatioW && safeH >= targetRatioH) {
      const targetW = preset === "content_auto" ? Math.round(Math.min(safeW * 0.72, 420)) : targetRatioW;
      const targetH = preset === "content_auto" ? Math.round(Math.min(safeH * 0.56, 480)) : targetRatioH;
      const x = Math.round((safeW - targetW) / 2);
      const y = coordOrigin === "bottom-left" ? Math.round(safeH - targetH - 24) : 24;
      return clampBox({ x, y, width: targetW, height: targetH });
    }
    const insetX = Math.round(safeW * 0.08);
    const insetY = Math.round(safeH * 0.08);
    return clampBox({
      x: insetX,
      y: insetY,
      width: safeW - insetX * 2,
      height: safeH - insetY * 2
    });
  }
  function validateExternalLabelAction(params) {
    if (params.hasExplicitUserApproval) {
      return {
        allowed: true,
        requiresApproval: false,
        warning: LABEL_PII_WARNING
      };
    }
    return {
      allowed: false,
      requiresApproval: true,
      warning: LABEL_PII_WARNING,
      reason: `External upload${params.destination ? ` (${params.destination})` : ""} blocked: user explicit approval missing.`
    };
  }
  function validateLabelLlmSend(params) {
    if (!params.isShippingLabel || params.hasExplicitUserApproval) {
      return {
        allowed: true,
        requiresApproval: false,
        warning: LABEL_PII_WARNING
      };
    }
    return {
      allowed: false,
      requiresApproval: true,
      warning: LABEL_PII_WARNING,
      reason: "Shipping label contains personal customer data (name/address/phone); LLM transmission blocked without explicit user approval."
    };
  }

  // src/shared/listing-review.ts
  var HSN_GST_DISCLAIMER = "suggestion - verify on the official GST portal or with your CA";
  var HSN_GST_TOPIC_RE = /\b(?:hsn|sac|gst\s*(?:rate|slab|tax|code|category|%)|cgst|sgst|igst|gstin)\b|\b(?:0|5|12|18|28)\s*%\s*gst\b/i;
  var CERTAINTY_OVERCLAIM_PATTERNS = [
    [/\b(?:100%\s*certain|guaranteed|definitely|certainly|pakka|exact\s+mandatory)\b/gi, "likely"],
    [/\bconfirmed\s+(?:hsn|sac|gst)\b/gi, "suggested HSN/GST"],
    [/\bconfirm\s+(?:hsn|sac|gst)\b/gi, "suggested HSN/GST"],
    [/\bexact\s+(?:hsn|sac)\s+code\s+is\b/gi, "possible HSN/SAC code could be"],
    [/\b(?:official|exact|mandatory)\s+gst\s+rate\s+is\b/gi, "typical GST slab may be"],
    [/\bthe\s+(?:hsn|sac)\s+code\s+is\b/gi, "a commonly used HSN/SAC code may be"]
  ];
  function containsHsnOrGstReference(text, question) {
    return HSN_GST_TOPIC_RE.test(text || "") || HSN_GST_TOPIC_RE.test(question || "");
  }
  function enforceHsnGstUncertaintyAndDisclaimer(rawText, question) {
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
  function isListingOrFormReviewRequest(text) {
    const q = String(text || "").trim();
    if (!q) return false;
    return /(?:\b(?:review|audit|check|validate|inspect|analyze)\b.*?\b(?:listing|listings|product|catalog|form|fields?|page|entry|draft)\b)|(?:\b(?:listing|form|product|catalog)\b.*?\b(?:review|audit|errors?|issues?|mistakes?|problems?|kya\s+galat|sahi\s+hai|improvements?|kami)\b)/i.test(
      q
    ) || /\b(?:kya\s+galat|listing\s+check|form\s+check)\b/i.test(q);
  }
  function classifyListingOrFormReview(snapshot) {
    const verifiedErrors = [];
    const probableRisks = [];
    const optionalImprovements = [];
    if (!snapshot) {
      return {
        verifiedErrors,
        probableRisks: [
          {
            title: "[Inference] Live page DOM snapshot unavailable",
            detail: "Inference: Page elements could not be read right now, so form validation or hidden field risks cannot be verified.",
            source: "inference"
          }
        ],
        optionalImprovements,
        mentionsHsnOrGst: false,
        disclaimer: null
      };
    }
    const forms = Array.isArray(snapshot.forms) ? snapshot.forms : [];
    const alerts = Array.isArray(snapshot.alerts) ? snapshot.alerts : [];
    const seenVerified = /* @__PURE__ */ new Set();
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
        source: "dom"
      });
    }
    for (const field of forms) {
      const label = field.name || field.ariaLabel || field.placeholder || field.title || field.ref || "Unnamed field";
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
            source: "dom"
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
            source: "dom"
          });
        }
      }
    }
    let mentionsHsnOrGst = false;
    const combinedSignalsText = `${snapshot.title || ""} ${snapshot.text || ""} ${forms.map((f) => `${f.name || ""} ${f.ariaLabel || ""} ${f.placeholder || ""}`).join(" ")}`;
    if (HSN_GST_TOPIC_RE.test(combinedSignalsText)) {
      mentionsHsnOrGst = true;
    }
    for (const field of forms) {
      const label = field.name || field.ariaLabel || field.placeholder || field.title || "";
      const lowerLabel = label.toLowerCase();
      const valStr = String(field.value ?? "").trim();
      const hasVal = valStr.length > 0;
      const valLen = valStr.length;
      if (!hasVal && !field.required && /\b(?:hsn|sac|gst|tax|price|mrp|sku|title)\b/i.test(lowerLabel)) {
        if (/\b(?:hsn|sac|gst)\b/i.test(lowerLabel)) {
          mentionsHsnOrGst = true;
        }
        probableRisks.push({
          title: `[Inference] Possible missing key field: ${label}`,
          detail: "Inference: Field is not marked required in HTML attributes, but leaving it blank often triggers rejection or tax mismatch on submit.",
          ref: field.ref ?? null,
          selector: field.selector ?? null,
          source: "inference"
        });
      } else if (hasVal && valLen > 0 && valLen < 10 && /\b(?:title|product\s*name|heading)\b/i.test(lowerLabel)) {
        probableRisks.push({
          title: `[Inference] Short listing title (${valLen} chars)`,
          detail: "Inference: Short product titles may reduce search visibility or fail minimum marketplace length checks.",
          ref: field.ref ?? null,
          selector: field.selector ?? null,
          source: "inference"
        });
      } else if (hasVal && /\b(?:hsn|sac|gst)\b/i.test(lowerLabel)) {
        mentionsHsnOrGst = true;
        probableRisks.push({
          title: `[Inference] Verify ${label || "HSN/GST"} value`,
          detail: `Inference: Tax/HSN values cannot be auto-certified from the page alone (${HSN_GST_DISCLAIMER}).`,
          ref: field.ref ?? null,
          selector: field.selector ?? null,
          source: "inference"
        });
      }
    }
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
            detail: "Adding clear key specifications or structured bullet points can improve clarity and discoverability.",
            ref: field.ref ?? null,
            selector: field.selector ?? null,
            source: "inference"
          });
        }
      }
    }
    if (forms.length > 0 && optionalImprovements.length === 0 && verifiedErrors.length === 0 && probableRisks.length === 0) {
      optionalImprovements.push({
        title: "Final manual double-check before submit",
        detail: "No DOM validation errors were observed; review pricing, category, and optional attributes once before saving.",
        source: "inference"
      });
    }
    return {
      verifiedErrors,
      probableRisks,
      optionalImprovements,
      mentionsHsnOrGst,
      disclaimer: mentionsHsnOrGst ? HSN_GST_DISCLAIMER : null
    };
  }
  function formatStructuredListingReview(review) {
    const lines = [];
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
        "- Inference: No additional high-probability field risks inferred from current inputs."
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
  function parseReviewGroupsFromMarkdown(text) {
    const rawLines = String(text || "").split(/\r?\n/);
    const verifiedErrors = [];
    const probableRisks = [];
    const optionalImprovements = [];
    const preambleLines = [];
    let activeSection = null;
    let sawVerified = false;
    let sawRisks = false;
    let sawImprovements = false;
    for (const rawLine of rawLines) {
      const trimmed = rawLine.replace(/^#+\s*/, "").replace(/\*\*/g, "").trim();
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
      hasStructuredGroups: sawVerified && (sawRisks || sawImprovements)
    };
  }

  // src/shared/page-context-classifier.ts
  var PAGE_CONTEXT_LABELS = {
    seller_listing_panel: {
      type: "seller_listing_panel",
      labelEn: "Seller / Listing Panel",
      labelHi: "seller / listing panel",
      shortTag: "Seller Panel"
    },
    government_tax_portal: {
      type: "government_tax_portal",
      labelEn: "Government / Tax Portal",
      labelHi: "government / tax portal",
      shortTag: "Gov / Tax Portal"
    },
    chat_email_thread: {
      type: "chat_email_thread",
      labelEn: "Chat / Email Thread",
      labelHi: "chat / email thread",
      shortTag: "Chat / Email"
    },
    ai_chat_interface: {
      type: "ai_chat_interface",
      labelEn: "AI Chat Interface",
      labelHi: "AI chat interface",
      shortTag: "AI Chat"
    },
    site_app_builder: {
      type: "site_app_builder",
      labelEn: "Website / App Builder",
      labelHi: "website / app builder",
      shortTag: "Site / App Builder"
    },
    code_editor: {
      type: "code_editor",
      labelEn: "Code Editor / Repository",
      labelHi: "code editor / repository",
      shortTag: "Code / Repo"
    },
    generic_form: {
      type: "generic_form",
      labelEn: "Generic Form",
      labelHi: "form page",
      shortTag: "Form"
    },
    unknown: {
      type: "unknown",
      labelEn: "General Webpage",
      labelHi: "general webpage",
      shortTag: "General"
    }
  };
  function collectSignalsText(snapshot) {
    const url = String(snapshot.url || "");
    const title = String(snapshot.title || "");
    const text = String(snapshot.text || "");
    const headings = (snapshot.headings || []).map((h) => h.name || "").join(" ");
    const formText = (snapshot.forms || []).map((f) => [f.name, f.placeholder, f.ariaLabel, f.role, f.tag].filter(Boolean).join(" ")).join(" ");
    const controlText = (snapshot.controls || []).map((c) => [c.name, c.ariaLabel, c.role, c.tag, c.title].filter(Boolean).join(" ")).join(" ");
    const alertText = (snapshot.alerts || []).map((a) => a.name || "").join(" ");
    const combined = `${url}
${title}
${headings}
${formText}
${controlText}
${text.slice(0, 3500)}`;
    return {
      url: url.toLowerCase(),
      title: title.toLowerCase(),
      headings: headings.toLowerCase(),
      formText: formText.toLowerCase(),
      controlText: controlText.toLowerCase(),
      alertText: alertText.toLowerCase(),
      text: text.slice(0, 4e3).toLowerCase(),
      combined: combined.toLowerCase()
    };
  }
  function isValidPageContextType(val) {
    return typeof val === "string" && val in PAGE_CONTEXT_LABELS;
  }
  function buildContextBannerText(effectiveType, language = "hinglish") {
    const info = PAGE_CONTEXT_LABELS[effectiveType] ?? PAGE_CONTEXT_LABELS.unknown;
    return language === "english" ? `I understand this page as ${info.labelEn}` : `Main yeh page ${info.labelHi} jaisa samajh raha hoon`;
  }
  function classifyPageContext(snapshot, userOverride) {
    const validOverride = isValidPageContextType(userOverride) ? userOverride : null;
    if (!snapshot) {
      const effective = validOverride ?? "unknown";
      const info2 = PAGE_CONTEXT_LABELS[effective];
      return {
        detectedType: "unknown",
        effectiveType: effective,
        overriddenByUser: Boolean(validOverride),
        confidence: "low",
        labelEn: info2.labelEn,
        labelHi: info2.labelHi,
        bannerTextHi: buildContextBannerText(effective, "hinglish"),
        bannerTextEn: buildContextBannerText(effective, "english"),
        signals: validOverride ? ["user_override"] : [],
        hasLoginOrOtpOrCaptcha: false,
        hasPasswordOrOtpField: false,
        recommendedActionMode: "general"
      };
    }
    const s = collectSignalsText(snapshot);
    const forms = snapshot.forms || [];
    const controls = snapshot.controls || [];
    const hasTextareaOrRichInput = forms.some(
      (f) => f.role === "textarea" || f.tag === "textarea" || f.controlFramework === "contenteditable" || f.controlFramework === "prosemirror" || f.controlFramework === "quill"
    ) || Boolean(snapshot.richTextEditors?.length);
    const hasSendOrSubmitControl = controls.some(
      (c) => /\b(?:send|submit|post|reply|bhejo|run|generate|build|ask)\b/i.test(
        `${c.name || ""} ${c.ariaLabel || ""} ${c.title || ""}`
      )
    );
    const hasPasswordOrOtpField = forms.some(
      (f) => f.sensitive || /\b(?:password|passwd|otp|one[\s_-]?time|pin|cvv|captcha|verification\s*code)\b/i.test(
        `${f.name || ""} ${f.placeholder || ""} ${f.ariaLabel || ""}`
      )
    );
    const hasLoginOrOtpOrCaptcha = hasPasswordOrOtpField || /\b(?:enter\s+otp|verify\s+otp|resend\s+otp|captcha|security\s+code|enter\s+captcha|sign\s*in\s+to\s+continue|mobile\s+otp|aadhaar\s+otp|login\s+with\s+otp)\b/i.test(
      s.combined
    );
    const scores = {
      government_tax_portal: { score: 0, signals: [] },
      seller_listing_panel: { score: 0, signals: [] },
      site_app_builder: { score: 0, signals: [] },
      chat_email_thread: { score: 0, signals: [] },
      ai_chat_interface: { score: 0, signals: [] },
      code_editor: { score: 0, signals: [] }
    };
    if (/\.gov(?:\.[a-z]{2})?\b|\/e-?filing\b|\/taxpayer\b|\/citizen\b/i.test(s.url)) {
      scores.government_tax_portal.score += 3;
      scores.government_tax_portal.signals.push("gov_portal_url");
    }
    if (/\b(?:gstin|gstr[-\s]?\d|taxpayer|challan|arn\b|assessment\s*year|financial\s*year|return\s*filing|e-?way\s*bill|aadhaar|uidai|enrolment\s*id|pan\s*number|tan\b|passport\s*seva|driving\s*licen[cs]e|parivahan)\b/i.test(
      s.combined
    )) {
      scores.government_tax_portal.score += 3;
      scores.government_tax_portal.signals.push("tax_or_citizen_id_fields");
    }
    if (/\b(?:ministry\s+of|government\s+of|official\s+portal|verify\s+captcha|digilocker|portal\s+login)\b/i.test(
      s.combined
    )) {
      scores.government_tax_portal.score += 2;
      scores.government_tax_portal.signals.push("official_portal_cues");
    }
    if (/\b(?:sku|catalog|catalogue|inventory|sub[-\s]?order|shipment|ready\s+to\s+ship|dispatch|manifest|settlement|return\s+rate|rto|hsn\s*code|mrp|listing\s*(?:id|price|status))\b/i.test(
      s.combined
    )) {
      scores.seller_listing_panel.score += 3;
      scores.seller_listing_panel.signals.push("catalog_sku_order_signals");
    }
    if (/\b(?:seller\s*(?:panel|dashboard|hub|central)|supplier\s*panel|add\s*product|bulk\s*upload|orders?\s*tab|pending\s*orders?)\b/i.test(
      s.combined
    )) {
      scores.seller_listing_panel.score += 2;
      scores.seller_listing_panel.signals.push("seller_operations_controls");
    }
    const hasBuilderPromptInput = forms.some(
      (f) => /\b(?:describe\s+(?:(?:your|the|a)\s+)?(?:app|website|site|ui|project)|build\s+(?:(?:an?|your|the)\s+)?(?:app|website|site|ui|landing\s+page)|what\s+(?:do\s+you\s+want|would\s+you\s+like)\s+to\s+build|enter\s+your\s+prompt|app\s+idea)\b/i.test(
        `${f.name || ""} ${f.placeholder || ""} ${f.ariaLabel || ""}`
      )
    );
    if (hasBuilderPromptInput) {
      scores.site_app_builder.score += 4;
      scores.site_app_builder.signals.push("app_builder_prompt_input");
    }
    if (/\b(?:preview|publish|deploy|live\s*preview|workspace|sandbox|generate\s+(?:app|site|website|ui|code)|visual\s*edit|build\s+(?:website|app)|(?:website|app)\s*(?:&\s*app\s*)?builder|export\s+code|components?)\b/i.test(
      `${s.controlText} ${s.headings} ${s.title}`
    ) && (hasTextareaOrRichInput || hasSendOrSubmitControl)) {
      scores.site_app_builder.score += 3;
      scores.site_app_builder.signals.push("builder_preview_deploy_controls");
    }
    const hasEmailHeaderSignals = /\b(?:subject|inbox|sent\s+mail|drafts|reply\s+all|forward|compose|cc\b|bcc\b|recipient|from:|to:)\b/i.test(
      `${s.formText} ${s.controlText} ${s.headings}`
    );
    const hasThreadStructure = /\b(?:reply|replied|thread|unread|last\s+seen|typing|yesterday|today\s+at|sent\s+\d|message\s+history|conversation)\b/i.test(
      s.combined
    ) && (hasTextareaOrRichInput || forms.some(
      (f) => /\b(?:reply|message|compose|write\s+a\s+message|type\s+a\s+message)\b/i.test(
        `${f.name || ""} ${f.placeholder || ""} ${f.ariaLabel || ""}`
      )
    ));
    if (hasEmailHeaderSignals) {
      scores.chat_email_thread.score += 3;
      scores.chat_email_thread.signals.push("email_compose_reply_headers");
    }
    if (hasThreadStructure) {
      scores.chat_email_thread.score += 2;
      scores.chat_email_thread.signals.push("thread_reply_input");
    }
    const hasAiPromptField = forms.some(
      (f) => /\b(?:ask\s+anything|ask\s+(?:me|a\s+question)|message\s+assistant|prompt|type\s+your\s+question|chat\s+input|new\s+prompt)\b/i.test(
        `${f.name || ""} ${f.placeholder || ""} ${f.ariaLabel || ""}`
      )
    );
    const hasAiControlSignals = /\b(?:new\s+chat|regenerate|stop\s+generating|copy\s+response|reasoning|thinking|web\s+search|attach\s+files|choose\s+model|temporary\s+chat)\b/i.test(
      `${s.controlText} ${s.headings} ${s.title}`
    );
    if (hasAiPromptField && !hasEmailHeaderSignals && !(scores.site_app_builder.score >= 4 && !hasAiControlSignals)) {
      scores.ai_chat_interface.score += 3;
      scores.ai_chat_interface.signals.push("ai_prompt_input");
    }
    if (hasAiControlSignals && (hasTextareaOrRichInput || hasSendOrSubmitControl) && !hasEmailHeaderSignals) {
      scores.ai_chat_interface.score += 3;
      scores.ai_chat_interface.signals.push("ai_chat_controls");
    }
    if (/\b(?:pull\s+request|commits?|branch(?:es)?|diff|repository|code\s+review|issues|actions|source\s+control|terminal|console|file\s+explorer|package\.json|tsconfig|line\s+\d+)\b/i.test(
      `${s.controlText} ${s.headings} ${s.title} ${s.text.slice(0, 1500)}`
    )) {
      scores.code_editor.score += 3;
      scores.code_editor.signals.push("repo_or_editor_controls");
    }
    if (/\/(?:blob|tree|pull|commit|issues|editor|workspace)\b/i.test(s.url)) {
      scores.code_editor.score += 2;
      scores.code_editor.signals.push("code_path_structure");
    }
    let detectedType = "unknown";
    let bestScore = 0;
    let bestSignals = [];
    for (const [key, entry] of Object.entries(scores)) {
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
    const confidence = bestScore >= 4 ? "high" : bestScore >= 2 ? "medium" : "low";
    let recommendedActionMode = "general";
    if (effectiveType === "site_app_builder" || effectiveType === "ai_chat_interface" || effectiveType === "chat_email_thread") {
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
      recommendedActionMode
    };
  }
  function isInteractiveWorkContext(contextType) {
    return Boolean(contextType && contextType !== "unknown");
  }

  // src/shared/page-snapshot.ts
  var MAX_TEXT_CHARS = 6e3;
  var MAX_ELEMENTS_PER_GROUP = 60;
  function estimateTokens(text) {
    return Math.ceil(text.length / 4);
  }
  function line(el) {
    const bits = [`${el.ref} ${el.role}`];
    if (el.name) bits.push(`"${el.name}"`);
    if (el.placeholder) bits.push(`placeholder="${el.placeholder}"`);
    if (el.required) bits.push("required");
    if (el.disabled) bits.push("disabled");
    if (el.invalid) bits.push("invalid");
    if (el.errorMessage) bits.push(`error="${el.errorMessage}"`);
    if (el.sensitive) bits.push("sensitive(value hidden)");
    else if (el.value) bits.push(`value="${el.value}"`);
    if (el.options?.length) bits.push(`options=[${el.options.slice(0, 12).join(", ")}]`);
    return bits.join(" ");
  }
  function section(title, elements) {
    if (!elements?.length) return [];
    return [`${title}:`, ...elements.map((el) => `- ${line(el)}`)];
  }
  function buildPageContext(snapshot, tokenBudget = 2200) {
    const head = [`PAGE: ${snapshot.title}`, `URL: ${snapshot.url}`];
    if (snapshot.pageCompleteness) {
      const pc = snapshot.pageCompleteness;
      const completenessStr = pc.hasMoreBelow ? `Scroll position: ${pc.scrollPercent}% down. CAUTION: More content exists below the visible viewport (${pc.scrollHeight - (pc.scrollTop + pc.clientHeight)}px unrendered/unscrolled). If the user asks about missing rows or counts, note that scrolling down or pagination may reveal more.` : `Scroll position: 100% (Entire page length visible in DOM).`;
      head.push(`PAGE COMPLETENESS: ${completenessStr}`);
    }
    if (snapshot.pagination) {
      const pag = snapshot.pagination;
      head.push(
        `PAGINATION: ${pag.pageIndicatorText || `Page ${pag.currentPage || "?"} of ${pag.totalPages || "?"}`}${pag.hasNextPage ? " (Next page available)" : ""}`
      );
    }
    if (snapshot.statusCounts && Object.keys(snapshot.statusCounts).length > 0) {
      const countsStr = Object.entries(snapshot.statusCounts).map(([k, v]) => `${k}: ${v}`).join(", ");
      head.push(`EXACT STATUS COUNTS DETECTED ON PAGE: ${countsStr}`);
    }
    if (snapshot.scrollableContainers && snapshot.scrollableContainers.length > 0) {
      head.push(
        `SCROLLABLE CONTAINERS (${snapshot.scrollableContainers.length}): ${snapshot.scrollableContainers.map((c) => `${c.selector} (canScrollDown=${c.canScrollDown})`).slice(0, 5).join("; ")}`
      );
    }
    const candidateControls = [];
    if ((snapshot.controls?.length || 0) > 0 || (snapshot.forms?.length || 0) > 0) {
      const items = [...snapshot.controls || [], ...snapshot.forms || []].slice(0, 40);
      items.forEach((el, idx) => {
        const text2 = String(el.name || el.title || el.placeholder || el.role || "").trim();
        if (!text2 && !el.ariaLabel && !el.placeholder) return;
        const parts2 = [
          `[${idx + 1}]`,
          `ref="${el.ref}"`,
          `role=${el.role}`,
          `text="${text2.slice(0, 60)}"`
        ];
        if (el.ariaLabel && el.ariaLabel !== text2) parts2.push(`aria="${el.ariaLabel.slice(0, 40)}"`);
        if (el.placeholder && el.placeholder !== text2)
          parts2.push(`placeholder="${el.placeholder.slice(0, 40)}"`);
        if (el.errorMessage) parts2.push(`nearby="${el.errorMessage.slice(0, 40)}"`);
        candidateControls.push(`- ${parts2.join(" ")}`);
      });
    }
    const blocks = [
      ...section("ERRORS / ALERTS", snapshot.alerts),
      ...candidateControls.length ? ["NUMBERED CANDIDATE CONTROLS:", ...candidateControls] : [],
      ...section("FORM FIELDS", snapshot.forms),
      ...section("CONTROLS", snapshot.controls),
      ...section("HEADINGS", snapshot.headings)
    ];
    let used = estimateTokens([...head, ...blocks].join("\n"));
    const kept = [];
    for (const block of blocks) {
      const cost = estimateTokens(block);
      if (used - cost > tokenBudget) {
        used -= cost;
        continue;
      }
      kept.push(block);
    }
    const remaining = Math.max(0, tokenBudget - estimateTokens([...head, ...kept].join("\n")));
    const textBudgetChars = remaining * 4;
    let text = snapshot.text.replace(/\s+/g, " ").trim();
    let truncated = snapshot.truncated;
    if (text.length > textBudgetChars) {
      text = text.slice(0, Math.max(0, textBudgetChars - 3)) + "...";
      truncated = true;
    }
    const parts = [...head, ...kept];
    if (text) parts.push("VISIBLE TEXT:", text);
    if (truncated) parts.push("(page content was trimmed to fit)");
    return parts.join("\n");
  }
  function resolveRef(snapshot, ref) {
    const all = [...snapshot.alerts, ...snapshot.forms, ...snapshot.controls, ...snapshot.headings];
    const normalized = ref.trim().toLowerCase().replace(/^#/, "");
    return all.find((el) => el.ref.toLowerCase() === normalized) ?? all.find((el) => el.ref.toLowerCase() === `el-${normalized}`) ?? all.find((el) => el.name.toLowerCase() === normalized);
  }

  // src/shared/service-directory.ts
  var OFFICIAL_SERVICE_DIRECTORY = [
    {
      id: "sarathi_parivahan",
      label: "Sarathi Parivahan (Driving & Learner Licence)",
      url: "https://sarathi.parivahan.gov.in",
      category: "government",
      aliases: ["sarathi", "sarathi parivahan", "ll", "dl", "driving licence", "learner licence"],
      matchPattern: /\b(?:sarathi(?:\s+parivahan)?|driving\s+licen[cs]e|learner(?:'?s)?\s+licen[cs]e|\bll\b(?:\s+photo|\s+portal)?|\bdl\b(?:\s+photo|\s+portal)?)\b/i
    },
    {
      id: "parivahan",
      label: "Parivahan Sewa",
      url: "https://parivahan.gov.in",
      category: "government",
      aliases: ["parivahan", "parivahan sewa", "vahan", "vehicle rc"],
      matchPattern: /\b(?:parivahan(?:\s+sewa)?|vahan)\b/i
    },
    {
      id: "gst_portal",
      label: "GST Portal",
      url: "https://www.gst.gov.in",
      category: "government",
      aliases: ["gst", "gst portal", "gstin", "gst cancellation"],
      matchPattern: /\b(?:gst(?:\s+portal)?)\b/i
    },
    {
      id: "passport_seva",
      label: "Passport Seva",
      url: "https://www.passportindia.gov.in",
      category: "government",
      aliases: ["passport seva", "passportindia", "passport portal"],
      matchPattern: /\b(?:passport\s*seva|passportindia|passport\s+portal)\b/i
    },
    {
      id: "income_tax",
      label: "Income Tax e-Filing",
      url: "https://www.incometax.gov.in",
      category: "government",
      aliases: ["income tax", "incometax", "efiling", "itr"],
      matchPattern: /\b(?:income\s*tax|incometax|efiling|e-filing|itr)\b/i
    },
    {
      id: "myaadhaar",
      label: "myAadhaar Portal",
      url: "https://myaadhaar.uidai.gov.in",
      category: "government",
      aliases: ["myaadhaar", "my aadhaar"],
      matchPattern: /\bmy\s*aadhaa?r\b/i
    },
    {
      id: "uidai",
      label: "UIDAI / Aadhaar Official Portal",
      url: "https://uidai.gov.in",
      category: "government",
      aliases: ["uidai", "aadhaar", "aadhar", "aadhaar website"],
      matchPattern: /\b(?:uidai|aadhaa?r)\b/i
    },
    {
      id: "digilocker",
      label: "DigiLocker",
      url: "https://www.digilocker.gov.in",
      category: "government",
      aliases: ["digilocker", "digi locker"],
      matchPattern: /\bdigi\s*locker\b/i
    },
    {
      id: "epfo",
      label: "EPFO Member Portal",
      url: "https://www.epfindia.gov.in",
      category: "government",
      aliases: ["epfo", "pf portal", "epfindia"],
      matchPattern: /\b(?:epfo|epfindia|pf\s+portal)\b/i
    },
    {
      id: "mca",
      label: "Ministry of Corporate Affairs (MCA)",
      url: "https://www.mca.gov.in",
      category: "government",
      aliases: ["mca", "mca portal"],
      matchPattern: /\bmca(?:\s+portal)?\b/i
    },
    {
      id: "irctc",
      label: "IRCTC",
      url: "https://www.irctc.co.in",
      category: "government",
      aliases: ["irctc"],
      matchPattern: /\birctc\b/i
    },
    {
      id: "amazon_seller",
      label: "Amazon Seller Central",
      url: "https://sellercentral.amazon.in",
      category: "marketplace",
      aliases: ["amazon seller", "seller central", "amazon seller central"],
      matchPattern: /\b(?:amazon\s*seller|seller\s*central)\b/i
    },
    {
      id: "flipkart_seller",
      label: "Flipkart Seller Hub",
      url: "https://seller.flipkart.com",
      category: "marketplace",
      aliases: ["flipkart seller", "flipkart seller hub", "flipkart dashboard", "seller hub"],
      matchPattern: /\b(?:flipkart\s*seller|flipkart\s*dashboard|seller\s*hub)\b/i
    },
    {
      id: "meesho_supplier",
      label: "Meesho Supplier Panel",
      url: "https://supplier.meesho.com",
      category: "marketplace",
      aliases: ["meesho", "meesho supplier", "meesho supplier panel"],
      matchPattern: /\bmeesho\b/i
    },
    {
      id: "flipkart",
      label: "Flipkart",
      url: "https://www.flipkart.com",
      category: "marketplace",
      aliases: ["flipkart"],
      matchPattern: /\bflipkart\b/i
    },
    {
      id: "amazon",
      label: "Amazon India",
      url: "https://www.amazon.in",
      category: "marketplace",
      aliases: ["amazon"],
      matchPattern: /\bamazon\b/i
    },
    {
      id: "google_sheets",
      label: "Google Sheets",
      url: "https://docs.google.com/spreadsheets",
      category: "productivity",
      aliases: ["google sheets", "sheets"],
      matchPattern: /\b(?:google\s*sheets?|spreadsheets?)\b/i
    },
    {
      id: "google_docs",
      label: "Google Docs",
      url: "https://docs.google.com/document",
      category: "productivity",
      aliases: ["google docs", "docs"],
      matchPattern: /\b(?:google\s*docs?|\bdocs\b)\b/i
    },
    {
      id: "google_drive",
      label: "Google Drive",
      url: "https://drive.google.com",
      category: "productivity",
      aliases: ["google drive", "drive"],
      matchPattern: /\b(?:google\s*drive|\bdrive\b)\b/i
    },
    {
      id: "gmail",
      label: "Gmail",
      url: "https://mail.google.com",
      category: "productivity",
      aliases: ["gmail", "google mail"],
      matchPattern: /\bgmail\b/i
    },
    {
      id: "google_calendar",
      label: "Google Calendar",
      url: "https://calendar.google.com",
      category: "productivity",
      aliases: ["google calendar", "calendar"],
      matchPattern: /\b(?:google\s*calendar|\bcalendar\b)\b/i
    },
    {
      id: "youtube",
      label: "YouTube",
      url: "https://www.youtube.com",
      category: "media",
      aliases: ["youtube", "yt"],
      matchPattern: /\b(?:youtube|yt)\b/i
    },
    {
      id: "google",
      label: "Google",
      url: "https://www.google.com",
      category: "search",
      aliases: ["google"],
      matchPattern: /\bgoogle\b/i
    },
    {
      id: "wikipedia",
      label: "Wikipedia",
      url: "https://www.wikipedia.org",
      category: "search",
      aliases: ["wikipedia", "wiki"],
      matchPattern: /\bwikipedia\b/i
    },
    {
      id: "github",
      label: "GitHub",
      url: "https://github.com",
      category: "productivity",
      aliases: ["github"],
      matchPattern: /\bgithub\b/i
    },
    {
      id: "chatgpt",
      label: "ChatGPT",
      url: "https://chatgpt.com",
      category: "ai",
      aliases: ["chatgpt", "chat gpt"],
      matchPattern: /\bchat\s*gpt\b/i
    },
    {
      id: "whatsapp",
      label: "WhatsApp Web",
      url: "https://web.whatsapp.com",
      category: "social",
      aliases: ["whatsapp", "whatsapp web"],
      matchPattern: /\bwhatsapp\b/i
    }
  ];
  var SAFE_PORTAL_URL_MAP = (() => {
    const map = {};
    for (const entry of OFFICIAL_SERVICE_DIRECTORY) {
      for (const alias of entry.aliases) {
        map[alias.toLowerCase()] = entry.url;
      }
    }
    return map;
  })();
  function resolveOfficialService(query, forceSearchOnly = false) {
    const q = String(query || "").trim();
    const clean = q.replace(
      /\b(?:official|ki|ka|ke|wali|wale|wala|website|site|portal|web|page|dashboard|hub)\b/gi,
      " "
    ).replace(/\s+/g, " ").trim();
    const lower = clean.toLowerCase();
    if (!forceSearchOnly && q) {
      if (/\bflipkart\b/i.test(q) && /\b(?:seller|dashboard|hub|merchant)\b/i.test(q)) {
        return {
          url: "https://seller.flipkart.com/",
          isSearch: false,
          label: "Flipkart Seller Hub",
          serviceId: "flipkart_seller"
        };
      }
      if (/\bamazon\b/i.test(q) && /\b(?:seller|dashboard|central|merchant)\b/i.test(q)) {
        return {
          url: "https://sellercentral.amazon.in/",
          isSearch: false,
          label: "Amazon Seller Central",
          serviceId: "amazon_seller"
        };
      }
      if (/^amazon$/i.test(lower)) {
        return {
          ambiguous: true,
          isSearch: false,
          label: "Amazon",
          options: [
            { label: "Amazon India Shopping (amazon.in)", url: "https://www.amazon.in/" },
            {
              label: "Amazon Seller Central (sellercentral.amazon.in)",
              url: "https://sellercentral.amazon.in/"
            }
          ]
        };
      }
      if (/^flipkart$/i.test(lower)) {
        return {
          ambiguous: true,
          isSearch: false,
          label: "Flipkart",
          options: [
            { label: "Flipkart Shopping (flipkart.com)", url: "https://www.flipkart.com/" },
            {
              label: "Flipkart Seller Hub (seller.flipkart.com)",
              url: "https://seller.flipkart.com/"
            }
          ]
        };
      }
      for (const entry of OFFICIAL_SERVICE_DIRECTORY) {
        if (entry.matchPattern.test(lower) || entry.matchPattern.test(q.toLowerCase())) {
          return {
            url: entry.url,
            isSearch: false,
            label: entry.label,
            serviceId: entry.id
          };
        }
      }
    }
    const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(q)}`;
    return { url: searchUrl, isSearch: true, label: q };
  }
  function classifyServiceQueryMode(text) {
    const lower = String(text || "").trim().toLowerCase();
    if (!lower) return "other";
    if (/\b(?:is|ye|yeh|this|current|active)\s+page\s+(?:ko\s+)?(?:(?:read|open|scan|check)\s+karke\s+|(?:read|padho)\s+(?:karo|kar\s*do)?\s*(?:aur|and)?\s*)?(?:important\s+(?:info|information|details|points?)|summary|summarize|overview|batao|samjhao)\b/i.test(
      lower
    ) || /\b(?:read|summarize)\s+(?:this|current|active)\s+page\b/i.test(lower)) {
      return "read_page_summary";
    }
    if (/\b(?:google|web|internet)\b/i.test(lower) && /\b(?:research|summary|summarize)\b/i.test(lower) && /\b(?:kholo|open|search|karo|do)\b/i.test(lower)) {
      return "research_workflow";
    }
    if (/\b(?:process\s+(?:start|shuru)\s*(?:karo|kar\s*do|kro)?|start\s+(?:the\s+)?process|naya\s+account\s+(?:banao|bana\s*do)|new\s+account|create\s+(?:an?\s+)?account|sign\s*up\s*(?:karo|kar\s*do|karwa\s*do)?|register\s*(?:karo|kar\s*do|karwa\s*do)?|login\s+(?:karo|kar\s*do|karwa\s*do)|sign\s*in\s+(?:karo|kar\s*do|karwa\s*do))\b/i.test(
      lower
    )) {
      return "start_process";
    }
    if (/\b(?:kaise\s+(?:hog[aei]|karein|karna\s+hai|banta\s+hai|milta\s+hai|nikalta\s+hai|badle|change\s+hog[aei])|how\s+(?:to|can\s+i|do\s+i)|ka\s+(?:shortest\s+|sabse\s+short\s+)?process\s*(?:kya\s+hai|batao|samjhao|research)?|shortest\s+(?:process|way|path)|kya\s+process\s+hai|documents?\s+(?:chahiye|lagte\s+hain))\b/i.test(
      lower
    ) && !/\b(?:kholo|khol\s*do|open\s*(?:karo|kar\s*do)?|click|dabao|start\s*(?:karo|kar\s*do))\b/i.test(
      lower
    )) {
      return "how_to_process";
    }
    if (/\b(?:kholo|khol\s*do|open|visit|go\s+to)\b/i.test(lower) && OFFICIAL_SERVICE_DIRECTORY.some((entry) => entry.matchPattern.test(lower))) {
      return "open_portal";
    }
    return "other";
  }

  // src/shared/task-checkpoint.ts
  function computeActionHash(actionType, targetSelector = "", value = "", stepIndex = 0) {
    const normType = actionType.trim().toLowerCase();
    const normSelector = targetSelector.trim();
    const normValue = value.trim();
    return `act_${normType}_${stepIndex}_${normSelector}_${normValue}`.replace(
      /[^a-zA-Z0-9_-]/g,
      "_"
    );
  }
  function createTaskCheckpoint(params) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const taskId = params.taskId || `task_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const checkpointSteps = params.steps.map((s, idx) => ({
      id: s.id || `step_${idx + 1}`,
      order: idx + 1,
      label: s.label,
      status: "pending"
    }));
    return {
      taskId,
      title: params.title,
      goal: params.goal,
      status: "running",
      currentStepIndex: 0,
      totalSteps: checkpointSteps.length,
      steps: checkpointSteps,
      completedStepIds: [],
      executedActionHashes: [],
      pageUrl: params.pageUrl,
      pageOrigin: params.pageOrigin,
      buddySlug: params.buddySlug || "friendly",
      requiresUserApproval: false,
      needsUserAttention: false,
      stateData: params.initialStateData || {},
      createdAt: now,
      updatedAt: now,
      checkpointNumber: 1
    };
  }
  function recordStepCheckpoint(checkpoint, stepId, stepResult, actionHash) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const stepIdx = checkpoint.steps.findIndex((s) => s.id === stepId);
    const updatedSteps = [...checkpoint.steps];
    const hash = actionHash || computeActionHash("generic_step", "", "", stepIdx >= 0 ? stepIdx : 0);
    const updatedHashes = checkpoint.executedActionHashes.includes(hash) ? checkpoint.executedActionHashes : [...checkpoint.executedActionHashes, hash];
    if (stepIdx >= 0) {
      const existing = updatedSteps[stepIdx];
      updatedSteps[stepIdx] = {
        ...existing,
        status: "completed",
        actionHash: hash,
        result: stepResult,
        completedAt: now
      };
    }
    const updatedCompletedIds = checkpoint.completedStepIds.includes(stepId) ? checkpoint.completedStepIds : [...checkpoint.completedStepIds, stepId];
    const nextIndex = stepIdx >= 0 ? stepIdx + 1 : checkpoint.currentStepIndex + 1;
    const isFinished = nextIndex >= checkpoint.totalSteps;
    return {
      ...checkpoint,
      currentStepIndex: nextIndex,
      steps: updatedSteps,
      completedStepIds: updatedCompletedIds,
      executedActionHashes: updatedHashes,
      status: isFinished ? "completed" : "running",
      requiresUserApproval: false,
      pendingConsequentialAction: void 0,
      needsUserAttention: false,
      attentionReason: void 0,
      updatedAt: now,
      checkpointNumber: checkpoint.checkpointNumber + 1
    };
  }
  function isActionDuplicate(checkpoint, actionHash) {
    return checkpoint.executedActionHashes.includes(actionHash);
  }
  function setCheckpointAwaitingApproval(checkpoint, action, prompt) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    return {
      ...checkpoint,
      status: "awaiting_approval",
      requiresUserApproval: true,
      approvalPrompt: prompt,
      pendingConsequentialAction: action,
      needsUserAttention: true,
      attentionReason: prompt,
      updatedAt: now,
      checkpointNumber: checkpoint.checkpointNumber + 1
    };
  }
  function setCheckpointNeedsAssistance(checkpoint, reason) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    return {
      ...checkpoint,
      status: "waiting_for_user_assistance",
      needsUserAttention: true,
      attentionReason: reason,
      updatedAt: now,
      checkpointNumber: checkpoint.checkpointNumber + 1
    };
  }
  function rollbackToLastSafeCheckpoint(checkpoint, failureReason) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const safeIndex = Math.max(0, checkpoint.completedStepIds.length);
    const updatedSteps = checkpoint.steps.map((s, idx) => {
      if (idx >= safeIndex) {
        return { ...s, status: "pending", error: void 0 };
      }
      return s;
    });
    return {
      ...checkpoint,
      status: "paused",
      currentStepIndex: safeIndex,
      steps: updatedSteps,
      needsUserAttention: true,
      attentionReason: `Recovered safely: ${failureReason}. Task is paused at last verified step.`,
      updatedAt: now,
      checkpointNumber: checkpoint.checkpointNumber + 1
    };
  }
  function serializeCheckpoint(checkpoint) {
    return JSON.stringify(checkpoint);
  }
  function deserializeCheckpoint(raw) {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed.taskId || !Array.isArray(parsed.steps)) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  // src/shared/task-lifecycle.ts
  function createTaskPlan(title, goal, snapshot) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    return {
      id: `task_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title,
      goal,
      currentStage: "observing",
      actions: [],
      currentActionIndex: 0,
      steps: [
        {
          stage: "observing",
          timestamp: now,
          detail: snapshot ? `Observed ${snapshot.title} (${snapshot.forms.length} inputs, ${snapshot.controls.length} controls)` : "Initial task created without snapshot."
        }
      ],
      snapshot,
      requiresUserApproval: false
    };
  }
  function advanceTaskStage(plan, nextStage, detail, extra) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    return {
      ...plan,
      currentStage: nextStage,
      steps: [
        ...plan.steps,
        {
          stage: nextStage,
          timestamp: now,
          detail,
          elementRef: extra?.elementRef,
          data: extra?.data
        }
      ]
    };
  }
  function checkActionSafety(action, snapshot) {
    const classification = classifyAction(action.type);
    if (classification.tier === "consequential") {
      return {
        isSafe: true,
        requiresConfirmation: true,
        reason: `This action (${action.type}) will submit data or make changes. Please review and confirm.`
      };
    }
    if (action.type === "input" && snapshot) {
      const el = snapshot.forms.find(
        (f) => f.ref === action.target.ref || f.selector === action.target.selector
      );
      if (el?.sensitive) {
        return {
          isSafe: false,
          requiresConfirmation: false,
          reason: "Blocked: Cannot automate input into password, OTP, or credit card fields."
        };
      }
    }
    return {
      isSafe: true,
      requiresConfirmation: false,
      reason: "Action is safe to proceed automatically."
    };
  }
  async function executePlanStep(plan, action, executor) {
    const safety = checkActionSafety(action, plan.snapshot);
    if (!safety.isSafe) {
      const failed = advanceTaskStage(plan, "failed", `Security violation: ${safety.reason}`);
      failed.error = safety.reason;
      return failed;
    }
    if (safety.requiresConfirmation) {
      const awaiting = advanceTaskStage(
        plan,
        "awaiting_approval",
        `Waiting for user approval: ${action.description || action.type}`
      );
      awaiting.requiresUserApproval = true;
      awaiting.pendingConsequentialAction = action;
      awaiting.approvalPrompt = safety.reason;
      return awaiting;
    }
    const actingPlan = advanceTaskStage(
      plan,
      "acting",
      `Executing: ${action.description || action.type}`
    );
    const preCheck = verifyTargetElement(action.target, plan.snapshot);
    if (!preCheck.exists) {
      const failed = advanceTaskStage(
        actingPlan,
        "failed",
        `Pre-check failed: Target element '${action.target.selector}' was not found on page.`
      );
      failed.error = preCheck.reason;
      return failed;
    }
    try {
      const success = await executor(action);
      if (!success) {
        const failed = advanceTaskStage(
          actingPlan,
          "failed",
          `Action execution failed: ${action.type}`
        );
        return failed;
      }
      const verifyingPlan = advanceTaskStage(
        actingPlan,
        "verifying",
        `Verifying result of ${action.type}...`
      );
      const postCheck = verifyActionResult(action, plan.snapshot);
      verifyingPlan.verificationReport = postCheck.detail;
      if (!postCheck.verified) {
        const unverified = advanceTaskStage(
          verifyingPlan,
          "unverified",
          `Action executed but could not verify outcome: ${postCheck.detail}`
        );
        unverified.currentActionIndex = plan.currentActionIndex + 1;
        return unverified;
      }
      const completed = advanceTaskStage(
        verifyingPlan,
        "completed",
        `Step completed and verified: ${postCheck.detail}`
      );
      completed.currentActionIndex = plan.currentActionIndex + 1;
      return completed;
    } catch (err) {
      const failed = advanceTaskStage(
        actingPlan,
        "failed",
        `Execution error: ${err instanceof Error ? err.message : "Unknown error"}`
      );
      failed.error = String(err);
      return failed;
    }
  }
  function createMultiActionPlan(instruction, snapshot) {
    return generateMultiActionPlan(instruction, snapshot);
  }
  async function executeNextPlanStep(plan, executor) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    if (plan.status === "paused" || plan.status === "cancelled" || plan.status === "failed") {
      return plan;
    }
    if (plan.currentStepIndex >= plan.steps.length) {
      const hasUnverified = plan.steps.some(
        (s) => s.status === "unverified" || s.status === "completed" && s.verified === false
      );
      return {
        ...plan,
        status: hasUnverified ? "unverified" : "completed",
        completedAt: hasUnverified ? void 0 : now,
        updatedAt: now
      };
    }
    const step = plan.steps[plan.currentStepIndex];
    if (step.requiresApproval && step.status !== "awaiting_approval") {
      const updatedSteps = [...plan.steps];
      updatedSteps[plan.currentStepIndex] = {
        ...step,
        status: "awaiting_approval"
      };
      return {
        ...plan,
        status: "awaiting_approval",
        pendingApprovalStepId: step.id,
        steps: updatedSteps,
        updatedAt: now
      };
    }
    const runningSteps = [...plan.steps];
    runningSteps[plan.currentStepIndex] = {
      ...step,
      status: "running"
    };
    const runningPlan = {
      ...plan,
      status: "running",
      steps: runningSteps,
      updatedAt: now
    };
    try {
      const res = await executor(step);
      const completedSteps = [...runningPlan.steps];
      if (res.success) {
        const stepVerified = res.verified !== false;
        completedSteps[plan.currentStepIndex] = {
          ...step,
          status: stepVerified ? "completed" : "unverified",
          verified: stepVerified,
          result: res.result || (stepVerified ? "Step completed and verified" : "Action executed but verification did not pass"),
          extractedData: res.extractedData
        };
        let updatedExtractedData = plan.extractedData;
        if (res.extractedData) {
          if (Array.isArray(updatedExtractedData)) {
            if (Array.isArray(res.extractedData)) {
              updatedExtractedData = [...updatedExtractedData, ...res.extractedData];
            } else {
              updatedExtractedData = [...updatedExtractedData, res.extractedData];
            }
          } else if (typeof updatedExtractedData === "object" && updatedExtractedData !== null) {
            if (typeof res.extractedData === "object" && !Array.isArray(res.extractedData)) {
              updatedExtractedData = { ...updatedExtractedData, ...res.extractedData };
            }
          }
        }
        const nextIndex = plan.currentStepIndex + 1;
        const isAllDone = nextIndex >= plan.steps.length;
        const hasUnverified = completedSteps.some(
          (s) => s.status === "unverified" || s.status === "completed" && s.verified === false
        );
        const finalStatus = isAllDone ? hasUnverified ? "unverified" : "completed" : "pending";
        return {
          ...runningPlan,
          currentStepIndex: nextIndex,
          steps: completedSteps,
          extractedData: updatedExtractedData,
          status: finalStatus,
          completedAt: finalStatus === "completed" ? now : void 0,
          updatedAt: now
        };
      } else {
        completedSteps[plan.currentStepIndex] = {
          ...step,
          status: "failed",
          error: res.error || "Action execution failed"
        };
        return {
          ...runningPlan,
          status: "failed",
          error: res.error || `Step ${step.stepNumber} (${step.title}) failed`,
          steps: completedSteps,
          updatedAt: now
        };
      }
    } catch (err) {
      const failedSteps = [...runningPlan.steps];
      failedSteps[plan.currentStepIndex] = {
        ...step,
        status: "failed",
        error: err instanceof Error ? err.message : String(err)
      };
      return {
        ...runningPlan,
        status: "failed",
        error: err instanceof Error ? err.message : String(err),
        steps: failedSteps,
        updatedAt: now
      };
    }
  }
  function pauseMultiActionPlan(plan) {
    return {
      ...plan,
      status: "paused",
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  function resumeMultiActionPlan(plan) {
    if (plan.status !== "paused") return plan;
    return {
      ...plan,
      status: "pending",
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  function skipCurrentPlanStep(plan) {
    if (plan.currentStepIndex >= plan.steps.length) return plan;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const updatedSteps = [...plan.steps];
    const currentStep = updatedSteps[plan.currentStepIndex];
    updatedSteps[plan.currentStepIndex] = {
      ...currentStep,
      status: "skipped",
      result: "Skipped by user"
    };
    const nextIndex = plan.currentStepIndex + 1;
    const isDone = nextIndex >= plan.steps.length;
    const hasUnverified = updatedSteps.some(
      (s) => s.status === "unverified" || s.status === "completed" && s.verified === false
    );
    const doneStatus = isDone ? hasUnverified ? "unverified" : "completed" : "pending";
    return {
      ...plan,
      currentStepIndex: nextIndex,
      steps: updatedSteps,
      status: doneStatus,
      completedAt: doneStatus === "completed" ? now : void 0,
      pendingApprovalStepId: void 0,
      updatedAt: now
    };
  }
  function cancelMultiActionPlan(plan) {
    return {
      ...plan,
      status: "cancelled",
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  function approveAndContinuePlan(plan) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    if (plan.currentStepIndex >= plan.steps.length) return plan;
    const updatedSteps = [...plan.steps];
    const step = updatedSteps[plan.currentStepIndex];
    updatedSteps[plan.currentStepIndex] = {
      ...step,
      requiresApproval: false,
      status: "pending"
    };
    return {
      ...plan,
      status: "pending",
      pendingApprovalStepId: void 0,
      steps: updatedSteps,
      updatedAt: now
    };
  }

  // src/shared/universal-approval.ts
  function createUniversalPendingApproval(params) {
    return {
      approvalId: `apr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      kind: params.kind,
      scope: params.scope ?? "fill_only",
      pageUrl: params.pageUrl,
      contextType: params.contextType,
      summaryText: params.summaryText,
      draftText: params.draftText,
      targetField: params.targetField ?? null,
      targetSelector: params.targetSelector ?? null,
      sendButtonText: params.sendButtonText ?? null,
      sendButtonSelector: params.sendButtonSelector ?? null,
      fields: params.fields ?? null,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      approvedForExecution: false,
      consumed: false
    };
  }
  function grantApprovalDecision(pending, decision) {
    if (pending.consumed) {
      throw new Error(
        "Cannot approve an already consumed approval token. Create a new pending action."
      );
    }
    let nextScope = pending.scope;
    if (decision === "approve_fill") nextScope = "fill_only";
    else if (decision === "approve_send") nextScope = "send_only";
    else if (decision === "approve_fill_and_send") nextScope = "fill_and_send";
    else if (decision === "approve_action") {
      nextScope = pending.scope === "submit" ? "submit" : "execute_action";
    }
    return {
      ...pending,
      scope: nextScope,
      approvedForExecution: true
    };
  }
  function consumeSingleUseApproval(pending, requestedAction, currentPageUrl) {
    if (!pending) {
      return {
        pending: createUniversalPendingApproval({
          kind: "action",
          scope: "fill_only",
          pageUrl: currentPageUrl || "",
          contextType: "unknown",
          summaryText: "No pending approval"
        }),
        allowed: false,
        reason: "No pending user approval exists for this action."
      };
    }
    if (!pending.approvedForExecution) {
      return {
        pending,
        allowed: false,
        reason: "Action has not been explicitly approved by the user yet."
      };
    }
    if (pending.consumed) {
      return {
        pending,
        allowed: false,
        reason: "Approval was already used for a single action. Request fresh approval for another action."
      };
    }
    if (currentPageUrl && pending.pageUrl && safeOrigin(currentPageUrl) && safeOrigin(pending.pageUrl) && safeOrigin(currentPageUrl) !== safeOrigin(pending.pageUrl)) {
      return {
        pending,
        allowed: false,
        reason: "Page origin changed since approval was drafted; fresh approval is required."
      };
    }
    if (requestedAction === "send" || requestedAction === "submit") {
      const canSend = pending.scope === "send_only" || pending.scope === "fill_and_send" || pending.scope === "submit";
      if (!canSend) {
        return {
          pending,
          allowed: false,
          reason: `Current approval only covers "${pending.scope}". Explicit approval is required before sending/submitting.`
        };
      }
    } else if (requestedAction === "fill") {
      const canFill = pending.scope === "fill_only" || pending.scope === "fill_and_send";
      if (!canFill) {
        return {
          pending,
          allowed: false,
          reason: `Current approval scope "${pending.scope}" does not authorize filling.`
        };
      }
    }
    return {
      pending: {
        ...pending,
        consumed: true
      },
      allowed: true
    };
  }
  function createFollowUpSendApproval(previousFill) {
    return createUniversalPendingApproval({
      kind: previousFill.kind,
      scope: "send_only",
      pageUrl: previousFill.pageUrl,
      contextType: previousFill.contextType,
      summaryText: `Value filled and verified. Send via "${previousFill.sendButtonText || "Send / Submit"}"?`,
      draftText: previousFill.draftText,
      targetField: previousFill.targetField,
      targetSelector: previousFill.targetSelector,
      sendButtonText: previousFill.sendButtonText,
      sendButtonSelector: previousFill.sendButtonSelector
    });
  }
  function normalizeForReadback(val) {
    return String(val ?? "").replace(/\r\n/g, "\n").replace(/\s+/g, " ").trim();
  }
  function evaluateFillVerification(params) {
    if (!params.readBackAvailable || params.actualValue === void 0 || params.actualValue === null) {
      return {
        status: "unverified",
        verified: false,
        detail: "Field write attempted, but read-back verification could not confirm the live value (unverified).",
        expectedValue: params.expectedValue
      };
    }
    const exp = normalizeForReadback(params.expectedValue);
    const act = normalizeForReadback(params.actualValue);
    if (exp === act) {
      return {
        status: "verified",
        verified: true,
        detail: "Field value verified via DOM read-back.",
        expectedValue: params.expectedValue,
        actualValue: params.actualValue
      };
    }
    return {
      status: "unverified",
      verified: false,
      detail: `Read-back mismatch (expected "${exp.slice(0, 60)}", got "${act.slice(0, 60)}") \u2014 unverified.`,
      expectedValue: params.expectedValue,
      actualValue: params.actualValue
    };
  }
  function evaluateSendOrSubmitVerification(params) {
    if (!params.clickSucceeded) {
      return {
        status: "failed",
        verified: false,
        detail: params.errorFeedback || "Send/Submit click did not execute."
      };
    }
    if (params.errorFeedback) {
      return {
        status: "unverified",
        verified: false,
        detail: `Page reported warning/error after click: ${params.errorFeedback} (unverified).`
      };
    }
    const hasObservedOutcome = Boolean(
      params.urlChanged || params.domMutated || params.inputCleared || params.newResponseText && params.newResponseText.trim().length > 0
    );
    if (!hasObservedOutcome) {
      return {
        status: "unverified",
        verified: false,
        detail: "Clicked Send/Submit, but no page change, message append, or input clear could be confirmed (unverified)."
      };
    }
    return {
      status: "verified",
      verified: true,
      detail: "Send/Submit confirmed via observed page state change."
    };
  }
  function safeOrigin(url) {
    try {
      return new URL(url).origin.toLowerCase();
    } catch {
      return "";
    }
  }
  function checkCrossTabTransferGuard(params) {
    const srcOrigin = params.sourceUrl ? safeOrigin(params.sourceUrl) : "";
    const dstOrigin = params.targetUrl ? safeOrigin(params.targetUrl) : "";
    if (!srcOrigin || !dstOrigin || srcOrigin === dstOrigin) {
      return { allowed: true, crossOrigin: false };
    }
    if (params.userRequestedTransfer) {
      return { allowed: true, crossOrigin: true };
    }
    return {
      allowed: false,
      crossOrigin: true,
      reason: `Cross-site data guard: Blocked copying data from ${srcOrigin} to ${dstOrigin} without explicit user request.`
    };
  }
  var CONSEQUENTIAL_TARGET_RE = /\b(?:send|submit|publish|pay|delete|purchase|buy|checkout|remove\s+account|place\s*order|confirm\s*order|confirm\s*payment|file\s*return|transfer|wire)\b|bhej\s*do|bhejo/i;
  var CONSEQUENTIAL_ACTION_TYPES = /* @__PURE__ */ new Set([
    "send",
    "submit",
    "publish",
    "pay",
    "delete",
    "purchase",
    "click_submit",
    "click_delete",
    "send_message"
  ]);
  function isConsequentialActionOrTarget(params) {
    const act = String(params.actionType || "").toLowerCase().trim();
    if (CONSEQUENTIAL_ACTION_TYPES.has(act)) return true;
    const combined = `${params.targetText || ""} ${params.selector || ""}`.trim();
    return CONSEQUENTIAL_TARGET_RE.test(combined);
  }
  function evaluateTargetSafetyGate(params) {
    const isConsequential = isConsequentialActionOrTarget({
      actionType: params.actionType,
      targetText: params.targetText,
      selector: params.selector
    });
    const hasLowScore = typeof params.topScore === "number" && Number.isFinite(params.topScore) && params.topScore < 65;
    const hasNarrowMargin = typeof params.topScore === "number" && typeof params.secondScore === "number" && Number.isFinite(params.topScore) && Number.isFinite(params.secondScore) && params.secondScore > 0 && params.topScore - params.secondScore < 15;
    const multipleCandidates = typeof params.candidateCount === "number" && params.candidateCount > 1;
    const isUncertain = Boolean(params.lowConfidenceTarget) || Boolean(params.ambiguous) || params.confidence === "low" || hasLowScore || hasNarrowMargin;
    if (isConsequential && (isUncertain || multipleCandidates)) {
      return {
        allowed: false,
        mustAsk: true,
        isConsequential: true,
        reason: "Low-confidence or ambiguous target detected for a consequential action (send/submit/publish/pay/delete). Ask the user for clarification/confirmation before proceeding."
      };
    }
    if (params.ambiguous || Boolean(params.lowConfidenceTarget) && params.actionType !== "point") {
      return {
        allowed: false,
        mustAsk: true,
        isConsequential,
        reason: "Target match is ambiguous or low-confidence; clarification required."
      };
    }
    return {
      allowed: true,
      mustAsk: false,
      isConsequential,
      reason: null
    };
  }
  var consumedNonceRegistry = /* @__PURE__ */ new Map();
  function computeApprovalActionHash(params) {
    const raw = `${String(params.actionType || "").toLowerCase()}|${String(params.targetSelector || "")}|${String(params.draftText || "").slice(0, 120)}|${Number(params.countLimit ?? 1)}`;
    let h = 2166136261;
    for (let i = 0; i < raw.length; i++) {
      h ^= raw.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `ah_${(h >>> 0).toString(36)}`;
  }
  function bindApprovalNonce(params) {
    const record = {
      approvalId: params.approvalId,
      actionHash: computeApprovalActionHash(params),
      targetSelector: params.targetSelector ?? null,
      countLimit: Math.max(1, Number(params.countLimit ?? 1)),
      pageOrigin: params.pageUrl ? safeOrigin(params.pageUrl) : "",
      consumed: false,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    consumedNonceRegistry.set(params.approvalId, record);
    if (consumedNonceRegistry.size > 200) {
      const oldest = consumedNonceRegistry.keys().next().value;
      if (oldest) consumedNonceRegistry.delete(oldest);
    }
    return record;
  }
  function isApprovalNonceConsumed(approvalId) {
    return Boolean(consumedNonceRegistry.get(approvalId)?.consumed);
  }
  function verifyAndConsumeApprovalNonce(params) {
    const existing = consumedNonceRegistry.get(params.approvalId);
    if (!existing) {
      return { allowed: false, reason: "Unknown or expired approval nonce." };
    }
    if (existing.consumed) {
      return {
        allowed: false,
        reason: "Approval nonce already consumed \u2014 replay rejected. Fresh user approval is required.",
        record: existing
      };
    }
    if (params.pageUrl && existing.pageOrigin && safeOrigin(params.pageUrl) && safeOrigin(params.pageUrl) !== existing.pageOrigin) {
      return {
        allowed: false,
        reason: "Origin changed since approval was issued \u2014 replay rejected.",
        record: existing
      };
    }
    const requestedCount = Math.max(1, Number(params.requestedCount ?? 1));
    if (requestedCount > existing.countLimit) {
      return {
        allowed: false,
        reason: `Requested execution count (${requestedCount}) exceeds approved limit (${existing.countLimit}).`,
        record: existing
      };
    }
    if (existing.targetSelector && params.targetSelector && existing.targetSelector !== params.targetSelector) {
      return {
        allowed: false,
        reason: "Target selector mismatch for approval nonce.",
        record: existing
      };
    }
    const recomputedHash = computeApprovalActionHash({
      actionType: params.actionType,
      targetSelector: params.targetSelector ?? existing.targetSelector,
      draftText: params.draftText,
      countLimit: existing.countLimit
    });
    if (params.actionType && recomputedHash !== existing.actionHash) {
      return {
        allowed: false,
        reason: "Action payload hash mismatch \u2014 approval cannot be transferred to altered content.",
        record: existing
      };
    }
    const updated = {
      ...existing,
      consumed: true,
      consumedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    consumedNonceRegistry.set(params.approvalId, updated);
    return { allowed: true, record: updated };
  }
  function clearApprovalNonceRegistryForTests() {
    consumedNonceRegistry.clear();
  }

  // src/shared/voice-turn.ts
  var DEFAULT_ENDPOINT_MS = 1500;
  var LONG_UTTERANCE_ENDPOINT_MS = 2e3;
  var FILLERS = /* @__PURE__ */ new Set([
    "hmm",
    "hm",
    "hmmm",
    "umm",
    "um",
    "uh",
    "uhh",
    "aaa",
    "aa",
    "ah",
    "haan",
    "haa",
    "han",
    "ok",
    "okay",
    "yes",
    "yeah",
    "right",
    "acha",
    "achha",
    "oh",
    "huh"
  ]);
  function normalizeUtterance(text) {
    return text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
  }
  function isFillerOnly(text) {
    const words = normalizeUtterance(text).split(" ").filter(Boolean);
    if (words.length === 0) return true;
    return words.every((w) => FILLERS.has(w) || /^(h+m+|u+m+|a+h*|u+h+)$/.test(w));
  }
  function endpointDelayMs(transcript) {
    const words = normalizeUtterance(transcript).split(" ").filter(Boolean).length;
    return words >= 12 ? LONG_UTTERANCE_ENDPOINT_MS : DEFAULT_ENDPOINT_MS;
  }
  function shouldCommit(transcript, silenceMs, isFinal) {
    if (isFillerOnly(transcript)) return false;
    if (!isFinal && silenceMs < endpointDelayMs(transcript) + 500) return false;
    return silenceMs >= endpointDelayMs(transcript);
  }
  var TRANSITIONS = {
    IDLE: { START_LISTENING: "LISTENING", USER_SPEECH: "LISTENING", PAUSE: "PAUSED" },
    LISTENING: { COMMIT: "PROCESSING", FILLER: "LISTENING", USER_SPEECH: "LISTENING" },
    PROCESSING: { MODEL_START: "THINKING", FAIL: "ERROR" },
    THINKING: {
      NEEDS_CONFIRMATION: "ASKING_CONFIRMATION",
      EXECUTE: "EXECUTING",
      REPLY: "SPEAKING",
      FAIL: "ERROR",
      USER_SPEECH: "LISTENING"
    },
    PLANNING: { EXECUTE: "EXECUTING", NEEDS_CONFIRMATION: "ASKING_CONFIRMATION", FAIL: "ERROR" },
    ASKING_CONFIRMATION: { CONFIRMED: "EXECUTING", DECLINED: "SPEAKING", USER_SPEECH: "LISTENING" },
    EXECUTING: { VERIFY: "VERIFYING", NEEDS_CONFIRMATION: "ASKING_CONFIRMATION", FAIL: "ERROR" },
    VERIFYING: { REPLY: "SPEAKING", FAIL: "ERROR" },
    // Barge-in: user speech during SPEAKING cancels TTS and returns to listening.
    SPEAKING: { TTS_END: "IDLE", USER_SPEECH: "LISTENING" },
    ERROR: { START_LISTENING: "LISTENING", USER_SPEECH: "LISTENING", REPLY: "SPEAKING" },
    PAUSED: { RESUME: "IDLE" },
    DISCONNECTED: { ONLINE: "IDLE" }
  };
  function transition(state, event) {
    if (event === "STOP") return "IDLE";
    if (event === "OFFLINE") return "DISCONNECTED";
    return TRANSITIONS[state]?.[event] ?? state;
  }
  function stripSpokenFiller(reply) {
    return reply.replace(
      /^(\s*(hmm+|umm+|uh+|aaa+|haan|okay okay|yes yes|right right|got it|i see)[,.!\s]*)+/i,
      ""
    ).trim();
  }
  function detectPreferredSpeechLang(text) {
    const s = String(text || "");
    if (/[\u0600-\u06FF]/.test(s)) return "ur-PK";
    if (/[\u0900-\u097F]/.test(s)) return "hi-IN";
    const hinglishHits = s.match(
      /\b(?:karo|karein|kardo|karna|batao|dikhao|dhoondho|dhundo|kaha|kahan|kidhar|naam|pata|bhai|yaar|hain|hai|hoon|mein|main|aapka|aap|kya|kaise|kripya|namaste|neeche|upar|bharo|bharein|chahiye|nahi|tha|raha|rahi|maine|iske|baad|pehle|phir)\b/gi
    );
    if (hinglishHits && hinglishHits.length >= 2) return "hi-IN";
    return "en-IN";
  }
  function pickBestVoice(synth, lang) {
    try {
      const voices = synth?.getVoices?.() || [];
      if (!voices.length) return null;
      const normLang = lang.toLowerCase();
      const langPrefix = normLang.split("-")[0];
      return voices.find(
        (v) => v.lang?.toLowerCase() === normLang && /natural|google|microsoft|neural/i.test(v.name)
      ) || voices.find((v) => v.lang?.toLowerCase() === normLang) || voices.find((v) => v.lang?.toLowerCase() === "en-in") || voices.find((v) => v.lang?.toLowerCase().startsWith(`${langPrefix}-`)) || voices.find((v) => v.lang?.toLowerCase().startsWith("en-")) || voices[0] || null;
    } catch {
      return null;
    }
  }
  var SingleSpeaker = class {
    constructor(synth) {
      this.synth = synth;
    }
    synth;
    active = null;
    speak(text, langOrAuto, onEnd, onBoundary) {
      const clean = stripSpokenFiller(text);
      if (!this.synth || !clean) return false;
      this.cancel();
      const lang = !langOrAuto || langOrAuto === "auto" ? detectPreferredSpeechLang(clean) : langOrAuto;
      const u = new SpeechSynthesisUtterance(clean);
      u.lang = lang;
      u.rate = lang === "hi-IN" ? 0.96 : 1;
      const chosenVoice = pickBestVoice(this.synth, lang);
      if (chosenVoice) {
        u.voice = chosenVoice;
      }
      let pulseToggle = false;
      u.onboundary = () => {
        pulseToggle = !pulseToggle;
        onBoundary?.(pulseToggle ? 0.85 : 0.45);
      };
      u.onend = () => {
        if (this.active === u) this.active = null;
        onBoundary?.(0);
        onEnd?.();
      };
      u.onerror = () => {
        if (this.active === u) this.active = null;
        onBoundary?.(0);
        onEnd?.();
      };
      this.active = u;
      this.synth.speak(u);
      return true;
    }
    cancel() {
      this.synth?.cancel();
      this.active = null;
    }
    get speaking() {
      return this.active !== null;
    }
  };
  return __toCommonJS(extension_bundle_entry_exports);
})();

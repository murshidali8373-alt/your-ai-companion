/**
 * AI Buddy Action Verification & Screenshot Privacy Redactor
 *
 * - Runs pre/post DOM & URL state diffs after browser actions and reports strictly
 *   honest status: "verified" | "failed" | "unverified".
 * - Temporarily blacks out visible password/OTP/card inputs before tab screenshot capture
 *   and restores original styles in a guaranteed `finally` block.
 */
(function initActionVerifier(globalScope) {
  "use strict";

  function evaluatePostActionVerification(pre, post, opts) {
    const action = String(opts?.action || "").toLowerCase();
    if (!opts?.executedOk) {
      return {
        status: "failed",
        verified: false,
        detail: opts?.error || `Action "${action || "unknown"}" did not execute.`,
      };
    }

    if (action === "fill" || action === "type" || action === "fill_field") {
      const expected = String(opts?.expectedValue ?? "").trim();
      const readBack =
        post && post.readBackValue !== undefined && post.readBackValue !== null
          ? String(post.readBackValue).trim()
          : null;
      if (readBack === null) {
        return {
          status: "unverified",
          verified: false,
          detail: "Value write executed, but DOM read-back could not confirm it (unverified).",
        };
      }
      if (!expected || readBack === expected || readBack.includes(expected)) {
        return {
          status: "verified",
          verified: true,
          detail: "Value verified via post-action DOM read-back.",
        };
      }
      return {
        status: "unverified",
        verified: false,
        detail: `Read-back mismatch after fill (got "${readBack.slice(0, 40)}" instead of "${expected.slice(0, 40)}") — unverified.`,
      };
    }

    const urlChanged = Boolean(pre?.url && post?.url && pre.url !== post.url);
    const titleChanged = Boolean(pre?.title && post?.title && pre.title !== post.title);
    const controlCountChanged =
      typeof pre?.controlCount === "number" &&
      typeof post?.controlCount === "number" &&
      pre.controlCount !== post.controlCount;
    const textChanged = Boolean(pre?.textDigest && post?.textDigest && pre.textDigest !== post.textDigest);
    const activeTabChanged = Boolean(pre?.activeTabLabel && post?.activeTabLabel && pre.activeTabLabel !== post.activeTabLabel);
    const domMutated = Boolean(post?.domMutated || titleChanged || controlCountChanged || textChanged || activeTabChanged);

    if (post?.errorFeedback) {
      return {
        status: "unverified",
        verified: false,
        detail: `Page showed warning/error after action: ${post.errorFeedback} (unverified).`,
      };
    }

    if (urlChanged || domMutated || post?.inputCleared || post?.explicitSuccessBanner) {
      return {
        status: "verified",
        verified: true,
        urlChanged,
        domMutated,
        detail: urlChanged
          ? "Action confirmed by URL navigation."
          : "Action confirmed by live DOM/state change.",
      };
    }

    return {
      status: "unverified",
      verified: false,
      urlChanged: false,
      domMutated: false,
      detail: "Action dispatched, but no DOM change, state update, or URL change could be confirmed (unverified).",
    };
  }

  /**
   * Injected into active tab immediately before `captureVisibleTab` and removed right after.
   */
  function applySensitiveMaskInPage() {
    const MASK_CLASS = "ai-buddy-privacy-mask-overlay";
    const SENSITIVE_RE =
      /pass(?:word|wd)?|otp|(?<!postal[\s_-])(?<![a-z0-9])pin(?![a-z0-9]|[\s_-]*code\b)|cvv|cvc|credit.?card|debit.?card|card.?number|secret|token|ssn|aadhaar/i;
    const masked = [];
    try {
      const inputs = document.querySelectorAll(
        'input[type="password"], input[autocomplete*="cc-"], input[autocomplete="one-time-code"], input, textarea',
      );
      for (const el of inputs) {
        const type = String(el.type || "").toLowerCase();
        const sig = `${type} ${el.name || ""} ${el.id || ""} ${el.autocomplete || ""} ${el.getAttribute("aria-label") || ""}`;
        const isSensitive = type === "password" || SENSITIVE_RE.test(sig);
        if (!isSensitive) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const overlay = document.createElement("div");
        overlay.className = MASK_CLASS;
        overlay.setAttribute("data-ai-buddy-mask", "1");
        overlay.style.cssText = [
          "position:fixed",
          `left:${Math.round(r.left)}px`,
          `top:${Math.round(r.top)}px`,
          `width:${Math.round(r.width)}px`,
          `height:${Math.round(r.height)}px`,
          "background:#090d16",
          "z-index:2147483646",
          "pointer-events:none",
          "border-radius:4px",
        ].join(";");
        document.documentElement.appendChild(overlay);
        masked.push(overlay.className);
      }
    } catch {}
    return masked.length;
  }

  function removeSensitiveMaskInPage() {
    try {
      document.querySelectorAll('[data-ai-buddy-mask="1"]').forEach((n) => n.remove());
    } catch {}
  }

  globalScope.AiBuddyActionVerifier = {
    evaluatePostActionVerification,
    applySensitiveMaskInPage,
    removeSensitiveMaskInPage,
  };
})(typeof globalThis !== "undefined" ? globalThis : self);

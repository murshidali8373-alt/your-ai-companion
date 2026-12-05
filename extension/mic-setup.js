(function initMicSetupPage() {
  "use strict";

  const btn = document.getElementById("grantMicBtn");
  const statusEl = document.getElementById("micStatus");

  async function requestMicAccess() {
    if (!btn || !statusEl) return;
    btn.disabled = true;
    statusEl.className = "status";
    statusEl.textContent = "Requesting browser microphone access…";

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
      statusEl.className = "status err";
      statusEl.textContent = "Microphone APIs are unavailable in this browser window.";
      btn.disabled = false;
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      statusEl.className = "status ok";
      statusEl.textContent =
        "Microphone permission granted! You can close this tab and use Talk / Live Mode in the AI Buddy side panel.";
      if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
        chrome.runtime.sendMessage({ type: "MIC_PERMISSION_GRANTED" }).catch(() => {});
      }
    } catch (err) {
      const name = err && err.name ? err.name : "PermissionError";
      statusEl.className = "status err";
      statusEl.textContent =
        name === "NotAllowedError"
          ? "Permission blocked. Click the lock/tune icon in Chrome's address bar for this page and set Microphone to Allow, or type directly in chat."
          : `Could not activate microphone (${name}). Typed chat in AI Buddy remains ready anytime.`;
    } finally {
      btn.disabled = false;
    }
  }

  btn?.addEventListener("click", requestMicAccess);
})();

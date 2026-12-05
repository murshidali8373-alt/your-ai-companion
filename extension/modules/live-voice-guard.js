/**
 * AI Buddy Live Voice & Echo Guardrails (MV3 Side Panel)
 *
 * - Enforces 500ms post-TTS echo cooldown + transcript echo suppression against last Buddy speech.
 * - Debounces duplicate/chunked `SpeechRecognition` final events (350ms single-flight).
 * - Guarantees one-shot auto-mic per clarification prompt so mic never loops indefinitely.
 * - Provides MV3 extension-tab microphone permission setup trigger when side panel permission is blocked.
 */
(function initVoiceGuard(globalScope) {
  "use strict";

  const ECHO_COOLDOWN_MS = 500;
  const FINAL_DEBOUNCE_MS = 350;

  let ttsActive = false;
  let lastTtsEndedAtMs = 0;
  let lastSpokenNorm = "";
  let finalDebounceTimer = null;
  let bufferedFinalTranscript = "";
  let lastFinalSig = "";
  let lastFinalAtMs = 0;
  let lastAutoMicReasonKey = "";

  function normalizeForEcho(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function noteTtsStarted(spokenText) {
    ttsActive = true;
    if (spokenText) {
      lastSpokenNorm = normalizeForEcho(spokenText).slice(0, 400);
    }
  }

  function noteTtsEnded(spokenText) {
    ttsActive = false;
    lastTtsEndedAtMs = Date.now();
    if (spokenText) {
      lastSpokenNorm = normalizeForEcho(spokenText).slice(0, 400);
    }
  }

  function isEchoTranscript(transcript, nowMs = Date.now()) {
    const clean = normalizeForEcho(transcript);
    if (!clean || clean.length < 3) return false;
    const withinCooldown = !ttsActive && lastTtsEndedAtMs > 0 && nowMs - lastTtsEndedAtMs < ECHO_COOLDOWN_MS;
    if (!ttsActive && !withinCooldown) return false;
    if (!lastSpokenNorm) return withinCooldown;
    return lastSpokenNorm.includes(clean) || (clean.length >= 12 && lastSpokenNorm.startsWith(clean.slice(0, 12)));
  }

  function scheduleDebouncedFinalTranscript(transcript, onCommit) {
    const clean = String(transcript || "").trim();
    if (!clean) return;
    if (isEchoTranscript(clean)) return;

    bufferedFinalTranscript = bufferedFinalTranscript
      ? `${bufferedFinalTranscript} ${clean}`.trim()
      : clean;

    if (finalDebounceTimer) {
      clearTimeout(finalDebounceTimer);
    }
    finalDebounceTimer = setTimeout(() => {
      finalDebounceTimer = null;
      const toCommit = bufferedFinalTranscript.trim();
      bufferedFinalTranscript = "";
      if (!toCommit) return;

      const sig = normalizeForEcho(toCommit);
      const now = Date.now();
      if (sig && sig === lastFinalSig && now - lastFinalAtMs < 1400) {
        return;
      }
      lastFinalSig = sig;
      lastFinalAtMs = now;
      if (typeof onCommit === "function") {
        onCommit(toCommit);
      }
    }, FINAL_DEBOUNCE_MS);
  }

  function clearPendingFinalTranscript() {
    if (finalDebounceTimer) {
      clearTimeout(finalDebounceTimer);
      finalDebounceTimer = null;
    }
    bufferedFinalTranscript = "";
  }

  function claimAutoMicTurn(turnKey) {
    const key = String(turnKey || "default");
    if (lastAutoMicReasonKey === key) return false;
    lastAutoMicReasonKey = key;
    return true;
  }

  function resetAutoMicTurn() {
    lastAutoMicReasonKey = "";
  }

  async function openMicPermissionSetup() {
    try {
      if (typeof chrome !== "undefined" && chrome.runtime?.getURL && chrome.tabs?.create) {
        const url = chrome.runtime.getURL("mic-setup.html");
        await chrome.tabs.create({ url, active: true });
        return { ok: true, opened: true, url };
      }
    } catch {}
    return { ok: false, opened: false };
  }

  globalScope.AiBuddyVoiceGuard = {
    ECHO_COOLDOWN_MS,
    FINAL_DEBOUNCE_MS,
    noteTtsStarted,
    noteTtsEnded,
    isEchoTranscript,
    scheduleDebouncedFinalTranscript,
    clearPendingFinalTranscript,
    claimAutoMicTurn,
    resetAutoMicTurn,
    openMicPermissionSetup,
    getDiagnostics: () => ({
      ttsActive,
      lastTtsEndedAtMs,
      lastAutoMicReasonKey,
    }),
  };
})(typeof globalThis !== "undefined" ? globalThis : self);

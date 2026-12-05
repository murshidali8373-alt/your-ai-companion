/**
 * AI Buddy SW Session State, Keyed Options, AbortController Registry & Hibernation Persistence
 *
 * Replaces fragile global FIFO queues (`pendingAskOptionsQueue`) with correlationId-keyed maps,
 * tracks in-flight AbortControllers for real Stop/Cancel abortion, and mirrors active task
 * session state into `chrome.storage.session` across MV3 Service Worker hibernation.
 */
(function initSwSessionState(globalScope) {
  "use strict";

  const SESSION_CONTEXT_KEY = "ai_buddy_sw_task_context_v1";
  const CONVERSATION_KEY = "ai_buddy_sw_conv_buffer_v1";

  const askOptionsById = new Map();
  const inFlightAborts = new Map();

  function putAskOptions(correlationId, opts) {
    if (!correlationId) return;
    askOptionsById.set(String(correlationId), {
      ...(opts && typeof opts === "object" ? opts : {}),
      createdAtMs: Date.now(),
    });
    // Bounded eviction to avoid unbounded growth
    if (askOptionsById.size > 40) {
      const oldestKey = askOptionsById.keys().next().value;
      if (oldestKey) askOptionsById.delete(oldestKey);
    }
  }

  function takeAskOptions(correlationId) {
    if (!correlationId) return {};
    const key = String(correlationId);
    const val = askOptionsById.get(key) || {};
    askOptionsById.delete(key);
    return val;
  }

  function registerAbortController(requestId) {
    const id = String(requestId || `req_${Date.now().toString(36)}`);
    const existing = inFlightAborts.get(id);
    if (existing) {
      try {
        existing.abort("superseded");
      } catch {}
    }
    const ctrl = new AbortController();
    inFlightAborts.set(id, ctrl);
    if (inFlightAborts.size > 30) {
      const oldest = inFlightAborts.keys().next().value;
      if (oldest && oldest !== id) inFlightAborts.delete(oldest);
    }
    return { requestId: id, controller: ctrl, signal: ctrl.signal };
  }

  function abortRequest(requestId, reason = "user_cancelled") {
    if (requestId === "*" || !requestId) {
      let abortedCount = 0;
      for (const [id, ctrl] of inFlightAborts.entries()) {
        try {
          if (!ctrl.signal.aborted) {
            ctrl.abort(reason);
            abortedCount += 1;
          }
        } catch {}
        inFlightAborts.delete(id);
      }
      return abortedCount;
    }
    const key = String(requestId);
    const ctrl = inFlightAborts.get(key);
    if (!ctrl) return 0;
    try {
      if (!ctrl.signal.aborted) {
        ctrl.abort(reason);
      }
    } catch {}
    inFlightAborts.delete(key);
    return 1;
  }

  function clearAbortController(requestId) {
    if (requestId) {
      inFlightAborts.delete(String(requestId));
    }
  }

  function getSessionStorageArea() {
    if (typeof chrome === "undefined") return null;
    return chrome.storage?.session || chrome.storage?.local || null;
  }

  async function saveSessionContext(ctx) {
    const area = getSessionStorageArea();
    if (!area?.set) return false;
    try {
      await area.set({ [SESSION_CONTEXT_KEY]: ctx || null });
      return true;
    } catch {
      return false;
    }
  }

  async function loadSessionContext() {
    const area = getSessionStorageArea();
    if (!area?.get) return null;
    try {
      const res = await area.get(SESSION_CONTEXT_KEY);
      return res?.[SESSION_CONTEXT_KEY] || null;
    } catch {
      return null;
    }
  }

  async function saveConversationBuffer(buffer) {
    const area = getSessionStorageArea();
    if (!area?.set) return false;
    try {
      const safeList = Array.isArray(buffer) ? buffer.slice(-6) : [];
      await area.set({ [CONVERSATION_KEY]: safeList });
      return true;
    } catch {
      return false;
    }
  }

  async function loadConversationBuffer() {
    const area = getSessionStorageArea();
    if (!area?.get) return null;
    try {
      const res = await area.get(CONVERSATION_KEY);
      return Array.isArray(res?.[CONVERSATION_KEY]) ? res[CONVERSATION_KEY] : null;
    } catch {
      return null;
    }
  }

  globalScope.AiBuddySwSessionState = {
    putAskOptions,
    takeAskOptions,
    registerAbortController,
    abortRequest,
    clearAbortController,
    saveSessionContext,
    loadSessionContext,
    saveConversationBuffer,
    loadConversationBuffer,
  };
})(typeof globalThis !== "undefined" ? globalThis : self);

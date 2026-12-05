// Signals AI Buddy extension presence to the web page
window.__AI_BUDDY_EXTENSION__ = true;
window.dispatchEvent(
  new CustomEvent("AI_BUDDY_EXTENSION_READY", { detail: { installed: true, version: "0.1.0" } }),
);

if (!window.__AI_BUDDY_BRIDGE_BOUND__) {
  window.__AI_BUDDY_BRIDGE_BOUND__ = true;

  const sanitizeLogUrl = (rawUrl) => {
    try {
      const u = new URL(String(rawUrl));
      return `${u.origin}${u.pathname}`;
    } catch {
      return "invalid-url";
    }
  };

  const bridgeLog = (level, event, detail = {}) => {
    if (level !== "error" && level !== "warn") return;
    try {
      const logger = level === "error" ? console.error : console.warn;
      logger("[AI Buddy][Bridge]", {
        ts: new Date().toISOString(),
        event,
        frame: window.top === window ? "top" : "subframe",
        error: detail?.error ? String(detail.error).slice(0, 160) : undefined,
      });
    } catch {}
  };

  const sendToRuntimeSafe = (payload, eventName, onAck) => {
    try {
      if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
        bridgeLog("warn", `${eventName}:runtime_unavailable`);
        return;
      }
      bridgeLog("debug", `${eventName}:outbound`, { type: payload?.type });
      chrome.runtime.sendMessage(payload, (res) => {
        const lastErr = chrome.runtime?.lastError;
        if (lastErr) {
          bridgeLog("error", `${eventName}:last_error`, {
            type: payload?.type,
            error: lastErr.message || String(lastErr),
          });
          return;
        }
        bridgeLog("debug", `${eventName}:ack`, {
          type: payload?.type,
          ok: Boolean(res?.ok),
          error: res?.error || undefined,
        });
        if (typeof onAck === "function") onAck(res);
      });
    } catch (err) {
      bridgeLog("error", `${eventName}:context_error`, {
        type: payload?.type,
        error: String(err?.message || err),
      });
    }
  };

  // Accepts presence ping or session synchronization
  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== window.location.origin) return;
    const d = e.data;
    if (!d || typeof d !== "object") return;

    if (d.type === "AI_BUDDY_PING") {
      window.__AI_BUDDY_EXTENSION__ = true;
      window.postMessage({ type: "AI_BUDDY_PONG", version: "0.1.0" }, window.location.origin);
      bridgeLog("debug", "page_ping_pong");
      return;
    }

    if (d.type === "AI_BUDDY_OPEN_PANEL") {
      if (window.top !== window) return;
      sendToRuntimeSafe({ type: "OPEN_SIDE_PANEL" }, "open_panel");
      return;
    }

    if (d.type === "AI_BUDDY_SESSION" || d.type === "AI_BUDDY_GUEST_CONNECT") {
      // Security guard: Strict route check - only accept session synchronization on /connect
      const currentPath = window.location.pathname.replace(/\/+$/, "") || "/";
      if (currentPath !== "/connect") return void bridgeLog("warn", "session_sync:rejected_route", { currentPath });

      sendToRuntimeSafe(
        {
          type: "SAVE_SESSION",
          session: {
            apiBase: window.location.origin,
            accessToken: typeof d.accessToken === "string" ? d.accessToken : undefined,
            refreshToken: typeof d.refreshToken === "string" ? d.refreshToken : undefined,
            expiresAt: typeof d.expiresAt === "number" ? d.expiresAt : undefined,
            email: d.email || (d.type === "AI_BUDDY_GUEST_CONNECT" ? "Guest User" : undefined),
            isGuest: d.type === "AI_BUDDY_GUEST_CONNECT" || !d.accessToken,
          },
        },
        "save_session",
        (res) => {
          if (res && res.ok) {
            window.postMessage(
              { type: "AI_BUDDY_EXT_ACK", isGuest: !d.accessToken },
              window.location.origin,
            );
          } else {
            bridgeLog("warn", "save_session:rejected_by_sw", {
              error: res?.error || "no_response",
            });
          }
        },
      );
    }
  });

  // Proxy fetch handler for background worker when running under Cloud Run / auth bridge environments
  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (
        sender?.id &&
        typeof chrome.runtime?.id === "string" &&
        sender.id !== chrome.runtime.id
      ) {
        bridgeLog("warn", "runtime_msg:rejected_sender");
        return false;
      }
      if (!msg || typeof msg !== "object" || typeof msg.type !== "string") {
        bridgeLog("warn", "runtime_msg:invalid_payload");
        return false;
      }

      bridgeLog("debug", "runtime_msg:received", {
        type: msg.type,
        traceId: msg.__traceId || undefined,
        senderId: sender?.id || undefined,
      });

      if (msg.type === "AI_BUDDY_PAGE_FETCH") {
        const { url, method = "GET", headers = {}, body, __traceId } = msg;
        const startedAt = Date.now();
        const targetSummary = sanitizeLogUrl(url);
        let settled = false;
        const safeRespond = (payload) => {
          if (settled) return;
          settled = true;
          try {
            sendResponse(payload);
          } catch (err) {
            bridgeLog("warn", "page_fetch:sendResponse_failed", {
              traceId: __traceId,
              target: targetSummary,
              error: String(err?.message || err),
            });
          }
        };

        let parsedTarget = null;
        try {
          parsedTarget = new URL(String(url));
        } catch {
          parsedTarget = null;
        }
        const safeMethod = String(method || "GET").toUpperCase();
        const allowedMethods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);
        if (
          !parsedTarget ||
          (parsedTarget.protocol !== "https:" && parsedTarget.protocol !== "http:") ||
          parsedTarget.origin !== window.location.origin ||
          !parsedTarget.pathname.startsWith("/api/") ||
          !allowedMethods.has(safeMethod)
        ) {
          bridgeLog("warn", "page_fetch:blocked_target", {
            traceId: __traceId,
            target: targetSummary,
          });
          safeRespond({
            ok: false,
            status: 403,
            error: "Blocked bridge fetch target outside same-origin /api/* policy.",
          });
          return false;
        }

        const safeHeaders = {};
        if (headers && typeof headers === "object") {
          for (const [hk, hv] of Object.entries(headers)) {
            const lower = String(hk).toLowerCase();
            if (
              lower === "cookie" ||
              lower === "host" ||
              lower === "origin" ||
              lower === "referer" ||
              lower.startsWith("x-forwarded-")
            ) {
              continue;
            }
            if (typeof hv === "string" || typeof hv === "number") {
              safeHeaders[hk] = String(hv);
            }
          }
        }

        fetch(parsedTarget.toString(), {
          method: safeMethod,
          headers: safeHeaders,
          body: body ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
          credentials: "include",
        })
          .then(async (res) => {
            const text = await res.text();
            let json = null;
            try {
              json = JSON.parse(text);
            } catch {}
            bridgeLog("debug", "page_fetch:completed", {
              traceId: __traceId,
              target: targetSummary,
              status: res.status,
              ok: res.ok,
              elapsedMs: Date.now() - startedAt,
            });
            safeRespond({
              ok: res.ok,
              status: res.status,
              contentType: res.headers.get("content-type") || "",
              text,
              json,
            });
          })
          .catch((err) => {
            const errMsg = String(err?.message || err);
            bridgeLog("error", "page_fetch:failed", {
              traceId: __traceId,
              target: targetSummary,
              elapsedMs: Date.now() - startedAt,
              error: errMsg,
            });
            safeRespond({
              ok: false,
              status: 0,
              error: errMsg,
            });
          });
        return true; // Keep message channel open for async response
      }

      bridgeLog("debug", "runtime_msg:ignored", { type: msg.type, traceId: msg.__traceId });
      return false;
    });
  }

  // SPA navigation listeners (popstate, hashchange, history.pushState/replaceState)
  if (window.top === window && !window.__AI_BUDDY_SPA_LISTENERS_BOUND__) {
    window.__AI_BUDDY_SPA_LISTENERS_BOUND__ = true;
    let lastKnownHref = window.location.href;

    const emitSpaRouteChange = (trigger) => {
      try {
        const nextHref = window.location.href;
        const prevParsed = new URL(lastKnownHref);
        const nextParsed = new URL(nextHref);
        const samePageSpa =
          prevParsed.origin === nextParsed.origin && prevParsed.pathname === nextParsed.pathname;
        lastKnownHref = nextHref;
        sendToRuntimeSafe(
          {
            type: "SPA_ROUTE_CHANGED",
            trigger,
            url: nextHref,
            prevUrl: prevParsed.href,
            origin: nextParsed.origin,
            pathname: nextParsed.pathname,
            samePageSpa,
            title: document.title || "",
          },
          "spa_route",
        );
      } catch {}
    };

    window.addEventListener("popstate", () => emitSpaRouteChange("popstate"));
    window.addEventListener("hashchange", () => emitSpaRouteChange("hashchange"));

    try {
      const origPushState = window.history.pushState;
      if (typeof origPushState === "function") {
        window.history.pushState = function (...args) {
          const ret = origPushState.apply(this, args);
          emitSpaRouteChange("pushState");
          return ret;
        };
      }
      const origReplaceState = window.history.replaceState;
      if (typeof origReplaceState === "function") {
        window.history.replaceState = function (...args) {
          const ret = origReplaceState.apply(this, args);
          emitSpaRouteChange("replaceState");
          return ret;
        };
      }
    } catch {}
  }
}

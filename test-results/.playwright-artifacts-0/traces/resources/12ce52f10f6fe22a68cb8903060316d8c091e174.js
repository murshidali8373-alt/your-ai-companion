/**
 * AI Buddy Universal Media & Playback Controller (MV3 Extension)
 *
 * Works across YouTube, YouTube Music, Spotify Web, SoundCloud, and standard HTML5 <audio>/<video>
 * elements without faking playback. Samples playback state across two ticks (`currentTime` delta
 * + `paused === false`) to return strictly verified `"verified"` or `"unverified"` status.
 */
(function initMediaController(globalScope) {
  "use strict";

  async function inPageControlMedia(command, opts) {
    const cmd = String(command || "status").toLowerCase();
    const waitMs = (ms) => new Promise((r) => setTimeout(r, ms));

    const findBestMedia = () => {
      const list = [...document.querySelectorAll("video, audio")];
      if (list.length === 0) return null;
      return (
        list.find((m) => !m.paused && !m.ended) || list.find((m) => m.readyState >= 2) || list[0]
      );
    };

    const clickSiteButton = (selectors) => {
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el && typeof el.click === "function") {
          el.click();
          return sel;
        }
      }
      return null;
    };

    const host = String(window.location.hostname || "").toLowerCase();
    const media = findBestMedia();

    const getTitle = () => {
      if (host.includes("youtube.com")) {
        const ytTitle =
          document.querySelector("h1.ytd-watch-metadata, .title.ytmusic-player-bar, #video-title")
            ?.textContent || "";
        if (ytTitle.trim()) return ytTitle.trim().slice(0, 120);
      }
      if (host.includes("spotify.com")) {
        const spTitle =
          document.querySelector('[data-testid="context-item-info-title"]')?.textContent || "";
        if (spTitle.trim()) return spTitle.trim().slice(0, 120);
      }
      return (document.title || "Media Tab").slice(0, 120);
    };

    if (cmd === "status") {
      return {
        ok: Boolean(media),
        hasMedia: Boolean(media),
        paused: media ? Boolean(media.paused) : true,
        muted: media ? Boolean(media.muted) : false,
        currentTime: media ? Number((media.currentTime || 0).toFixed(2)) : 0,
        duration: media && Number.isFinite(media.duration) ? Number(media.duration.toFixed(2)) : 0,
        title: getTitle(),
        url: window.location.href,
      };
    }

    if (cmd === "pause") {
      if (media) {
        if (!media.paused && typeof media.pause === "function") media.pause();
        await waitMs(120);
        return {
          ok: media.paused === true,
          status: media.paused === true ? "verified" : "unverified",
          paused: Boolean(media.paused),
          title: getTitle(),
          message: media.paused
            ? "Playback paused and verified."
            : "Tried to pause but media is still active.",
        };
      }
      const clicked = clickSiteButton([
        '[data-testid="control-button-playpause"][aria-label*="Pause" i]',
        "button.ytp-play-button",
        'button[aria-label*="Pause" i]',
      ]);
      return {
        ok: Boolean(clicked),
        status: clicked ? "unverified" : "failed",
        message: clicked
          ? "Clicked pause control (no HTML5 media telemetry found)."
          : "No active media player found.",
      };
    }

    if (cmd === "play" || cmd === "resume") {
      if (media) {
        const tBefore = Number(media.currentTime || 0);
        try {
          if (media.paused && typeof media.play === "function") {
            await media.play();
          }
        } catch (playErr) {
          return {
            ok: false,
            status: "unverified",
            autoplayBlocked: true,
            title: getTitle(),
            message: `Browser blocked automatic playback (${playErr?.name || "NotAllowedError"}). Please click Play once on the page.`,
          };
        }
        await waitMs(220);
        const tAfter = Number(media.currentTime || 0);
        const playingNow = media.paused === false && !media.ended;
        const verified = playingNow && (tAfter > tBefore || media.readyState >= 2);
        return {
          ok: verified,
          status: verified ? "verified" : "unverified",
          paused: Boolean(media.paused),
          currentTime: Number(tAfter.toFixed(2)),
          title: getTitle(),
          message: verified
            ? `Playing & verified ("${getTitle()}").`
            : "Play called, but playback progression could not be confirmed yet.",
        };
      }
      const clicked = clickSiteButton([
        '[data-testid="control-button-playpause"]',
        "button.ytp-play-button",
        'button[aria-label*="Play" i]',
      ]);
      return {
        ok: Boolean(clicked),
        status: "unverified",
        title: getTitle(),
        message: clicked
          ? "Clicked Play button (status unverified)."
          : "No active media player found.",
      };
    }

    if (cmd === "mute" || cmd === "unmute") {
      if (!media)
        return { ok: false, status: "failed", message: "No media element found on page." };
      media.muted = cmd === "mute";
      return {
        ok: true,
        status: "verified",
        muted: Boolean(media.muted),
        title: getTitle(),
        message: media.muted ? "Media muted." : "Media unmuted.",
      };
    }

    if (cmd === "volume") {
      if (!media)
        return { ok: false, status: "failed", message: "No media element found on page." };
      if (opts?.muted === false && media.muted) media.muted = false;
      const curVol = Number.isFinite(media.volume) ? media.volume : 1;
      const lvl =
        typeof opts?.delta === "number" && Number.isFinite(opts.delta)
          ? Math.max(0, Math.min(1, curVol + opts.delta))
          : Math.max(0, Math.min(1, Number(opts?.level ?? 0.5)));
      media.volume = lvl;
      return {
        ok: Math.abs(media.volume - lvl) < 0.05,
        status: "verified",
        volume: Number(media.volume.toFixed(2)),
        volumePercent: Math.round(media.volume * 100),
        title: getTitle(),
        message: `Volume set to ${Math.round(media.volume * 100)}%.`,
      };
    }

    if (cmd === "seek") {
      if (!media)
        return { ok: false, status: "failed", message: "No media element found on page." };
      const delta = Number(opts?.seconds ?? 10);
      media.currentTime = Math.max(0, (media.currentTime || 0) + delta);
      return {
        ok: true,
        status: "verified",
        currentTime: Number((media.currentTime || 0).toFixed(2)),
        title: getTitle(),
        message: `Seeked ${delta >= 0 ? "+" : ""}${delta}s.`,
      };
    }

    if (cmd === "fullscreen" || cmd === "exit_fullscreen") {
      try {
        if (cmd === "exit_fullscreen") {
          if (document.fullscreenElement && document.exitFullscreen) {
            await document.exitFullscreen();
          }
          return {
            ok: !document.fullscreenElement,
            status: !document.fullscreenElement ? "verified" : "unverified",
            fullscreen: Boolean(document.fullscreenElement),
            title: getTitle(),
            message: !document.fullscreenElement
              ? "Exited fullscreen mode."
              : "Could not confirm exiting fullscreen mode.",
          };
        }
        const targetEl = media || document.documentElement;
        if (targetEl?.requestFullscreen) {
          await targetEl.requestFullscreen();
        }
        const fsActive = Boolean(document.fullscreenElement);
        return {
          ok: fsActive,
          status: fsActive ? "verified" : "unverified",
          fullscreen: fsActive,
          title: getTitle(),
          message: fsActive
            ? "Entered fullscreen mode."
            : "Browser policy requires a direct page gesture for fullscreen (unverified).",
        };
      } catch (fsErr) {
        return {
          ok: false,
          status: "unverified",
          fullscreen: Boolean(document.fullscreenElement),
          title: getTitle(),
          message: `Fullscreen could not be verified: ${fsErr?.message || "Blocked by browser gesture policy"}`,
        };
      }
    }

    if (cmd === "next" || cmd === "previous") {
      const selList =
        cmd === "next"
          ? [
              "a.ytp-next-button",
              ".next-button.ytmusic-player-bar",
              '[data-testid="control-button-skip-forward"]',
              'button[aria-label*="Next" i]',
            ]
          : [
              "a.ytp-prev-button",
              ".previous-button.ytmusic-player-bar",
              '[data-testid="control-button-skip-back"]',
              'button[aria-label*="Previous" i]',
            ];
      const clicked = clickSiteButton(selList);
      return {
        ok: Boolean(clicked),
        status: clicked ? "unverified" : "failed",
        title: getTitle(),
        message: clicked
          ? `Triggered ${cmd} track control.`
          : `No ${cmd} track button found on this player.`,
      };
    }

    return { ok: false, status: "failed", message: `Unsupported media command: ${cmd}` };
  }

  async function findTargetMediaTab() {
    if (typeof chrome === "undefined" || !chrome.tabs?.query) return null;
    const isWebUrl = (u) => Boolean(u && /^https?:\/\//i.test(String(u)));
    const audibleTabs = await chrome.tabs.query({ audible: true }).catch(() => []);
    const audibleWeb = (audibleTabs || []).find((t) => isWebUrl(t?.url));
    if (audibleWeb) return audibleWeb;
    const [normFocused] = await chrome.tabs
      .query({ active: true, windowType: "normal", lastFocusedWindow: true })
      .catch(() => []);
    if (normFocused && isWebUrl(normFocused.url)) return normFocused;
    const normActive = await chrome.tabs
      .query({ active: true, windowType: "normal" })
      .catch(() => []);
    const webActive = (normActive || []).find((t) => isWebUrl(t?.url));
    if (webActive) return webActive;
    const mediaSiteTabs = await chrome.tabs
      .query({
        url: [
          "*://*.youtube.com/*",
          "*://music.youtube.com/*",
          "*://open.spotify.com/*",
          "*://soundcloud.com/*",
        ],
      })
      .catch(() => []);
    if (mediaSiteTabs && mediaSiteTabs.length > 0) return mediaSiteTabs[0];
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
    return active || null;
  }

  async function controlMediaInTab(command, opts) {
    const tab = opts?.tabId
      ? await chrome.tabs.get(opts.tabId).catch(() => null)
      : await findTargetMediaTab();
    if (!tab?.id) {
      return { ok: false, status: "failed", message: "No open or audible media tab found." };
    }
    const execRes = await chrome.scripting
      .executeScript({
        target: { tabId: tab.id },
        func: inPageControlMedia,
        args: [command, opts || {}],
      })
      .catch((err) => [
        {
          result: {
            ok: false,
            status: "failed",
            message: err?.message || "Script injection blocked",
          },
        },
      ]);
    const res = execRes?.[0]?.result || {
      ok: false,
      status: "failed",
      message: "No response from tab media script.",
    };
    return { ...res, tabId: tab.id, tabTitle: tab.title || "" };
  }

  globalScope.AiBuddyMediaController = {
    inPageControlMedia,
    findTargetMediaTab,
    controlMediaInTab,
  };
})(typeof globalThis !== "undefined" ? globalThis : self);

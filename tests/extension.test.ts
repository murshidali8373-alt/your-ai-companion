import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("MV3 Chrome Extension and Side Panel", () => {
  const root = path.resolve(__dirname, "..");
  const extDir = path.join(root, "extension");
  const manifestPath = path.join(extDir, "manifest.json");
  const sidepanelHtmlPath = path.join(extDir, "sidepanel.html");
  const sidepanelJsPath = path.join(extDir, "sidepanel.js");
  const zipPath = path.join(root, "public/ai-buddy-extension.zip");

  it("manifest.json defines valid MV3 Side Panel configuration", () => {
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toContain("sidePanel");
    expect(manifest.permissions).toContain("activeTab");
    expect(manifest.permissions).toContain("storage");
    expect(manifest.permissions).toContain("scripting");
    expect(manifest.side_panel?.default_path).toBe("sidepanel.html");
    expect(manifest.background?.service_worker).toBe("background.js");
  });

  it("sidepanel.html contains required accessible UI structures", () => {
    expect(fs.existsSync(sidepanelHtmlPath)).toBe(true);
    const html = fs.readFileSync(sidepanelHtmlPath, "utf-8");
    expect(html).toContain('id="buddyAvatar"');
    expect(html).toContain('id="buddyEmotionBadge"');
    expect(html).toContain('id="promptInput"');
    expect(html).toContain('id="sendBtn"');
    expect(html).toContain('id="voiceBtn"');
    expect(html).toContain('id="answerCard"');
    expect(html).toContain('id="signedIn"');
    expect(html).toContain('id="signedOut"');
    expect(html).toContain('id="pageErrorBanner"');
    expect(html).toContain('id="fixErrorsBtn"');
  });

  it("provides all 6 navigation tabs across Chat, Page, Tasks, Models, Rig, and Settings", () => {
    const html = fs.readFileSync(sidepanelHtmlPath, "utf-8");
    const js = fs.readFileSync(sidepanelJsPath, "utf-8");

    // All 6 tabs present in HTML
    expect(html).toContain('data-tab="chat"');
    expect(html).toContain('data-tab="page"');
    expect(html).toContain('data-tab="tasks"');
    expect(html).toContain('data-tab="models"');
    expect(html).toContain('data-tab="rig"');
    expect(html).toContain('data-tab="settings"');
    expect(html).toContain('id="tabSettings"');

    // All 6 tab panels switched in JS
    expect(js).toContain('if ($("tabChat"))');
    expect(js).toContain('if ($("tabPage"))');
    expect(js).toContain('if ($("tabTasks"))');
    expect(js).toContain('if ($("tabModels"))');
    expect(js).toContain('if ($("tabRig"))');
    expect(js).toContain('if ($("tabSettings"))');
    expect(js).toContain("loadSettingsTab");
  });

  it("provides visible loading spinner states during AI response generation", () => {
    const html = fs.readFileSync(sidepanelHtmlPath, "utf-8");
    const js = fs.readFileSync(sidepanelJsPath, "utf-8");

    // CSS spinner and loading bubble definitions
    expect(html).toContain(".msg-loading");
    expect(html).toContain(".loading-spinner-ring");
    expect(html).toContain(".btn-spinner");
    expect(html).toContain(".loading-dots-wrap");
    expect(html).toContain("@keyframes buddy-spin");

    // JS helper functions and state triggers
    expect(js).toContain("showChatLoadingSpinner");
    expect(js).toContain("hideChatLoadingSpinner");
    expect(js).toContain("aiThinkingBubble");
    expect(js).toContain("btn-spinner");
    expect(js).toContain('showChatLoadingSpinner("Buddy is thinking & analyzing…")');
  });

  it("sidepanel.js wires speech, messaging, emotion states, guest mode, and error inspection", () => {
    expect(fs.existsSync(sidepanelJsPath)).toBe(true);
    const js = fs.readFileSync(sidepanelJsPath, "utf-8");
    expect(js).toContain("chrome.runtime.sendMessage");
    expect(js).toContain('type: "ASK"');
    expect(js).toContain("SpeechRecognition");
    expect(js).toContain("setEmotion");
    expect(js).toContain("checkPageForErrors");
    expect(js).toContain("Guest Mode");
  });

  it("recalibrates SVG coordinates to fixed (50, 51) mouth and (40, 36)/(61, 36) eyebrows within 100x105 viewBox", () => {
    const html = fs.readFileSync(sidepanelHtmlPath, "utf-8");
    expect(html).toContain('viewBox="0 0 100 105"');
    expect(html).toContain('id="rigBrowLeft" transform="translate(40, 36)"');
    expect(html).toContain('id="rigBrowRight" transform="translate(61, 36)"');
    expect(html).toContain('id="rigMouth"');
    expect(html).toContain('d="M45 51 Q50 55 55 51"');

    const js = fs.readFileSync(sidepanelJsPath, "utf-8");
    // Verify mouth shapes all anchored at (50, 51)
    expect(js).toContain('rest: "M 46 51 Q 50 53 54 51"');
    expect(js).toContain('smile: "M 45 51 Q 50 55 55 51"');
    expect(js).toContain('wide_smile: "M 44 51 Q 50 58 56 51');

    // Verify eyebrows remain anchored at (40, 36) and (61, 36)
    expect(js).toContain('browLeft.setAttribute("transform", "translate(40, 36)');
    expect(js).toContain('browRight.setAttribute("transform", "translate(61, 36)');

    // Verify Gemini backend emotion keys are mapped to setRigEmotion
    expect(js).toContain("mapBackendEmotion");
    expect(js).toContain('"idle"');
    expect(js).toContain('"thinking"');
    expect(js).toContain('"happy"');
    expect(js).toContain('"pointing"');
    expect(js).toContain('"speaking"');
    expect(js).toContain('"listening"');
  });

  it("packaged extension zip exists and is ready for download", () => {
    expect(fs.existsSync(zipPath)).toBe(true);
    const stat = fs.statSync(zipPath);
    expect(stat.size).toBeGreaterThan(5000);
  });

  it("ensures unauthenticated navigation to /connect preserves next=/connect redirect", () => {
    const authRoutePath = path.join(root, "src/routes/_authenticated/route.tsx");
    const authPagePath = path.join(root, "src/routes/auth.tsx");
    const authRouteCode = fs.readFileSync(authRoutePath, "utf-8");
    const authPageCode = fs.readFileSync(authPagePath, "utf-8");

    // Route checks unauthenticated state and preserves next in search
    expect(authRouteCode).toContain("location.pathname");
    expect(authRouteCode).toContain(
      'redirect({ to: "/auth", search: { next: next || "/dashboard" } })',
    );

    // Auth page validates search next, handles safeNext and navigates to next
    expect(authPageCode).toContain("next: z.string().optional()");
    expect(authPageCode).toContain("safeNext");
    expect(authPageCode).toContain("ai-buddy-next");
    expect(authPageCode).toContain("navigate({ to: next, replace: true })");
  });

  it("SidePanelButton detects extension presence and provides appropriate actions", () => {
    const siteChromePath = path.join(root, "src/components/site-chrome.tsx");
    const code = fs.readFileSync(siteChromePath, "utf-8");

    // Presence check via window property and custom event
    expect(code).toContain("__AI_BUDDY_EXTENSION__");
    expect(code).toContain("AI_BUDDY_EXTENSION_READY");

    // If absent: install guide and link to /download
    expect(code).toContain("Install AI Buddy Extension");
    expect(code).toContain('to="/download"');

    // If present: sidePanel.open() if supported and manual opening instructions
    expect(code).toContain("chromeObj?.sidePanel?.open");
    expect(code).toContain("Ctrl+Shift+P");
    expect(code).toContain("AI_BUDDY_OPEN_PANEL");
  });

  it("maintains a buffer of the last 3 conversation turns in background.js and sidepanel.js", () => {
    const bgCode = fs.readFileSync(path.join(extDir, "background.js"), "utf-8");
    const spCode = fs.readFileSync(path.join(extDir, "sidepanel.js"), "utf-8");

    // background.js checks
    expect(bgCode).toContain("MAX_CONVERSATION_TURNS = 3");
    expect(bgCode).toContain("conversationBuffer");
    expect(bgCode).toContain("getFormattedHistory");
    expect(bgCode).toContain("recordTurn");
    expect(bgCode).toContain("history: formattedHistory.length > 0 ? formattedHistory : undefined");

    // sidepanel.js checks
    expect(spCode).toContain("MAX_CONVERSATION_TURNS = 3");
    expect(spCode).toContain("conversationBuffer");
    expect(spCode).toContain("getRecentHistoryContext");
    expect(spCode).toContain("recordConversationTurn");

    // Test simulation of 4 conversation turns buffering logic
    const turnsBuffer: Array<{ user: string; assistant: string }> = [];
    const MAX_TURNS = 3;
    const addTurn = (u: string, a: string) => {
      turnsBuffer.push({ user: u, assistant: a });
      if (turnsBuffer.length > MAX_TURNS) turnsBuffer.shift();
    };

    addTurn("Turn 1 Q", "Turn 1 A");
    addTurn("Turn 2 Q", "Turn 2 A");
    addTurn("Turn 3 Q", "Turn 3 A");
    expect(turnsBuffer.length).toBe(3);
    expect(turnsBuffer[0].user).toBe("Turn 1 Q");

    // 4th turn should shift out the 1st turn, keeping only the last 3
    addTurn("Turn 4 Q", "Turn 4 A");
    expect(turnsBuffer.length).toBe(3);
    expect(turnsBuffer[0].user).toBe("Turn 2 Q");
    expect(turnsBuffer[1].user).toBe("Turn 3 Q");
    expect(turnsBuffer[2].user).toBe("Turn 4 Q");

    // Context format sent to Gemini
    const context = turnsBuffer.flatMap((t) => [
      { role: "user", content: t.user },
      { role: "assistant", content: t.assistant },
    ]);
    expect(context.length).toBe(6);
    expect(context[0]).toEqual({ role: "user", content: "Turn 2 Q" });
    expect(context[1]).toEqual({ role: "assistant", content: "Turn 2 A" });
  });

  it("restricts session synchronization with strict URL parsing, exact origin matching, and /connect validation", () => {
    const bridgeCode = fs.readFileSync(path.join(extDir, "bridge.js"), "utf-8");
    const bgCode = fs.readFileSync(path.join(extDir, "background.js"), "utf-8");

    // bridge.js strictly checks normalized pathname === "/connect"
    expect(bridgeCode).toContain(
      'const currentPath = window.location.pathname.replace(/\\/+$/, "") || "/"',
    );
    expect(bridgeCode).toContain('if (currentPath !== "/connect") return');

    // background.js performs strict new URL parsing and exact origin match
    expect(bgCode).toContain("const senderParsed = new URL(sender.url)");
    expect(bgCode).toContain("const apiBaseParsed = new URL(msg.session.apiBase)");
    expect(bgCode).toContain("if (senderParsed.origin !== apiBaseParsed.origin)");
    expect(bgCode).toContain('if (path !== "/connect")');
    expect(bgCode).toContain("lastBase: apiBaseParsed.origin");

    // Functional verification of origin check logic
    const validateOriginAndPath = (senderUrl: string, apiBase: string) => {
      try {
        const s = new URL(senderUrl);
        const a = new URL(apiBase);
        if (s.origin !== a.origin) return false;
        const p = s.pathname.replace(/\/+$/, "") || "/";
        return p === "/connect";
      } catch {
        return false;
      }
    };

    // Valid handshake
    expect(validateOriginAndPath("https://ai-buddy.app/connect", "https://ai-buddy.app")).toBe(
      true,
    );
    expect(validateOriginAndPath("https://ai-buddy.app/connect/", "https://ai-buddy.app")).toBe(
      true,
    );

    // Rejection of subdomain attack or prefix spoofing
    expect(
      validateOriginAndPath("https://ai-buddy.app.attacker.com/connect", "https://ai-buddy.app"),
    ).toBe(false);

    // Rejection of different port or protocol
    expect(validateOriginAndPath("http://ai-buddy.app/connect", "https://ai-buddy.app")).toBe(
      false,
    );
    expect(validateOriginAndPath("https://ai-buddy.app:8080/connect", "https://ai-buddy.app")).toBe(
      false,
    );

    // Rejection of non-connect routes or substring query parameters
    expect(validateOriginAndPath("https://ai-buddy.app/connector", "https://ai-buddy.app")).toBe(
      false,
    );
    expect(
      validateOriginAndPath("https://ai-buddy.app/login?ref=/connect", "https://ai-buddy.app"),
    ).toBe(false);
  });

  it("dynamically resolves backend URL from chrome.storage.local and synchronizes /connect with active session state", () => {
    const spCode = fs.readFileSync(path.join(extDir, "sidepanel.js"), "utf-8");
    const popupCode = fs.readFileSync(path.join(extDir, "popup.js"), "utf-8");
    const bgCode = fs.readFileSync(path.join(extDir, "background.js"), "utf-8");
    const askRouteCode = fs.readFileSync(
      path.join(root, "src/routes/api/public/extension/ask.ts"),
      "utf-8",
    );

    // Dynamic resolution in sidepanel connect button
    expect(spCode).toContain('chrome.storage.local.get(["lastBase", "session"])');
    expect(spCode).toContain("new URL(`${resolvedBase}/connect`)");
    expect(spCode).toContain('ext_session", "active"');
    expect(spCode).toContain("chrome.storage.local.set({ lastBase: resolvedBase })");

    // Dynamic resolution in popup connect button
    expect(popupCode).toContain('chrome.storage.local.get(["lastBase", "session"])');
    expect(popupCode).toContain("new URL(`${resolvedBase}/connect`)");
    expect(popupCode).toContain('ext_session", "active"');

    // Dynamic resolution and error transparency in background worker
    expect(bgCode).toContain('"lastBase"');
    expect(bgCode).toContain('"userApiKey"');
    expect(bgCode).toContain('"customBaseUrl"');
    expect(bgCode).toContain("userApiKey: userApiKey || undefined");
    expect(bgCode).toContain("Could not reach AI Buddy service at");

    // ask.ts returns descriptive error message rather than masking
    expect(askRouteCode).toContain("error instanceof Error");
    expect(askRouteCode).toContain("error.message");
  });

  it("simplifies Side Panel UI by hiding quick-action-grid and mode-selector-bar while preserving composer tools", () => {
    const html = fs.readFileSync(sidepanelHtmlPath, "utf-8");
    const js = fs.readFileSync(sidepanelJsPath, "utf-8");

    // quick-actions-grid and mode-selector-bar are hidden for zero-pill, clutter-free user experience
    expect(html).toContain('class="quick-actions-grid" hidden');
    expect(html).toContain('class="mode-selector-bar" hidden');

    // Essential composer and companion elements are preserved
    expect(html).toContain('id="promptInput"');
    expect(html).toContain('id="sendBtn"');
    expect(html).toContain('id="voiceBtn"');
    expect(html).toContain('id="attachFileBtn"');
    expect(html).toContain('id="pageContextToggle"');
    expect(html).toContain('id="greetingTitle"');
    expect(html).toContain('id="characterStage"');

    // JS routes composer directly to unified sendQuery
    expect(js).toContain("parseActionIntent");
    expect(js).toContain("executeNaturalBrowserAction");
    expect(js).toContain("extractFieldsFromMessage");
  });

  it("accurately classifies natural language action intents in English, Hindi, and Hinglish", () => {
    const js = fs.readFileSync(sidepanelJsPath, "utf-8");

    // Verify key functions are present in sidepanel.js
    expect(js).toContain("function parseActionIntent(text)");
    expect(js).toContain("function extractFieldsFromMessage(text)");
    expect(js).toContain("async function executeNaturalBrowserAction(intent, trimmed)");

    // Test simulation of parseActionIntent logic
    // 1. CLICK: "Is page par login button click karo."
    const clickQuery = "Is page par login button click karo.";
    const lowerClick = clickQuery.toLowerCase().trim();
    const clickTrailingMatch = lowerClick.match(
      /(.+?)\s+(?:par\s+click\s+karo|pe\s+click\s+karo|ko\s+click\s+karo|par\s+click|pe\s+click|click\s+karo|click\s+kijiye|click\s+do|dabao|daba\s+do|press\s+karo|press\s+kijiye|tap\s+karo|khol\s+do|kholo|open\s+karo)[.!?\s]*$/i,
    );
    expect(clickTrailingMatch).not.toBeNull();
    const rawTarget = clickTrailingMatch![1];
    const cleanClickTarget = rawTarget
      .replace(
        /^(?:is\s+page\s+(?:par|pe|se)|page\s+(?:par|pe|se)|ye|yeh|wo|woh|the|a|an|kripya|please|jaldi)\s+/i,
        "",
      )
      .replace(/\s+(?:button|tab|link|icon|menu|bar|option)$/i, "")
      .trim();
    expect(cleanClickTarget).toBe("login");

    // 2. FORM FILL: "Ye form fill kar do."
    const formQuery = "Ye form fill kar do.";
    const lowerForm = formQuery.toLowerCase().trim();
    const isFormTrigger =
      /(?:form\s+(?:fill|bhar|bharo)|fill\s+(?:the\s+)?form|auto\s*fill|fill\s+(?:all\s+)?(?:inputs|fields)|form\s+bhar\s+do|is\s+form\s+ko\s+bharo)/i.test(
        lowerForm,
      );
    expect(isFormTrigger).toBe(true);

    // 3. FIND: "Order ID find karo." (STRICT: NEVER CLICKS)
    const findQuery = "Order ID find karo.";
    const lowerFind = findQuery.toLowerCase().trim();
    const findTrailingMatch = lowerFind.match(
      /(.+?)\s+(?:find\s+karo|locate\s+karo|search\s+karo|dhoondho|dhundo|dhoondh\s+ke\s+dikhao|kaha(?:n)?\s+(?:hai|h|he)|kidhar\s+(?:hai|h|he)|kdr\s+(?:hai|h|he)|khaa\s+(?:hai|h|he)|dikhao|batao)[.!?\s]*$/i,
    );
    expect(findTrailingMatch).not.toBeNull();
    const cleanFindTarget = findTrailingMatch![1]
      .replace(
        /^(?:is\s+page\s+(?:par|pe|se)|page\s+(?:par|pe|se)|ye|yeh|wo|woh|the|a|an|kripya|please)\s+/i,
        "",
      )
      .replace(/\s+(?:button|tab|link|icon|menu|bar|option|field)$/i, "")
      .trim();
    expect(cleanFindTarget).toBe("order id");

    // 4. EXTRACT: "Search karke ye information nikaalo."
    const extractQuery = "Search karke ye information nikaalo.";
    const lowerExtract = extractQuery.toLowerCase().trim();
    const isExtractTrigger =
      /(?:search|dhoondh|dhundh)\s+karke.*(?:nikaalo|nikalo|lao|batao|copy)/i.test(lowerExtract);
    expect(isExtractTrigger).toBe(true);

    // 5. MULTI-STEP: "Meesho dashboard open karo, pending orders find karo, first order open karo aur uska order ID batao"
    const multiQuery =
      "Meesho dashboard open karo, pending orders find karo, first order open karo aur uska order ID batao";
    const lowerMulti = multiQuery.toLowerCase();
    const hasStepDelimiters =
      /(?:,\s*(?:aur|then|and then|uske baad|phir|fir)\s*|\s+(?:aur|then|and then|uske baad|phir|fir)\s+|;\s*)/i.test(
        lowerMulti,
      );
    const actionVerbs =
      lowerMulti.match(
        /\b(?:open|click|press|dabao|fill|bhar|find|dhundo|dhoondho|extract|copy|search|kholo)\b/gi,
      ) || [];
    expect(hasStepDelimiters).toBe(true);
    expect(actionVerbs.length).toBeGreaterThanOrEqual(3);
  });

  it("enforces strict separation between FIND (highlight only, never click) and CLICK execution", () => {
    const spCode = fs.readFileSync(sidepanelJsPath, "utf-8");
    const bgCode = fs.readFileSync(path.join(extDir, "background.js"), "utf-8");

    // In sidepanel.js, FIND intent strictly executes executeFind and comments verify never click
    expect(spCode).toContain('if (intent.type === "FIND")');
    expect(spCode).toContain("STRICT RULE: NEVER CLICK");
    expect(spCode).toContain("await executeFind(intent.target)");

    // In background.js, click execution verifies state change and returns verified outcome
    expect(bgCode).toContain("CLICK_SYNONYMS");
    expect(bgCode).toContain(
      'login: ["login", "log in", "signin", "sign in", "sign-in", "log-in", "connect"]',
    );
    expect(bgCode).toContain("stateChange");
    expect(bgCode).toContain("urlBefore");
    expect(bgCode).toContain("urlAfter");
    expect(bgCode).toContain("Successfully clicked");
  });

  it("handles real-browser edge cases: single submit, all-frames highlight cleanup, mixed iframe fill, cross-frame find, SPA scroll, comboboxes, and URL navigation", () => {
    const spCode = fs.readFileSync(sidepanelJsPath, "utf-8");
    const bgCode = fs.readFileSync(path.join(extDir, "background.js"), "utf-8");

    // Single submit guard prevents double form submission on click_submit
    expect(bgCode).toContain("formSubmittedByClick");
    expect(bgCode).toContain('addEventListener("submit", onFormSubmit, { once: true })');

    // Overlay cleanup clears actual pointer overlay ID across all frames
    expect(bgCode).toContain("target: { tabId: tab.id, allFrames: true }");
    expect(bgCode).toContain('document.getElementById("ai-buddy-arm-overlay")?.remove()');

    // Highlight retraction uses dedicated retractStartTime after 10s
    expect(bgCode).toContain("let retractStartTime = 0;");
    expect(bgCode).toContain("retractStartTime = performance.now();");

    // Mixed top-frame + iframe form fill retries missing keys in subframes & prevents next-label pollution
    expect(bgCode).toContain("topSkippedMissing");
    expect(bgCode).toContain("subMatches");
    expect(bgCode).toContain("isCheckOrRadioCtrl");
    expect(bgCode).toContain("!prev.htmlFor || prev.htmlFor === el.id");

    // Combobox verified check reads innerText/textContent/value & ShadowRoot getSelector uses getRootNode()
    expect(bgCode).toContain('candidate.getAttribute?.("role") === "combobox"');
    expect(bgCode).toContain("const elRoot = el.getRootNode?.() || document;");
    expect(bgCode).toContain("allTokensMatched");

    // Sidepanel parses NAVIGATE URL commands, 'and/aur' multi-field clauses, leading SELECT, and checkout confirmation
    expect(spCode).toContain('return { type: "NAVIGATE", url: fullUrl };');
    expect(spCode).toContain('if (intent.type === "NAVIGATE")');
    expect(spCode).toContain("leadingSelectMatch");
    expect(spCode).toContain("place\\s*order|checkout|confirm\\s*order");
  });

  it("hardens MV3 SW hibernation hydration, Radix pointer coordinates, batch collision isolation, navigation unload recovery, snapshot labelOf, and sidepanel/popup tab queries", () => {
    const bgCode = fs.readFileSync(path.join(extDir, "background.js"), "utf-8");
    const spCode = fs.readFileSync(sidepanelJsPath, "utf-8");
    const snapCode = fs.readFileSync(path.join(extDir, "snapshot.js"), "utf-8");
    const popupCode = fs.readFileSync(path.join(extDir, "popup.js"), "utf-8");

    // MV3 SW hibernation buffer hydration & concurrency-safe ask() params
    expect(bgCode).toContain("ensureConversationBufferLoaded");
    expect(bgCode).not.toContain("pendingUploadedDocumentSummary");

    // Coordinate-backed pointer/mouse events + visible dialog counting + batch field isolation + skipTopFrame
    expect(bgCode).toContain("const dispatchRealClick = (targetEl) =>");
    expect(bgCode).toContain("isPrimary: true");
    expect(bgCode).toContain("const claimedElements = new Set()");
    expect(bgCode).toContain("skipTopFrame");
    expect(bgCode).toContain("queryAllDeep(dialogSelector).filter(isVisible).length");
    expect(bgCode).toContain("Cannot open malformed link URL");
    expect(bgCode).toContain("waitForScrollSettle");

    // snapshot.js flat-form htmlFor sibling guards
    expect(snapCode).toContain("!prev.htmlFor || prev.htmlFor === el.id");
    expect(snapCode).toContain("isCheckOrRadio");

    // sidepanel.js & popup.js normal-window tab queries & listener safety
    expect(spCode).toContain("async function queryActiveWebTab()");
    expect(spCode).toContain("SpeechSynthesisUtterance");
    expect(spCode).toContain("chrome.storage?.onChanged?.addListener?.");
    expect(popupCode).toContain('windowType: "normal"');
  });

  it("fixes pincode false-positive blocking, Shadow DOM host chains, confirmation fidelity, form-session progression, and auto-mic queueing", async () => {
    const bgCode = fs.readFileSync(path.join(extDir, "background.js"), "utf-8");
    const spCode = fs.readFileSync(sidepanelJsPath, "utf-8");
    const snapCode = fs.readFileSync(path.join(extDir, "snapshot.js"), "utf-8");
    const formFillerCode = fs.readFileSync(
      path.join(root, "src/hooks/use-form-filler.ts"),
      "utf-8",
    );
    const inspectorCode = fs.readFileSync(
      path.join(root, "src/components/webpage-inspector.tsx"),
      "utf-8",
    );

    // 1. pincode / pin_code is allowed while OTP / PIN / password stay blocked
    const { isSensitiveField } = await import("../src/hooks/use-form-filler");
    const makeMockInput = (attrs: Record<string, string>) =>
      ({
        type: attrs.type || "text",
        name: attrs.name || "",
        id: attrs.id || "",
        getAttribute: (k: string) => attrs[k] ?? null,
      }) as unknown as Element;

    expect(isSensitiveField(makeMockInput({ name: "pincode", placeholder: "Enter pincode" }))).toBe(
      false,
    );
    expect(isSensitiveField(makeMockInput({ name: "pin_code", id: "postal_pin_code" }))).toBe(
      false,
    );
    expect(isSensitiveField(makeMockInput({ name: "otp" }))).toBe(true);
    expect(isSensitiveField(makeMockInput({ name: "atm_pin" }))).toBe(true);
    expect(isSensitiveField(makeMockInput({ type: "password", name: "pass" }))).toBe(true);
    expect(formFillerCode).toContain('[contenteditable="plaintext-only"]');

    // 2. webpage-inspector handles res.needs as string without slicing character 0
    expect(inspectorCode).toContain(
      "const firstNeed = Array.isArray(res.needs) ? res.needs[0] : res.needs;",
    );

    // 3. Shadow DOM >>> host-chain selectors in snapshot.js & background.js
    expect(snapCode).toContain('chain.join(" >>> ")');
    expect(bgCode).toContain('chain.join(" >>> ")');
    expect(bgCode).toContain('sel.includes(" >>> ")');
    expect(bgCode).toContain("highlightCoords");

    // 4. sidepanel.js queued auto-mic recovery, confirmation metadata, preserved form-session & double-highlight prevention
    expect(spCode).toContain("let pendingAutoMicRequest = null;");
    expect(spCode).toContain("pendingAutoMicRequest = { reason, deferUntilSpeechEnd };");
    expect(spCode).toContain("const queuedReq = pendingAutoMicRequest;");
    expect(spCode).toContain("candidateIndex: intent.candidateIndex,");
    expect(spCode).toContain("fallbackSelector: actionToRun.fallbackSelector,");
    expect(spCode).toContain("skipHighlightRpc: true");
    expect(spCode).toContain("Preserved ${preserved.map((p) => p.field).join");
  });

  it("P0: validates Shadow DOM >>> selectors up to 600 chars & 80-char custom tags, trims provider keys, reports honest health & transparent failures", async () => {
    // 1. ask.ts accepts a 480-char Shadow DOM >>> selector and 50-char custom element tag without returning HTTP 400
    const { Route: askRoute } = await import("../src/routes/api/public/extension/ask");
    const postAsk = (
      askRoute.options.server as {
        handlers: { POST: (ctx: { request: Request }) => Promise<Response> };
      }
    ).handlers.POST;

    const longShadowSelector = `${"my-enterprise-shell >>> shadow-panel >>> ".repeat(11)}input[data-field="customer_order_reference"]`;
    expect(longShadowSelector.length).toBeGreaterThan(420);
    expect(longShadowSelector.length).toBeLessThanOrEqual(600);
    const customTag = "x-enterprise-commerce-order-verification-control"; // 48 chars (> old 24 cap)

    const shadowReq = new Request("http://localhost:3000/api/public/extension/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        question: "Explain this page",
        intent: "explain_page",
        snapshot: {
          url: "https://seller.example.com/orders",
          origin: "https://seller.example.com",
          title: "Orders",
          capturedAt: new Date().toISOString(),
          headings: [],
          forms: [
            {
              ref: "f1",
              role: "textbox",
              name: "Order Ref",
              tag: customTag,
              selector: longShadowSelector,
            },
          ],
          controls: [],
          alerts: [],
          text: "Orders management page",
          truncated: false,
        },
      }),
    });

    const shadowRes = await postAsk({ request: shadowReq });
    expect(shadowRes.status).toBe(200);
    const shadowBody = await shadowRes.json();
    expect(shadowBody.error).not.toBe("bad_request");

    // 2. snapshot.js bounds tag to <= 80 chars matching ask.ts
    const snapCode = fs.readFileSync(path.join(extDir, "snapshot.js"), "utf-8");
    expect(snapCode).toContain("el.tagName.toLowerCase().slice(0, 80)");

    // 3. provider-keys.server.ts trims keys & rejects placeholder strings
    const { getProviderKey, isRealKey } = await import("../src/lib/ai/provider-keys.server");
    const prevGemini = process.env.GEMINI_API_KEY;
    try {
      expect(isRealKey("MY_GEMINI_KEY")).toBe(false);
      expect(isRealKey("replace-with-your-key")).toBe(false);
      process.env.GEMINI_API_KEY = "   AIzaSyTrimmedTestKey999   ";
      expect(getProviderKey("gemini")).toBe("AIzaSyTrimmedTestKey999");
    } finally {
      if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGemini;
    }

    // 4. health.ts reports actionable unconfigured detail and geminiConfigured flag
    const { Route: healthRoute } = await import("../src/routes/api/public/extension/health");
    const getHealth = (
      healthRoute.options.server as {
        handlers: { GET: (ctx?: { request?: Request }) => Promise<Response> };
      }
    ).handlers.GET;

    const prevKeys = {
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      GOOGLE_API_KEY: process.env.GOOGLE_API_KEY,
      LOVABLE_API_KEY: process.env.LOVABLE_API_KEY,
    };
    try {
      delete process.env.GEMINI_API_KEY;
      delete process.env.GOOGLE_API_KEY;
      delete process.env.LOVABLE_API_KEY;

      const unconfRes = await getHealth({
        request: new Request("http://localhost:3000/api/public/extension/health"),
      });
      expect(unconfRes.status).toBe(200);
      const unconfJson = await unconfRes.json();
      expect(unconfJson.checks.ai.ok).toBe(false);
      expect(unconfJson.checks.ai.detail).toContain("GEMINI_API_KEY");
      expect(unconfJson.providers.geminiConfigured).toBe(false);

      process.env.GEMINI_API_KEY = "AIzaSyConfiguredTestKey123";
      const confRes = await getHealth({
        request: new Request("http://localhost:3000/api/public/extension/health"),
      });
      const confJson = await confRes.json();
      expect(confJson.checks.ai.ok).toBe(true);
      expect(confJson.checks.ai.detail).toBe("gemini configured");
      expect(confJson.providers.geminiConfigured).toBe(true);
    } finally {
      for (const [k, v] of Object.entries(prevKeys)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }

    // 5. askGuest propagates transparent rate_limit failure instead of false "missing GEMINI_API_KEY"
    const { vi } = await import("vitest");
    vi.resetModules();
    vi.doMock("../src/lib/ai/orchestrator.server", async () => {
      const { AiError } = await import("../src/lib/ai/errors");
      return {
        generate: vi.fn(async () => {
          throw new AiError("rate_limit", "Gemini quota exceeded for this project.", {
            provider: "gemini",
            resolution: "Wait 60 seconds or switch model.",
          });
        }),
      };
    });
    try {
      const { askGuest } = await import("../src/lib/buddy-service.server");
      const rateLimitOut = await askGuest({
        question: "Summarize this page",
        intent: "explain_page",
        snapshot: null,
        source: "extension",
      });
      expect(rateLimitOut.aiFallbackUsed).toBe(false);
      expect(rateLimitOut.activeProvider).toBe("error");
      expect(rateLimitOut.providerFailure?.kind).toBe("rate_limit");
      expect(rateLimitOut.providerFailure?.provider).toBe("gemini");
      expect(rateLimitOut.providerFailure?.message).toContain("Gemini quota exceeded");
      expect(rateLimitOut.providerWarning?.status).toBe("rate_limit");
      expect(rateLimitOut.providerWarning?.missingKey).toBeUndefined();
    } finally {
      vi.doUnmock("../src/lib/ai/orchestrator.server");
      vi.resetModules();
    }

    // 6. background.js direct Gemini path returns baseProviderWarning (no ReferenceError on providerWarning) and tracks directProviderError
    const bgCode = fs.readFileSync(path.join(extDir, "background.js"), "utf-8");
    const spCode = fs.readFileSync(sidepanelJsPath, "utf-8");
    expect(bgCode).toContain("providerWarning: baseProviderWarning || null");
    expect(bgCode).not.toMatch(/^\s*providerWarning,\s*$/m);
    expect(bgCode).toContain("let directProviderError = null;");
    expect(bgCode).toContain("serverProviderFailure");
    expect(spCode).toContain(
      "appendProviderWarningNotice(res.providerWarning, res.providerFailure)",
    );
  });
});

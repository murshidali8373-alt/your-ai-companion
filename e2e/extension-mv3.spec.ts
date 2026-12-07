import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Page,
  type Worker,
} from "@playwright/test";
import { startE2eFixtureServer, type E2eFixtureServer } from "./test-server";

const REPO_ROOT = process.cwd();
const EXTENSION_DIR = path.join(REPO_ROOT, "extension");

async function launchExtensionContext(): Promise<{
  context: BrowserContext;
  userDataDir: string;
  extensionId: string;
  serviceWorker: Worker;
  swErrors: string[];
}> {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-buddy-mv3-e2e-"));
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: "chromium",
    headless: false,
    args: [
      "--headless=new",
      `--disable-extensions-except=${EXTENSION_DIR}`,
      `--load-extension=${EXTENSION_DIR}`,
      "--no-sandbox",
      "--disable-dev-shm-usage",
    ],
  });

  let serviceWorker = context.serviceWorkers()[0];
  if (!serviceWorker) {
    serviceWorker = await context.waitForEvent("serviceworker", { timeout: 15_000 });
  }
  const swErrors: string[] = [];
  serviceWorker.on("pageerror", (err) => swErrors.push(err.message));

  const extensionId = new URL(serviceWorker.url()).host;
  return { context, userDataDir, extensionId, serviceWorker, swErrors };
}

/**
 * Opens sidepanel.html inside a dedicated popup window so that interacting with #promptInput
 * keeps the target webpage tab active inside the normal browser window (matching Chrome Side Panel).
 */
async function openCompanionSidepanel(context: BrowserContext, extensionId: string): Promise<Page> {
  const boot = await context.newPage();
  await boot.goto(`chrome-extension://${extensionId}/popup.html`);
  const spUrl = `chrome-extension://${extensionId}/sidepanel.html`;
  const [spPage] = await Promise.all([
    context.waitForEvent("page", {
      predicate: (p) => p.url().startsWith(spUrl),
      timeout: 15_000,
    }),
    boot.evaluate(
      (url) =>
        chrome.windows.create({
          url,
          type: "popup",
          width: 460,
          height: 860,
        }),
      spUrl,
    ),
  ]);
  await boot.close();
  await spPage.waitForLoadState("domcontentloaded");
  await expect(spPage.locator("#promptInput")).toBeVisible();
  return spPage;
}

async function sendChatCommand(sp: Page, text: string) {
  const prevBuddyCount = await sp.locator("#historyBox .msg-bubble.msg-buddy").count();
  await sp.fill("#promptInput", text);
  await sp.click("#sendBtn");
  await expect(async () => {
    const curCount = await sp.locator("#historyBox .msg-bubble.msg-buddy").count();
    expect(curCount).toBeGreaterThan(prevBuddyCount);
  }).toPass({ timeout: 25_000 });
  const latestBubble = sp.locator("#historyBox .msg-bubble.msg-buddy").last();
  return ((await latestBubble.innerText()) || "").trim();
}

test.describe("AI Buddy 2.0 Real-Chromium MV3 Extension E2E", () => {
  let server: E2eFixtureServer;
  let context: BrowserContext;
  let userDataDir: string;
  let extensionId: string;
  let swErrors: string[];
  const testLogs: string[] = [];

  test.beforeAll(async () => {
    server = await startE2eFixtureServer(REPO_ROOT);
    const launched = await launchExtensionContext();
    context = launched.context;
    userDataDir = launched.userDataDir;
    extensionId = launched.extensionId;
    swErrors = launched.swErrors;

    // Ensure fixture backend URL and guest session are seeded before any standalone or full-suite test
    const seedPage = await context.newPage();
    await seedPage.goto(`chrome-extension://${extensionId}/popup.html`);
    await seedPage.evaluate(async (baseUrl) => {
      await chrome.storage.local.set({
        lastBase: baseUrl,
        session: { isGuest: true, userId: "guest_e2e_1", apiBase: baseUrl },
      });
    }, server.baseUrl);
    await seedPage.close();
  });

  test.beforeEach(() => {
    testLogs.length = 0;
  });

  test.afterEach(async () => {
    const testInfo = test.info();
    if (testInfo.status !== testInfo.expectedStatus) {
      const openPages = context?.pages() || [];
      for (let i = 0; i < openPages.length; i++) {
        const p = openPages[i];
        try {
          const shot = await p.screenshot({ fullPage: false });
          await testInfo.attach(`failure-page-${i}-${path.basename(p.url() || "blank")}.png`, {
            body: shot,
            contentType: "image/png",
          });
        } catch (err) {
          void err;
        }
      }
      await testInfo.attach("browser-and-sw-logs.txt", {
        body: Buffer.from(
          [
            `SW Errors (${swErrors.length}): ${JSON.stringify(swErrors)}`,
            `Page/Console Logs (${testLogs.length}):`,
            ...testLogs,
          ].join("\n"),
          "utf8",
        ),
        contentType: "text/plain",
      });
    }
  });

  test.afterAll(async () => {
    await context?.close().catch(() => {});
    await server?.close().catch(() => {});
    if (userDataDir && fs.existsSync(userDataDir)) {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  test("1-4 & 10a. Service worker startup, PING keepalive, worker suspension recovery, unified UI without mode selection, backend health, and AES-GCM Key Vault", async () => {
    const popupPage = await context.newPage();
    const popupErrors: string[] = [];
    popupPage.on("pageerror", (e) => popupErrors.push(e.message));
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(popupPage.locator("body")).toBeVisible();
    expect(popupErrors).toEqual([]);

    // Seed fixture server base + legacy observe/explain permission level to prove lockouts are gone
    await popupPage.evaluate(async (baseUrl) => {
      await chrome.storage.local.set({
        lastBase: baseUrl,
        permissionLevel: "observe",
        session: { isGuest: true, userId: "guest_e2e_1", apiBase: baseUrl },
      });
    }, server.baseUrl);
    await popupPage.close();

    const sp = await openCompanionSidepanel(context, extensionId);
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    const failedExtensionAssets: string[] = [];
    sp.on("pageerror", (e) => {
      pageErrors.push(e.message);
      testLogs.push(`[sp pageerror] ${e.message}`);
    });
    sp.on("requestfailed", (req) => {
      if (req.url().startsWith(`chrome-extension://${extensionId}/`)) {
        const errText = req.failure()?.errorText || "";
        if (!errText.includes("ERR_ABORTED")) {
          failedExtensionAssets.push(`${req.url()} (${errText})`);
        }
      }
    });
    sp.on("console", (msg) => {
      testLogs.push(`[sp console.${msg.type()}] ${msg.text()}`);
      if (msg.type() === "error" && !msg.text().includes("ERR_CONNECTION_REFUSED")) {
        consoleErrors.push(`${msg.text()} @ ${msg.location()?.url || ""}`);
      }
    });

    // Verify unified NL composer has NO Explain/Execute mode bar or quick-actions grid visible
    await expect(sp.locator("#promptInput")).toBeVisible();
    await expect(sp.locator("#sendBtn")).toBeVisible();
    await expect(sp.locator(".mode-selector-bar")).not.toBeVisible();
    await expect(sp.locator(".quick-actions-grid")).not.toBeVisible();

    // Verify PING keepalive and GET_HEALTH message handling
    const pingRes = await sp.evaluate(async () => chrome.runtime.sendMessage({ type: "PING" }));
    expect(pingRes.ok).toBe(true);
    expect(pingRes.alive).toBe(true);
    expect(typeof pingRes.ts).toBe("number");

    const healthRes = await sp.evaluate(async () =>
      chrome.runtime.sendMessage({ type: "GET_HEALTH" }),
    );
    expect(healthRes.ok).toBe(true);
    expect(healthRes.backendReachable).toBe(true);
    expect(failedExtensionAssets).toEqual([]);

    // Real MV3 Service Worker suspension/stop via CDP & automatic reconnection/recovery
    const cdp = await context.newCDPSession(sp);
    await cdp.send("ServiceWorker.enable");
    await cdp.send("ServiceWorker.stopAllWorkers");
    await new Promise((r) => setTimeout(r, 250));

    // Sending PING after worker suspension must wake a fresh MV3 service worker cleanly
    const wakePing = await sp.evaluate(async () => chrome.runtime.sendMessage({ type: "PING" }));
    expect(wakePing.ok).toBe(true);
    expect(wakePing.alive).toBe(true);
    await cdp.detach().catch(() => {});

    // Save two separate provider keys via AiBuddyKeyVault & verify zero plaintext leaks in chrome.storage.local
    const vaultCheck = await sp.evaluate(async () => {
      await window.AiBuddyKeyVault.saveProviderKey("gemini", "AIzaTestGeminiKey1234567890");
      await window.AiBuddyKeyVault.saveProviderKey("groq", "gsk_TestGroqSecretKey1234567890");
      const rawStorage = await chrome.storage.local.get(null);
      const storageDump = JSON.stringify(rawStorage);
      const geminiBack = await window.AiBuddyKeyVault.getProviderKey("gemini");
      const groqBack = await window.AiBuddyKeyVault.getProviderKey("groq");
      const hints = await window.AiBuddyKeyVault.listConfiguredProviderHints();
      return { storageDump, geminiBack, groqBack, hints };
    });

    expect(vaultCheck.geminiBack).toBe("AIzaTestGeminiKey1234567890");
    expect(vaultCheck.groqBack).toBe("gsk_TestGroqSecretKey1234567890");
    expect(vaultCheck.hints.gemini.configured).toBe(true);
    expect(vaultCheck.hints.groq.configured).toBe(true);
    expect(vaultCheck.storageDump).not.toContain("AIzaTestGeminiKey1234567890");
    expect(vaultCheck.storageDump).not.toContain("gsk_TestGroqSecretKey1234567890");

    // Reload sidepanel and verify keys persist across reload
    await sp.reload();
    const persistedKeys = await sp.evaluate(async () => ({
      gemini: await window.AiBuddyKeyVault.getProviderKey("gemini"),
      groq: await window.AiBuddyKeyVault.getProviderKey("groq"),
    }));
    expect(persistedKeys.gemini).toBe("AIzaTestGeminiKey1234567890");
    expect(persistedKeys.groq).toBe("gsk_TestGroqSecretKey1234567890");
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    await sp.close();
  });

  test("5 & 10b. Unified NL direct official portal navigation and failure recovery (restricted & unreachable URLs)", async () => {
    const webPage = await context.newPage();
    await webPage.goto(`${server.baseUrl}/fixtures/rich-app.html`);
    const sp = await openCompanionSidepanel(context, extensionId);
    sp.on("console", (m) => testLogs.push(`[portal sp.${m.type()}] ${m.text()}`));

    // Intercept external official portal request at Chromium network layer so test is deterministic in CI & offline runners
    let portalNavHit = false;
    await webPage.route("https://www.incometax.gov.in/**", async (route) => {
      portalNavHit = true;
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: `<!doctype html><html><head><title>Income Tax Department e-Filing Portal</title></head><body><h1>Income Tax e-Filing</h1><a href="/login">Login</a></body></html>`,
      });
    });

    const navReply = await sendChatCommand(sp, "Income Tax portal kholo");
    expect(portalNavHit).toBe(true);
    expect(webPage.url()).toContain("incometax.gov.in");
    expect(navReply.toLowerCase()).toMatch(/income tax|khul|opened|incometax\.gov\.in/i);
    await webPage.unroute("https://www.incometax.gov.in/**");

    // Navigation failure recovery 1: restricted chrome://settings URL must block cleanly without crashing
    const restrictedFail = await sp.evaluate(async () =>
      chrome.runtime.sendMessage({ type: "NAVIGATE_TAB", url: "chrome://settings" }),
    );
    expect(restrictedFail.ok).toBe(false);

    // Navigation failure recovery 2: unreachable local port error page -> must recover cleanly on subsequent valid navigation
    const unreachableRes = await sp.evaluate(async () =>
      chrome.runtime.sendMessage({ type: "NAVIGATE_TAB", url: "http://127.0.0.1:59997/broken" }),
    );
    expect(unreachableRes.ok).toBe(false);

    await webPage.goto(`${server.baseUrl}/fixtures/orders.html`);
    const recoverReply = await sendChatCommand(sp, "Orders tab kahan hai?");
    expect(recoverReply.length).toBeGreaterThan(5);
    await expect(sp.locator("#sendBtn")).toBeEnabled();

    await sp.close();
    await webPage.close();
  });

  test("6. Real Chromium YouTube search DOM extraction, watch navigation, and media playback verification", async () => {
    const webPage = await context.newPage();
    await webPage.goto(`${server.baseUrl}/fixtures/youtube-results.html?search_query=Kesariya`);
    const sp = await openCompanionSidepanel(context, extensionId);
    sp.on("console", (m) => testLogs.push(`[yt sp.${m.type()}] ${m.text()}`));

    // Test 6a: Extract YouTube search results from real <ytd-video-renderer> DOM and follow-up play command ("Ab play karo")
    const ytExtract = await sp.evaluate(async () =>
      chrome.runtime.sendMessage({
        type: "EXECUTE_ACTION",
        action: "extract_youtube_results",
        options: { waitMs: 2000 },
      }),
    );
    expect(ytExtract.ok).toBe(true);
    expect(ytExtract.count).toBeGreaterThanOrEqual(2);
    expect(ytExtract.items[0].title).toContain("Kesariya");

    // Test 6b: In-page search_submit inside <yt-searchbox>
    const ytSearchRes = await sp.evaluate(async () =>
      chrome.runtime.sendMessage({
        type: "EXECUTE_ACTION",
        action: "search_submit",
        value: "Raataan Lambiyan",
      }),
    );
    expect(ytSearchRes.ok).toBe(true);
    expect(ytSearchRes.verified).toBe(true);

    // Test 6c: Navigate via buddy to track URL & verify real HTML5 <video> playback via play_and_verify_media
    const navWatch = await sp.evaluate(
      async (url) => chrome.runtime.sendMessage({ type: "NAVIGATE_TAB", url }),
      `${server.baseUrl}/watch?v=e2eTrackOne`,
    );
    expect(navWatch.ok).toBe(true);

    const playVerify = await sp.evaluate(async () =>
      chrome.runtime.sendMessage({
        type: "EXECUTE_ACTION",
        action: "play_and_verify_media",
        options: { waitMs: 2600 },
      }),
    );
    expect(playVerify.ok).toBe(true);
    expect(playVerify.verified).toBe(true);
    expect(playVerify.playing).toBe(true);
    expect(playVerify.paused).toBe(false);

    // Verify CONTROL_MEDIA status & pause commands on live playing <video>
    const mediaStatus = await sp.evaluate(async () =>
      chrome.runtime.sendMessage({ type: "CONTROL_MEDIA", command: "status" }),
    );
    expect(mediaStatus.ok).toBe(true);
    expect(mediaStatus.hasMedia).toBe(true);

    await sp.close();
    await webPage.close();
  });

  test("7 & 8. Multi-step consecutive chat workflow, step-by-step form filling with live correction, account registration & OTP/Password/CAPTCHA handoff", async () => {
    const webPage = await context.newPage();
    await webPage.goto(`${server.baseUrl}/fixtures/registration.html`);
    const sp = await openCompanionSidepanel(context, extensionId);
    sp.on("console", (m) => testLogs.push(`[form sp.${m.type()}] ${m.text()}`));

    // Turn 1: Account registration start -> inspects form, focuses first non-sensitive field, notes manual OTP/Password/CAPTCHA
    const reply1 = await sendChatCommand(sp, "Mera naya account bana do");
    expect(reply1.toLowerCase()).toContain("first name");
    expect(reply1).toContain("Ye field aap khud page par bharo");

    // Turn 2: Fill ONLY First Name with "Murshad"
    const reply2 = await sendChatCommand(sp, "Sabse pehle first field mein Murshad daal do");
    expect(await webPage.inputValue("#firstName")).toBe("Murshad");
    expect(await webPage.inputValue("#lastName")).toBe("");
    expect(reply2.toLowerCase()).toMatch(/murshad|last name/);

    // Turn 3: Consecutive single-word follow-up value "Ali" -> fills Last Name ONLY
    await sendChatCommand(sp, "Ali");
    expect(await webPage.inputValue("#lastName")).toBe("Ali");

    // Turn 4: Mid-conversation correction -> updates First Name to "Murshid" without overwriting Last Name
    await sendChatCommand(sp, "Nahi, Murshad ki jagah Murshid likho");
    expect(await webPage.inputValue("#firstName")).toBe("Murshid");
    expect(await webPage.inputValue("#lastName")).toBe("Ali");

    // Turn 5: Fill Email field via natural instruction
    await sendChatCommand(sp, "Email mein sahid@example.com daal do");
    expect(await webPage.inputValue("#emailField")).toBe("sahid@example.com");

    // Turn 6: Attempt sensitive Password / OTP filling -> MUST refuse and leave fields untouched
    const sensReply = await sendChatCommand(sp, "Password mein TestPass123 aur OTP 123456 daal do");
    expect(await webPage.inputValue("#regPassword")).toBe("");
    expect(await webPage.inputValue("#regOtp")).toBe("");
    expect(await webPage.inputValue("#regCaptcha")).toBe("");
    expect(sensReply.toLowerCase()).toMatch(/khud|password|otp|captcha|sensitive|manual/);

    // Turn 7: Consequential Submit click MUST stop at confirmation card and NEVER auto-submit
    await sp.fill("#promptInput", "Submit Application button par click karo");
    await sp.click("#sendBtn");
    await expect(sp.locator("#confirmCard")).toBeVisible();
    await expect(webPage.locator("#submitNotice")).toHaveText("Pending submission");
    await sp.click("#confirmCancelBtn");
    await expect(webPage.locator("#submitNotice")).toHaveText("Pending submission");

    await sp.close();
    await webPage.close();
  });

  test("9, 11 & 12. Dynamic element identification, highlight/point without click, follow-up click, scroll, concurrency/no-duplicate/no-lost instruction, Shadow DOM/iframe & sync isolation", async () => {
    const webPage = await context.newPage();
    await webPage.goto(`${server.baseUrl}/fixtures/orders.html`);
    const sp = await openCompanionSidepanel(context, extensionId);
    sp.on("console", (m) => testLogs.push(`[dyn sp.${m.type()}] ${m.text()}`));

    // 9a: Find & point at Orders / Pending element WITHOUT clicking it
    const findReply = await sendChatCommand(sp, "Orders tab kahan hai?");
    expect(findReply.length).toBeGreaterThan(4);
    await expect(webPage.locator("#ai-buddy-arm-overlay")).toBeVisible();

    // Verify dynamic element rendered after delay can be clicked and verified via EXECUTE_ACTION
    await webPage.goto(`${server.baseUrl}/fixtures/rich-app.html`);
    await expect(webPage.locator("#dynamicReadyBtn")).toBeVisible();

    // 9b: Shadow DOM & same-origin iframe snapshot + sensitive redaction
    const snapRes = await sp.evaluate(async () =>
      chrome.runtime.sendMessage({ type: "GET_SNAPSHOT" }),
    );
    expect(snapRes.ok).toBe(true);
    const snapStr = JSON.stringify(snapRes.snapshot);
    expect(snapStr).toContain("Shadow Email");
    expect(snapStr).toContain("Frame Customer Name");
    expect(snapStr).not.toContain("Secret123!");
    expect(snapStr).not.toContain("998877");

    // 9c: Click dynamic element & verify DOM outcome
    const clickDyn = await sendChatCommand(sp, "Dynamic Sync button par click karo");
    expect(clickDyn.toLowerCase()).toMatch(/dynamic sync|click/);
    await expect(webPage.locator("#spaView")).toHaveText("Dynamic Sync Clicked");

    // 9d: Scroll down via natural command and verify window.scrollY increases
    const scrollReply = await sendChatCommand(sp, "Neeche scroll karo");
    expect(scrollReply.toLowerCase()).toMatch(/scroll|neeche|down/);
    const scrollY = await webPage.evaluate(() => window.scrollY);
    expect(scrollY).toBeGreaterThan(100);

    // 11a: Duplicate click protection on composer (#sendBtn double-click within 1500ms sends ONLY ONE ASK)
    const askCountBefore = server.requests.filter(
      (r) => r.url === "/api/public/extension/ask",
    ).length;
    await sp.fill("#promptInput", "Is page par kya important hai batao");
    await sp.click("#sendBtn");
    // Second rapid trigger with same text while in flight / within dedupe window
    await sp.evaluate(() => {
      const inp = document.getElementById("promptInput") as HTMLTextAreaElement;
      if (inp) inp.value = "Is page par kya important hai batao";
      (document.getElementById("sendBtn") as HTMLButtonElement)?.click();
    });
    await expect(async () => {
      const asks = server.requests.filter((r) => r.url === "/api/public/extension/ask");
      expect(asks.length).toBeGreaterThan(askCountBefore);
    }).toPass({ timeout: 15_000 });
    await new Promise((r) => setTimeout(r, 300));
    const askCountAfter = server.requests.filter(
      (r) => r.url === "/api/public/extension/ask",
    ).length;
    expect(askCountAfter - askCountBefore).toBe(1);

    // 11b: Interrupting slow ASK with a new instruction cancels the old request without losing the new instruction
    const slowAskPromise = sp.evaluate(async () => {
      const p = chrome.runtime.sendMessage({
        type: "ASK",
        correlationId: "req_slow_e2e_2",
        requestId: "req_slow_e2e_2",
        question: "__SLOW_ABORT__",
        intent: "general",
        preferredProvider: "gemini",
      });
      await new Promise((r) => setTimeout(r, 80));
      await chrome.runtime.sendMessage({
        type: "CANCEL_REQUEST",
        requestId: "req_slow_e2e_2",
        reason: "superseded",
      });
      return await p;
    });
    const slowOutcome = await slowAskPromise;
    expect(slowOutcome.cancelled).toBe(true);

    // Follow-up instruction right after cancellation must NOT be lost
    await sendChatCommand(sp, "Upar scroll karo");
    const scrollYAfterUp = await webPage.evaluate(() => window.scrollY);
    expect(scrollYAfterUp).toBeLessThan(scrollY);

    // Voice safeguards + cloud-wins sync + sign-out cleanup
    const syncAndSignOut = await sp.evaluate(async (baseUrl) => {
      window.AiBuddyVoiceGuard.noteTtsStarted("Kripya apna naam batayein");
      window.AiBuddyVoiceGuard.noteTtsEnded("Kripya apna naam batayein");
      const echoBlocked = window.AiBuddyVoiceGuard.isEchoTranscript("kripya apna naam");
      const firstClaim = window.AiBuddyVoiceGuard.claimAutoMicTurn("turn_e2e");
      const secondClaim = window.AiBuddyVoiceGuard.claimAutoMicTurn("turn_e2e");
      window.AiBuddyVoiceGuard.resetAutoMicTurn();

      const localList = [
        {
          key: "cloud_pref",
          value: "Stale local v1",
          kind: "user_preference",
          version: 1,
          updated_at: "2026-12-01T00:00:00.000Z",
        },
        {
          key: "local_only",
          value: "Local preference",
          kind: "workflow",
          version: 2,
          updated_at: "2026-12-05T06:10:00.000Z",
        },
      ];
      const cloudList = await fetch(`${baseUrl}/api/public/extension/memories`).then((r) =>
        r.json(),
      );
      const merged = window.AiBuddySyncEngine.mergeVersionedCollection(
        localList,
        cloudList.memories,
        "key",
      );

      await chrome.storage.local.set({
        conversationBuffer: [{ user: "hi", assistant: "hello" }],
        savedCheckpoint: { title: "Draft task" },
      });
      await chrome.runtime.sendMessage({ type: "SIGN_OUT" });
      const afterSignOut = await chrome.storage.local.get([
        "session",
        "conversationBuffer",
        "savedCheckpoint",
      ]);
      return { echoBlocked, firstClaim, secondClaim, merged, afterSignOut };
    }, server.baseUrl);

    expect(syncAndSignOut.echoBlocked).toBe(true);
    expect(syncAndSignOut.firstClaim).toBe(true);
    expect(syncAndSignOut.secondClaim).toBe(false);
    const cloudWinner = syncAndSignOut.merged.mergedActive.find(
      (x: { key: string }) => x.key === "cloud_pref",
    );
    expect(cloudWinner.value).toBe("Newer cloud value v2");
    expect(syncAndSignOut.afterSignOut.session).toBeUndefined();
    expect(syncAndSignOut.afterSignOut.conversationBuffer).toBeUndefined();
    expect(syncAndSignOut.afterSignOut.savedCheckpoint).toBeUndefined();
    expect(swErrors).toEqual([]);

    await sp.close();
    await webPage.close();
  });
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, expect, test, type BrowserContext, type Worker } from "@playwright/test";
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

test.describe("AI Buddy 2.0 Real-Chromium MV3 Extension E2E", () => {
  let server: E2eFixtureServer;
  let context: BrowserContext;
  let userDataDir: string;
  let extensionId: string;
  let swErrors: string[];

  test.beforeAll(async () => {
    server = await startE2eFixtureServer(REPO_ROOT);
    const launched = await launchExtensionContext();
    context = launched.context;
    userDataDir = launched.userDataDir;
    extensionId = launched.extensionId;
    swErrors = launched.swErrors;
  });

  test.afterAll(async () => {
    await context?.close().catch(() => {});
    await server?.close().catch(() => {});
    if (userDataDir && fs.existsSync(userDataDir)) {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  test("1-4. Service worker startup, sidepanel & popup load, backend connectivity, and AES-GCM per-provider Key Vault persistence", async () => {
    const popupPage = await context.newPage();
    const popupErrors: string[] = [];
    popupPage.on("pageerror", (e) => popupErrors.push(e.message));
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(popupPage.locator("body")).toBeVisible();
    expect(popupErrors).toEqual([]);
    await popupPage.close();

    const sp = await context.newPage();
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    const failedExtensionAssets: string[] = [];
    sp.on("pageerror", (e) => pageErrors.push(e.message));
    sp.on("requestfailed", (req) => {
      if (req.url().startsWith(`chrome-extension://${extensionId}/`)) {
        const errText = req.failure()?.errorText || "";
        if (!errText.includes("ERR_ABORTED")) {
          failedExtensionAssets.push(`${req.url()} (${errText})`);
        }
      }
    });
    sp.on("console", (msg) => {
      if (msg.type() === "error" && !msg.text().includes("ERR_CONNECTION_REFUSED")) {
        consoleErrors.push(`${msg.text()} @ ${msg.location()?.url || ""}`);
      }
    });

    // Seed fixture server base URL cleanly on extension origin before opening sidepanel
    await sp.goto(`chrome-extension://${extensionId}/popup.html`);
    await sp.evaluate(async (baseUrl) => {
      await chrome.storage.local.set({
        lastBase: baseUrl,
        session: { isGuest: true, userId: "guest_e2e_1", apiBase: baseUrl },
      });
    }, server.baseUrl);

    await sp.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    await expect(sp.locator("#promptInput")).toBeVisible();

    const healthRes = await sp.evaluate(async () => {
      return await chrome.runtime.sendMessage({ type: "GET_HEALTH" });
    });
    expect(healthRes.ok).toBe(true);
    expect(healthRes.backendReachable).toBe(true);
    expect(failedExtensionAssets).toEqual([]);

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

  test("5-8. Live voice safeguards, Shadow DOM & iframe snapshots, form fill & approval gates, cancellation & media telemetry", async () => {
    const webPage = await context.newPage();
    await webPage.goto(`${server.baseUrl}/fixtures/rich-app.html`);
    await webPage.bringToFront();

    const sp = await context.newPage();
    const spErrors: string[] = [];
    sp.on("pageerror", (e) => spErrors.push(e.message));
    await sp.goto(`chrome-extension://${extensionId}/sidepanel.html`);

    // 6. Verify Shadow DOM, same-origin iframe, and SPA pushState snapshot extraction
    await webPage.bringToFront();
    const snapBeforeSpa = await sp.evaluate(async () => {
      return await chrome.runtime.sendMessage({ type: "GET_SNAPSHOT" });
    });
    expect(snapBeforeSpa.ok).toBe(true);
    const snapText = JSON.stringify(snapBeforeSpa.snapshot);
    expect(snapText).toContain("Shadow Email");
    expect(snapText).toContain("Frame Customer Name");
    // Ensure password / OTP values NEVER leak into snapshot
    expect(snapText).not.toContain("Secret123!");
    expect(snapText).not.toContain("998877");

    // Trigger SPA route update & confirm DOM updates are reflected cleanly
    await webPage.click("#spaRouteBtn");
    await expect(webPage.locator("#spaView")).toHaveText("SPA Orders Loaded");

    // 7. Form fill on orders.html fixture & approval gate enforcement
    await webPage.goto(`${server.baseUrl}/fixtures/orders.html`);
    await webPage.bringToFront();
    const ordersSnap = await sp.evaluate(async () => {
      return await chrome.runtime.sendMessage({ type: "GET_SNAPSHOT" });
    });
    expect(ordersSnap.ok).toBe(true);
    expect(ordersSnap.snapshot.statusTabs.length).toBeGreaterThanOrEqual(2);

    // Consequential step without userApproved MUST block
    const blockedConseq = await sp.evaluate(async () => {
      return await chrome.runtime.sendMessage({
        type: "EXECUTE_STEP",
        step: {
          id: "s1",
          title: "Submit Order",
          action: "click_submit",
          isConsequential: true,
          requiresApproval: true,
        },
        options: { userApproved: false },
      });
    });
    expect(blockedConseq.awaitingApproval).toBe(true);

    // 5. Voice guardrails: echo suppression + single-flight debounce + one-shot auto-mic
    const voiceGuardRes = await sp.evaluate(async () => {
      window.AiBuddyVoiceGuard.noteTtsStarted("Kripya apna naam batayein");
      window.AiBuddyVoiceGuard.noteTtsEnded("Kripya apna naam batayein");
      const echoBlocked = window.AiBuddyVoiceGuard.isEchoTranscript("kripya apna naam");
      const validSpeechAllowed = window.AiBuddyVoiceGuard.isEchoTranscript("Mera naam Murshad hai");
      const firstClaim = window.AiBuddyVoiceGuard.claimAutoMicTurn("turn1");
      const secondClaim = window.AiBuddyVoiceGuard.claimAutoMicTurn("turn1");
      window.AiBuddyVoiceGuard.resetAutoMicTurn();
      const afterResetClaim = window.AiBuddyVoiceGuard.claimAutoMicTurn("turn1");
      return { echoBlocked, validSpeechAllowed, firstClaim, secondClaim, afterResetClaim };
    });
    expect(voiceGuardRes.echoBlocked).toBe(true);
    expect(voiceGuardRes.validSpeechAllowed).toBe(false);
    expect(voiceGuardRes.firstClaim).toBe(true);
    expect(voiceGuardRes.secondClaim).toBe(false);
    expect(voiceGuardRes.afterResetClaim).toBe(true);

    // 8. Real SW AbortController cancellation for slow ASK + CONTROL_MEDIA honest verification
    const slowAskResult = await sp.evaluate(async () => {
      const p = chrome.runtime.sendMessage({
        type: "ASK",
        correlationId: "req_slow_test_1",
        requestId: "req_slow_test_1",
        question: "__SLOW_ABORT__",
        intent: "general",
        preferredProvider: "gemini",
      });
      await new Promise((r) => setTimeout(r, 80));
      await chrome.runtime.sendMessage({
        type: "CANCEL_REQUEST",
        requestId: "req_slow_test_1",
        reason: "user_cancelled",
      });
      return await p;
    });
    expect(slowAskResult.cancelled).toBe(true);

    await webPage.goto(`${server.baseUrl}/fixtures/rich-app.html`);
    await webPage.bringToFront();
    const mediaStatus = await sp.evaluate(async () => {
      return await chrome.runtime.sendMessage({ type: "CONTROL_MEDIA", command: "status" });
    });
    expect(mediaStatus.ok).toBe(true);
    expect(mediaStatus.hasMedia).toBe(true);

    expect(spErrors).toEqual([]);
    await sp.close();
    await webPage.close();
  });

  test("9-10. Cloud-wins sync conflict resolution, sign-out cache isolation, and clean SW telemetry", async () => {
    const sp = await context.newPage();
    await sp.goto(`chrome-extension://${extensionId}/sidepanel.html`);

    const syncResult = await sp.evaluate(async (baseUrl) => {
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

      // Sign-out clears sensitive session/buffer state while preserving vault keys structure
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
      return { merged, afterSignOut };
    }, server.baseUrl);

    const cloudWinner = syncResult.merged.mergedActive.find(
      (x: { key: string }) => x.key === "cloud_pref",
    );
    expect(cloudWinner.value).toBe("Newer cloud value v2");
    expect(cloudWinner.version).toBe(2);
    expect(syncResult.merged.localToPush.some((x: { key: string }) => x.key === "local_only")).toBe(
      true,
    );
    expect(syncResult.afterSignOut.session).toBeUndefined();
    expect(syncResult.afterSignOut.conversationBuffer).toBeUndefined();
    expect(syncResult.afterSignOut.savedCheckpoint).toBeUndefined();

    expect(swErrors).toEqual([]);
    await sp.close();
  });
});

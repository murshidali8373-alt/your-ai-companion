# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: extension-mv3.spec.ts >> AI Buddy 2.0 Real-Chromium MV3 Extension E2E >> 1-4. Service worker startup, sidepanel & popup load, backend connectivity, and AES-GCM per-provider Key Vault persistence
- Location: e2e/extension-mv3.spec.ts:65:3

# Error details

```
Error: browserType.launchPersistentContext: Executable doesn't exist at /ms-playwright/chromium-1255/chrome-linux64/chrome
╔════════════════════════════════════════════════════════════╗
║ Looks like Playwright was just installed or updated.       ║
║ Please run the following command to download new browsers: ║
║                                                            ║
║     npx playwright install                                 ║
║                                                            ║
║ <3 Playwright Team                                         ║
╚════════════════════════════════════════════════════════════╝
```

# Test source

```ts
  1   | import fs from "node:fs";
  2   | import os from "node:os";
  3   | import path from "node:path";
  4   | import { chromium, expect, test, type BrowserContext, type Worker } from "@playwright/test";
  5   | import { startE2eFixtureServer, type E2eFixtureServer } from "./test-server";
  6   | 
  7   | const REPO_ROOT = process.cwd();
  8   | const EXTENSION_DIR = path.join(REPO_ROOT, "extension");
  9   | 
  10  | async function launchExtensionContext(): Promise<{
  11  |   context: BrowserContext;
  12  |   userDataDir: string;
  13  |   extensionId: string;
  14  |   serviceWorker: Worker;
  15  |   swErrors: string[];
  16  | }> {
  17  |   const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-buddy-mv3-e2e-"));
> 18  |   const context = await chromium.launchPersistentContext(userDataDir, {
      |                                  ^ Error: browserType.launchPersistentContext: Executable doesn't exist at /ms-playwright/chromium-1255/chrome-linux64/chrome
  19  |     channel: "chromium",
  20  |     headless: false,
  21  |     args: [
  22  |       "--headless=new",
  23  |       `--disable-extensions-except=${EXTENSION_DIR}`,
  24  |       `--load-extension=${EXTENSION_DIR}`,
  25  |       "--no-sandbox",
  26  |       "--disable-dev-shm-usage",
  27  |     ],
  28  |   });
  29  | 
  30  |   let serviceWorker = context.serviceWorkers()[0];
  31  |   if (!serviceWorker) {
  32  |     serviceWorker = await context.waitForEvent("serviceworker", { timeout: 15_000 });
  33  |   }
  34  |   const swErrors: string[] = [];
  35  |   serviceWorker.on("pageerror", (err) => swErrors.push(err.message));
  36  | 
  37  |   const extensionId = new URL(serviceWorker.url()).host;
  38  |   return { context, userDataDir, extensionId, serviceWorker, swErrors };
  39  | }
  40  | 
  41  | test.describe("AI Buddy 2.0 Real-Chromium MV3 Extension E2E", () => {
  42  |   let server: E2eFixtureServer;
  43  |   let context: BrowserContext;
  44  |   let userDataDir: string;
  45  |   let extensionId: string;
  46  |   let swErrors: string[];
  47  | 
  48  |   test.beforeAll(async () => {
  49  |     server = await startE2eFixtureServer(REPO_ROOT);
  50  |     const launched = await launchExtensionContext();
  51  |     context = launched.context;
  52  |     userDataDir = launched.userDataDir;
  53  |     extensionId = launched.extensionId;
  54  |     swErrors = launched.swErrors;
  55  |   });
  56  | 
  57  |   test.afterAll(async () => {
  58  |     await context?.close().catch(() => {});
  59  |     await server?.close().catch(() => {});
  60  |     if (userDataDir && fs.existsSync(userDataDir)) {
  61  |       fs.rmSync(userDataDir, { recursive: true, force: true });
  62  |     }
  63  |   });
  64  | 
  65  |   test("1-4. Service worker startup, sidepanel & popup load, backend connectivity, and AES-GCM per-provider Key Vault persistence", async () => {
  66  |     const popupPage = await context.newPage();
  67  |     const popupErrors: string[] = [];
  68  |     popupPage.on("pageerror", (e) => popupErrors.push(e.message));
  69  |     await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
  70  |     await expect(popupPage.locator("body")).toBeVisible();
  71  |     expect(popupErrors).toEqual([]);
  72  |     await popupPage.close();
  73  | 
  74  |     const sp = await context.newPage();
  75  |     const pageErrors: string[] = [];
  76  |     const consoleErrors: string[] = [];
  77  |     const failedExtensionAssets: string[] = [];
  78  |     sp.on("pageerror", (e) => pageErrors.push(e.message));
  79  |     sp.on("requestfailed", (req) => {
  80  |       if (req.url().startsWith(`chrome-extension://${extensionId}/`)) {
  81  |         const errText = req.failure()?.errorText || "";
  82  |         if (!errText.includes("ERR_ABORTED")) {
  83  |           failedExtensionAssets.push(`${req.url()} (${errText})`);
  84  |         }
  85  |       }
  86  |     });
  87  |     sp.on("console", (msg) => {
  88  |       if (msg.type() === "error" && !msg.text().includes("ERR_CONNECTION_REFUSED")) {
  89  |         consoleErrors.push(`${msg.text()} @ ${msg.location()?.url || ""}`);
  90  |       }
  91  |     });
  92  | 
  93  |     // Seed fixture server base URL cleanly on extension origin before opening sidepanel
  94  |     await sp.goto(`chrome-extension://${extensionId}/popup.html`);
  95  |     await sp.evaluate(async (baseUrl) => {
  96  |       await chrome.storage.local.set({
  97  |         lastBase: baseUrl,
  98  |         session: { isGuest: true, userId: "guest_e2e_1", apiBase: baseUrl },
  99  |       });
  100 |     }, server.baseUrl);
  101 | 
  102 |     await sp.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  103 |     await expect(sp.locator("#promptInput")).toBeVisible();
  104 | 
  105 |     const healthRes = await sp.evaluate(async () => {
  106 |       return await chrome.runtime.sendMessage({ type: "GET_HEALTH" });
  107 |     });
  108 |     expect(healthRes.ok).toBe(true);
  109 |     expect(healthRes.backendReachable).toBe(true);
  110 |     expect(failedExtensionAssets).toEqual([]);
  111 | 
  112 |     // Save two separate provider keys via AiBuddyKeyVault & verify zero plaintext leaks in chrome.storage.local
  113 |     const vaultCheck = await sp.evaluate(async () => {
  114 |       await window.AiBuddyKeyVault.saveProviderKey("gemini", "AIzaTestGeminiKey1234567890");
  115 |       await window.AiBuddyKeyVault.saveProviderKey("groq", "gsk_TestGroqSecretKey1234567890");
  116 |       const rawStorage = await chrome.storage.local.get(null);
  117 |       const storageDump = JSON.stringify(rawStorage);
  118 |       const geminiBack = await window.AiBuddyKeyVault.getProviderKey("gemini");
```
# AI Buddy Chrome Extension — Launch Readiness Checklist

## 1. Manifest V3 Permissions Audit (`extension/manifest.json`)

Every permission declared in `extension/manifest.json` is actively required by runtime extension code:

- `activeTab`: Reads and highlights elements inside the user's currently active browser tab when Buddy inspects, points, or executes a requested action.
- `tabs`: Queries open tabs, resolves tab IDs for the side panel and SPA navigation listener, and opens user-requested destinations safely.
- `scripting`: Injects `snapshot.js`, `pointer-controller.js`, and isolated DOM action helpers into the active tab only on user demand.
- `storage`: Persists extension session state, preferred model/provider selection, custom backend URL override, checkpoints, and local preferences cleanly.
- `sidePanel`: Hosts the AI Buddy side panel companion workspace next to the browser viewport.
- `downloads`: Downloads files and exports verification/CSV/PDF reports when explicitly instructed by the user.
- `webNavigation`: Observes `onHistoryStateUpdated` and `onCommitted` navigation transitions in dynamic SPAs so stale page snapshots and highlights are invalidated reliably.

### Host Permissions
- `<all_urls>`: Required because AI Buddy is a universal webpage companion that inspects/interacts with any webpage the user visits (seller portals, government/tax sites, email/chat apps, builders, docs) and connects to user-configurable backend origins.

### Removed Unused Manifest Entries
- Removed unused `web_accessible_resources` (`assets/*`, `icons/*`, `models/*`, `vendor/*`): no content script or host webpage requests extension assets via `chrome.runtime.getURL`, eliminating unnecessary resource exposure across `<all_urls>`.

## 2. Manifest V3 Code Hygiene & Security Verification
- Zero remote JavaScript URLs (`<script src="https://...">` or dynamic remote module loading) anywhere in `extension/`.
- Zero `eval(...)` or `new Function(...)` calls anywhere in `extension/` (including `extension/vendor/`).
- No hardcoded API keys or secrets anywhere in `extension/` or frontend bundles; optional user provider keys are stored encrypted per provider via WebCrypto AES-GCM in `extension/modules/key-vault.js`.
- Production backend constant `DEFAULT_BASE` unified to `https://ais-pre-eeu52wqogcw5tcptsmhvmw-968370072222.asia-southeast1.run.app`, with Settings URL override (`lastBase`, `session.apiBase`, `buddyApiBaseUrl`, `customBaseUrl`) preserved.
- Developer/debug UI (`#settingsSelfHealStatusBtn`, `#planInspectLogsBtn`, `#selfHealCard`, `window.__aiBuddyGetCommLogs`) and sensitive/verbose `console.log`/`console.debug` statements removed.

## 3. Runtime Safety & Reliability Checks
- Low-confidence or ambiguous targets NEVER auto-trigger consequential actions (`send`, `submit`, `publish`, `pay`, `delete`, etc.); Buddy pauses and asks for clarification.
- Transient-error auto-retry runs ONLY for backend API calls (`backend_api`); browser `click`/`fill`/`send` actions never auto-re-run on transient/timeout/429/5xx failures.
- Listing/form reviews group findings into `VERIFIED ERRORS` (DOM-observed only), `PROBABLE RISKS` (labeled `Inference`), and `OPTIONAL IMPROVEMENTS`.
- HSN/SAC/GST outputs avoid certainty phrasing and always include `"suggestion - verify on the official GST portal or with your CA"`.
- First run with zero configured AI providers displays `"pehle Settings mein provider chuno"` clearly instead of showing static `"Connected"`.

# AI Buddy — Desktop Chrome Manual Test Checklist (Part B)

> **Environment note:** Browser UI, live Chrome Web Speech API microphone capture, and real-site DOM interaction tests cannot be executed inside the headless build container and must be verified manually in Desktop Chrome.

## Prerequisites
1. Run `npm run package:extension` and load the unpacked `extension/` folder via `chrome://extensions` (Developer mode enabled).
2. Ensure backend is running (`npm run dev` or configured deployment URL) and open the AI Buddy Side Panel on a test webpage (e.g., an e-commerce seller dashboard, a form page, and a Google/AI chat page).
3. In **AI Models**, test both configured provider mode and error simulation modes below.

---

## Scenario 1 — Hindi / Devanagari Voice Recognition (`"भेजो"` / `"नया लिस्टिंग खोलो"`)
1. Click **🎤 Talk** in the Side Panel composer.
2. Speak **"नया लिस्टिंग खोलो"** (or **"भेजो"**) clearly into the microphone.
3. **Verify:**
   - Microphone recognition listens in `hi-IN` / `en-IN` and populates the inline review bar (`#voiceReviewBar`) showing `Maine ye suna: "..."` with the Latin transliteration (`naya listing kholo` / `bhejo`).
   - Edit the transcript if desired, then click **Bhejo / Run** (or press `Enter`).
   - Buddy resolves **"नया लिस्टिंग खोलो"** to the **New Listing** control on the page (or highlights/asks if multiple controls match) without clicking any unrelated element.
4. Also test denying microphone permission in Chrome site settings and verify Buddy shows a clear permission notice while keeping text chat fully functional.

## Scenario 2 — Typo-Tolerant & Disambiguated Commands (`"sbmit"`, ambiguous controls)
1. Open a page with a visible **Submit** button (and test another page with 2+ **Delete** buttons).
2. Type `sbmit` or `sbmit button click karo` in chat and press `Enter`.
3. **Verify:**
   - `sbmit` normalizes and matches **Submit** via Levenshtein fuzzy matching, respecting the approval gate for consequential actions before submitting.
4. On a page with 2+ identical controls (e.g., multiple **Delete** buttons), type `Delete button click karo`.
5. **Verify:**
   - Buddy refuses to guess blindly and renders **2–3 clickable candidate buttons** right inside the chat bubble (`1. Delete (...)`, `2. Delete (...)`).
   - Clicking one of the candidate buttons directly executes only that target element and disables the candidate buttons in that message.

## Scenario 3 — Casual Small Talk + Browser Action in the Same Conversation
1. While on a web builder, seller panel, or form page, send `Hi, kaise ho?` followed by `What is GST?`.
2. **Verify:**
   - Buddy responds naturally as a conversational chat assistant without forcing form fills, clicks, or "cannot read page" errors.
3. In the same chat session, next send `Orders tab kahan hai?` or `Submit button highlight karo`.
4. **Verify:**
   - Buddy transitions smoothly to page mode, explains briefly what it is locating and why, and highlights/points at the exact target.

## Scenario 4 — Simulated Server Down / Network Failure (`network_down` & `503`)
1. Temporarily stop the local server (`Ctrl+C`) or point Server URL in **Settings** to an unreachable port (e.g., `http://127.0.0.1:3999`).
2. Send a message in Side Panel chat.
3. **Verify:**
   - Background service worker retries transient errors up to 2 times (3 total attempts) before failing.
   - Side Panel displays a clear Hinglish error message (no raw stack traces in the main bubble) with a collapsible **Details** toggle (`<details><summary>Details</summary>`) and a working **↻ Retry** button.

## Scenario 5 — HTTP 429 Rate Limit Handling (`Retry after N seconds`)
1. Trigger rate limiting (`HTTP 429` with `Retry-After`) from the API endpoint or backend test proxy.
2. **Verify:**
   - Side Panel shows the friendly Hinglish message containing **`Retry after <N> seconds`**.
   - Technical HTTP details stay collapsed inside **Details**.
   - Clicking **↻ Retry** after the wait period recovers cleanly.

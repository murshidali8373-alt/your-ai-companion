# AI Buddy 2.0 — Security & Privacy Architecture

## 1. Per-Provider Encrypted API Key Vault (`extension/modules/key-vault.js`)
- Each provider key (`gemini`, `groq`, `openrouter`, `openai`, `anthropic`, `huggingface`, `github`, `cloudflare`, `ollama`) is encrypted individually using **WebCrypto AES-GCM (256-bit)**.
- The wrapping key is generated with `extractable = false` and stored in IndexedDB (`ai_buddy_vault_keystore`).
- Only ciphertexts (`encryptedProviderVaultV1`) and masked hints (`vaultProviderHints`) are stored in `chrome.storage.local`. Plaintext keys are never written to `chrome.storage.local`, sync payloads, logs, or extension telemetry.
- Saving a key for one provider preserves all other providers' keys.
- Legacy plaintext `userApiKey` values are automatically migrated into the AES-GCM vault and deleted from `chrome.storage.local`.

## 2. Content-Script Isolation & Bridge Perimeter (`extension/bridge.js`, `extension/snapshot.js`)
- Content scripts **never** have access to API keys or auth tokens.
- `bridge.js` enforces strict sender origin checks (`sender?.id !== chrome.runtime.id`), validates `AI_BUDDY_PAGE_FETCH` to same-origin `/api/*` paths only with method allowlists (`GET`, `POST`, `DELETE`) and sensitive header stripping.
- `snapshot.js` excludes values from password, OTP, CVV, PIN, Aadhaar, and card fields (`sensitive: true`, `value: undefined`).

## 3. Pre-Screenshot Privacy Redaction (`extension/modules/action-verifier.js`)
- Before `chrome.tabs.captureVisibleTab` runs inside `extension/background.js`, `applySensitiveMaskInPage` temporarily overlays sensitive inputs in `#090d16` and removes the overlays inside a guaranteed `finally` block.

## 4. Single-Use Consequential Approval Gates (`src/shared/universal-approval.ts`)
- Consequential operations (`send_only`, form submission, deletion, purchase) require explicit per-action approval bound via a single-use nonce (`approvalId`) to `{ actionHash, targetSelector, countLimit, pageOrigin }`.
- Replaying an `approvalId` or mutating the target payload/count rejects execution (`nonce_reused` / `hash_mismatch`).

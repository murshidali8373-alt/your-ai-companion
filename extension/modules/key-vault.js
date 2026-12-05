/**
 * AI Buddy Encrypted Per-Provider Key Vault (MV3 Side Panel + Service Worker compatible)
 *
 * - Stores each provider's API key encrypted separately via WebCrypto AES-GCM.
 * - Keeps the wrapping CryptoKey non-exportable in IndexedDB (`ai_buddy_vault_keystore`)
 *   so plaintext API keys NEVER appear in chrome.storage.local or sync payloads.
 * - Falls back safely to in-memory vault in constrained headless/test VMs without IndexedDB.
 * - Automatically migrates legacy plaintext `userApiKey` entries from chrome.storage.local.
 */
(function initAiBuddyKeyVault(globalScope) {
  "use strict";

  const VAULT_STORAGE_KEY = "encryptedProviderVaultV1";
  const HINTS_STORAGE_KEY = "vaultProviderHints";
  const LEGACY_KEY_NAME = "userApiKey";
  const IDB_NAME = "ai_buddy_vault_keystore";
  const IDB_STORE = "keys";
  const IDB_RECORD = "vault_aes_gcm_v1";

  let memoryKeyPromise = null;
  const ephemeralMemoryEntries = {};

  function inferProviderFromKey(key) {
    const trimmed = typeof key === "string" ? key.trim() : "";
    if (
      !trimmed ||
      trimmed.startsWith("MY_") ||
      trimmed.startsWith("__") ||
      trimmed.toLowerCase().includes("your-key") ||
      trimmed.toLowerCase().includes("replace_me")
    ) {
      return null;
    }
    if (trimmed.startsWith("AIza") || trimmed.startsWith("AQ.")) return "gemini";
    if (trimmed.startsWith("gsk_")) return "groq";
    if (trimmed.startsWith("sk-or-")) return "openrouter";
    if (trimmed.startsWith("sk-ant-")) return "anthropic";
    if (trimmed.startsWith("hf_")) return "huggingface";
    if (trimmed.startsWith("ghp_") || trimmed.startsWith("github_pat_")) return "github";
    if (trimmed.startsWith("sk-")) return "openai";
    return null;
  }

  function buildMaskedHint(rawKey) {
    const s = String(rawKey || "").trim();
    if (!s) return "";
    if (s.length <= 8) return "••••••••";
    return `${s.slice(0, 4)}••••${s.slice(-4)}`;
  }

  function bytesToBase64(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }

  function openKeystoreDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("indexedDB unavailable"));
        return;
      }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("indexedDB open error"));
    });
  }

  function readKeyFromDb(db) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(IDB_RECORD);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error("indexedDB read error"));
    });
  }

  function writeKeyToDb(db, key) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const req = tx.objectStore(IDB_STORE).put(key, IDB_RECORD);
      req.onsuccess = () => resolve(key);
      req.onerror = () => reject(req.error || new Error("indexedDB write error"));
    });
  }

  async function getOrCreateVaultCryptoKey() {
    if (memoryKeyPromise) return memoryKeyPromise;
    memoryKeyPromise = (async () => {
      const subtle = globalScope.crypto && globalScope.crypto.subtle;
      if (!subtle) {
        throw new Error("WebCrypto subtle unavailable");
      }
      try {
        const db = await openKeystoreDb();
        const existing = await readKeyFromDb(db);
        if (existing) return existing;
        const created = await subtle.generateKey(
          { name: "AES-GCM", length: 256 },
          false,
          ["encrypt", "decrypt"],
        );
        await writeKeyToDb(db, created);
        return created;
      } catch {
        // Fallback when IndexedDB is unavailable in sandboxed environments
        return await subtle.generateKey(
          { name: "AES-GCM", length: 256 },
          false,
          ["encrypt", "decrypt"],
        );
      }
    })();
    return memoryKeyPromise;
  }

  async function encryptSecret(plaintext) {
    const subtle = globalScope.crypto && globalScope.crypto.subtle;
    if (!subtle || !globalScope.crypto?.getRandomValues) {
      return null;
    }
    const key = await getOrCreateVaultCryptoKey();
    const iv = globalScope.crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(String(plaintext));
    const cipherBuf = await subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
    return {
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
    };
  }

  async function decryptSecret(entry) {
    if (!entry || typeof entry.iv !== "string" || typeof entry.ciphertext !== "string") {
      return null;
    }
    const subtle = globalScope.crypto && globalScope.crypto.subtle;
    if (!subtle) return null;
    try {
      const key = await getOrCreateVaultCryptoKey();
      const iv = base64ToBytes(entry.iv);
      const cipherBytes = base64ToBytes(entry.ciphertext);
      const plainBuf = await subtle.decrypt({ name: "AES-GCM", iv }, key, cipherBytes);
      return new TextDecoder().decode(plainBuf);
    } catch {
      return null;
    }
  }

  async function readRawVault(storageLocal) {
    const res = await storageLocal.get([VAULT_STORAGE_KEY, HINTS_STORAGE_KEY]).catch(() => ({}));
    const rawVault = res[VAULT_STORAGE_KEY];
    const vault =
      rawVault && typeof rawVault === "object" && rawVault.entries && typeof rawVault.entries === "object"
        ? rawVault
        : { version: 1, entries: {} };
    const hints =
      res[HINTS_STORAGE_KEY] && typeof res[HINTS_STORAGE_KEY] === "object"
        ? res[HINTS_STORAGE_KEY]
        : {};
    return { vault, hints };
  }

  async function migrateLegacyPlaintextKey(storageLocal) {
    if (!storageLocal?.get) return null;
    try {
      const stored = await storageLocal.get([LEGACY_KEY_NAME, "selectedProvider"]);
      const legacy = typeof stored[LEGACY_KEY_NAME] === "string" ? stored[LEGACY_KEY_NAME].trim() : "";
      if (!legacy) return null;
      const targetProv =
        inferProviderFromKey(legacy) ||
        (stored.selectedProvider && stored.selectedProvider !== "auto"
          ? stored.selectedProvider
          : "gemini");
      await saveProviderKey(targetProv, legacy, storageLocal);
      await storageLocal.remove(LEGACY_KEY_NAME);
      return targetProv;
    } catch {
      return null;
    }
  }

  async function saveProviderKey(providerId, rawKey, storageOverride) {
    const storageLocal = storageOverride || (typeof chrome !== "undefined" ? chrome.storage?.local : null);
    const cleanKey = String(rawKey || "").trim();
    const prov = String(providerId || inferProviderFromKey(cleanKey) || "gemini").trim().toLowerCase();
    if (!cleanKey || !storageLocal) return false;

    const { vault, hints } = await readRawVault(storageLocal);
    const encrypted = await encryptSecret(cleanKey);
    const hint = buildMaskedHint(cleanKey);
    const nowIso = new Date().toISOString();

    if (encrypted) {
      vault.entries[prov] = {
        iv: encrypted.iv,
        ciphertext: encrypted.ciphertext,
        updatedAt: nowIso,
        keyHint: hint,
      };
      delete ephemeralMemoryEntries[prov];
    } else {
      // Never write plaintext API keys into chrome.storage.local
      ephemeralMemoryEntries[prov] = cleanKey;
    }

    hints[prov] = { configured: true, keyHint: hint, updatedAt: nowIso };
    await storageLocal.set({
      [VAULT_STORAGE_KEY]: vault,
      [HINTS_STORAGE_KEY]: hints,
    });
    await storageLocal.remove(LEGACY_KEY_NAME).catch(() => {});
    return true;
  }

  async function getProviderKey(providerId, storageOverride) {
    const storageLocal = storageOverride || (typeof chrome !== "undefined" ? chrome.storage?.local : null);
    if (!storageLocal) return null;

    await migrateLegacyPlaintextKey(storageLocal);

    const prov = String(providerId || "gemini").trim().toLowerCase();
    if (ephemeralMemoryEntries[prov]) return ephemeralMemoryEntries[prov];

    const { vault } = await readRawVault(storageLocal);
    const entry = vault.entries?.[prov];
    if (!entry) return null;
    return await decryptSecret(entry);
  }

  async function removeProviderKey(providerId, storageOverride) {
    const storageLocal = storageOverride || (typeof chrome !== "undefined" ? chrome.storage?.local : null);
    if (!storageLocal) return false;
    const { vault, hints } = await readRawVault(storageLocal);

    if (!providerId || providerId === "all") {
      delete ephemeralMemoryEntries.all;
      Object.keys(ephemeralMemoryEntries).forEach((k) => delete ephemeralMemoryEntries[k]);
      await storageLocal.remove([VAULT_STORAGE_KEY, HINTS_STORAGE_KEY, LEGACY_KEY_NAME]);
      return true;
    }

    const prov = String(providerId).trim().toLowerCase();
    delete ephemeralMemoryEntries[prov];
    if (vault.entries && prov in vault.entries) {
      delete vault.entries[prov];
    }
    if (hints && prov in hints) {
      delete hints[prov];
    }
    await storageLocal.set({
      [VAULT_STORAGE_KEY]: vault,
      [HINTS_STORAGE_KEY]: hints,
    });
    await storageLocal.remove(LEGACY_KEY_NAME).catch(() => {});
    return true;
  }

  async function listConfiguredProviderHints(storageOverride) {
    const storageLocal = storageOverride || (typeof chrome !== "undefined" ? chrome.storage?.local : null);
    if (!storageLocal) return {};
    await migrateLegacyPlaintextKey(storageLocal);
    const { vault, hints } = await readRawVault(storageLocal);
    const out = {};
    for (const [k, v] of Object.entries(vault.entries || {})) {
      out[k] = {
        configured: true,
        keyHint: v?.keyHint || hints[k]?.keyHint || "••••••••",
        updatedAt: v?.updatedAt || hints[k]?.updatedAt || null,
      };
    }
    for (const [k, v] of Object.entries(ephemeralMemoryEntries)) {
      if (v) {
        out[k] = {
          configured: true,
          keyHint: buildMaskedHint(v),
          updatedAt: new Date().toISOString(),
        };
      }
    }
    return out;
  }

  globalScope.AiBuddyKeyVault = {
    VAULT_STORAGE_KEY,
    HINTS_STORAGE_KEY,
    inferProviderFromKey,
    buildMaskedHint,
    migrateLegacyPlaintextKey,
    saveProviderKey,
    getProviderKey,
    removeProviderKey,
    listConfiguredProviderHints,
  };
})(typeof globalThis !== "undefined" ? globalThis : self);

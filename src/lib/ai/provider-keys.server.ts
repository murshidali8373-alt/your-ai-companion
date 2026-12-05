import fs from "node:fs";
import path from "node:path";

/**
 * Server-only provider credential lookup. Never import from client code.
 * Gemini accepts either GEMINI_API_KEY or GOOGLE_API_KEY (Google AI Studio default name).
 */

const ENV_KEYS: Record<string, string[]> = {
  gemini: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
  groq: ["GROQ_API_KEY"],
  openrouter: ["OPENROUTER_API_KEY"],
  openai: ["OPENAI_API_KEY"],
  anthropic: ["ANTHROPIC_API_KEY"],
  github: ["GITHUB_TOKEN"],
  cloudflare: ["CLOUDFLARE_API_TOKEN"],
  huggingface: ["HUGGINGFACE_API_KEY"],
  "lovable-gateway": ["LOVABLE_API_KEY"],
};

let envLoaded = false;

export function ensureServerEnvLoaded(): void {
  if (envLoaded) return;
  envLoaded = true;
  if (process.env["VITEST"] || process.env["NODE_ENV"] === "test") return;
  if (typeof process.loadEnvFile === "function") {
    try {
      process.loadEnvFile(".env");
    } catch {
      // .env is optional in container/cloud runtimes
    }
  }
  try {
    const envPath = path.resolve(process.cwd(), ".env");
    if (fs.existsSync(envPath)) {
      const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        const eqIdx = line.indexOf("=");
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (key && val && !isRealKey(process.env[key])) {
          process.env[key] = val;
        }
      }
    }
  } catch {
    // Ignore optional .env read errors
  }
}

export function isRealKey(key?: string | null): key is string {
  const trimmed = key?.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (
    trimmed.startsWith("MY_") ||
    trimmed.startsWith("__") ||
    /your[-_](?:api[-_]?)?key/.test(lower) ||
    lower.includes("replace_me") ||
    lower.includes("replace-me") ||
    lower.includes("placeholder") ||
    lower === "changeme" ||
    lower === "dummy"
  ) {
    return false;
  }
  return true;
}

export function getProviderKey(provider: string): string | undefined {
  ensureServerEnvLoaded();
  for (const name of ENV_KEYS[provider] ?? []) {
    const v = process.env[name];
    if (isRealKey(v)) return v.trim();
  }
  return undefined;
}

export function getGeminiKey(): string | undefined {
  return getProviderKey("gemini");
}

export function getOllamaBaseUrl(): string {
  ensureServerEnvLoaded();
  const raw = process.env["OLLAMA_BASE_URL"]?.trim();
  return raw ? raw.replace(/\/+$/, "") : "http://localhost:11434";
}

export function inferProviderFromApiKey(key?: string | null): string | undefined {
  const trimmed = key?.trim();
  if (!trimmed || !isRealKey(trimmed)) return undefined;
  if (trimmed.startsWith("AIza") || trimmed.startsWith("AQ.")) return "gemini";
  if (trimmed.startsWith("gsk_")) return "groq";
  if (trimmed.startsWith("sk-or-")) return "openrouter";
  if (trimmed.startsWith("sk-ant-")) return "anthropic";
  if (trimmed.startsWith("hf_")) return "huggingface";
  if (trimmed.startsWith("ghp_") || trimmed.startsWith("github_pat_")) return "github";
  if (trimmed.startsWith("sk-")) return "openai";
  return undefined;
}

/** Providers with env mappings must have valid keys; ollama requires explicit host env or customBaseUrl. */
export function isProviderConfigured(
  provider: string,
  userKeyProvider?: string,
  customBaseUrl?: string,
): boolean {
  ensureServerEnvLoaded();
  if (userKeyProvider && userKeyProvider === provider) return true;
  if (provider === "ollama") {
    return Boolean(
      customBaseUrl?.trim() ||
      process.env["OLLAMA_BASE_URL"]?.trim() ||
      process.env["OLLAMA_ENABLED"] === "true",
    );
  }
  if (provider === "cloudflare") {
    return Boolean(getProviderKey("cloudflare") && process.env["CLOUDFLARE_ACCOUNT_ID"]?.trim());
  }
  if (!(provider in ENV_KEYS)) return false;
  return Boolean(getProviderKey(provider));
}

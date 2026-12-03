/**
 * Server-only provider credential lookup. Never import from client code.
 * Gemini accepts either GEMINI_API_KEY or GOOGLE_API_KEY (Google AI Studio default name).
 */

const ENV_KEYS: Record<string, string[]> = {
  gemini: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
  groq: ["GROQ_API_KEY"],
  openrouter: ["OPENROUTER_API_KEY"],
  openai: ["OPENAI_API_KEY"],
  github: ["GITHUB_TOKEN"],
  cloudflare: ["CLOUDFLARE_API_TOKEN"],
  huggingface: ["HUGGINGFACE_API_KEY"],
  "lovable-gateway": ["LOVABLE_API_KEY"],
};

let envLoaded = false;

export function ensureServerEnvLoaded(): void {
  if (envLoaded) return;
  envLoaded = true;
  if (typeof process.loadEnvFile === "function") {
    try {
      process.loadEnvFile(".env");
    } catch {
      // .env is optional in container/cloud runtimes
    }
  }
}

export function isRealKey(key?: string | null): key is string {
  const trimmed = key?.trim();
  return Boolean(trimmed && !trimmed.startsWith("MY_") && !trimmed.includes("your-key"));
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
  if (trimmed.startsWith("AIza")) return "gemini";
  if (trimmed.startsWith("gsk_")) return "groq";
  if (trimmed.startsWith("sk-or-")) return "openrouter";
  if (trimmed.startsWith("hf_")) return "huggingface";
  if (trimmed.startsWith("ghp_") || trimmed.startsWith("github_pat_")) return "github";
  if (trimmed.startsWith("sk-")) return "openai";
  return undefined;
}

/** Providers with env mappings must have valid keys; ollama requires explicit host env. */
export function isProviderConfigured(provider: string, userKeyProvider?: string): boolean {
  ensureServerEnvLoaded();
  if (userKeyProvider && userKeyProvider === provider) return true;
  if (provider === "ollama") {
    return Boolean(
      process.env["OLLAMA_BASE_URL"]?.trim() || process.env["OLLAMA_ENABLED"] === "true",
    );
  }
  if (!(provider in ENV_KEYS)) return false;
  return Boolean(getProviderKey(provider));
}

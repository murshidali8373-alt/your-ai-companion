import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CANONICAL_PROVIDER_IDS,
  MODEL_CATALOG,
  PROVIDERS,
  type ModelEntry as HubModelEntry,
} from "../src/lib/ai/model-hub";
import {
  dispatchModelCall,
  verifyProviderConnection,
} from "../src/lib/ai/provider-adapters.server";
import { isProviderConfigured } from "../src/lib/ai/provider-keys.server";
import { buildBuddySystemPrompt, getBuddyPreset } from "../src/lib/ai/buddy-personas";
import { GUEST_SESSION_HEADER } from "../src/lib/guest-session.server";
import { getConnectorStatus } from "../src/lib/integrations/service-registry";
import { evaluateReleaseReadiness } from "../src/lib/release/release-readiness.server";
import { verifyBearer } from "../src/lib/supabase-bearer.server";
import { Route as agentsRoute } from "../src/routes/api/public/extension/agents";
import { Route as connectorsRoute } from "../src/routes/api/public/extension/connectors";
import { Route as extractDocRoute } from "../src/routes/api/public/extension/extract-document";
import { Route as healthRoute } from "../src/routes/api/public/extension/health";
import { Route as testModelRoute } from "../src/routes/api/public/extension/test-model";
import { Route as workflowsRoute } from "../src/routes/api/public/extension/workflows";
import { Route as workspaceRoute } from "../src/routes/api/public/extension/workspace";

const ROOT = path.resolve(__dirname, "..");

function makeTestJwt(claims: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${header}.${payload}.test_sig`;
}

describe("Final Complete API Audit & Repair Regression Suite", () => {
  const originalFetch = globalThis.fetch;
  let savedEnv: Record<string, string | undefined>;

  beforeEach(() => {
    savedEnv = {
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      GOOGLE_API_KEY: process.env.GOOGLE_API_KEY,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
      ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
      GROQ_API_KEY: process.env.GROQ_API_KEY,
      OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
      HUGGINGFACE_API_KEY: process.env.HUGGINGFACE_API_KEY,
      CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
      CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
      GITHUB_TOKEN: process.env.GITHUB_TOKEN,
      GITHUB_BOT_TOKEN: process.env.GITHUB_BOT_TOKEN,
      OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL,
      LOVABLE_API_KEY: process.env.LOVABLE_API_KEY,
      SUPABASE_URL: process.env.SUPABASE_URL,
      SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY,
      SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
      SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
      SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    vi.restoreAllMocks();
  });

  it("1. Canonical provider inventory aligns model-hub, health, and release-readiness including anthropic", async () => {
    expect(CANONICAL_PROVIDER_IDS).toContain("anthropic");
    expect(CANONICAL_PROVIDER_IDS).toEqual(Object.keys(PROVIDERS));

    for (const k of [
      "GEMINI_API_KEY",
      "GOOGLE_API_KEY",
      "OPENAI_API_KEY",
      "GROQ_API_KEY",
      "OPENROUTER_API_KEY",
      "HUGGINGFACE_API_KEY",
      "CLOUDFLARE_API_TOKEN",
      "CLOUDFLARE_ACCOUNT_ID",
      "GITHUB_TOKEN",
      "OLLAMA_BASE_URL",
      "LOVABLE_API_KEY",
    ]) {
      delete process.env[k];
    }
    process.env.ANTHROPIC_API_KEY = "sk-ant-api03-canonical-check";

    const report = evaluateReleaseReadiness({ repoRoot: ROOT });
    const aiCheck = report.checks.find((c) => c.id === "aiProviders");
    expect(aiCheck?.status).toBe("pass");
    expect(aiCheck?.detail).toContain("anthropic");

    const getHealth = (
      healthRoute.options.server as {
        handlers: { GET: (ctx?: { request?: Request }) => Promise<Response> };
      }
    ).handlers.GET;
    const res = await getHealth({
      request: new Request("http://localhost:3000/api/public/extension/health", {
        headers: { "x-forwarded-for": "10.99.1.1" },
      }),
    });
    const body = (await res.json()) as { checks?: { ai?: { ok: boolean; detail: string } } };
    expect(body.checks?.ai?.ok).toBe(true);
    expect(body.checks?.ai?.detail).toContain("anthropic");
  });

  it("2. Hugging Face uses non-deprecated router.huggingface.co/v1/chat/completions endpoint and supports legacy /models custom URL", async () => {
    expect(PROVIDERS.huggingface.defaultBaseUrl).toBe("https://router.huggingface.co/v1");

    const calls: Array<{ url: string; body: string }> = [];
    globalThis.fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      calls.push({ url: u, body: typeof init?.body === "string" ? init.body : "" });
      if (u.endsWith("/chat/completions")) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "HF router response OK" } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify([{ generated_text: "HF legacy /models response OK" }]), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const hfModel: HubModelEntry = MODEL_CATALOG.find((m) => m.provider === "huggingface")!;
    expect(hfModel).toBeDefined();

    const routerReply = await dispatchModelCall(hfModel, {
      systemPrompt: "System",
      userPrompt: "Hello HF router",
      userApiKey: "hf_test_router_key_123456",
    });
    expect(routerReply).toBe("HF router response OK");
    expect(calls[0].url).toBe("https://router.huggingface.co/v1/chat/completions");
    expect(JSON.parse(calls[0].body)).toMatchObject({
      model: hfModel.providerModelId,
      messages: [
        { role: "system", content: "System" },
        { role: "user", content: "Hello HF router" },
      ],
    });

    const legacyReply = await dispatchModelCall(hfModel, {
      systemPrompt: "Sys",
      userPrompt: "Legacy ping",
      userApiKey: "hf_test_router_key_123456",
      customBaseUrl: "https://router.huggingface.co/hf-inference/models",
    });
    expect(legacyReply).toBe("HF legacy /models response OK");
    expect(calls[1].url).toBe(
      `https://router.huggingface.co/hf-inference/models/${hfModel.providerModelId}`,
    );
  });

  it("3. Cloudflare requires both CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID for configured state and verification", async () => {
    delete process.env.CLOUDFLARE_API_TOKEN;
    delete process.env.CLOUDFLARE_ACCOUNT_ID;

    process.env.CLOUDFLARE_API_TOKEN = "cf_test_token_1234567890";
    expect(isProviderConfigured("cloudflare")).toBe(false);

    const missingAccountVerify = await verifyProviderConnection(
      "cloudflare",
      "cf_test_token_1234567890",
    );
    expect(missingAccountVerify.ok).toBe(false);
    expect(missingAccountVerify.status).toBe("needs_key");
    expect(missingAccountVerify.message).toContain("CLOUDFLARE_ACCOUNT_ID");

    process.env.CLOUDFLARE_ACCOUNT_ID = "acc_1234567890abcdef";
    expect(isProviderConfigured("cloudflare")).toBe(true);
  });

  it("4. Github connector recognizes GITHUB_TOKEN and GITHUB_BOT_TOKEN without secrets", () => {
    delete process.env.GITHUB_TOKEN;
    delete process.env.GITHUB_BOT_TOKEN;
    expect(getConnectorStatus("github").operational).toBe(false);

    process.env.GITHUB_TOKEN = "ghp_valid_test_token_12345";
    const status = getConnectorStatus("github");
    expect(status.found).toBe(true);
    expect(status.operational).toBe(true);
  });

  it("5. verifyBearer supports SUPABASE_ANON_KEY fallback and safely returns null on malformed tokens", async () => {
    delete process.env.SUPABASE_PUBLISHABLE_KEY;
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test.anon";

    let capturedApiKey = "";
    globalThis.fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      if (headers.get("apikey")) capturedApiKey = headers.get("apikey")!;
      if (String(url).includes("/auth/v1/user")) {
        return new Response(JSON.stringify({ id: "user-uuid-123", aud: "authenticated" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ keys: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const validShapeJwt = makeTestJwt({
      sub: "user-uuid-123",
      role: "authenticated",
      aud: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    const ctx = await verifyBearer(`Bearer ${validShapeJwt}`);
    expect(capturedApiKey).toBe("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test.anon");
    expect(ctx?.userId).toBe("user-uuid-123");

    // Malformed base64url JWT must return null gracefully rather than throwing
    await expect(verifyBearer("Bearer aaa.bbb.ccc")).resolves.toBeNull();
  });

  it("6. Extension routes propagate guest session header/payload consistently across connectors, workflows, agents, and workspace", async () => {
    const postConnectors = (
      connectorsRoute.options.server as {
        handlers: { POST: (args: { request: Request }) => Promise<Response> };
      }
    ).handlers.POST;
    const connRes = await postConnectors({
      request: new Request("http://localhost:3000/api/public/extension/connectors", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.99.2.1" },
        body: "{invalid",
      }),
    });
    expect(connRes.status).toBe(400);
    expect(connRes.headers.get(GUEST_SESSION_HEADER)).toBeTruthy();
    const connJson = (await connRes.json()) as { guestSessionId?: string };
    expect(connJson.guestSessionId).toBeTruthy();

    const postWorkflows = (
      workflowsRoute.options.server as {
        handlers: { POST: (args: { request: Request }) => Promise<Response> };
      }
    ).handlers.POST;
    const wfRes = await postWorkflows({
      request: new Request("http://localhost:3000/api/public/extension/workflows", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.99.2.2" },
        body: JSON.stringify({ action: "parse" }),
      }),
    });
    expect(wfRes.status).toBe(400);
    expect(wfRes.headers.get(GUEST_SESSION_HEADER)).toBeTruthy();
    const wfJson = (await wfRes.json()) as { guestSessionId?: string };
    expect(wfJson.guestSessionId).toBeTruthy();

    const postWorkspace = (
      workspaceRoute.options.server as {
        handlers: { POST: (args: { request: Request }) => Promise<Response> };
      }
    ).handlers.POST;
    const wsRes = await postWorkspace({
      request: new Request("http://localhost:3000/api/public/extension/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.99.2.3" },
        body: "{bad",
      }),
    });
    expect(wsRes.status).toBe(400);
    expect(wsRes.headers.get(GUEST_SESSION_HEADER)).toBeTruthy();

    const patchAgents = (
      agentsRoute.options.server as {
        handlers: { PATCH: (args: { request: Request }) => Promise<Response> };
      }
    ).handlers.PATCH;
    const agRes = await patchAgents({
      request: new Request("http://localhost:3000/api/public/extension/agents", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.99.2.4" },
        body: JSON.stringify({ runId: "nonexistent", action: "pause" }),
      }),
    });
    expect(agRes.status).toBe(404);
    expect(agRes.headers.get(GUEST_SESSION_HEADER)).toBeTruthy();
  });

  it("7. /test-model enforces per-caller rate limiting with 429 and correlationId", async () => {
    const postTest = (
      testModelRoute.options.server as {
        handlers: { POST: (args: { request: Request }) => Promise<Response> };
      }
    ).handlers.POST;

    let blockedRes: Response | null = null;
    for (let i = 0; i < 32; i++) {
      const res = await postTest({
        request: new Request("http://localhost:3000/api/public/extension/test-model", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-forwarded-for": "10.99.9.99",
            "x-correlation-id": "corr-rate-test",
          },
          body: JSON.stringify({ provider: "bad" }),
        }),
      });
      if (res.status === 429) {
        blockedRes = res;
        break;
      }
    }
    expect(blockedRes).not.toBeNull();
    const body = (await blockedRes!.json()) as {
      ok: boolean;
      error: string;
      correlationId: string;
    };
    expect(body.ok).toBe(false);
    expect(body.error).toBe("rate_limited");
    expect(body.correlationId).toBe("corr-rate-test");
  });

  it("8. /extract-document auto-routes image OCR to configured OpenAI/Anthropic when Gemini is unconfigured", async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    process.env.OPENAI_API_KEY = "sk-openai-ocr-fallback-test";

    let calledUrl = "";
    globalThis.fetch = vi.fn(async (url: string | URL) => {
      calledUrl = String(url);
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  documentType: "invoice",
                  confidence: "high",
                  fields: { invoiceNumber: "INV-9001", amount: "499" },
                  ambiguousFields: [],
                  notes: "Extracted via OpenAI vision fallback",
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const postExtract = (
      extractDocRoute.options.server as {
        handlers: { POST: (args: { request: Request }) => Promise<Response> };
      }
    ).handlers.POST;

    const res = await postExtract({
      request: new Request("http://localhost:3000/api/public/extension/extract-document", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.99.3.1" },
        body: JSON.stringify({
          fileName: "invoice.png",
          mimeType: "image/png",
          base64Data: "data:image/png;base64,iVBORw0KGgo=",
          autoRouting: true,
        }),
      }),
    });
    const data = (await res.json()) as {
      ok: boolean;
      provider: string;
      fields: { invoiceNumber?: string };
    };
    expect(res.status).toBe(200);
    expect(data.ok).toBe(true);
    expect(data.provider).toContain("openai");
    expect(calledUrl).toContain("api.openai.com");
    expect(data.fields.invoiceNumber).toBe("INV-9001");
  });

  it("9. No Murshad/custom-named API routes or placeholder secrets in .env.example, and Urdu persona prompt works", () => {
    const apiDir = path.join(ROOT, "src/routes/api");
    const routeFiles = fs.readdirSync(apiDir, { recursive: true }).map(String);
    expect(routeFiles.some((f) => /murshad/i.test(f))).toBe(false);

    const envExample = fs.readFileSync(path.join(ROOT, ".env.example"), "utf8");
    expect(envExample).toContain("CLOUDFLARE_ACCOUNT_ID=");
    expect(envExample).toContain("SUPABASE_ANON_KEY=");
    expect(envExample).toContain("SUPABASE_SECRET_KEY=");
    for (const line of envExample.trim().split(/\r?\n/)) {
      expect(line).toMatch(/^[A-Z0-9_]+=$/);
    }

    const urduPrompt = buildBuddySystemPrompt(getBuddyPreset("friendly"), { language: "urdu" });
    expect(urduPrompt).toContain("Urdu");
  });
});

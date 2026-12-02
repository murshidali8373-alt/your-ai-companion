import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleExtensionOptions } from "../src/lib/extension-cors.server";
import {
  cleanupExpiredGuestArtifacts,
  getWorkspaceArtifact,
  getWorkspaceArtifactMeta,
  storeWorkspaceArtifact,
} from "../src/lib/engines/file-parsers.server";
import {
  cleanupExpiredGuestWorkflows,
  listWorkflows,
  saveWorkflow,
} from "../src/lib/engines/workflow-automation.server";
import {
  cleanupExpiredGuestScopes,
  readScopedCollection,
  writeScopedCollection,
} from "../src/lib/persistence/store.server";
import * as bearerMod from "../src/lib/supabase-bearer.server";

function getRateMap(): Map<string, { count: number; resetAtMs: number }> | undefined {
  return (globalThis as Record<string, unknown>).__aiBuddyRateLimitMapV1 as
    Map<string, { count: number; resetAtMs: number }> | undefined;
}

describe("Security fixes verification suite", () => {
  const prevSelfHeal = process.env.SELF_HEAL_ENABLED;
  const prevGuestTtl = process.env.AI_BUDDY_GUEST_TTL_MS;

  beforeEach(() => {
    getRateMap()?.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (prevSelfHeal === undefined) delete process.env.SELF_HEAL_ENABLED;
    else process.env.SELF_HEAL_ENABLED = prevSelfHeal;

    if (prevGuestTtl === undefined) delete process.env.AI_BUDDY_GUEST_TTL_MS;
    else process.env.AI_BUDDY_GUEST_TTL_MS = prevGuestTtl;
  });

  // ── 1. Self-heal 403 default gating ─────────────────────────────────────────
  it("self-heal GET and POST return 403 by default without SELF_HEAL_ENABLED=true and verified admin role", async () => {
    const { Route: selfHealRoute } = await import("../src/routes/api/public/extension/self-heal");
    const handlers = (
      selfHealRoute.options.server as {
        handlers: {
          GET: (ctx: { request: Request }) => Promise<Response>;
          POST: (ctx: { request: Request }) => Promise<Response>;
        };
      }
    ).handlers;

    // 1a. Flag unset/false, anonymous -> 403
    delete process.env.SELF_HEAL_ENABLED;
    const anonGet = await handlers.GET({
      request: new Request("http://localhost:3000/api/public/extension/self-heal"),
    });
    expect(anonGet.status).toBe(403);

    const anonPost = await handlers.POST({
      request: new Request("http://localhost:3000/api/public/extension/self-heal", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "report_error", errorMessage: "boom" }),
      }),
    });
    expect(anonPost.status).toBe(403);

    // 1b. Admin token provided, but SELF_HEAL_ENABLED is NOT true -> still 403
    vi.spyOn(bearerMod, "verifyBearer").mockResolvedValue({
      userId: "admin_usr_1",
      db: {
        rpc: vi.fn().mockResolvedValue({ data: true, error: null }),
        from: vi.fn(),
      } as unknown as bearerMod.BearerContext["db"],
    });
    const disabledFlagGet = await handlers.GET({
      request: new Request("http://localhost:3000/api/public/extension/self-heal", {
        headers: { authorization: "Bearer valid_admin_token" },
      }),
    });
    expect(disabledFlagGet.status).toBe(403);

    // 1c. SELF_HEAL_ENABLED=true, but no bearer token (anonymous) -> 403
    process.env.SELF_HEAL_ENABLED = "true";
    vi.spyOn(bearerMod, "verifyBearer").mockResolvedValue(null);
    const noAuthWithFlag = await handlers.POST({
      request: new Request("http://localhost:3000/api/public/extension/self-heal", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "git_status" }),
      }),
    });
    expect(noAuthWithFlag.status).toBe(403);

    // 1d. SELF_HEAL_ENABLED=true, verified non-admin user -> 403
    vi.spyOn(bearerMod, "verifyBearer").mockResolvedValue({
      userId: "normal_usr_2",
      db: {
        rpc: vi.fn().mockResolvedValue({ data: false, error: null }),
        from: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        }),
      } as unknown as bearerMod.BearerContext["db"],
    });
    const nonAdminGet = await handlers.GET({
      request: new Request("http://localhost:3000/api/public/extension/self-heal", {
        headers: { authorization: "Bearer non_admin_token" },
      }),
    });
    expect(nonAdminGet.status).toBe(403);

    // 1e. SELF_HEAL_ENABLED=true AND verified admin role -> 200
    vi.spyOn(bearerMod, "verifyBearer").mockResolvedValue({
      userId: "admin_usr_1",
      db: {
        rpc: vi.fn().mockResolvedValue({ data: true, error: null }),
        from: vi.fn(),
      } as unknown as bearerMod.BearerContext["db"],
    });
    const adminGet = await handlers.GET({
      request: new Request("http://localhost:3000/api/public/extension/self-heal", {
        headers: { authorization: "Bearer valid_admin_token" },
      }),
    });
    expect(adminGet.status).toBe(200);
    const adminJson = (await adminGet.json()) as { ok: boolean };
    expect(adminJson.ok).toBe(true);
  });

  // ── 2. Hardcoded demo credentials removed ───────────────────────────────────
  it("contains zero demo@example.com, password123, or demo_token_ literals in client/auth files", () => {
    const filesToCheck = [
      "src/routes/auth.tsx",
      "src/routes/_authenticated/connect.tsx",
      "src/integrations/supabase/auth-middleware.ts",
      "src/integrations/supabase/client.ts",
    ];
    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(content).not.toContain("demo@example.com");
      expect(content).not.toContain("password123");
      expect(content).not.toContain("demo_token_");
    }
  });

  // ── 3. Per-client guest isolation across memories, tasks, workspace, workflows, agents ─
  it("isolates guest A and guest B completely across memories, tasks, workspace, workflows, and agents", async () => {
    const { Route: memoriesRoute } = await import("../src/routes/api/public/extension/memories");
    const { Route: tasksRoute } = await import("../src/routes/api/public/extension/tasks");
    const { Route: workspaceRoute } = await import("../src/routes/api/public/extension/workspace");
    const { Route: workflowsRoute } = await import("../src/routes/api/public/extension/workflows");
    const { Route: agentsRoute } = await import("../src/routes/api/public/extension/agents");

    const memHandlers = (
      memoriesRoute.options.server as {
        handlers: {
          GET: (ctx: { request: Request }) => Promise<Response>;
          POST: (ctx: { request: Request }) => Promise<Response>;
          DELETE: (ctx: { request: Request }) => Promise<Response>;
        };
      }
    ).handlers;
    const taskHandlers = (
      tasksRoute.options.server as {
        handlers: {
          GET: (ctx: { request: Request }) => Promise<Response>;
          POST: (ctx: { request: Request }) => Promise<Response>;
        };
      }
    ).handlers;
    const wsHandlers = (
      workspaceRoute.options.server as {
        handlers: {
          GET: (ctx: { request: Request }) => Promise<Response>;
          POST: (ctx: { request: Request }) => Promise<Response>;
          DELETE: (ctx: { request: Request }) => Promise<Response>;
        };
      }
    ).handlers;
    const wfHandlers = (
      workflowsRoute.options.server as {
        handlers: {
          GET: (ctx: { request: Request }) => Promise<Response>;
          POST: (ctx: { request: Request }) => Promise<Response>;
          DELETE: (ctx: { request: Request }) => Promise<Response>;
        };
      }
    ).handlers;
    const agHandlers = (
      agentsRoute.options.server as {
        handlers: {
          GET: (ctx: { request: Request }) => Promise<Response>;
          POST: (ctx: { request: Request }) => Promise<Response>;
          PATCH: (ctx: { request: Request }) => Promise<Response>;
        };
      }
    ).handlers;

    // A. Memories isolation
    const secretVal = `guestA_warehouse_${Date.now()}`;
    const memPostA = await memHandlers.POST({
      request: new Request("http://localhost:3000/api/public/extension/memories", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "10.0.1.1" },
        body: JSON.stringify({ key: "guest_a_warehouse_pref", value: secretVal }),
      }),
    });
    expect(memPostA.status).toBe(200);
    const guestAId = memPostA.headers.get("x-guest-session-id") || "";
    expect(guestAId).toMatch(/^guest_[a-f0-9]{48}$/);

    // Guest B (fresh guest without header, and Guest B with own ID, and spoofed "guest")
    const memGetFresh = await memHandlers.GET({
      request: new Request("http://localhost:3000/api/public/extension/memories", {
        headers: { "x-forwarded-for": "10.0.1.2" },
      }),
    });
    const guestBId = memGetFresh.headers.get("x-guest-session-id") || "";
    expect(guestBId).toMatch(/^guest_[a-f0-9]{48}$/);
    expect(guestBId).not.toBe(guestAId);
    const memGetFreshJson = (await memGetFresh.json()) as {
      memories: Array<{ key: string; value: string }>;
    };
    expect(memGetFreshJson.memories.some((m) => m.value === secretVal)).toBe(false);

    const memGetSpoofed = await memHandlers.GET({
      request: new Request("http://localhost:3000/api/public/extension/memories", {
        headers: { "x-guest-session-id": "guest", "x-forwarded-for": "10.0.1.3" },
      }),
    });
    const spoofedJson = (await memGetSpoofed.json()) as {
      guestSessionId: string;
      memories: Array<{ value: string }>;
    };
    expect(spoofedJson.guestSessionId).not.toBe("guest");
    expect(spoofedJson.guestSessionId).not.toBe(guestAId);
    expect(spoofedJson.memories.some((m) => m.value === secretVal)).toBe(false);

    // Guest B cannot delete Guest A's memory
    const memDelB = await memHandlers.DELETE({
      request: new Request(
        "http://localhost:3000/api/public/extension/memories?key=guest_a_warehouse_pref",
        {
          method: "DELETE",
          headers: { "x-guest-session-id": guestBId, "x-forwarded-for": "10.0.1.2" },
        },
      ),
    });
    expect(memDelB.status).toBe(404);

    // Guest A CAN still read own memory
    const memGetA = await memHandlers.GET({
      request: new Request("http://localhost:3000/api/public/extension/memories", {
        headers: { "x-guest-session-id": guestAId, "x-forwarded-for": "10.0.1.1" },
      }),
    });
    const memGetAJson = (await memGetA.json()) as { memories: Array<{ value: string }> };
    expect(memGetAJson.memories.some((m) => m.value === secretVal)).toBe(true);

    // B. Tasks isolation
    const taskTitleA = `Secret Task A ${Date.now()}`;
    const taskPostA = await taskHandlers.POST({
      request: new Request("http://localhost:3000/api/public/extension/tasks", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-guest-session-id": guestAId,
          "x-forwarded-for": "10.0.1.1",
        },
        body: JSON.stringify({ title: taskTitleA }),
      }),
    });
    expect(taskPostA.status).toBe(200);

    const taskGetB = await taskHandlers.GET({
      request: new Request("http://localhost:3000/api/public/extension/tasks", {
        headers: { "x-guest-session-id": guestBId, "x-forwarded-for": "10.0.1.2" },
      }),
    });
    const taskGetBJson = (await taskGetB.json()) as { tasks: Array<{ title: string }> };
    expect(taskGetBJson.tasks.some((t) => t.title === taskTitleA)).toBe(false);

    // C. Workspace isolation + no raw upload bytes retained for guests
    const uploadResA = await wsHandlers.POST({
      request: new Request("http://localhost:3000/api/public/extension/workspace", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-guest-session-id": guestAId,
          "x-forwarded-for": "10.0.1.1",
        },
        body: JSON.stringify({
          action: "upload",
          filename: "secret-guest-upload.csv",
          mimeType: "text/csv",
          textContent: "sku,price\nA1,199\n",
        }),
      }),
    });
    expect(uploadResA.status).toBe(200);
    const uploadJsonA = (await uploadResA.json()) as {
      ok: boolean;
      bytesRetained: boolean;
      artifactId: string;
    };
    expect(uploadJsonA.ok).toBe(true);
    expect(uploadJsonA.bytesRetained).toBe(false);
    // Raw bytes were discarded for guest upload
    const storedBytesAfterUpload = getWorkspaceArtifact(uploadJsonA.artifactId, guestAId);
    expect(storedBytesAfterUpload?.buffer.length ?? 0).toBe(0);
    expect(getWorkspaceArtifactMeta(uploadJsonA.artifactId, guestBId)).toBeNull();

    // Generate artifact as Guest A and verify Guest B cannot list, inspect, download, or delete it
    const genResA = await wsHandlers.POST({
      request: new Request("http://localhost:3000/api/public/extension/workspace", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-guest-session-id": guestAId,
          "x-forwarded-for": "10.0.1.1",
        },
        body: JSON.stringify({
          action: "generate",
          format: "csv",
          filename: "guest-a-only.csv",
          rows: [{ sku: "A1", qty: 5 }],
        }),
      }),
    });
    expect(genResA.status).toBe(200);
    const genJsonA = (await genResA.json()) as { artifactId: string };
    const artifactAId = genJsonA.artifactId;

    const wsListB = await wsHandlers.GET({
      request: new Request("http://localhost:3000/api/public/extension/workspace", {
        headers: { "x-guest-session-id": guestBId, "x-forwarded-for": "10.0.1.2" },
      }),
    });
    const wsListBJson = (await wsListB.json()) as {
      artifacts: Array<{ artifactId: string }>;
    };
    expect(wsListBJson.artifacts.some((a) => a.artifactId === artifactAId)).toBe(false);

    const wsDlB = await wsHandlers.GET({
      request: new Request(
        `http://localhost:3000/api/public/extension/workspace?downloadId=${artifactAId}`,
        {
          headers: { "x-guest-session-id": guestBId, "x-forwarded-for": "10.0.1.2" },
        },
      ),
    });
    expect(wsDlB.status).toBe(404);

    const wsDelB = await wsHandlers.DELETE({
      request: new Request(
        `http://localhost:3000/api/public/extension/workspace?artifactId=${artifactAId}`,
        {
          method: "DELETE",
          headers: { "x-guest-session-id": guestBId, "x-forwarded-for": "10.0.1.2" },
        },
      ),
    });
    expect(wsDelB.status).toBe(404);

    // Guest A CAN download own generated artifact
    const wsDlA = await wsHandlers.GET({
      request: new Request(
        `http://localhost:3000/api/public/extension/workspace?downloadId=${artifactAId}`,
        {
          headers: { "x-guest-session-id": guestAId, "x-forwarded-for": "10.0.1.1" },
        },
      ),
    });
    expect(wsDlA.status).toBe(200);

    // D. Workflows isolation
    const wfCreateA = await wfHandlers.POST({
      request: new Request("http://localhost:3000/api/public/extension/workflows", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-guest-session-id": guestAId,
          "x-forwarded-for": "10.0.1.1",
        },
        body: JSON.stringify({
          action: "create",
          prompt: "Open https://example.com daily and check orders",
        }),
      }),
    });
    expect(wfCreateA.status).toBe(200);
    const wfJsonA = (await wfCreateA.json()) as { workflow: { id: string } };
    const wfAId = wfJsonA.workflow.id;

    const wfListB = await wfHandlers.GET({
      request: new Request("http://localhost:3000/api/public/extension/workflows", {
        headers: { "x-guest-session-id": guestBId, "x-forwarded-for": "10.0.1.2" },
      }),
    });
    const wfListBJson = (await wfListB.json()) as { workflows: Array<{ id: string }> };
    expect(wfListBJson.workflows.some((w) => w.id === wfAId)).toBe(false);

    const wfDelB = await wfHandlers.DELETE({
      request: new Request(
        `http://localhost:3000/api/public/extension/workflows?workflowId=${wfAId}`,
        {
          method: "DELETE",
          headers: { "x-guest-session-id": guestBId, "x-forwarded-for": "10.0.1.2" },
        },
      ),
    });
    expect(wfDelB.status).toBe(404);

    // E. Agents DAG run isolation + guest upload bytes not retained
    const agPostA = await agHandlers.POST({
      request: new Request("http://localhost:3000/api/public/extension/agents", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-guest-session-id": guestAId,
          "x-forwarded-for": "10.0.1.1",
        },
        body: JSON.stringify({
          objective: "Inspect spreadsheet orders",
          fileName: "orders.csv",
          uploadedBufferBase64: Buffer.from("sku,qty\nX1,2\n").toString("base64"),
        }),
      }),
    });
    expect(agPostA.status).toBe(200);
    const agJsonA = (await agPostA.json()) as { run: { runId: string } };
    const runAId = agJsonA.run.runId;

    const savedInputsA = await readScopedCollection<Record<string, Record<string, unknown>>>(
      guestAId,
      "dag_run_inputs",
      {},
    );
    expect(savedInputsA[runAId]).toBeDefined();
    expect(savedInputsA[runAId].uploadedBufferBase64).toBeUndefined();

    const agGetB = await agHandlers.GET({
      request: new Request(
        `http://localhost:3000/api/public/extension/agents?runId=${encodeURIComponent(runAId)}`,
        {
          headers: { "x-guest-session-id": guestBId, "x-forwarded-for": "10.0.1.2" },
        },
      ),
    });
    expect(agGetB.status).toBe(404);

    const agPatchB = await agHandlers.PATCH({
      request: new Request("http://localhost:3000/api/public/extension/agents", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          "x-guest-session-id": guestBId,
          "x-forwarded-for": "10.0.1.2",
        },
        body: JSON.stringify({ runId: runAId, action: "pause" }),
      }),
    });
    expect(agPatchB.status).toBe(404);
  });

  // ── 4. Guest expiry cleanup ──────────────────────────────────────────────────
  it("expires stale guest scopes, workspace artifacts, and workflows while keeping authenticated data", async () => {
    const expiredGuest = `guest_${"e".repeat(48)}`;
    const authUser = "auth_keep_user_1";

    // Scoped collection expiry
    await writeScopedCollection(expiredGuest, "memories", [{ key: "temp", value: "bye" }]);
    await writeScopedCollection(authUser, "memories", [{ key: "keep", value: "stay" }]);

    // Workspace artifact expiry
    const expArtifact = storeWorkspaceArtifact({
      ownerId: expiredGuest,
      filename: "exp.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("a,b\n1,2\n"),
      summary: "Expiring guest csv",
      expiresAtMs: Date.now() - 10_000,
    });
    const authArtifact = storeWorkspaceArtifact({
      ownerId: authUser,
      filename: "keep.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("a,b\n3,4\n"),
      summary: "Keep auth csv",
    });

    // Workflow expiry
    const expWf = saveWorkflow(expiredGuest, {
      id: `wf_exp_${Date.now()}`,
      name: "Expired Guest WF",
      description: "Test",
      origin: "https://example.com",
      triggerPhrases: ["open example"],
      steps: [{ id: "s1", order: 1, label: "Open", actionType: "navigate" }],
      confidence: 0.9,
      approvedByUser: false,
      enabled: false,
      createdAt: new Date(Date.now() - 10_000).toISOString(),
      executionCount: 0,
    });
    const keepWf = saveWorkflow(authUser, {
      id: `wf_keep_${Date.now()}`,
      name: "Keep Auth WF",
      description: "Auth workflow",
      origin: "https://example.com",
      triggerPhrases: ["keep example"],
      steps: [{ id: "s1", order: 1, label: "Open", actionType: "navigate" }],
      confidence: 0.9,
      approvedByUser: false,
      enabled: false,
      createdAt: new Date(Date.now() - 10_000).toISOString(),
      executionCount: 0,
    });

    process.env.AI_BUDDY_GUEST_TTL_MS = "1000";
    // Overwrite guest meta expiry explicitly
    const scopeDir = path.resolve(
      process.cwd(),
      ".ai-buddy-data",
      expiredGuest.replace(/[^a-z0-9._-]/gi, "_"),
    );
    fs.writeFileSync(
      path.join(scopeDir, ".guest_meta.json"),
      JSON.stringify({ lastActiveAtMs: Date.now() - 10_000, expiresAtMs: Date.now() - 5_000 }),
    );
    // Clean expired scopes & artifacts directly
    const removedScopes = await cleanupExpiredGuestScopes(Date.now());
    expect(removedScopes).toBeGreaterThanOrEqual(1);
    expect(await readScopedCollection(expiredGuest, "memories", [])).toEqual([]);
    expect(await readScopedCollection(authUser, "memories", [])).toEqual([
      { key: "keep", value: "stay" },
    ]);

    const removedArtifacts = cleanupExpiredGuestArtifacts(Date.now());
    expect(removedArtifacts).toBeGreaterThanOrEqual(1);
    expect(getWorkspaceArtifact(expArtifact.artifactId, expiredGuest)).toBeNull();
    expect(getWorkspaceArtifact(authArtifact.artifactId, authUser)).not.toBeNull();

    // Advance nowMs by +5s with 1s TTL so guest workflow expires while auth workflow stays
    const removedWfs = cleanupExpiredGuestWorkflows(Date.now() + 5000, 1000);
    expect(removedWfs).toBeGreaterThanOrEqual(1);
    expect(listWorkflows(expiredGuest).some((w) => w.id === expWf.id)).toBe(false);
    expect(listWorkflows(authUser).some((w) => w.id === keepWf.id)).toBe(true);
  });

  // ── 5. Rate limiting (429) on /agents, /tasks, /workspace, /memories ─────────
  it("enforces checkApiRateLimit returning HTTP 429 on /agents, /tasks, /workspace, and /memories", async () => {
    const { Route: agentsRoute } = await import("../src/routes/api/public/extension/agents");
    const { Route: tasksRoute } = await import("../src/routes/api/public/extension/tasks");
    const { Route: workspaceRoute } = await import("../src/routes/api/public/extension/workspace");
    const { Route: memoriesRoute } = await import("../src/routes/api/public/extension/memories");

    const agGet = (
      agentsRoute.options.server as {
        handlers: { GET: (ctx: { request: Request }) => Promise<Response> };
      }
    ).handlers.GET;
    const tkGet = (
      tasksRoute.options.server as {
        handlers: { GET: (ctx: { request: Request }) => Promise<Response> };
      }
    ).handlers.GET;
    const wsGet = (
      workspaceRoute.options.server as {
        handlers: { GET: (ctx: { request: Request }) => Promise<Response> };
      }
    ).handlers.GET;
    const mmGet = (
      memoriesRoute.options.server as {
        handlers: { GET: (ctx: { request: Request }) => Promise<Response> };
      }
    ).handlers.GET;

    const hitUntil429 = async (
      fn: (ctx: { request: Request }) => Promise<Response>,
      url: string,
      ip: string,
      maxAllowed: number,
    ) => {
      for (let i = 0; i < maxAllowed; i++) {
        const res = await fn({
          request: new Request(url, { headers: { "x-forwarded-for": ip } }),
        });
        expect(res.status).toBe(200);
      }
      const blocked = await fn({
        request: new Request(url, { headers: { "x-forwarded-for": ip } }),
      });
      expect(blocked.status).toBe(429);
      const body = (await blocked.json()) as { ok: boolean; error: string };
      expect(body.ok).toBe(false);
      expect(body.error).toBe("rate_limited");
    };

    await hitUntil429(
      agGet,
      "http://localhost:3000/api/public/extension/agents",
      "198.51.100.10",
      60,
    );
    await hitUntil429(
      tkGet,
      "http://localhost:3000/api/public/extension/tasks",
      "198.51.100.11",
      60,
    );
    await hitUntil429(
      wsGet,
      "http://localhost:3000/api/public/extension/workspace",
      "198.51.100.12",
      60,
    );
    await hitUntil429(
      mmGet,
      "http://localhost:3000/api/public/extension/memories",
      "198.51.100.13",
      60,
    );
  });

  // ── 6. CORS and Extension guest header plumbing ──────────────────────────────
  it("allows and exposes x-guest-session-id in CORS and persists/sends it from extension background.js & sidepanel.js", async () => {
    const preflight = handleExtensionOptions(
      new Request("http://localhost:3000/api/public/extension/memories", {
        method: "OPTIONS",
        headers: { origin: "chrome-extension://abcdefghijklmnop" },
      }),
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-headers")?.toLowerCase()).toContain(
      "x-guest-session-id",
    );
    expect(preflight.headers.get("access-control-expose-headers")?.toLowerCase()).toContain(
      "x-guest-session-id",
    );

    const { Route: memoriesRoute } = await import("../src/routes/api/public/extension/memories");
    const memHandlers = (
      memoriesRoute.options.server as {
        handlers: {
          GET: (ctx: { request: Request }) => Promise<Response>;
          POST: (ctx: { request: Request }) => Promise<Response>;
        };
      }
    ).handlers;

    // Simulate extension background.js guest session capture & subsequent request
    const bgSrc = fs.readFileSync(path.resolve(process.cwd(), "extension/background.js"), "utf8");
    const storageMap: Record<string, unknown> = {
      session: { email: "Guest User", isGuest: true },
      lastBase: "http://localhost:3000",
    };
    const capturedRequests: Array<{
      url: string;
      method: string;
      headers: Record<string, string>;
    }> = [];
    const chromeMock = {
      storage: {
        local: {
          get: async (keys: string | string[]) => {
            const list = Array.isArray(keys) ? keys : [keys];
            const out: Record<string, unknown> = {};
            for (const k of list) out[k] = storageMap[k];
            return out;
          },
          set: async (obj: Record<string, unknown>) => {
            Object.assign(storageMap, obj);
          },
        },
      },
      tabs: {
        query: async () => [],
        onActivated: { addListener: () => {} },
        onUpdated: { addListener: () => {} },
        onRemoved: { addListener: () => {} },
      },
      runtime: {
        onMessage: { addListener: () => {} },
        onInstalled: { addListener: () => {} },
        getManifest: () => ({ version: "1.0.0" }),
      },
      sidePanel: { setPanelBehavior: () => Promise.resolve() },
    };

    const vmCtx = vm.createContext({
      console,
      URL,
      URLSearchParams,
      AbortController,
      setTimeout,
      clearTimeout,
      chrome: chromeMock,
      fetch: async (url: string, init: RequestInit = {}) => {
        const hdrs = (init.headers || {}) as Record<string, string>;
        const method = (init.method || "GET").toUpperCase();
        capturedRequests.push({ url, method, headers: { ...hdrs } });
        if (url.includes("/api/public/extension/memories")) {
          const req = new Request(url, {
            method,
            headers: hdrs,
            body: init.body,
          });
          return method === "POST"
            ? memHandlers.POST({ request: req })
            : memHandlers.GET({ request: req });
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });
    vm.runInContext(bgSrc, vmCtx);

    const proxyFn = (
      vmCtx as unknown as {
        proxyExtensionApi: (
          path: string,
          method?: string,
          payload?: unknown,
        ) => Promise<{ ok: boolean; guestSessionId?: string }>;
      }
    ).proxyExtensionApi;

    const r1 = await proxyFn("/api/public/extension/memories", "POST", {
      key: "ext_guest_k",
      value: "ext_guest_v",
    });
    expect(r1.ok).toBe(true);
    expect(storageMap.guestSessionId).toMatch(/^guest_[a-f0-9]{48}$/);

    const r2 = await proxyFn("/api/public/extension/memories", "GET");
    expect(r2.ok).toBe(true);
    const memGetReq = capturedRequests.find(
      (r) => r.url.includes("/api/public/extension/memories") && r.method === "GET",
    );
    expect(memGetReq).toBeDefined();
    expect(memGetReq?.headers["x-guest-session-id"]).toBe(storageMap.guestSessionId);

    // Verify sidepanel.js contains & sends x-guest-session-id helpers
    const spSrc = fs.readFileSync(path.resolve(process.cwd(), "extension/sidepanel.js"), "utf8");
    expect(spSrc).toContain("buildSidepanelAuthHeaders");
    expect(spSrc).toContain("persistGuestSessionFromResponse");
    expect(spSrc).toContain('GUEST_SESSION_HEADER = "x-guest-session-id"');
  });
});

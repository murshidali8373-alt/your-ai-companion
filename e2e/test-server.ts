import fs from "node:fs";
import http from "node:http";
import path from "node:path";

export interface RecordedRequest {
  method: string;
  url: string;
  body: Record<string, unknown> | null;
  headers: Record<string, string | string[] | undefined>;
}

export interface E2eFixtureServer {
  baseUrl: string;
  port: number;
  requests: RecordedRequest[];
  cloudMemories: Array<{
    key: string;
    value: string;
    kind: string;
    version: number;
    updated_at: string;
  }>;
  close: () => Promise<void>;
}

export async function startE2eFixtureServer(repoRoot: string): Promise<E2eFixtureServer> {
  const requests: RecordedRequest[] = [];
  const cloudMemories = [
    {
      key: "cloud_pref",
      value: "Newer cloud value v2",
      kind: "user_preference",
      version: 2,
      updated_at: "2026-12-05T06:00:00.000Z",
    },
  ];

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
    const method = (req.method || "GET").toUpperCase();

    let rawBody = "";
    if (method === "POST" || method === "PUT" || method === "PATCH") {
      rawBody = await new Promise<string>((resolve) => {
        let buf = "";
        req.on("data", (chunk) => {
          buf += chunk;
        });
        req.on("end", () => resolve(buf));
      });
    }
    let parsedBody: Record<string, unknown> | null = null;
    if (rawBody) {
      try {
        parsedBody = JSON.parse(rawBody) as Record<string, unknown>;
      } catch {
        parsedBody = { raw: rawBody };
      }
    }

    requests.push({
      method,
      url: reqUrl.pathname + reqUrl.search,
      body: parsedBody,
      headers: req.headers,
    });

    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, X-Request-Id, X-Guest-Session-Id",
    );

    if (method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (reqUrl.pathname === "/api/public/extension/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          backendReachable: true,
          authValid: false,
          aiConfigured: true,
          aiOperational: true,
          checks: {
            backend: { ok: true, status: "ok" },
            auth: { ok: false, status: "guest" },
            ai: { ok: true, status: "configured" },
            persistence: { ok: true, status: "local_disk" },
          },
          providers: {
            geminiConfigured: true,
            configuredProviders: ["gemini", "groq"],
          },
        }),
      );
      return;
    }

    if (reqUrl.pathname === "/api/public/extension/models") {
      const configuredHints = Array.isArray(parsedBody?.configuredProvidersHint)
        ? (parsedBody?.configuredProvidersHint as string[])
        : [];
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          selectedProvider: parsedBody?.preferredProvider || "gemini",
          providers: [
            {
              id: "gemini",
              name: "Google Gemini",
              configured: configuredHints.includes("gemini"),
              freeTier: true,
              models: [
                { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", freeTier: true },
                { id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash Lite", freeTier: true },
              ],
            },
            {
              id: "groq",
              name: "GroqCloud",
              configured: configuredHints.includes("groq"),
              freeTier: true,
              models: [{ id: "llama-3.3-70b-versatile", label: "Llama 3.3 70B", freeTier: true }],
            },
          ],
        }),
      );
      return;
    }

    if (reqUrl.pathname === "/api/public/extension/buddies") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          selectedBuddy: "friendly",
          count: 1,
          buddies: [
            {
              slug: "friendly",
              name: "Friendly Buddy",
              tagline: "Universal Chrome companion",
              defaultLanguage: "hinglish",
              outfit: "teal",
              cue: "sparkle",
            },
          ],
        }),
      );
      return;
    }

    if (reqUrl.pathname === "/api/public/extension/memories") {
      if (method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, memories: cloudMemories }));
        return;
      }
      if (method === "POST") {
        const key = String(parsedBody?.key || "item");
        const value = String(parsedBody?.value || "");
        const kind = String(parsedBody?.kind || "user_preference");
        const existingIdx = cloudMemories.findIndex((m) => m.key === key);
        const entry = {
          key,
          value,
          kind,
          version: existingIdx >= 0 ? cloudMemories[existingIdx]!.version + 1 : 1,
          updated_at: new Date().toISOString(),
        };
        if (existingIdx >= 0) cloudMemories[existingIdx] = entry;
        else cloudMemories.unshift(entry);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, memory: entry }));
        return;
      }
    }

    if (reqUrl.pathname === "/api/public/extension/ask") {
      const question = String(parsedBody?.question || "");
      if (question.includes("__SLOW_ABORT__")) {
        const timer = setTimeout(() => {
          if (!res.writableEnded) {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                ok: true,
                activeProvider: String(parsedBody?.preferredProvider || "gemini"),
                reply: { answer: "Delayed response finished." },
              }),
            );
          }
        }, 5000);
        req.on("close", () => clearTimeout(timer));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          activeProvider: String(parsedBody?.preferredProvider || "gemini"),
          model: String(parsedBody?.preferredModel || "gemini-3.8-flash"),
          detectedPageContext: { effectiveType: "seller_panel", confidence: 0.92 },
          reply: {
            answer: `Grounded answer via ${String(parsedBody?.preferredProvider || "gemini")}: "${question}"`,
            emotion: "happy",
          },
        }),
      );
      return;
    }

    // Static test fixtures
    if (reqUrl.pathname === "/fixtures/orders.html") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(fs.readFileSync(path.join(repoRoot, "test-fixtures", "orders.html"), "utf8"));
      return;
    }
    if (reqUrl.pathname === "/fixtures/chat.html") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(fs.readFileSync(path.join(repoRoot, "test-fixtures", "chat.html"), "utf8"));
      return;
    }
    if (reqUrl.pathname === "/fixtures/iframe-inner.html") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><body>
        <h2>Inner Frame</h2>
        <input id="iframeField" aria-label="Frame Customer Name" placeholder="Enter frame name" />
        <button id="iframeBtn" type="button">Iframe Action</button>
      </body></html>`);
      return;
    }
    if (
      reqUrl.pathname === "/fixtures/rich-app.html" ||
      reqUrl.pathname.startsWith("/fixtures/spa/")
    ) {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><head><title>Rich Test App</title></head><body>
        <h1>AI Buddy Rich Fixture</h1>
        <form id="sensitiveForm">
          <label for="custName">Customer Name</label>
          <input id="custName" name="customerName" type="text" placeholder="Full Name" />
          <label for="userPass">Account Password</label>
          <input id="userPass" name="password" type="password" value="Secret123!" />
          <label for="otpInput">One Time OTP</label>
          <input id="otpInput" name="otp" autocomplete="one-time-code" value="998877" />
        </form>
        <div id="shadowHost"></div>
        <iframe id="sameOriginFrame" src="/fixtures/iframe-inner.html" style="width:320px;height:120px;"></iframe>
        <button id="spaRouteBtn" type="button">Go to SPA Orders</button>
        <div id="spaView">Home Route</div>
        <audio id="testAudio" src="data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA="></audio>
        <script>
          const sh = document.getElementById("shadowHost").attachShadow({ mode: "open" });
          sh.innerHTML = '<label for="shadowEmail">Shadow Email</label><input id="shadowEmail" type="email" placeholder="Shadow Email" /><button id="shadowBtn" type="button">Shadow Save</button>';
          document.getElementById("spaRouteBtn").addEventListener("click", () => {
            history.pushState({ step: 2 }, "", "/fixtures/spa/orders");
            document.getElementById("spaView").textContent = "SPA Orders Loaded";
          });
        </script>
      </body></html>`);
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: "Not found" }));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    port,
    requests,
    cloudMemories,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

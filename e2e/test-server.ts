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
    if (reqUrl.pathname === "/fixtures/registration.html") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><head><title>Portal Account Registration</title></head><body>
        <h1>New Account Registration</h1>
        <form id="regForm">
          <div>
            <label for="firstName">First Name</label>
            <input id="firstName" name="firstName" type="text" placeholder="Enter first name" required />
          </div>
          <div>
            <label for="lastName">Last Name</label>
            <input id="lastName" name="lastName" type="text" placeholder="Enter last name" required />
          </div>
          <div>
            <label for="emailField">Email Address</label>
            <input id="emailField" name="email" type="email" placeholder="Enter email" required />
          </div>
          <div>
            <label for="phoneField">Mobile Number</label>
            <input id="phoneField" name="phone" type="tel" placeholder="Enter mobile number" />
          </div>
          <div>
            <label for="regPassword">Create Password</label>
            <input id="regPassword" name="password" type="password" placeholder="Enter password" />
          </div>
          <div>
            <label for="regOtp">Enter OTP</label>
            <input id="regOtp" name="otp" type="text" autocomplete="one-time-code" placeholder="Enter OTP" />
          </div>
          <div class="captcha-box" id="captchaBox">
            <label for="regCaptcha">Captcha Code</label>
            <input id="regCaptcha" name="captcha" type="text" placeholder="Enter captcha" />
          </div>
          <button id="submitRegBtn" type="submit">Submit Application</button>
        </form>
        <div id="submitNotice" style="margin-top:12px;">Pending submission</div>
        <script>
          document.getElementById("regForm").addEventListener("submit", (e) => {
            e.preventDefault();
            document.getElementById("submitNotice").textContent = "SUBMITTED";
          });
        </script>
      </body></html>`);
      return;
    }

    if (reqUrl.pathname === "/fixtures/youtube-results.html") {
      const q = reqUrl.searchParams.get("search_query") || "Kesariya";
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><head><title>${q} - YouTube</title></head><body>
        <yt-searchbox>
          <input name="search_query" type="text" aria-label="Search" value="${q.replace(/"/g, "&quot;")}" />
          <button id="search-icon-legacy" aria-label="Search">Search</button>
        </yt-searchbox>
        <ytd-two-column-search-results-renderer id="results">
          <ytd-video-renderer style="display:block;padding:8px;">
            <a id="video-title" href="/watch?v=e2eTrackOne" title="Kesariya - Brahmastra Official Audio">Kesariya - Brahmastra Official Audio</a>
            <ytd-channel-name><a href="/channel/sony">Sony Music India</a></ytd-channel-name>
          </ytd-video-renderer>
          <ytd-video-renderer style="display:block;padding:8px;">
            <a id="video-title" href="/watch?v=e2eTrackTwo" title="Kesariya Lo-Fi Chill Mix">Kesariya Lo-Fi Chill Mix</a>
            <ytd-channel-name><a href="/channel/lofi">Lofi Beats</a></ytd-channel-name>
          </ytd-video-renderer>
        </ytd-two-column-search-results-renderer>
        <script>
          document.getElementById("search-icon-legacy").addEventListener("click", () => {
            const val = document.querySelector('input[name="search_query"]').value;
            const box = document.getElementById("results");
            const extra = document.createElement("ytd-video-renderer");
            extra.style.display = "block";
            extra.innerHTML = '<a id="video-title" href="/watch?v=e2eSearched" title="Searched: ' + val + '">Searched: ' + val + '</a>';
            box.prepend(extra);
          });
        </script>
      </body></html>`);
      return;
    }

    if (reqUrl.pathname === "/watch" || reqUrl.pathname === "/fixtures/youtube-watch.html") {
      const vid = reqUrl.searchParams.get("v") || "e2eTrackOne";
      const trackTitle =
        vid === "e2eTrackTwo"
          ? "Kesariya Lo-Fi Chill Mix"
          : vid === "e2eSearched"
            ? "Searched Custom Track"
            : "Kesariya - Brahmastra Official Audio";
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><head><title>${trackTitle} - YouTube</title></head><body>
        <ytd-watch-metadata>
          <h1><yt-formatted-string>${trackTitle}</yt-formatted-string></h1>
          <ytd-channel-name><a href="/channel/sony">Sony Music India</a></ytd-channel-name>
        </ytd-watch-metadata>
        <video id="ytPlayerVideo" width="320" height="180" muted playsinline controls></video>
        <button class="ytp-play-button" aria-label="Play">Play</button>
        <script>
          const canvas = document.createElement("canvas");
          canvas.width = 160;
          canvas.height = 90;
          const ctx = canvas.getContext("2d");
          let frame = 0;
          setInterval(() => {
            frame++;
            if (ctx) {
              ctx.fillStyle = frame % 2 === 0 ? "#0f766e" : "#115e59";
              ctx.fillRect(0, 0, 160, 90);
            }
          }, 80);
          const stream = canvas.captureStream(15);
          const v = document.getElementById("ytPlayerVideo");
          v.srcObject = stream;
          v.muted = true;
          v.play().catch(() => {});
          document.querySelector(".ytp-play-button").addEventListener("click", () => {
            if (v.paused) v.play().catch(() => {});
            else v.pause();
          });
        </script>
      </body></html>`);
      return;
    }

    if (
      reqUrl.pathname === "/fixtures/rich-app.html" ||
      reqUrl.pathname.startsWith("/fixtures/spa/")
    ) {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><head><title>Rich Test App</title></head><body style="min-height:2200px;">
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
        <div id="dynamicMount"></div>
        <audio id="testAudio" src="data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA="></audio>
        <div style="margin-top:1500px;padding:16px;" id="bottomSection">
          <h2>Bottom Summary Section</h2>
        </div>
        <script>
          const sh = document.getElementById("shadowHost").attachShadow({ mode: "open" });
          sh.innerHTML = '<label for="shadowEmail">Shadow Email</label><input id="shadowEmail" type="email" placeholder="Shadow Email" /><button id="shadowBtn" type="button">Shadow Save</button>';
          document.getElementById("spaRouteBtn").addEventListener("click", () => {
            history.pushState({ step: 2 }, "", "/fixtures/spa/orders");
            document.getElementById("spaView").textContent = "SPA Orders Loaded";
          });
          setTimeout(() => {
            const btn = document.createElement("button");
            btn.id = "dynamicReadyBtn";
            btn.type = "button";
            btn.textContent = "Dynamic Sync";
            btn.addEventListener("click", () => {
              document.getElementById("spaView").textContent = "Dynamic Sync Clicked";
            });
            document.getElementById("dynamicMount").appendChild(btn);
          }, 250);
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

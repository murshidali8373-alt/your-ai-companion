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
      const snapshot = (parsedBody?.snapshot || {}) as Record<string, unknown>;
      const pageUrl = String(snapshot?.url || "");
      const ctxOverride = String(parsedBody?.pageContextOverride || "");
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

      let detectedType = ctxOverride || "generic_form";
      if (!ctxOverride) {
        if (/ai-builder/i.test(pageUrl)) detectedType = "site_app_builder";
        else if (/ai-chat/i.test(pageUrl)) detectedType = "ai_chat_interface";
        else if (/email-thread/i.test(pageUrl)) detectedType = "chat_email_thread";
        else if (/gst-portal|sarathi-portal/i.test(pageUrl)) detectedType = "government_tax_portal";
        else if (/orders\.html/i.test(pageUrl)) detectedType = "seller_listing_panel";
      }

      const reqIntent = String(parsedBody?.intent || "");
      let draftContent: Record<string, unknown> | undefined;
      let answer = `Grounded answer via ${String(parsedBody?.preferredProvider || "gemini")}: "${question}"`;
      if (reqIntent === "explain_page") {
        const snapTitle = String(snapshot?.title || "Current Page");
        const snapHeadings = Array.isArray(snapshot?.headings)
          ? (snapshot.headings as Array<{ name?: string; text?: string }>)
              .map((h) => h?.name || h?.text || "")
              .filter(Boolean)
              .slice(0, 4)
              .join(" | ")
          : "";
        const snapText = String(snapshot?.text || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 260);
        answer = `Page "${snapTitle}": ${snapHeadings ? `[${snapHeadings}] ` : ""}${snapText}`;
      } else if (
        detectedType === "site_app_builder" &&
        /\b(?:prompt|website|site|app|bana|banwani|build|draft)\b/i.test(question)
      ) {
        draftContent = {
          kind: "prompt",
          text: "Build a clean mobile-friendly bakery storefront with hero section, menu cards, prices, and WhatsApp order button.",
          targetField: "prompt",
          sendButtonText: "Build / Send",
        };
        answer =
          "Maine website builder ke liye ek clear prompt draft kar diya hai. Review karke approve karein.";
      } else if (
        detectedType === "ai_chat_interface" &&
        /\b(?:ask|question|pooch|likh|prompt|draft|write)\b/i.test(question)
      ) {
        draftContent = {
          kind: "prompt",
          text: "Summarize the key filing deadlines under GST GSTR-3B in simple bullet points.",
          targetField: "message",
          sendButtonText: "Send",
        };
        answer = "Maine AI chat ke liye question draft tayyar kar diya hai. Approve karein.";
      } else if (
        detectedType === "chat_email_thread" &&
        /\b(?:reply|email|mail|jawab|draft|thread)\b/i.test(question)
      ) {
        draftContent = {
          kind: "reply",
          text: "Hello, your GST invoice and dispatch tracking details have been queued. You will receive the update shortly.",
          targetField: "reply",
          sendButtonText: "Send",
        };
        answer =
          "Thread padh kar maine ek polite reply draft kar diya hai. Approval ke baad hi send hoga.";
      }

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          activeProvider: String(parsedBody?.preferredProvider || "gemini"),
          model: String(parsedBody?.preferredModel || "gemini-3.8-flash"),
          detectedPageContext: {
            effectiveType: detectedType,
            detectedType,
            confidence: 0.92,
          },
          draftContent,
          reply: {
            answer,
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
    if (reqUrl.pathname === "/fixtures/invoice.pdf") {
      const pdfBytes = Buffer.from(
        "%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n",
        "utf8",
      );
      res.writeHead(200, {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="invoice.pdf"',
        "Content-Length": String(pdfBytes.length),
      });
      res.end(pdfBytes);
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

    if (reqUrl.pathname === "/fixtures/gst-portal.html") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><head><title>Goods and Services Tax (GST) Portal</title></head><body>
        <h1>GST Taxpayer Portal</h1>
        <nav>
          <a href="#services" id="gstServicesLink">Services</a>
          <a href="#returns" id="gstReturnsLink">Returns Dashboard</a>
        </nav>
        <form id="gstForm">
          <div>
            <label for="gstinInput">GSTIN Number</label>
            <input id="gstinInput" name="gstin" type="text" placeholder="Enter 15-digit GSTIN" />
          </div>
          <div>
            <label for="gstState">State</label>
            <select id="gstState" name="state">
              <option value="">Select State</option>
              <option value="Delhi">Delhi</option>
              <option value="Maharashtra">Maharashtra</option>
            </select>
          </div>
          <div>
            <label for="gstOtp">Verify OTP</label>
            <input id="gstOtp" name="otp" type="text" autocomplete="one-time-code" placeholder="Enter OTP" />
          </div>
          <button id="gstSubmitBtn" type="submit">Submit GST Application</button>
        </form>
        <div id="gstStatus">Awaiting GSTIN details</div>
        <script>
          document.getElementById("gstForm").addEventListener("submit", (e) => {
            e.preventDefault();
            document.getElementById("gstStatus").textContent = "GST_SUBMITTED";
          });
        </script>
      </body></html>`);
      return;
    }

    if (reqUrl.pathname === "/fixtures/sarathi-portal.html") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><head><title>Sarathi Parivahan — Driving & Learner Licence</title></head><body>
        <h1>Sarathi Parivahan Portal</h1>
        <button id="llPhotoBtn" type="button">Learner Licence Photo Update</button>
        <div id="sarathiStepOut">Select a service to begin.</div>
        <script>
          document.getElementById("llPhotoBtn").addEventListener("click", () => {
            document.getElementById("sarathiStepOut").textContent = "LL Photo Update Screen Open";
          });
        </script>
      </body></html>`);
      return;
    }

    if (reqUrl.pathname === "/fixtures/ai-builder.html") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><head><title>WebCraft AI Website & App Builder</title></head><body>
        <h1>AI Website Builder Studio</h1>
        <div>Preview Workspace · Live Preview · Generate App · Publish</div>
        <label for="builderPrompt">Describe the website or app you want to build</label>
        <textarea id="builderPrompt" name="prompt" placeholder="Ask anything to build your website or app..."></textarea>
        <button id="buildSendBtn" type="button">Build / Send</button>
        <div id="builderOutput">Idle</div>
        <script>
          document.getElementById("buildSendBtn").addEventListener("click", () => {
            const p = document.getElementById("builderPrompt").value.trim();
            document.getElementById("builderOutput").textContent = "Built preview for: " + p;
          });
        </script>
      </body></html>`);
      return;
    }

    if (reqUrl.pathname === "/fixtures/ai-chat.html") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><head><title>Nexus AI Chat Assistant</title></head><body>
        <h1>AI Chat Interface</h1>
        <button type="button">New Chat</button>
        <div id="aiTranscript"></div>
        <label for="aiChatInput">Message Assistant</label>
        <textarea id="aiChatInput" name="message" placeholder="Ask anything..."></textarea>
        <button id="aiSendBtn" type="button">Send</button>
        <div id="aiAssistantReply"></div>
        <script>
          document.getElementById("aiSendBtn").addEventListener("click", () => {
            const q = document.getElementById("aiChatInput").value.trim();
            document.getElementById("aiAssistantReply").textContent =
              "AI Answer: GSTR-3B monthly return is generally due by the 20th of the next month for (" + q + ").";
          });
        </script>
      </body></html>`);
      return;
    }

    if (reqUrl.pathname === "/fixtures/email-thread.html") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><head><title>Inbox — Order Delay Inquiry</title></head><body>
        <h1>Order Delay &amp; GST Invoice Thread</h1>
        <div class="thread-meta">From: customer@example.com · Subject: Order Delay Inquiry</div>
        <p id="unreadThreadMsg">Hi team, could you please share my GST invoice and dispatch update for ORD-101?</p>
        <label for="replyBox">Reply</label>
        <textarea id="replyBox" name="reply" placeholder="Write your reply..."></textarea>
        <button id="sendReplyBtn" type="button">Send</button>
        <div id="sentStatus">Drafting</div>
        <script>
          document.getElementById("sendReplyBtn").addEventListener("click", () => {
            const r = document.getElementById("replyBox").value.trim();
            document.getElementById("sentStatus").textContent = "SENT_REPLY: " + r;
          });
        </script>
      </body></html>`);
      return;
    }

    if (reqUrl.pathname === "/fixtures/compare-a.html") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><head><title>Laptop Alpha — Compare Page A</title></head><body>
        <h1>Laptop Alpha Pro</h1>
        <p>Price: Rs 54,999 | RAM: 16GB | Battery: 12 hours | Weight: 1.3kg</p>
      </body></html>`);
      return;
    }

    if (reqUrl.pathname === "/fixtures/compare-b.html") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><head><title>Laptop Beta — Compare Page B</title></head><body>
        <h1>Laptop Beta Ultra</h1>
        <p>Price: Rs 62,999 | RAM: 32GB | Battery: 9 hours | Weight: 1.5kg</p>
      </body></html>`);
      return;
    }

    if (reqUrl.pathname === "/fixtures/controls-lab.html") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><head><title>AI Buddy Controls &amp; DOM Lab</title></head><body style="min-height:2400px;">
        <h1>Controls &amp; Automation Lab</h1>

        <div class="search-section">
          <input id="pageSearchInput" type="search" aria-label="Search Page" placeholder="Search orders or SKU..." />
          <button id="pageSearchBtn" type="button">Search</button>
          <span id="pageSearchOut"></span>
        </div>

        <div style="margin:12px 0;">
          <button id="hoverMenu" type="button">Hover Menu</button>
          <span id="hoverSecret" hidden>Hover Revealed</span>
          <button id="dblTarget" type="button">Double Click Me</button>
          <span id="dblStatus">idle</span>
          <button id="ctxTarget" type="button">Right Click Me</button>
          <span id="ctxStatus">idle</span>
        </div>

        <div style="margin:12px 0;">
          <label for="focusInput">Focus Box</label>
          <input id="focusInput" type="text" placeholder="Focus target" />
          <label for="clearMeInput">Notes Field</label>
          <input id="clearMeInput" name="notes" type="text" value="Old Junk" />
          <label for="undoMeInput">City Field</label>
          <input id="undoMeInput" name="city" type="text" value="OriginalCity" />
        </div>

        <div style="margin:12px 0;">
          <label for="colorSelect">Color</label>
          <select id="colorSelect" name="color">
            <option value="">Choose color</option>
            <option value="Red">Red</option>
            <option value="Blue">Blue</option>
            <option value="Black">Black</option>
          </select>

          <label id="sizeLabel">Size</label>
          <div id="sizeCombo" role="combobox" aria-labelledby="sizeLabel" aria-expanded="false" tabindex="0" style="display:inline-block;border:1px solid #999;padding:4px 8px;cursor:pointer;">Medium</div>
          <ul id="sizeListbox" role="listbox" hidden>
            <li role="option" data-val="Small">Small</li>
            <li role="option" data-val="Medium">Medium</li>
            <li role="option" data-val="Large">Large</li>
          </ul>
          <span id="sizeSelectedOut">Medium</span>

          <label><input id="agreeTerms" type="checkbox" name="terms" /> Agree Terms</label>
        </div>

        <form id="validationForm" style="margin:12px 0;" novalidate>
          <label for="pinCodeInput">Pincode</label>
          <input id="pinCodeInput" name="pincode" type="text" maxlength="5" placeholder="Max 5 digits" />
          <label for="valEmail">Billing Email</label>
          <input id="valEmail" name="billingEmail" type="email" required placeholder="Required email" />
          <button id="valCheckBtn" type="button">Validate</button>
          <div id="formErrorBanner" role="alert" style="color:red;" hidden>Invalid email or pincode length</div>
        </form>

        <div style="margin:12px 0;">
          <button id="disabledBtn" type="button" disabled>Disabled Action</button>
          <a id="downloadPdfLink" href="/fixtures/invoice.pdf" download="invoice.pdf">Download Invoice PDF</a>
        </div>

        <div id="dupContainer" style="margin:12px 0;display:flex;gap:24px;">
          <section aria-label="Profile Settings">
            <h3>Profile Settings</h3>
            <button id="saveProfileBtn" type="button">Save</button>
          </section>
          <section aria-label="Billing Preferences">
            <h3>Billing Preferences</h3>
            <button id="saveBillingBtn" type="button">Save</button>
          </section>
        </div>
        <div id="dupSaveOut"></div>

        <div style="position:relative;margin:12px 0;height:50px;">
          <button id="obstructedBtn" type="button" style="position:relative;z-index:1;">Covered Target</button>
          <div id="blockingOverlay" style="position:absolute;inset:0;background:rgba(0,0,0,0.6);color:#fff;z-index:10;display:flex;align-items:center;padding:0 12px;">
            Modal Blocking Overlay <button id="closeOverlayBtn" type="button" style="margin-left:12px;">Close Overlay</button>
          </div>
        </div>

        <table id="ordersTable" border="1" style="margin:12px 0;width:100%;">
          <thead><tr><th>Order ID</th><th>Item</th><th>Status</th></tr></thead>
          <tbody id="tableBody">
            <tr><td>ORD-201</td><td>Steel Bottle</td><td>Pending</td></tr>
            <tr><td>ORD-202</td><td>Cotton Shirt</td><td>Shipped</td></tr>
            <tr><td>ORD-203</td><td>LED Lamp</td><td>Pending</td></tr>
          </tbody>
        </table>
        <div id="paginationBar">
          <span id="pageIndicator">Page 1</span>
          <button id="nextPageBtn" type="button">Next</button>
          <button id="lastPageBtn" type="button">Last</button>
        </div>

        <div style="margin-top:900px;padding:12px;border:1px solid #ccc;" id="scrollTargetBanner">
          <h2>Reachable Anchor Section</h2>
          <p id="milestoneText">Milestone Unlocked</p>
        </div>

        <script>
          document.getElementById("pageSearchBtn").addEventListener("click", () => {
            document.getElementById("pageSearchOut").textContent = "Searched: " + document.getElementById("pageSearchInput").value;
          });
          document.getElementById("hoverMenu").addEventListener("mouseenter", () => {
            document.getElementById("hoverSecret").hidden = false;
          });
          document.getElementById("dblTarget").addEventListener("dblclick", () => {
            document.getElementById("dblStatus").textContent = "double-clicked";
          });
          document.getElementById("ctxTarget").addEventListener("contextmenu", (e) => {
            e.preventDefault();
            document.getElementById("ctxStatus").textContent = "right-clicked";
          });
          const sizeCombo = document.getElementById("sizeCombo");
          const sizeList = document.getElementById("sizeListbox");
          sizeCombo.addEventListener("click", () => {
            const open = sizeCombo.getAttribute("aria-expanded") === "true";
            sizeCombo.setAttribute("aria-expanded", String(!open));
            sizeList.hidden = open;
          });
          sizeList.querySelectorAll('[role="option"]').forEach((opt) => {
            opt.addEventListener("click", () => {
              const v = opt.getAttribute("data-val") || opt.textContent;
              sizeCombo.textContent = v;
              document.getElementById("sizeSelectedOut").textContent = v;
              sizeCombo.setAttribute("aria-expanded", "false");
              sizeList.hidden = true;
            });
          });
          document.getElementById("valCheckBtn").addEventListener("click", () => {
            const em = document.getElementById("valEmail");
            document.getElementById("formErrorBanner").hidden = em.checkValidity();
          });
          document.getElementById("saveProfileBtn").addEventListener("click", () => {
            document.getElementById("dupSaveOut").textContent = "Profile Saved";
          });
          document.getElementById("saveBillingBtn").addEventListener("click", () => {
            document.getElementById("dupSaveOut").textContent = "Billing Saved";
          });
          document.getElementById("closeOverlayBtn").addEventListener("click", () => {
            document.getElementById("blockingOverlay").remove();
          });
          document.getElementById("nextPageBtn").addEventListener("click", () => {
            document.getElementById("pageIndicator").textContent = "Page 2";
            document.getElementById("tableBody").innerHTML = '<tr><td>ORD-204</td><td>Desk Mat</td><td>Pending</td></tr>';
          });
          document.getElementById("lastPageBtn").addEventListener("click", () => {
            document.getElementById("pageIndicator").textContent = "Page 3";
            document.getElementById("tableBody").innerHTML = '<tr><td>ORD-299</td><td>Final Archive Item</td><td>Shipped</td></tr>';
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

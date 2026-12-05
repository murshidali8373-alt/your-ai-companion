import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import * as esbuild from "esbuild";

const ROOT = process.cwd();
const SHARED_PLAYBOOKS = path.join(ROOT, "src/shared/site-playbooks.json");
const EXT_PLAYBOOKS = path.join(ROOT, "extension/site-playbooks.json");
const BUNDLE_ENTRY = path.join(ROOT, "src/shared/extension-bundle-entry.ts");
const BUNDLE_OUT = path.join(ROOT, "extension/shared-bundle.js");

try {
  // 1. Keep extension/site-playbooks.json strictly identical to single source src/shared/site-playbooks.json
  const sharedRaw = fs.readFileSync(SHARED_PLAYBOOKS, "utf8");
  const currentExtRaw = fs.existsSync(EXT_PLAYBOOKS) ? fs.readFileSync(EXT_PLAYBOOKS, "utf8") : "";
  if (sharedRaw !== currentExtRaw) {
    fs.writeFileSync(EXT_PLAYBOOKS, sharedRaw, "utf8");
    console.log("Synced extension/site-playbooks.json from src/shared/site-playbooks.json");
  }

  // 2. Bundle pure shared modules into extension/shared-bundle.js (IIFE exposing globalThis.AiBuddyShared)
  await esbuild.build({
    entryPoints: [BUNDLE_ENTRY],
    outfile: BUNDLE_OUT,
    bundle: true,
    format: "iife",
    globalName: "AiBuddyShared",
    platform: "browser",
    target: ["chrome116"],
    minify: false,
    sourcemap: false,
    legalComments: "none",
    banner: {
      js: "/* Auto-generated from src/shared/ via scripts/package-extension.mjs. Do not edit manually. */",
    },
  });
  console.log("✅ Built extension/shared-bundle.js from src/shared/");

  // 3. Package unpacked extension into public/ai-buddy-extension.zip
  execSync("python3 scripts/pack.py", { stdio: "inherit" });
} catch (err) {
  console.error("Packaging failed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
}

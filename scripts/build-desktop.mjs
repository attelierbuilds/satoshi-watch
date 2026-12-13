#!/usr/bin/env node
/**
 * Reproducible standalone desktop packager.
 * Builds the pre-unlocked standalone UI (VITE_STANDALONE=true) into desktop-electron/app/,
 * packages generated-artifacts/satoshi-watch-desktop.zip, and writes its SHA-256 checksum.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync, execSync } from "node:child_process";

const ROOT = process.cwd();
const SRC_DIR = path.resolve(ROOT, "desktop-electron");
const APP_OUT_DIR = path.join(SRC_DIR, "app");
const WEB_DIR = path.resolve(ROOT, "artifacts", "satoshi-watch");
const WEB_DIST = path.join(WEB_DIR, "dist", "public");
const OUT_DIR = path.resolve(ROOT, "generated-artifacts");
const OUT_ZIP = path.resolve(
  process.env.DESKTOP_ARTIFACT_PATH || path.join(OUT_DIR, "satoshi-watch-desktop.zip"),
);
const OUT_SHA = `${OUT_ZIP}.sha256`;

if (!fs.existsSync(SRC_DIR)) {
  console.error(`ERROR: Missing desktop source directory at ${SRC_DIR}`);
  process.exit(1);
}

// Build standalone (pre-unlocked, zero-Stripe) web UI directly into desktop-electron/app/
// without overwriting artifacts/satoshi-watch/dist/public (which serves the paywalled web store).
fs.rmSync(APP_OUT_DIR, { recursive: true, force: true });
execSync(
  `pnpm --filter @workspace/satoshi-watch exec vite build --config vite.config.ts --outDir ${JSON.stringify(APP_OUT_DIR)} --emptyOutDir`,
  {
    cwd: ROOT,
    stdio: "inherit",
    env: {
      ...process.env,
      PORT: process.env.PORT || "19196",
      BASE_PATH: "/",
      VITE_STANDALONE: "true",
    },
  },
);

// Ensure Start-Mac.command has executable permissions
const macCmd = path.join(SRC_DIR, "Start-Mac.command");
if (fs.existsSync(macCmd)) {
  fs.chmodSync(macCmd, 0o755);
}

fs.mkdirSync(path.dirname(OUT_ZIP), { recursive: true });
if (fs.existsSync(OUT_ZIP)) fs.unlinkSync(OUT_ZIP);

const pyScript = `
import os, sys, zipfile
src, dst = sys.argv[1], sys.argv[2]
root_files = ["README.md", "Start-Mac.command", "icon.png", "local-server.js", "main.js", "package-lock.json", "package.json"]
files = []
for name in root_files:
    full = os.path.join(src, name)
    if not os.path.isfile(full):
        sys.exit("Missing required desktop file: " + name)
    files.append(full)

app_dir = os.path.join(src, "app")
if not os.path.isdir(app_dir):
    sys.exit("Missing bundled desktop app/ directory")

for dirpath, dirnames, filenames in os.walk(app_dir):
    dirnames.sort()
    for fname in sorted(filenames):
        files.append(os.path.join(dirpath, fname))

with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zf:
    for full in files:
        rel = os.path.relpath(full, src)
        info = zipfile.ZipInfo(os.path.join("Satoshi-Watch-Desktop", rel))
        info.date_time = (2026, 1, 1, 0, 0, 0)
        info.compress_type = zipfile.ZIP_DEFLATED
        if rel == "Start-Mac.command":
            info.external_attr = 0o755 << 16
        with open(full, "rb") as fh:
            zf.writestr(info, fh.read())
print(f"Packaged {len(files)} files into {dst}")
`;

execFileSync("python3", ["-c", pyScript, SRC_DIR, OUT_ZIP], { stdio: "inherit" });

const stat = fs.statSync(OUT_ZIP);
if (stat.size < 512) {
  console.error(`ERROR: Packaged desktop ZIP is unexpectedly small (${stat.size} bytes)`);
  process.exit(1);
}

const sha256 = crypto.createHash("sha256").update(fs.readFileSync(OUT_ZIP)).digest("hex");
fs.writeFileSync(OUT_SHA, `${sha256}  ${path.basename(OUT_ZIP)}\n`, "utf8");
console.log(`SHA-256: ${sha256} (${stat.size.toLocaleString()} bytes)`);

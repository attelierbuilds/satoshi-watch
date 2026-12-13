const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { parseAllowedOrigin } = require("./config");

const raw = process.env.SATOSHI_WATCH_URL;
const { url } = parseAllowedOrigin(raw);
const configPath = path.join(__dirname, "desktop-config.json");
fs.writeFileSync(configPath, `${JSON.stringify({ appUrl: url }, null, 2)}\n`, { mode: 0o644 });
const builder = require.resolve("electron-builder/out/cli/cli.js");
const result = spawnSync(process.execPath, [builder, ...process.argv.slice(2)], {
  cwd: __dirname,
  env: process.env,
  stdio: "inherit",
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

const fs = require("node:fs");
const path = require("node:path");

function parseAllowedOrigin(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") {
    throw new Error("SATOSHI_WATCH_URL is required. Configure your published HTTPS product origin.");
  }
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new Error("SATOSHI_WATCH_URL must be an HTTPS URL without embedded credentials.");
  }
  return { url: parsed.toString(), origin: parsed.origin };
}

function resolveDesktopOrigin(env = process.env, directory = __dirname) {
  let configured = env.SATOSHI_WATCH_URL;
  if (!configured) {
    try {
      const config = JSON.parse(fs.readFileSync(path.join(directory, "desktop-config.json"), "utf8"));
      configured = config.appUrl;
    } catch {
      // The explicit error below tells source-edition users how to configure it.
    }
  }
  return parseAllowedOrigin(configured);
}

module.exports = { parseAllowedOrigin, resolveDesktopOrigin };

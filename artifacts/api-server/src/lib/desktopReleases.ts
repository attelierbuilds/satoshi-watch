import fs from "node:fs";
import path from "node:path";

export const DESKTOP_PLATFORMS = ["mac-arm64", "mac-x64", "win-x64", "linux-x64", "source"] as const;
export type DesktopPlatform = typeof DESKTOP_PLATFORMS[number];

interface ReleaseTarget { kind: "file" | "url"; value: string; filename: string }

const ENV_KEYS: Record<DesktopPlatform, string> = {
  "mac-arm64": "DESKTOP_DOWNLOAD_MAC_ARM64",
  "mac-x64": "DESKTOP_DOWNLOAD_MAC_X64",
  "win-x64": "DESKTOP_DOWNLOAD_WIN_X64",
  "linux-x64": "DESKTOP_DOWNLOAD_LINUX_X64",
  source: "DESKTOP_ARTIFACT_PATH",
};

const FILENAMES: Record<DesktopPlatform, string> = {
  "mac-arm64": "Satoshi-Watch-1.0.0-mac-arm64.dmg",
  "mac-x64": "Satoshi-Watch-1.0.0-mac-x64.dmg",
  "win-x64": "Satoshi-Watch-1.0.0-win-x64.exe",
  "linux-x64": "Satoshi-Watch-1.0.0-linux-x64.AppImage",
  source: "satoshi-watch-desktop-source.zip",
};

function generatedCandidate(platform: DesktopPlatform): string[] {
  const filename = platform === "source" ? "satoshi-watch-desktop.zip" : FILENAMES[platform];
  return [
    path.resolve(process.cwd(), "artifacts/api-server/dist", filename),
    path.resolve(process.cwd(), "dist", filename),
    path.resolve(process.cwd(), "generated-artifacts", filename),
    path.resolve(process.cwd(), "../../generated-artifacts", filename),
  ];
}

export function resolveDesktopRelease(platform: DesktopPlatform): ReleaseTarget | null {
  const configured = process.env[ENV_KEYS[platform]]?.trim();
  if (configured) {
    if (/^https:\/\//i.test(configured)) {
      const parsed = new URL(configured);
      if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
      return { kind: "url", value: parsed.toString(), filename: FILENAMES[platform] };
    }
    const resolved = path.resolve(configured);
    return fs.existsSync(resolved) && fs.statSync(resolved).isFile()
      ? { kind: "file", value: resolved, filename: FILENAMES[platform] }
      : null;
  }
  const local = generatedCandidate(platform).find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
  return local ? { kind: "file", value: local, filename: FILENAMES[platform] } : null;
}

export function desktopReleaseCatalog() {
  return Object.fromEntries(DESKTOP_PLATFORMS.map((platform) => {
    const release = resolveDesktopRelease(platform);
    return [platform, { available: Boolean(release), filename: release?.filename ?? FILENAMES[platform] }];
  })) as Record<DesktopPlatform, { available: boolean; filename: string }>;
}

export type FunnelEventName =
  | "store_view" | "demo_interaction" | "checkout_started" | "returning_buyer"
  | "checkout_success" | "download_started" | "paywall_view" | "license_verified";

let ephemeralSession = "";
function sessionId(): string {
  try {
    const existing = sessionStorage.getItem("sw.funnelSession");
    if (existing) return existing;
    const created = crypto.randomUUID();
    sessionStorage.setItem("sw.funnelSession", created);
    return created;
  } catch {
    ephemeralSession ||= crypto.randomUUID();
    return ephemeralSession;
  }
}

/** Anonymous first-party measurement. Never include credentials, email, wallet, or portfolio data. */
export function trackFunnel(
  eventName: FunnelEventName,
  surface: "store" | "web" | "success",
  platform?: "mac-arm64" | "mac-x64" | "win-x64" | "linux-x64" | "source",
): void {
  void fetch("/api/funnel/event", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ eventName, surface, sessionId: sessionId(), platform }),
    keepalive: true,
  }).catch(() => {});
}

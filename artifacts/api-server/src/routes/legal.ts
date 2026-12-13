import { Router, type IRouter } from "express";
import { and, eq, sql } from "drizzle-orm";
import { db, desktopLicensesTable } from "@workspace/db";
import { desktopReleaseCatalog, DESKTOP_PLATFORMS, resolveDesktopRelease, type DesktopPlatform } from "../lib/desktopReleases";
import { extractLicenseKeyFromHeaders, hashLicenseKey } from "../lib/requireLicense";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const LICENSE_KEY_REGEX = /^SW-PRO-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

export function resolveDesktopZipPath(): string | null {
  const release = resolveDesktopRelease("source");
  return release?.kind === "file" ? release.value : null;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}

function renderPage(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${escapeHtml(title)} — Satoshi Watch</title>
<style>
:root{--navy:#11232F;--paper:#EDE9E8;--surface:#FAF8F7;--white:#FFFFFF;--orange:#FF5432;--muted:#526470;--border:rgba(17,35,47,.14);--up:#1A7F5A;--down:#C23B22;--serif:Georgia,"Times New Roman",serif;--sans:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,monospace}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--navy);font-family:var(--sans);-webkit-font-smoothing:antialiased;line-height:1.68}
.nav{background:var(--navy);color:var(--white);border-bottom:1px solid rgba(237,233,232,.14)}
.nav-inner{max-width:960px;margin:0 auto;padding:0 24px;height:58px;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
.brand{font-size:13px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--white);text-decoration:none}
.nav-links{display:flex;gap:20px;font-size:13px;color:rgba(237,233,232,.78)}
.nav-links a{color:inherit;text-decoration:none}.nav-links a:hover{color:var(--white)}
main{max-width:700px;margin:0 auto;padding:48px 24px 88px}
h1{font-family:var(--serif);font-size:36px;font-weight:400;letter-spacing:-.02em;line-height:1.15;margin:0 0 8px;color:var(--navy)}
.meta{color:var(--muted);font-size:13px;margin-bottom:28px}
.summary{background:var(--surface);border:1px solid var(--border);border-left:3px solid var(--navy);border-radius:8px;padding:18px 20px;margin:0 0 28px;font-size:14.5px;color:var(--navy)}
.summary strong{display:block;font-size:11.5px;text-transform:uppercase;letter-spacing:.1em;color:var(--muted);margin-bottom:6px}
h2{font-family:var(--serif);font-size:21px;font-weight:400;margin:28px 0 8px;color:var(--navy)}
p,li{font-size:15px;color:var(--muted);margin:0 0 14px}a{color:var(--navy);text-underline-offset:3px}
code{font-family:var(--mono);color:var(--navy);overflow-wrap:anywhere}
.contact{margin:20px 0;padding:22px;background:var(--surface);border:1px solid var(--border);border-radius:10px}
label{display:grid;gap:6px;font-size:13px;font-weight:600;color:var(--navy)}
input,textarea{border-radius:8px;border:1px solid rgba(17,35,47,.22);background:var(--white);color:var(--navy);font:inherit;font-size:14px}
input{height:42px;padding:0 12px}textarea{padding:10px 12px;resize:vertical}
button[type="submit"]{height:44px;border-radius:8px;border:0;background:var(--orange);color:var(--white);font:inherit;font-weight:600;font-size:14px;cursor:pointer}
button[type="submit"]:hover{background:#E64525}
:where(a,button,input,textarea):focus-visible{outline:2px solid var(--orange);outline-offset:2px}
.banner-ok{border-color:rgba(26,127,90,.35);background:rgba(26,127,90,.07);color:var(--up)}
.banner-err{border-color:rgba(194,59,34,.35);background:rgba(194,59,34,.07);color:var(--down)}
footer{margin-top:44px;padding-top:20px;border-top:1px solid var(--border);display:flex;gap:18px;flex-wrap:wrap;font-size:13px}
footer a{color:var(--muted);text-decoration:none}footer a:hover{color:var(--navy);text-decoration:underline}
</style></head><body><header class="nav"><div class="nav-inner"><a class="brand" href="/">Satoshi Watch</a><nav class="nav-links"><a href="/api/store">Store</a><a href="/">Web App</a><a href="/api/legal/privacy">Privacy</a><a href="/api/legal/terms">Terms</a><a href="/api/legal/support">Support</a></nav></div></header><main>${bodyHtml}<footer><a href="/">Live app</a><a href="/api/store">Store</a><a href="/api/legal/privacy">Privacy</a><a href="/api/legal/terms">Terms</a><a href="/api/legal/support">Support</a></footer></main></body></html>`;
}

router.get("/legal/privacy", (_req, res) => {
  res.type("html").send(renderPage("Privacy Policy", `<h1>Privacy Policy</h1><div class="meta">Satoshi Watch — Effective December 2026</div>
<div class="summary"><strong>Plain-language summary</strong>We never ask for Bitcoin private keys or seed phrases. Your lots and alerts stay on your device unless you turn on optional sync, which you can delete anytime. We do not sell data or run ad trackers.</div>
<h2>Local device storage</h2><p>Portfolio lots, alerts, disposal logs, and preferences stay in your browser or desktop app storage unless you explicitly opt in to multi-device sync.</p>
<h2>Optional server sync</h2><p>If you turn on optional device sync, your watch-only lots, alerts, and preferences are stored on our server keyed by a hashed device secret and 128-bit recovery code. You can delete synced server data at any time from Backup &amp; Sync inside the app.</p>
<h2>Payments &amp; licenses</h2><p>Payments are processed by Stripe. We retain your checkout email, Stripe session/payment IDs, and a keyed hash of your license solely to verify access, handle refunds/disputes, and support key rotation.</p>
<h2>Support requests &amp; first-party metrics</h2><p>If you submit the Support form, we store your email, optional Stripe receipt ID, subject, and message to respond to your request. We also record minimal, session-scoped first-party storefront funnel events (never containing license keys, email addresses, wallet data, or portfolio contents). We do not sell personal data or run third-party advertising trackers.</p>`));
});

router.get("/legal/terms", (_req, res) => {
  res.type("html").send(renderPage("Terms of Use", `<h1>Terms of Use</h1><div class="meta">Satoshi Watch — Effective December 2026</div>
<div class="summary"><strong>Plain-language summary</strong>Satoshi Watch is read-only informational software—not custody, brokerage, or tax advice. One purchase grants a personal web license plus the DRM-free offline desktop download.</div>
<h2>Informational only</h2><p>Prices, indicators, alerts, and tax estimates are for informational purposes only and are not financial, investment, tax, or legal advice.</p>
<h2>No custody</h2><p>Satoshi Watch does not hold, transmit, trade, or sign Bitcoin transactions.</p>
<h2>License</h2><p>Purchase grants a personal, non-transferable license for your own use. Do not share or resell license keys. Full refunds or chargebacks revoke the associated web license; won disputes reinstate it.</p>
<h2>Availability</h2><p>Market data is provided as available and may be delayed. Notifications require the app to be running.</p>`));
});

const SUPPORT_ERRORS: Record<string, string> = {
  invalid: "Please provide a valid email, subject, and message.",
  unavailable: "Could not save your request right now. Please try again.",
};

router.get("/legal/support", (req, res) => {
  const configuredEmail = process.env.SUPPORT_EMAIL?.trim() ?? "";
  const validEmail = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(configuredEmail) && configuredEmail.length <= 254;
  const sent = req.query.sent === "1";
  const errCode = typeof req.query.error === "string" ? req.query.error : "";
  const err = SUPPORT_ERRORS[errCode] ?? "";
  const contact = validEmail
    ? `<p>Email <a href="mailto:${escapeHtml(configuredEmail)}">${escapeHtml(configuredEmail)}</a> or send a message below with your Stripe receipt ID. Never send private keys or seed phrases.</p>`
    : `<p>Send a message below with your checkout email and Stripe receipt ID, or use self-service license recovery in the app. Never share private keys or seed phrases.</p>`;
  const banner = sent
    ? `<div class="contact banner-ok"><p style="color:var(--up);margin:0"><strong>Support request recorded.</strong> Your message has been saved to our support queue.${validEmail ? ` For urgent follow-up, you can also email <a href="mailto:${escapeHtml(configuredEmail)}">${escapeHtml(configuredEmail)}</a>.` : ""}</p></div>`
    : err
      ? `<div class="contact banner-err"><p style="color:var(--down);margin:0">${escapeHtml(err)}</p></div>`
      : "";
  res.type("html").send(renderPage("Support", `<h1>Support</h1><div class="meta">Satoshi Watch — Direct assistance &amp; key recovery</div>
${banner}<div class="summary"><strong>Fastest way to recover a lost key</strong>Use self-service key recovery on the <a href="/api/store#purchase">storefront</a> or unlock screen with your checkout email and Stripe receipt ID (cs_… or pi_…).</div>
<div class="contact">${contact}</div>
<h2>Send a support request</h2>
<form method="POST" action="/api/legal/support" class="contact" style="display:grid;gap:14px">
  <label>Your email
    <input name="email" type="email" required maxlength="254" placeholder="you@example.com" />
  </label>
  <label>Stripe receipt ID (optional)
    <input name="receiptId" type="text" maxlength="120" placeholder="pi_… or cs_…" style="font-family:var(--mono)" />
  </label>
  <label>Subject
    <input name="subject" type="text" required maxlength="140" placeholder="License recovery, desktop install, or refund" />
  </label>
  <label>Message
    <textarea name="message" required rows="4" maxlength="2000" placeholder="How can we help? Never include seed phrases or private keys."></textarea>
  </label>
  <button type="submit">Send support request</button>
</form>`));
});

router.post("/legal/support", async (req, res) => {
  const wantsJson = req.headers.accept?.includes("application/json");
  const reqHost = String(req.headers.host || "").toLowerCase();
  const origin = req.headers.origin ? String(req.headers.origin) : "";
  const referer = req.headers.referer ? String(req.headers.referer) : "";
  const checkOriginMatchesHost = (value: string): boolean => {
    try {
      const u = new URL(value);
      return u.host.toLowerCase() === reqHost;
    } catch {
      return false;
    }
  };
  if ((origin && !checkOriginMatchesHost(origin)) || (!origin && referer && !checkOriginMatchesHost(referer))) {
    if (wantsJson) {
      res.status(403).json({ error: "Cross-origin support submissions are not permitted." });
      return;
    }
    res.status(403).type("text/plain").send("Forbidden");
    return;
  }

  const email = typeof req.body?.email === "string" ? req.body.email.trim() : "";
  const receiptId = typeof req.body?.receiptId === "string" ? req.body.receiptId.trim().slice(0, 120) : "";
  const subject = typeof req.body?.subject === "string" ? req.body.subject.trim().slice(0, 140) : "";
  const message = typeof req.body?.message === "string" ? req.body.message.trim().slice(0, 2000) : "";

  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) || email.length > 254 || subject.length < 2 || message.length < 5) {
    if (wantsJson) {
      res.status(400).json({ error: "Please provide a valid email, subject, and message." });
      return;
    }
    res.redirect("/api/legal/support?error=invalid");
    return;
  }

  try {
    await db.execute(sql`
      INSERT INTO support_tickets (email, receipt_id, subject, message)
      VALUES (${email}, ${receiptId || null}, ${subject}, ${message})
    `);
    logger.info({ subject, hasReceipt: Boolean(receiptId) }, "Support ticket recorded");
    const webhookUrl = process.env.SUPPORT_WEBHOOK_URL?.trim();
    if (webhookUrl && /^https:\/\//i.test(webhookUrl)) {
      fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event: "support_ticket", email, receiptId: receiptId || null, subject, message }),
      }).catch((err) => logger.warn({ err }, "Support webhook delivery failed"));
    }
    if (wantsJson) {
      res.status(201).json({ ok: true });
      return;
    }
    res.redirect("/api/legal/support?sent=1");
  } catch (error) {
    logger.error({ err: error }, "Failed to store support ticket");
    if (wantsJson) {
      res.status(503).json({ error: "Could not save your request right now. Please try again." });
      return;
    }
    res.redirect("/api/legal/support?error=unavailable");
  }
});

router.get("/desktop/releases", (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=30");
  res.json({ releases: desktopReleaseCatalog() });
});

router.get("/download/desktop", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const key = extractLicenseKeyFromHeaders(req);
  if (!key || !LICENSE_KEY_REGEX.test(key)) {
    res.status(402).json({ error: "Payment required. Provide a valid X-License-Key header to download.", code: "LICENSE_REQUIRED" });
    return;
  }
  let licensedRecord: typeof desktopLicensesTable.$inferSelect | undefined;
  try {
    const keyHash = hashLicenseKey(key);
    const [found] = await db.select().from(desktopLicensesTable).where(and(
      eq(desktopLicensesTable.licenseKeyHash, keyHash),
      eq(desktopLicensesTable.status, "active"),
    )).limit(1);
    licensedRecord = found;
  } catch (error) {
    logger.error({ err: error }, "Desktop download license lookup failed");
    res.status(503).json({ error: "Unable to verify license right now." });
    return;
  }
  if (!licensedRecord) {
    res.status(402).json({ error: "License key is invalid or revoked.", code: "LICENSE_REQUIRED" });
    return;
  }

  const requestedPlatform = String(req.query.platform || "source");
  if (!DESKTOP_PLATFORMS.includes(requestedPlatform as DesktopPlatform)) {
    res.status(400).json({ error: "Unknown desktop platform." });
    return;
  }
  const release = resolveDesktopRelease(requestedPlatform as DesktopPlatform);
  if (!release) {
    res.status(503).json({ error: "That installer is not published yet. Choose another platform or the source edition.", code: "RELEASE_UNAVAILABLE", releases: desktopReleaseCatalog() });
    return;
  }
  await db.update(desktopLicensesTable).set({ downloadCount: sql`${desktopLicensesTable.downloadCount} + 1` })
    .where(eq(desktopLicensesTable.licenseKey, licensedRecord.licenseKey)).catch(() => {});
  if (release.kind === "url") {
    res.json({ downloadUrl: release.value, filename: release.filename });
    return;
  }
  res.download(release.value, release.filename);
});

export default router;

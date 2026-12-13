import crypto from "node:crypto";
import { Router, type IRouter } from "express";
import { renderCheckoutSuccess } from "./successPage";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, desktopLicensesTable } from "@workspace/db";
import { getUncachableStripeClient } from "../lib/stripeClient";
import { extractLicenseKeyFromHeaders, hashLicenseKey } from "../lib/requireLicense";
import { createSharedRateLimiter } from "../lib/rateLimit";
import {
  DESKTOP_SKU,
  validateCheckoutSessionForFulfillment,
  type ExpectedDesktopProduct,
} from "../lib/stripeValidation";
import { logger } from "../lib/logger";

const router: IRouter = Router();

const recoverRateLimit = createSharedRateLimiter({
  namespace: "stripe-recover",
  windowMs: 15 * 60_000,
  max: 5,
  message: "Too many license recovery attempts. Please wait 15 minutes and try again.",
});

const SKU = DESKTOP_SKU;
const LICENSE_KEY_REGEX = /^SW-PRO-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

function generateLicenseKey(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 chars -> power of 2, zero modulo bias
  const block = (len: number) => {
    const bytes = crypto.randomBytes(len);
    let out = "";
    for (let i = 0; i < len; i++) {
      out += alphabet[bytes[i] & 31];
    }
    return out;
  };
  return `SW-PRO-${block(4)}-${block(4)}-${block(4)}`;
}

/**
 * Fixed, server-configured canonical base URL for Stripe redirects.
 * NEVER derived from untrusted Host or X-Forwarded-Proto headers.
 */
function getTrustedBaseUrl(): string {
  const explicit = process.env.APP_BASE_URL?.trim();
  if (explicit && /^https:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(explicit.replace(/\/+$/, ""))) {
    return explicit.replace(/\/+$/, "");
  }
  const replitDomain =
    process.env.REPLIT_DOMAINS?.split(",")[0]?.trim() ||
    process.env.REPLIT_DEV_DOMAIN?.trim();
  if (replitDomain) {
    return `https://${replitDomain}`;
  }
  throw new Error("Server base URL is not configured (set APP_BASE_URL or REPLIT_DOMAINS)");
}

let productCache: { value: Awaited<ReturnType<typeof resolveDesktopProductAndPrice>>; exp: number } | null = null;

export async function getDesktopProductAndPrice() {
  if (productCache && Date.now() < productCache.exp) {
    return productCache.value;
  }
  const value = await resolveDesktopProductAndPrice();
  productCache = { value, exp: Date.now() + (value ? 60_000 : 10_000) };
  return value;
}

async function resolveDesktopProductAndPrice(): Promise<{
  productId: string;
  name: string;
  description: string;
  priceId: string;
  unitAmount: number;
  currency: string;
} | null> {
  const pinnedProductId = process.env.STRIPE_PRODUCT_ID?.trim() || null;
  const pinnedPriceId = process.env.STRIPE_PRICE_ID?.trim() || null;

  // Query synced Stripe tables in PostgreSQL first (per Stripe skill)
  try {
    const result = pinnedProductId && pinnedPriceId
      ? await db.execute(sql`
          SELECT
            p.id AS product_id,
            p.name AS product_name,
            p.description AS product_description,
            pr.id AS price_id,
            pr.unit_amount,
            pr.currency
          FROM stripe.products p
          JOIN stripe.prices pr ON pr.product = p.id AND pr.active = true
          WHERE p.active = true
            AND p.id = ${pinnedProductId}
            AND pr.id = ${pinnedPriceId}
          LIMIT 1
        `)
      : await db.execute(sql`
          SELECT
            p.id AS product_id,
            p.name AS product_name,
            p.description AS product_description,
            pr.id AS price_id,
            pr.unit_amount,
            pr.currency
          FROM stripe.products p
          JOIN stripe.prices pr ON pr.product = p.id AND pr.active = true
          WHERE p.active = true
            AND (p.metadata->>'sku' = ${SKU} OR p.name = 'Satoshi Watch Desktop')
          ORDER BY pr.created DESC
          LIMIT 1
        `);

    const row = result.rows[0] as
      | {
          product_id: string;
          product_name: string;
          product_description: string | null;
          price_id: string;
          unit_amount: number;
          currency: string;
        }
      | undefined;

    if (row?.price_id) {
      return {
        productId: row.product_id,
        name: row.product_name,
        description: row.product_description ?? "Lifetime Desktop App License",
        priceId: row.price_id,
        unitAmount: Number(row.unit_amount),
        currency: (row.currency || "usd").toLowerCase(),
      };
    }
  } catch {
    // Fallback to live Stripe API if initial backfill hasn't finished yet
  }

  try {
    const stripe = await getUncachableStripeClient();
    const search = await stripe.products.search({
      query: "name:'Satoshi Watch Desktop' AND active:'true'",
      limit: 1,
    });
    const prod = search.data[0];
    if (!prod) return null;
    const prices = await stripe.prices.list({ product: prod.id, active: true, limit: 1 });
    const pr = prices.data[0];
    if (!pr || !pr.unit_amount) return null;
    return {
      productId: prod.id,
      name: prod.name,
      description: prod.description ?? "Lifetime Desktop App License",
      priceId: pr.id,
      unitAmount: pr.unit_amount,
      currency: (pr.currency || "usd").toLowerCase(),
    };
  } catch (err) {
    logger.error({ err }, "Failed to resolve Stripe desktop product");
    return null;
  }
}

/**
 * Returns all canonical prices (current + historical) for the Satoshi Watch Desktop product
 * so rotating the active price in Stripe NEVER breaks fulfillment of already-paid sessions (F2).
 */
async function getAllowedDesktopPrices(current: ExpectedDesktopProduct): Promise<ExpectedDesktopProduct[]> {
  const seen = new Map<string, ExpectedDesktopProduct>([[current.priceId, current]]);
  try {
    const res = await db.execute(sql`
      SELECT pr.id AS price_id, pr.unit_amount, pr.currency
      FROM stripe.prices pr
      WHERE pr.product = ${current.productId} AND pr.unit_amount IS NOT NULL
    `);
    for (const row of res.rows as Array<{ price_id: string; unit_amount: number | string; currency: string }>) {
      if (row.price_id && !seen.has(row.price_id)) {
        seen.set(row.price_id, {
          productId: current.productId,
          priceId: row.price_id,
          unitAmount: Number(row.unit_amount),
          currency: (row.currency || "usd").toLowerCase(),
        });
      }
    }
  } catch {
    // Fallback to live Stripe prices list
    try {
      const stripe = await getUncachableStripeClient();
      const list = await stripe.prices.list({ product: current.productId, limit: 50 });
      for (const pr of list.data) {
        if (pr.id && pr.unit_amount && !seen.has(pr.id)) {
          seen.set(pr.id, {
            productId: current.productId,
            priceId: pr.id,
            unitAmount: pr.unit_amount,
            currency: (pr.currency || "usd").toLowerCase(),
          });
        }
      }
    } catch {
      // keep current canonical price at minimum
    }
  }
  return Array.from(seen.values());
}

/**
 * Validates the complete Stripe Checkout Session contract against our canonical
 * server-side product & historical price allowlist before minting or returning a license.
 */
export async function mintOrGetLicenseForSession(sessionId: string) {
  if (!/^cs_(test|live)_[a-zA-Z0-9]+$/.test(sessionId)) {
    return null;
  }

  const existing = await db
    .select()
    .from(desktopLicensesTable)
    .where(eq(desktopLicensesTable.stripeSessionId, sessionId))
    .limit(1);

  if (existing.length > 0) {
    return existing[0].status === "active" ? existing[0] : null;
  }

  const expectedProduct = await getDesktopProductAndPrice();
  if (!expectedProduct) return null;
  const allowedPrices = await getAllowedDesktopPrices(expectedProduct);

  const stripe = await getUncachableStripeClient();
  const session = await stripe.checkout.sessions.retrieve(sessionId, {
    expand: ["line_items.data.price", "discounts"],
  });

  const validation = validateCheckoutSessionForFulfillment(session, allowedPrices);
  if (!validation.valid) {
    logger.warn({ sessionId, reason: validation.reason }, "Rejected Stripe session fulfillment");
    return null;
  }

  const rawLicenseKey = generateLicenseKey();
  const licenseKeyHash = hashLicenseKey(rawLicenseKey);
  const opaqueRecordId = `hash:${licenseKeyHash.slice(0, 24)}`;
  const email = (session.customer_details?.email || session.customer_email || "").trim().toLowerCase() || null;
  const customerId =
    typeof session.customer === "string"
      ? session.customer
      : session.customer?.id ?? null;
  const paymentIntentId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id ?? null;

  const [created] = await db
    .insert(desktopLicensesTable)
    .values({
      licenseKey: opaqueRecordId,
      licenseKeyHash,
      deviceId: null,
      email,
      stripeSessionId: session.id,
      stripeCustomerId: customerId,
      stripePaymentIntentId: paymentIntentId,
      status: "active",
      amountPaidCents: session.amount_total ?? 0,
    })
    .onConflictDoNothing()
    .returning();

  if (created) return { ...created, licenseKey: rawLicenseKey };

  const [reloaded] = await db
    .select()
    .from(desktopLicensesTable)
    .where(eq(desktopLicensesTable.stripeSessionId, sessionId))
    .limit(1);
  return reloaded && reloaded.status === "active" ? reloaded : null;
}

/**
 * Atomically claims one-time initial key delivery for an active session whose key has not
 * yet been delivered to the buyer (e.g., when Stripe's webhook fulfilled the session before
 * the buyer's browser landed on /api/stripe/success). Returns null if already delivered (NEW-1).
 */
export async function claimInitialLicenseDelivery(
  sessionId: string,
): Promise<{ licenseKey: string; email: string | null } | null> {
  const newRawKey = generateLicenseKey();
  const newHash = hashLicenseKey(newRawKey);
  const newOpaqueId = `hash:${newHash.slice(0, 24)}`;
  const [updated] = await db
    .update(desktopLicensesTable)
    .set({ licenseKey: newOpaqueId, licenseKeyHash: newHash, deliveredAt: new Date() })
    .where(
      and(
        eq(desktopLicensesTable.stripeSessionId, sessionId),
        eq(desktopLicensesTable.status, "active"),
        isNull(desktopLicensesTable.deliveredAt),
      ),
    )
    .returning({ email: desktopLicensesTable.email });
  if (!updated) return null;
  return { licenseKey: newRawKey, email: updated.email };
}

/**
 * Rotates the license key for an already-paid active session after proof-of-ownership
 * (checkout email + Stripe receipt/session ID) so PostgreSQL never needs plaintext keys (F14).
 */
export async function rotateLicenseKeyForSession(sessionId: string): Promise<{ licenseKey: string; email: string | null } | null> {
  const newRawKey = generateLicenseKey();
  const newHash = hashLicenseKey(newRawKey);
  const newOpaqueId = `hash:${newHash.slice(0, 24)}`;
  const [updated] = await db
    .update(desktopLicensesTable)
    .set({ licenseKey: newOpaqueId, licenseKeyHash: newHash, deliveredAt: new Date() })
    .where(
      and(
        eq(desktopLicensesTable.stripeSessionId, sessionId),
        eq(desktopLicensesTable.status, "active"),
      ),
    )
    .returning({ email: desktopLicensesTable.email });
  if (!updated) return null;
  return { licenseKey: newRawKey, email: updated.email };
}

/**
 * Idempotently revokes any active licenses linked to a refunded or disputed PaymentIntent.
 */
export async function revokeLicensesForPaymentIntent(
  paymentIntentId: string,
  reason: string,
): Promise<number> {
  if (!paymentIntentId) return 0;
  const updated = await db
    .update(desktopLicensesTable)
    .set({ status: "revoked", revokedAt: new Date() })
    .where(
      and(
        eq(desktopLicensesTable.stripePaymentIntentId, paymentIntentId),
        eq(desktopLicensesTable.status, "active"),
      ),
    )
    .returning({ licenseKey: desktopLicensesTable.licenseKey });

  if (updated.length > 0) {
    logger.info({ paymentIntentId, reason, count: updated.length }, "Revoked desktop license(s)");
  }
  return updated.length;
}

/**
 * Idempotently reinstates licenses when a dispute is closed and won (F24).
 */
export async function reinstateLicensesForPaymentIntent(
  paymentIntentId: string,
  reason: string,
): Promise<number> {
  if (!paymentIntentId) return 0;
  const updated = await db
    .update(desktopLicensesTable)
    .set({ status: "active", revokedAt: null })
    .where(
      and(
        eq(desktopLicensesTable.stripePaymentIntentId, paymentIntentId),
        eq(desktopLicensesTable.status, "revoked"),
      ),
    )
    .returning({ licenseKey: desktopLicensesTable.licenseKey });

  if (updated.length > 0) {
    logger.info({ paymentIntentId, reason, count: updated.length }, "Reinstated desktop license(s)");
  }
  return updated.length;
}

// 1. Get Desktop Product & Live Price from synced Stripe tables
router.get("/stripe/product", async (_req, res) => {
  const item = await getDesktopProductAndPrice();
  if (!item) {
    res.status(503).json({ error: "Desktop license product is temporarily unavailable." });
    return;
  }
  res.json(item);
});

// 2. Verify an active license key — strictly header-only (X-License-Key / Authorization: Bearer)
router.get("/stripe/license", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const key = extractLicenseKeyFromHeaders(req);

  if (!key || !LICENSE_KEY_REGEX.test(key)) {
    res.json({ licensed: false });
    return;
  }

  try {
    const keyHash = hashLicenseKey(key);
    const [lic] = await db
      .select({
        licenseKeyHash: desktopLicensesTable.licenseKeyHash,
        status: desktopLicensesTable.status,
        createdAt: desktopLicensesTable.createdAt,
      })
      .from(desktopLicensesTable)
      .where(
        and(
          eq(desktopLicensesTable.licenseKeyHash, keyHash),
          eq(desktopLicensesTable.status, "active"),
        ),
      )
      .limit(1);

    if (!lic) {
      res.json({ licensed: false });
      return;
    }

    res.json({
      licensed: true,
      licenseKey: key,
      createdAt: lic.createdAt,
    });
  } catch (err) {
    logger.error({ err }, "License status lookup failed");
    res.status(500).json({ error: "Unable to verify license right now." });
  }
});

// 3. Create Hosted Stripe Checkout Session for One-Time Desktop License
router.post("/stripe/checkout", async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const product = await getDesktopProductAndPrice();
    if (!product) {
      res.status(503).json({ error: "Checkout is temporarily unavailable." });
      return;
    }

    const baseUrl = getTrustedBaseUrl();
    const stripe = await getUncachableStripeClient();

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [{ price: product.priceId, quantity: 1 }],
      allow_promotion_codes: true,
      metadata: {
        sku: SKU,
        canonicalProductId: product.productId,
        canonicalPriceId: product.priceId,
      },
      success_url: `${baseUrl}/api/stripe/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${baseUrl}/`,
    });

    res.json({ url: session.url, sessionId: session.id });
  } catch (err) {
    logger.error({ err }, "Stripe checkout session creation failed");
    res.status(500).json({ error: "Could not start checkout right now." });
  }
});

// 4. Verify session programmatically — requires matching checkout email so a leaked cs_ ID alone cannot mint/disclose keys (F10)
router.post("/stripe/verify-session", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const sessionId = String(req.body?.sessionId || "").trim();
  const email = String(req.body?.email || "").trim().toLowerCase();
  if (!sessionId || !email || !email.includes("@")) {
    res.status(400).json({ error: "Both sessionId and checkout email are required." });
    return;
  }

  try {
    const lic = await mintOrGetLicenseForSession(sessionId);
    if (!lic || !lic.email || lic.email.toLowerCase() !== email) {
      res.status(402).json({ licensed: false, error: "Payment not completed or credentials did not match." });
      return;
    }
    // NEW-3: Never rotate/invalidate an already-delivered customer key during session verification.
    if (LICENSE_KEY_REGEX.test(lic.licenseKey)) {
      await db
        .update(desktopLicensesTable)
        .set({ deliveredAt: new Date() })
        .where(and(eq(desktopLicensesTable.stripeSessionId, sessionId), isNull(desktopLicensesTable.deliveredAt)));
      res.json({ licensed: true, licenseKey: lic.licenseKey });
      return;
    }
    if (!lic.deliveredAt) {
      const claimed = await claimInitialLicenseDelivery(sessionId);
      if (claimed) {
        res.json({ licensed: true, licenseKey: claimed.licenseKey });
        return;
      }
    }
    res.json({
      licensed: true,
      alreadyIssued: true,
    });
  } catch (err) {
    logger.error({ err }, "Stripe session verification failed");
    res.status(500).json({ error: "Verification failed." });
  }
});

// 4b. Proof-based License Recovery: requires BOTH checkout email AND Stripe receipt ID (cs_... or pi_...)
// Never leaks keys from email alone and never reveals whether an email exists.
router.post("/stripe/recover", recoverRateLimit, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const email = String(req.body?.email || "").trim().toLowerCase();
  const receiptId = String(req.body?.receiptId || "").trim();

  if (!email || !email.includes("@") || !receiptId) {
    res.status(400).json({
      recovered: false,
      error: "Enter both your checkout email and your Stripe session or payment ID (cs_... or pi_...).",
    });
    return;
  }

  const genericFailure = {
    recovered: false,
    error: "We could not match that email and Stripe receipt ID to an active license.",
  };

  try {
    const stripe = await getUncachableStripeClient();
    let matchedSessionId: string | null = null;

    if (/^cs_(test|live)_[a-zA-Z0-9]+$/.test(receiptId)) {
      const session = await stripe.checkout.sessions.retrieve(receiptId);
      const sessionEmail = (session.customer_details?.email || session.customer_email || "").trim().toLowerCase();
      if (sessionEmail && sessionEmail === email && session.payment_status === "paid") {
        matchedSessionId = session.id;
      }
    } else if (/^pi_[a-zA-Z0-9]+$/.test(receiptId)) {
      const sessions = await stripe.checkout.sessions.list({ payment_intent: receiptId, limit: 1 });
      const session = sessions.data[0];
      if (session) {
        const sessionEmail = (session.customer_details?.email || session.customer_email || "").trim().toLowerCase();
        if (sessionEmail && sessionEmail === email && session.payment_status === "paid") {
          matchedSessionId = session.id;
        }
      }
    }

    if (!matchedSessionId) {
      res.status(404).json(genericFailure);
      return;
    }

    const lic = await mintOrGetLicenseForSession(matchedSessionId);
    if (!lic) {
      res.status(404).json(genericFailure);
      return;
    }

    const rawKey = LICENSE_KEY_REGEX.test(lic.licenseKey)
      ? lic.licenseKey
      : (await rotateLicenseKeyForSession(matchedSessionId))?.licenseKey;
    if (!rawKey) {
      res.status(404).json(genericFailure);
      return;
    }

    res.json({
      recovered: true,
      licenseKey: rawKey,
    });
  } catch (err) {
    logger.error({ err }, "License recovery error");
    const stripeErr = err as { statusCode?: number; code?: string; type?: string } | null;
    if (stripeErr?.statusCode === 404 || stripeErr?.code === "resource_missing") {
      res.status(404).json(genericFailure);
      return;
    }
    if (stripeErr?.type?.startsWith("Stripe")) {
      res.status(502).json({
        error: "Stripe verification is temporarily unavailable. Please try again in a moment.",
      });
      return;
    }
    res.status(503).json({
      error: "License recovery service is temporarily unavailable. Please try again in a moment.",
    });
  }
});

// 5. Stripe Checkout Success Page — verifies payment, mints license key, unlocks via URL fragment (#key=...)
router.get("/stripe/success", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const sessionId = String(req.query.session_id || "").trim();
  if (!sessionId) {
    res.status(400).send("Missing Stripe session_id.");
    return;
  }

  try {
    const lic = await mintOrGetLicenseForSession(sessionId);
    if (!lic) {
      res.status(402).type("html").send(`<!DOCTYPE html>
<html><body style="background:#000;color:#fff;font-family:-apple-system,sans-serif;padding:48px;text-align:center;">
  <h1>Payment Not Completed</h1>
  <p style="color:#8E8E93;">Your payment could not be verified. Please return to Satoshi Watch and try again.</p>
</body></html>`);
      return;
    }

    let deliverableKey: string | null = null;
    if (LICENSE_KEY_REGEX.test(lic.licenseKey)) {
      deliverableKey = lic.licenseKey;
      await db
        .update(desktopLicensesTable)
        .set({ deliveredAt: new Date() })
        .where(and(eq(desktopLicensesTable.stripeSessionId, sessionId), isNull(desktopLicensesTable.deliveredAt)));
    } else if (!lic.deliveredAt) {
      // NEW-1: Webhook fulfilled before the buyer's browser reached /stripe/success — deliver once atomically.
      deliverableKey = (await claimInitialLicenseDelivery(sessionId))?.licenseKey ?? null;
    }

    if (!deliverableKey) {
      // Already delivered on initial visit — never re-expose any key from a bare session_id URL (F10 + F14)
      res.type("html").send(`<!DOCTYPE html>
<html><body style="background:#EDE9E8;color:#11232F;font-family:-apple-system,sans-serif;padding:48px;max-width:560px;margin:0 auto;text-align:center;">
  <h1 style="font-family:Georgia,serif;">License Already Issued</h1>
  <p style="color:#526470;line-height:1.6;">Your Satoshi Watch key was shown once after checkout and is stored only as a keyed hash on our server. To issue a fresh key, open the unlock screen and use key recovery with your checkout email and Stripe receipt ID.</p>
  <p style="margin-top:24px;"><a href="/" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#11232F;color:#fff;text-decoration:none;font-weight:600;">Return to Satoshi Watch</a></p>
</body></html>`);
      return;
    }
    const deliveredLic = { ...lic, licenseKey: deliverableKey };

    res.type("html").send(renderCheckoutSuccess(deliveredLic.licenseKey, res.locals.cspNonce));
  } catch (err) {
    logger.error({ err }, "Stripe success page verification failed");
    res.status(500).send("Verification failed. Please refresh or contact support.");
  }
});

router.get("/stripe/cancel", (_req, res) => {
  res.redirect(302, "/api/store");
});

export default router;

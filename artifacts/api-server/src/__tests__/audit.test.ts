import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, devicesTable, desktopLicensesTable, alertEventsTable, priceAlertsTable } from "@workspace/db";
import app from "../app";
import {
  DESKTOP_SKU,
  validateCheckoutSessionForFulfillment,
  type CheckoutSessionLike,
  type ExpectedDesktopProduct,
} from "../lib/stripeValidation";
import { applyLicenseLifecycleEvent } from "../lib/webhookHandlers";
import { fetchLiveSpotAndFee, runMonitorTick } from "../lib/alertMonitor";
import { runApplicationMigrations } from "../lib/migrations";
import { consumeRateLimitBucket } from "../lib/rateLimit";
import { computeCirculatingSupplyBtc } from "../routes/btc";

const CANONICAL_PRODUCT: ExpectedDesktopProduct = {
  productId: "prod_canonical_123",
  priceId: "price_canonical_2900",
  unitAmount: 2900,
  currency: "usd",
};

function makeBaseSession(overrides: Partial<CheckoutSessionLike> = {}): CheckoutSessionLike {
  return {
    id: "cs_test_valid123",
    payment_status: "paid",
    mode: "payment",
    currency: "usd",
    metadata: { sku: DESKTOP_SKU },
    amount_subtotal: 2900,
    amount_total: 2900,
    total_details: { amount_discount: 0, amount_tax: 0 },
    discounts: [],
    line_items: {
      data: [
        {
          quantity: 1,
          price: { id: "price_canonical_2900", product: "prod_canonical_123" },
        },
      ],
    },
    ...overrides,
  };
}

function assertInlineScriptsParse(html: string): void {
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length > 0, "Expected at least one inline script");
  for (const script of scripts) {
    assert.doesNotThrow(() => new Function(script[1]));
  }
}

describe("1. Stripe Checkout Fulfillment Validation", () => {
  it("accepts exact canonical price and quantity 1", () => {
    const res = validateCheckoutSessionForFulfillment(makeBaseSession(), CANONICAL_PRODUCT);
    assert.equal(res.valid, true);
  });

  it("rejects wrong price ID", () => {
    const res = validateCheckoutSessionForFulfillment(
      makeBaseSession({
        line_items: { data: [{ quantity: 1, price: { id: "price_other", product: "prod_other" } }] },
      }),
      CANONICAL_PRODUCT,
    );
    assert.equal(res.valid, false);
  });

  it("rejects same product with an alternative lower price ID", () => {
    const res = validateCheckoutSessionForFulfillment(
      makeBaseSession({
        line_items: {
          data: [{ quantity: 1, price: { id: "price_cheap_100", product: "prod_canonical_123" } }],
        },
      }),
      CANONICAL_PRODUCT,
    );
    assert.equal(res.valid, false);
  });

  it("rejects zero total without a Stripe discount record", () => {
    const res = validateCheckoutSessionForFulfillment(
      makeBaseSession({
        amount_total: 0,
        total_details: { amount_discount: 2900, amount_tax: 0 },
        discounts: [],
      }),
      CANONICAL_PRODUCT,
    );
    assert.equal(res.valid, false);
  });

  it("accepts legitimate partial discount with Stripe discount record", () => {
    const res = validateCheckoutSessionForFulfillment(
      makeBaseSession({
        amount_total: 1900,
        total_details: { amount_discount: 1000, amount_tax: 0 },
        discounts: [{ coupon: "co_10off" }],
      }),
      CANONICAL_PRODUCT,
    );
    assert.equal(res.valid, true);
  });

  it("accepts legitimate 100% discount with Stripe discount record", () => {
    const res = validateCheckoutSessionForFulfillment(
      makeBaseSession({
        amount_total: 0,
        total_details: { amount_discount: 2900, amount_tax: 0 },
        discounts: [{ promotion_code: "promo_free" }],
      }),
      CANONICAL_PRODUCT,
    );
    assert.equal(res.valid, true);
  });

  it("accepts valid taxed purchase where amount_total > unitAmount", () => {
    const res = validateCheckoutSessionForFulfillment(
      makeBaseSession({
        amount_subtotal: 2900,
        amount_total: 3161,
        total_details: { amount_discount: 0, amount_tax: 261 },
      }),
      CANONICAL_PRODUCT,
    );
    assert.equal(res.valid, true);
  });

  it("rejects quantity manipulation (quantity !== 1)", () => {
    const res = validateCheckoutSessionForFulfillment(
      makeBaseSession({
        line_items: {
          data: [{ quantity: 2, price: { id: "price_canonical_2900", product: "prod_canonical_123" } }],
        },
      }),
      CANONICAL_PRODUCT,
    );
    assert.equal(res.valid, false);
  });

  it("rejects multiple line items", () => {
    const res = validateCheckoutSessionForFulfillment(
      makeBaseSession({
        line_items: {
          data: [
            { quantity: 1, price: { id: "price_canonical_2900", product: "prod_canonical_123" } },
            { quantity: 1, price: { id: "price_extra", product: "prod_extra" } },
          ],
        },
      }),
      CANONICAL_PRODUCT,
    );
    assert.equal(res.valid, false);
  });
});

describe("2. Webhook Lifecycle Fulfillment & Revocation", () => {
  it("fulfills license on checkout.session.completed without visiting /success", async () => {
    const minted: string[] = [];
    const res = await applyLicenseLifecycleEvent(
      { type: "checkout.session.completed", data: { object: { id: "cs_test_webhook_1" } } },
      { mintForSession: async (id) => minted.push(id) },
    );
    assert.equal(res.action, "fulfilled");
    assert.deepEqual(minted, ["cs_test_webhook_1"]);
  });

  it("revokes license on full charge.refunded and charge.dispute.created, ignores missing-amount/partial refunds", async () => {
    const revoked: Array<{ pi: string; reason: string }> = [];
    const missingAmounts = await applyLicenseLifecycleEvent(
      { type: "charge.refunded", data: { object: { payment_intent: "pi_missing_amt" } } },
      { revokeForPaymentIntent: async (pi, reason) => { revoked.push({ pi, reason }); return 1; } },
    );
    const partialRefund = await applyLicenseLifecycleEvent(
      { type: "charge.refunded", data: { object: { payment_intent: "pi_partial", refunded: false, amount: 2900, amount_refunded: 1000 } } },
      { revokeForPaymentIntent: async (pi, reason) => { revoked.push({ pi, reason }); return 1; } },
    );
    const r1 = await applyLicenseLifecycleEvent(
      { type: "charge.refunded", data: { object: { payment_intent: "pi_refund_1", refunded: true, amount: 2900, amount_refunded: 2900 } } },
      { revokeForPaymentIntent: async (pi, reason) => { revoked.push({ pi, reason }); return 1; } },
    );
    const r2 = await applyLicenseLifecycleEvent(
      { type: "charge.dispute.created", data: { object: { payment_intent: "pi_dispute_2" } } },
      { revokeForPaymentIntent: async (pi, reason) => { revoked.push({ pi, reason }); return 1; } },
    );
    assert.equal(missingAmounts.action, "ignored");
    assert.equal(partialRefund.action, "ignored");
    assert.equal(r1.action, "revoked");
    assert.equal(r2.action, "revoked");
    assert.deepEqual(revoked, [
      { pi: "pi_refund_1", reason: "charge.refunded" },
      { pi: "pi_dispute_2", reason: "charge.dispute.created" },
    ]);
  });
});

describe("3. Alert Monitor Provider Timeout", () => {
  it("recovers cleanly when upstream market providers hang beyond timeout", async () => {
    const hangingFetch = ((_url: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      })) as unknown as typeof fetch;

    const start = Date.now();
    const res = await fetchLiveSpotAndFee(hangingFetch, 120);
    const elapsed = Date.now() - start;
    assert.equal(res.spotPrice, null);
    assert.equal(res.economyFee, null);
    assert.ok(elapsed < 1500, `Expected quick abort, took ${elapsed}ms`);
  });
});

describe("4. Exact Circulating Supply", () => {
  it("preserves exact fractional BTC in current 3.125 BTC subsidy era", () => {
    // 4 full epochs = 210,000 * (50 + 25 + 12.5 + 6.25) = 19,687,500 BTC
    // + 1 block in epoch 4 = 19,687,503.125 BTC
    const supply = computeCirculatingSupplyBtc(840_001);
    assert.equal(supply, 19_687_503.125);
  });
});

describe("5. Live Express + PostgreSQL Integration (Sync Concurrency, Header-Only License & Download)", () => {
  it("enforces hashed 128-bit recovery, atomic concurrent restore, sync revision conflicts, and header-only license/download", async () => {
    await runApplicationMigrations();
    await runApplicationMigrations();
    const server = await new Promise<import("node:http").Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const base = `http://127.0.0.1:${port}`;
    const testDeviceId = `testdev_${crypto.randomBytes(6).toString("hex")}`;
    const testLicenseKey = `SW-PRO-TEST-${crypto.randomBytes(2).toString("hex").toUpperCase()}-ABCD`;
    const testSessionId = `cs_test_${crypto.randomBytes(8).toString("hex")}`;

    try {
      const storeResponse = await fetch(`${base}/api/store`);
      assert.equal(storeResponse.status, 200);
      const csp = storeResponse.headers.get("content-security-policy") ?? "";
      const nonce = csp.match(/script-src 'self' 'nonce-([^']+)'/)?.[1];
      assert.ok(nonce, "Store CSP must provide a per-response script nonce");
      const storeHtml = await storeResponse.text();
      assert.ok(storeHtml.includes(`<script nonce="${nonce}">`));
      assertInlineScriptsParse(storeHtml);
      const cancel = await fetch(`${base}/api/stripe/cancel`, { redirect: "manual" });
      assert.equal(cancel.status, 302);
      assert.equal(cancel.headers.get("location"), "/api/store");

      // A. Register device -> receives 128-bit recovery code; DB stores hash only (recoveryCode is NULL)
      const regRes = await fetch(`${base}/api/sync/register`, {
        method: "POST",
        headers: { "X-Device-Id": testDeviceId },
      });
      assert.equal(regRes.status, 201);
      const reg = (await regRes.json()) as { deviceSecret: string; recoveryCode: string; revision: number };
      assert.match(reg.recoveryCode, /^SW(?:-[A-F0-9]{4}){8}$/);
      assert.equal(reg.revision, 1);

      const [dbDev] = await db.select().from(devicesTable).where(eq(devicesTable.deviceId, testDeviceId)).limit(1);
      assert.equal(dbDev.recoveryCode, null);
      assert.ok(dbDev.recoveryCodeHash && dbDev.recoveryCodeHash.length === 64);

      // B. Sync optimistic concurrency: valid baseRevision succeeds, stale baseRevision returns 409
      const putOk = await fetch(`${base}/api/sync/state`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-Device-Id": testDeviceId,
          "X-Device-Secret": reg.deviceSecret,
        },
        body: JSON.stringify({ baseRevision: 1, fiatCurrency: "EUR" }),
      });
      assert.equal(putOk.status, 200);
      const putJson = (await putOk.json()) as { revision: number };
      assert.equal(putJson.revision, 2);

      const putStale = await fetch(`${base}/api/sync/state`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-Device-Id": testDeviceId,
          "X-Device-Secret": reg.deviceSecret,
        },
        body: JSON.stringify({ baseRevision: 1, fiatCurrency: "GBP" }),
      });
      assert.equal(putStale.status, 409);

      // C. Two concurrent restore calls with the same recovery code -> EXACTLY ONE succeeds (200), one fails (404)
      const [r1, r2] = await Promise.all([
        fetch(`${base}/api/sync/restore`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ recoveryCode: reg.recoveryCode }),
        }),
        fetch(`${base}/api/sync/restore`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ recoveryCode: reg.recoveryCode }),
        }),
      ]);
      const statuses = [r1.status, r2.status].sort();
      assert.deepEqual(statuses, [200, 404]);
      const successfulRestore = r1.status === 200 ? r1 : r2;
      const restored = await successfulRestore.json() as { deviceSecret: string };
      assert.ok(restored.deviceSecret);

      const oldSecretWrite = await fetch(`${base}/api/sync/state`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-Device-Id": testDeviceId,
          "X-Device-Secret": reg.deviceSecret,
        },
        body: JSON.stringify({ baseRevision: 2, fiatCurrency: "USD" }),
      });
      assert.equal(oldSecretWrite.status, 401);

      // D. Header-only hashed license verification & desktop download (query string ?key= is rejected, zero raw keys in DB)
      const { hashLicenseKey } = await import("../lib/requireLicense");
      const hashedTestKey = hashLicenseKey(testLicenseKey);
      const opaqueLicenseId = `hash:${hashedTestKey.slice(0, 24)}`;
      await db.insert(desktopLicensesTable).values({
        licenseKey: opaqueLicenseId,
        licenseKeyHash: hashedTestKey,
        stripeSessionId: testSessionId,
        status: "active",
        amountPaidCents: 2900,
      });

      const [storedRow] = await db
        .select({ licenseKey: desktopLicensesTable.licenseKey, licenseKeyHash: desktopLicensesTable.licenseKeyHash })
        .from(desktopLicensesTable)
        .where(eq(desktopLicensesTable.stripeSessionId, testSessionId))
        .limit(1);
      assert.ok(storedRow && !storedRow.licenseKey.startsWith("SW-PRO-"), "Database must never store raw license keys");
      assert.equal(storedRow.licenseKeyHash, hashedTestKey);

      const licQuery = await fetch(`${base}/api/stripe/license?key=${testLicenseKey}`).then((r) => r.json()) as { licensed: boolean };
      assert.equal(licQuery.licensed, false);

      const licHeader = await fetch(`${base}/api/stripe/license`, {
        headers: { "X-License-Key": testLicenseKey },
      }).then((r) => r.json()) as { licensed: boolean };
      assert.equal(licHeader.licensed, true);

      // First /stripe/success visit after webhook fulfillment (delivered_at IS NULL) atomically delivers a live key (NEW-1)
      const firstSuccess = await fetch(`${base}/api/stripe/success?session_id=${testSessionId}`);
      assert.equal(firstSuccess.status, 200);
      assert.equal(firstSuccess.headers.get("cache-control"), "no-store");
      const firstHtml = await firstSuccess.text();
      const deliveredMatch = firstHtml.match(/SW-PRO-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/);
      assert.ok(deliveredMatch, "First success visit after webhook fulfillment must deliver a live license key");
      const activeLicenseKey = deliveredMatch[0];

      // Second /stripe/success visit must NEVER re-expose any key from a bare session_id URL
      const repeatSuccess = await fetch(`${base}/api/stripe/success?session_id=${testSessionId}`);
      assert.equal(repeatSuccess.status, 200);
      assert.equal(repeatSuccess.headers.get("cache-control"), "no-store");
      const repeatHtml = await repeatSuccess.text();
      assert.ok(!repeatHtml.includes(activeLicenseKey), "Success page must not expose raw key on repeat lookup");
      assert.ok(repeatHtml.includes("License Already Issued"), "Repeat success lookup should show recovery guidance");
      const { renderCheckoutSuccess } = await import("../routes/successPage");
      assertInlineScriptsParse(renderCheckoutSuccess(activeLicenseKey, "test-nonce"));

      const dlNoHeader = await fetch(`${base}/api/download/desktop?key=${activeLicenseKey}`);
      assert.equal(dlNoHeader.status, 402);

      const dlWithHeader = await fetch(`${base}/api/download/desktop`, {
        headers: { "X-License-Key": activeLicenseKey },
      });
      assert.equal(dlWithHeader.status, 200);
      const buf = await dlWithHeader.arrayBuffer();
      assert.ok(buf.byteLength > 1000, "Expected non-empty desktop ZIP");

      // E. Server-gated Pro tax-disposal compute API (402 without license, 200 with valid X-License-Key)
      const taxBody = JSON.stringify({
        entries: [
          { id: "l1", label: "2024", date: "2024-01-01", btc: 1, priceUsd: 100_000 },
        ],
        spotPrice: 80_000,
        method: "HIFO",
        disposeBtc: 0.5,
        marginalRate: 0.24,
      });
      const proUnauth = await fetch(`${base}/api/pro/tax-disposal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: taxBody,
      });
      assert.equal(proUnauth.status, 402);

      const proAuth = await fetch(`${base}/api/pro/tax-disposal`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-License-Key": activeLicenseKey },
        body: taxBody,
      });
      assert.equal(proAuth.status, 200);
      const proResult = (await proAuth.json()) as { netGainLossUsd: number; ordinaryIncomeCapApplied: boolean };
      assert.equal(proResult.netGainLossUsd, -10_000);
      assert.equal(proResult.ordinaryIncomeCapApplied, true);

      // F. Shared PostgreSQL rate limiter enforces bucket limit atomically
      const rlKey = `test-rl-${crypto.randomBytes(6).toString("hex")}`;
      const c1 = await consumeRateLimitBucket(rlKey, 60_000, 2);
      const c2 = await consumeRateLimitBucket(rlKey, 60_000, 2);
      const c3 = await consumeRateLimitBucket(rlKey, 60_000, 2);
      assert.equal(c1.allowed, true);
      assert.equal(c2.allowed, true);
      assert.equal(c3.allowed, false);
    } finally {
      await db.delete(devicesTable).where(eq(devicesTable.deviceId, testDeviceId)).catch(() => {});
      await db.delete(desktopLicensesTable).where(eq(desktopLicensesTable.stripeSessionId, testSessionId)).catch(() => {});
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});


describe("6. Web/desktop alert event recording", () => {
  it("claims a matching alert once and records its event transactionally", async () => {
    await runApplicationMigrations();
    const suffix = crypto.randomBytes(6).toString("hex");
    const deviceId = `testalert_${suffix}`;
    const alertId = `${deviceId}:alert-${suffix}`;
    const now = Date.now();
    const provider = async () => ({ spotPrice: 82_000, economyFee: null });
    try {
      await db.insert(devicesTable).values({ deviceId, secretHash: "test-only", feeAlertEnabled: false });
      await db.insert(priceAlertsTable).values({
        id: alertId, deviceId, targetPrice: 80_000, direction: "above", strategy: "Test",
        note: "Web/desktop alert", enabled: true, createdAt: now,
      });

      await runMonitorTick(provider);
      await runMonitorTick(provider);

      const [alert] = await db.select().from(priceAlertsTable).where(eq(priceAlertsTable.id, alertId));
      const events = await db.select().from(alertEventsTable).where(and(
        eq(alertEventsTable.deviceId, deviceId), eq(alertEventsTable.targetId, alertId),
      ));
      assert.equal(alert.enabled, false);
      assert.ok(alert.triggeredAt !== null);
      assert.equal(events.length, 1);
      assert.equal(events[0].triggeredPrice, 82_000);
      assert.equal(events[0].note, "Web/desktop alert");
    } finally {
      await db.delete(devicesTable).where(eq(devicesTable.deviceId, deviceId)).catch(() => {});
    }
  });
});

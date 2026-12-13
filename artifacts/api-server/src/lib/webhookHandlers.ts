import { getStripeSync } from "./stripeClient";
import {
  mintOrGetLicenseForSession,
  reinstateLicensesForPaymentIntent,
  revokeLicensesForPaymentIntent,
} from "../routes/stripe";
import { logger } from "./logger";

interface StripeWebhookEventLike {
  type?: string;
  data?: {
    object?: {
      id?: string;
      payment_intent?: string | { id?: string } | null;
      payment_status?: string;
      status?: string;
      refunded?: boolean;
      amount?: number;
      amount_refunded?: number;
    };
  };
}

function extractPaymentIntentId(
  raw: string | { id?: string } | null | undefined,
): string | null {
  if (typeof raw === "string" && raw.length > 0) return raw;
  if (raw && typeof raw === "object" && typeof raw.id === "string" && raw.id.length > 0) {
    return raw.id;
  }
  return null;
}

/**
 * Application-level idempotent lifecycle dispatcher for verified Stripe webhook events.
 * Exported so unit/integration tests can verify checkout fulfillment and refund/dispute revocation directly.
 */
export async function applyLicenseLifecycleEvent(
  event: StripeWebhookEventLike,
  deps: {
    mintForSession?: (sessionId: string) => Promise<unknown>;
    revokeForPaymentIntent?: (paymentIntentId: string, reason: string) => Promise<number>;
    reinstateForPaymentIntent?: (paymentIntentId: string, reason: string) => Promise<number>;
  } = {},
): Promise<{ action: "fulfilled" | "revoked" | "reinstated" | "ignored" }> {
  const mintForSession = deps.mintForSession ?? mintOrGetLicenseForSession;
  const revokeForPaymentIntent = deps.revokeForPaymentIntent ?? revokeLicensesForPaymentIntent;
  const reinstateForPaymentIntent = deps.reinstateForPaymentIntent ?? reinstateLicensesForPaymentIntent;

  const type = event.type || "";
  const obj = event.data?.object;
  if (!obj) return { action: "ignored" };

  if (
    (type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") &&
    obj.id
  ) {
    await mintForSession(obj.id);
    return { action: "fulfilled" };
  }

  if (type === "charge.refunded") {
    const hasValidAmounts =
      typeof obj.amount === "number" &&
      typeof obj.amount_refunded === "number" &&
      obj.amount > 0;
    const isFullRefund =
      (hasValidAmounts && (obj.amount_refunded as number) >= (obj.amount as number)) ||
      (obj.refunded === true && (!hasValidAmounts || (obj.amount_refunded as number) >= (obj.amount as number)));
    const pi = extractPaymentIntentId(obj.payment_intent);
    if (pi && isFullRefund) {
      await revokeForPaymentIntent(pi, type);
      return { action: "revoked" };
    }
    return { action: "ignored" };
  }

  if (type === "charge.dispute.created" || type === "charge.dispute.funds_withdrawn") {
    const pi = extractPaymentIntentId(obj.payment_intent);
    if (pi) {
      await revokeForPaymentIntent(pi, type);
      return { action: "revoked" };
    }
  }

  if (type === "charge.dispute.closed" && obj.status === "won") {
    const pi = extractPaymentIntentId(obj.payment_intent);
    if (pi) {
      await reinstateForPaymentIntent(pi, type);
      return { action: "reinstated" };
    }
  }

  return { action: "ignored" };
}

export class WebhookHandlers {
  static async processWebhook(payload: Buffer, signature: string): Promise<void> {
    if (!Buffer.isBuffer(payload)) {
      throw new Error(
        "STRIPE WEBHOOK ERROR: Payload must be a Buffer. Ensure webhook route is registered BEFORE app.use(express.json()).",
      );
    }

    // 1. Verify webhook signature & sync raw Stripe entities into PostgreSQL stripe.* schema
    const sync = await getStripeSync();
    await sync.processWebhook(payload, signature);

    // 2. Signature is now cryptographically verified — apply idempotent license fulfillment / revocation
    try {
      const event = JSON.parse(payload.toString("utf8")) as StripeWebhookEventLike;
      await applyLicenseLifecycleEvent(event);
    } catch (err) {
      logger.error({ err }, "License lifecycle webhook processing failed");
      throw err;
    }
  }
}

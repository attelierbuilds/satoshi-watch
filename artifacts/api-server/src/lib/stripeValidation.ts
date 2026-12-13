export const DESKTOP_SKU = "satoshi-watch-desktop";

export interface ExpectedDesktopProduct {
  productId: string;
  priceId: string;
  unitAmount: number;
  currency: string;
}

export interface CheckoutSessionLike {
  id: string;
  payment_status?: string | null;
  mode?: string | null;
  currency?: string | null;
  metadata?: Record<string, string | null | undefined> | null;
  amount_subtotal?: number | null;
  amount_total?: number | null;
  total_details?: {
    amount_discount?: number | null;
    amount_tax?: number | null;
  } | null;
  discounts?: Array<unknown> | null;
  line_items?: {
    data?: Array<{
      quantity?: number | null;
      price?: {
        id?: string | null;
        product?: string | { id?: string | null } | null;
      } | null;
    }>;
  } | null;
}

export interface FulfillmentValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Strict Stripe Checkout Session fulfillment contract:
 * 1. payment_status === "paid" & mode === "payment"
 * 2. metadata.sku === "satoshi-watch-desktop"
 * 3. currency matches canonical product currency
 * 4. Exactly 1 line item with exact priceId and quantity === 1
 * 5. Explicit pricing math:
 *    - amount_subtotal === expected.unitAmount
 *    - amount_discount >= 0 && <= amount_subtotal
 *    - if amount_discount > 0, explicit Stripe discount object must be present
 *    - amount_tax >= 0 (supports taxed totals > unitAmount)
 *    - amount_total === amount_subtotal - amount_discount + amount_tax
 */
export function validateCheckoutSessionForFulfillment(
  session: CheckoutSessionLike,
  expected: ExpectedDesktopProduct | ExpectedDesktopProduct[],
): FulfillmentValidationResult {
  if (session.payment_status !== "paid") {
    return { valid: false, reason: "Session is not paid" };
  }
  if (session.mode !== "payment") {
    return { valid: false, reason: "Invalid checkout mode" };
  }
  if (session.metadata?.sku !== DESKTOP_SKU) {
    return { valid: false, reason: "Missing or mismatched SKU metadata" };
  }

  const lineItems = session.line_items?.data ?? [];
  if (lineItems.length !== 1) {
    return { valid: false, reason: "Expected exactly one line item" };
  }

  const item = lineItems[0];
  const allowlist = Array.isArray(expected) ? expected : [expected];
  const matched = allowlist.find((candidate) => item?.price?.id === candidate.priceId);
  if (!item?.price || !matched) {
    return { valid: false, reason: "Price ID does not match canonical price" };
  }
  if (
    session.metadata?.canonicalPriceId &&
    session.metadata.canonicalPriceId !== item.price.id
  ) {
    return { valid: false, reason: "Price ID does not match checkout contract" };
  }
  if ((session.currency || "").toLowerCase() !== matched.currency.toLowerCase()) {
    return { valid: false, reason: "Currency mismatch" };
  }
  if (item.quantity !== 1) {
    return { valid: false, reason: "Quantity must be exactly 1" };
  }

  const subtotal = session.amount_subtotal;
  const total = session.amount_total;
  const discount = session.total_details?.amount_discount ?? 0;
  const tax = session.total_details?.amount_tax ?? 0;

  if (subtotal == null || total == null) {
    return { valid: false, reason: "Missing subtotal or total" };
  }
  if (subtotal !== matched.unitAmount) {
    return { valid: false, reason: "Subtotal does not match canonical unit amount" };
  }
  if (discount < 0 || discount > subtotal) {
    return { valid: false, reason: "Invalid discount amount" };
  }
  if (discount > 0 && (!Array.isArray(session.discounts) || session.discounts.length === 0)) {
    return { valid: false, reason: "Unattributed discount without Stripe discount record" };
  }
  if (tax < 0) {
    return { valid: false, reason: "Invalid negative tax" };
  }

  const expectedTotal = subtotal - discount + tax;
  if (total !== expectedTotal) {
    return { valid: false, reason: "Total does not equal subtotal - discount + tax" };
  }

  return { valid: true };
}

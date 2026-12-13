import { getUncachableStripeClient } from "./stripeClient";

async function seedProducts() {
  const stripe = await getUncachableStripeClient();
  const productName = "Satoshi Watch Desktop";

  const existing = await stripe.products.search({
    query: `name:'${productName}' AND active:'true'`,
  });

  if (existing.data.length > 0) {
    const prod = existing.data[0];
    const prices = await stripe.prices.list({ product: prod.id, active: true, limit: 5 });
    console.log("Product already exists:", prod.id, "price:", prices.data[0]?.id);
    return;
  }

  const product = await stripe.products.create({
    name: productName,
    description:
      "Lifetime Desktop App license (macOS, Windows, Linux) with live menu-bar Bitcoin ticker, 24/7 server-side alerts, and Wash Sale tax-loss harvesting.",
    metadata: {
      sku: "satoshi-watch-desktop",
      kind: "desktop_download",
    },
  });

  const price = await stripe.prices.create({
    product: product.id,
    unit_amount: 2900, // $29.00 one-time
    currency: "usd",
    metadata: {
      sku: "satoshi-watch-desktop",
      tier: "lifetime",
    },
  });

  console.log("Created product:", product.id, "price:", price.id, "$29.00 one-time");
}

seedProducts().catch((err) => {
  console.error("Failed to seed Stripe product:", err);
  process.exit(1);
});

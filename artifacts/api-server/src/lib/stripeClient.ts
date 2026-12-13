import Stripe from "stripe";
import { StripeSync } from "stripe-replit-sync";
import { ReplitConnectors } from "@replit/connectors-sdk";

async function getStripeCredentials(): Promise<{
  secretKey: string;
  publishableKey?: string;
  webhookSecret?: string;
}> {
  // Support standard environment-provided Stripe keys for non-Replit deployments (F9)
  const envSecret = process.env.STRIPE_SECRET_KEY?.trim();
  if (envSecret) {
    return {
      secretKey: envSecret,
      publishableKey: process.env.STRIPE_PUBLISHABLE_KEY?.trim() || undefined,
      webhookSecret: process.env.STRIPE_WEBHOOK_SECRET?.trim() || undefined,
    };
  }

  const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;

  if (!hostname) {
    throw new Error(
      "Stripe credentials not configured. Set STRIPE_SECRET_KEY or connect Stripe via Replit Integrations.",
    );
  }

  const headers = await new ReplitConnectors().getProxyHeaders("stripe");

  const resp = await fetch(
    `https://${hostname}/api/v2/connection?include_secrets=true&connector_names=stripe`,
    {
      headers,
      signal: AbortSignal.timeout(10_000),
    },
  );

  if (!resp.ok) {
    throw new Error(
      `Failed to fetch Stripe credentials: ${resp.status} ${resp.statusText}`,
    );
  }

  const data = (await resp.json()) as {
    items?: Array<{
      settings?: {
        secret?: string;
        secret_key?: string;
        publishable?: string;
        publishable_key?: string;
        webhook_secret?: string;
      };
    }>;
  };
  const settings = data.items?.[0]?.settings;

  const secretKey = settings?.secret ?? settings?.secret_key;
  if (!secretKey) {
    throw new Error(
      "Stripe integration not connected or missing secret key. Connect Stripe via the Integrations tab first.",
    );
  }

  return {
    secretKey,
    publishableKey: settings?.publishable ?? settings?.publishable_key,
    webhookSecret: settings?.webhook_secret,
  };
}

export async function getStripePublishableKey(): Promise<string | null> {
  const { publishableKey } = await getStripeCredentials();
  return publishableKey ?? null;
}

export async function getUncachableStripeClient(): Promise<Stripe> {
  const { secretKey } = await getStripeCredentials();
  return new Stripe(secretKey, {
    apiVersion: "2026-03-25.dahlia" as Stripe.LatestApiVersion,
  });
}

export async function getStripeSync(): Promise<StripeSync> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL environment variable is required");
  }

  const { secretKey, webhookSecret } = await getStripeCredentials();
  if (process.env.STRIPE_SECRET_KEY?.trim() && !webhookSecret) {
    throw new Error(
      "STRIPE_WEBHOOK_SECRET is required when STRIPE_SECRET_KEY is configured outside Replit.",
    );
  }
  return new StripeSync({
    poolConfig: { connectionString: databaseUrl },
    stripeSecretKey: secretKey,
    ...(webhookSecret ? { stripeWebhookSecret: webhookSecret } : {}),
  });
}

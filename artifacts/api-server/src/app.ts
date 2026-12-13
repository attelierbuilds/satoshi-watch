import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { WebhookHandlers } from "./lib/webhookHandlers";
import { createSharedRateLimiter } from "./lib/rateLimit";

const app: Express = express();

// Trust proxy hops explicitly from topology config (F11): 1 on Replit, configurable via TRUST_PROXY_HOPS, false otherwise
const rawProxyHops = process.env.TRUST_PROXY_HOPS?.trim();
if (rawProxyHops !== undefined && rawProxyHops !== "") {
  const hops = Number(rawProxyHops);
  app.set("trust proxy", Number.isInteger(hops) && hops > 0 ? hops : false);
} else {
  app.set("trust proxy", process.env.REPL_ID ? 1 : false);
}

// Production security headers
app.disable("x-powered-by");
app.use((_req, res, next) => {
  const cspNonce = crypto.randomBytes(18).toString("base64");
  res.locals.cspNonce = cspNonce;
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Content-Security-Policy", [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    `script-src 'self' 'nonce-${cspNonce}'`,
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
  ].join("; "));
  next();
});

// CRITICAL: Stripe webhook MUST be registered BEFORE express.json() so req.body stays a raw Buffer
app.post(
  "/api/stripe/webhook",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    const signature = req.headers["stripe-signature"];
    if (!signature) {
      res.status(400).json({ error: "Missing stripe-signature" });
      return;
    }
    try {
      const sig = Array.isArray(signature) ? signature[0] : signature;
      await WebhookHandlers.processWebhook(req.body as Buffer, sig);
      res.status(200).json({ received: true });
    } catch (err) {
      logger.error({ err }, "Stripe webhook processing error");
      res.status(400).json({ error: "Webhook processing error" });
    }
  },
);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

// Origin-aware CORS policy: allow configured app origins + same-origin requests (no origin header)
const configuredOrigins = new Set<string>(
  [
    process.env.APP_BASE_URL,
    ...(process.env.REPLIT_DOMAINS?.split(",").map((d) => `https://${d.trim()}`) ?? []),
    process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN.trim()}` : undefined,
  ].filter((v): v is string => Boolean(v)),
);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (configuredOrigins.has(origin)) {
        return callback(null, true);
      }
      if (
        process.env.NODE_ENV !== "production" &&
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
      ) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-License-Key", "X-Device-Id", "X-Device-Secret"],
  }),
);

app.use(express.json({ limit: "256kb" }));
app.use(express.urlencoded({ extended: true, limit: "256kb" }));

// Shared PostgreSQL-backed rate limiters (consistent across Autoscale replicas + per-account/device throttling)
app.use(
  "/api/stripe/recover",
  createSharedRateLimiter({
    namespace: "stripe-recover",
    windowMs: 60_000,
    max: 5,
    message: "Too many recovery attempts. Please wait a minute.",
    secondaryKey: (req) => (typeof req.body?.email === "string" ? req.body.email : null),
  }),
);
app.use(
  "/api/stripe/license",
  createSharedRateLimiter({
    namespace: "stripe-license",
    windowMs: 60_000,
    max: 30,
    message: "Too many license checks. Please wait a minute.",
  }),
);
app.use(
  "/api/stripe/checkout",
  createSharedRateLimiter({
    namespace: "stripe-checkout",
    windowMs: 60_000,
    max: 10,
    message: "Too many checkout requests. Please wait a minute.",
  }),
);
app.use(
  "/api/stripe/verify-session",
  createSharedRateLimiter({
    namespace: "stripe-verify",
    windowMs: 60_000,
    max: 15,
    message: "Too many verification requests. Please wait a minute.",
  }),
);
app.use(
  "/api/download/desktop",
  createSharedRateLimiter({
    namespace: "download-desktop",
    windowMs: 60_000,
    max: 10,
    message: "Too many download requests. Please wait a minute.",
  }),
);
app.use(
  "/api/pro",
  createSharedRateLimiter({
    namespace: "licensed-pro",
    windowMs: 60_000,
    max: 60,
    message: "Too many calculation requests. Please wait a minute.",
    secondaryKey: (req) => req.header("x-license-key") || null,
  }),
);
app.use(
  "/api/sync",
  createSharedRateLimiter({
    namespace: "sync",
    windowMs: 60_000,
    max: 60,
    message: "Too many sync requests. Please wait a minute.",
    secondaryKey: (req) => req.header("x-device-id") || null,
  }),
);

app.use(
  "/api/stripe/product",
  createSharedRateLimiter({
    namespace: "stripe-product",
    windowMs: 60_000,
    max: 60,
    message: "Too many product requests. Please wait a minute.",
  }),
);
app.use(
  "/api/readyz",
  createSharedRateLimiter({
    namespace: "readyz",
    windowMs: 60_000,
    max: 60,
    message: "Too many readiness probes. Please wait a minute.",
  }),
);
app.use(
  "/api/legal/support",
  createSharedRateLimiter({
    namespace: "legal-support",
    windowMs: 60_000,
    max: 5,
    message: "Too many support requests. Please wait a minute.",
  }),
);

app.use("/api", router);

const canonicalOrigin =
  process.env.APP_BASE_URL?.trim().replace(/\/+$/, "") ||
  (process.env.REPLIT_DOMAINS?.split(",")[0]?.trim()
    ? `https://${process.env.REPLIT_DOMAINS.split(",")[0].trim()}`
    : "https://satoshiwatch.download");

app.get("/robots.txt", (_req, res) => {
  res.type("text/plain").send(
    `User-agent: *\nAllow: /\nDisallow: /api/stripe/\nDisallow: /api/sync/\nDisallow: /api/pro/\nSitemap: ${canonicalOrigin}/sitemap.xml\n`,
  );
});

app.get("/sitemap.xml", (_req, res) => {
  const urls = ["/", "/signals", "/stack", "/alerts", "/api/legal/privacy", "/api/legal/terms", "/api/legal/support"];
  const body = urls
    .map((u) => `  <url><loc>${canonicalOrigin}${u}</loc></url>`)
    .join("\n");
  res.type("application/xml").send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`,
  );
});

// Serve the built React/PWA client from the same origin as the API. This keeps
// credentials in headers/fragments, avoids development CORS proxies, and makes
// direct routes such as /stack work after a refresh.
const here = path.dirname(fileURLToPath(import.meta.url));
const webCandidates = [
  path.resolve(here, "public"),
  path.resolve(process.cwd(), "artifacts/satoshi-watch/dist/public"),
  path.resolve(process.cwd(), "../satoshi-watch/dist/public"),
  path.resolve(process.cwd(), "dist/public"),
];
const webRoot = webCandidates.find((candidate) => fs.existsSync(path.join(candidate, "index.html")));
if (webRoot) {
  app.use(express.static(webRoot, {
    index: false,
    setHeaders(res, filePath) {
      if (filePath.endsWith("sw.js") || filePath.endsWith("manifest.webmanifest")) {
        res.setHeader("Cache-Control", "no-cache");
      } else if (/[/\\]assets[/\\]/.test(filePath)) {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      }
    },
  }));
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path.startsWith("/api/") || !req.accepts("html")) {
      next();
      return;
    }
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile("index.html", { root: webRoot });
  });
}

// Clean JSON error handler — never leaks stack traces or internal details
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  logger.error({ err }, "Unhandled server error");
  res.status(500).json({ error: "Internal server error" });
});

export default app;

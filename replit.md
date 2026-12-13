# Satoshi Watch

Non-custodial Bitcoin market, UTXO, mempool, alert, and lot-level disposal planning for web and desktop. It never requests wallet keys, seed phrases, custody, or transaction-signing permission.

## Run locally

Use Node.js 24 and pnpm 10.

```bash
pnpm install --frozen-lockfile
export DATABASE_URL="postgresql://user:password@127.0.0.1:5432/satoshi_watch"
export SESSION_SECRET="replace-with-a-random-secret-of-at-least-32-characters"
export PORT="5000"
export APP_BASE_URL="https://your-controlled-domain.example"
export SUPPORT_EMAIL="support@your-controlled-domain.example"
pnpm build
pnpm --filter @workspace/api-server run start
```

Open `http://localhost:5000`. The API serves the built React/PWA client and same-origin API, including direct routes such as `/stack`. For frontend development, Vite defaults to port `5173`; set `BASE_PATH` only when deploying under a different base. Never commit real environment files or credentials.

## Verify and build

```bash
pnpm typecheck
pnpm test
pnpm build
cd generated-artifacts && sha256sum -c satoshi-watch-desktop.zip.sha256 && cd ..
```

`pnpm test` starts a disposable embedded PostgreSQL database when `DATABASE_URL` is absent. CI uses PostgreSQL 17. Tests cover Stripe fulfillment and revocation, migration reruns, recovery rotation, sync conflicts, header-only licensing, downloads, transactional web/desktop alert recording, and the shared tax engine.

Regenerate clients after changing the OpenAPI contract:

```bash
pnpm --filter @workspace/api-spec run codegen
```

CI rejects generated-client drift.

## Production configuration

Required before startup:

- `DATABASE_URL`: PostgreSQL connection string.
- `PORT`: API listening port.
- `SESSION_SECRET`: random secret of at least 32 characters, used as the keyed-hash pepper for device secrets and recovery codes. There is no fallback to the database URL or a built-in value. Rotating it invalidates existing device credentials, so back it up and rotate it only with a recovery plan.

Required for public checkout and support:

- `APP_BASE_URL`: canonical public HTTPS origin without a path or embedded credentials. Stripe redirects never trust request Host headers. On Replit, `REPLIT_DOMAINS` can provide the deployment domain instead.
- `SUPPORT_EMAIL`: validated direct support channel shown on the support page.
- Connect Stripe through the Replit integration. `REPLIT_CONNECTORS_HOSTNAME` and connector credentials are supplied by that integration; never accept secret keys from clients.
- Configure the active Stripe product with metadata `sku: satoshi-watch-desktop` and one canonical active price. Fulfillment verifies payment, product, price, quantity, currency, discounts, tax, and payment mode before minting a license.

Application SQL migrations run transactionally before the server listens, using an advisory lock and checksum ledger. Never edit an applied migration; add a numbered file under `lib/db/migrations/`. `MIGRATIONS_DIR` is an optional packaged-deployment override. API builds include `dist/migrations`.

## Desktop release configuration

The unlocked web app is independent of desktop artifact publication. Native installers are never silently replaced with source code.

Set only artifacts actually published:

- `DESKTOP_DOWNLOAD_MAC_ARM64`
- `DESKTOP_DOWNLOAD_MAC_X64`
- `DESKTOP_DOWNLOAD_WIN_X64`
- `DESKTOP_DOWNLOAD_LINUX_X64`

Each accepts an HTTPS URL without embedded credentials or an existing local file path. `DESKTOP_ARTIFACT_PATH` optionally overrides the generated source ZIP. Local development discovers `generated-artifacts/satoshi-watch-desktop.zip` after `pnpm build:desktop`.

See `desktop-electron/README.md` for native builds. `SATOSHI_WATCH_URL` is mandatory for Electron startup and packaging and must be the explicit HTTPS product origin. The tagged-release workflow builds macOS, Windows, and Linux artifacts on native runners. Configure signing/notarization credentials before presenting artifacts as trusted production releases. macOS and Windows installers must be built and verified on their native runners.

## Source map

- `artifacts/api-server`: Express 5 API, static web hosting, Stripe, licensing, sync, alerts, store, and legal pages.
- `artifacts/satoshi-watch`: React 19 + Vite web/PWA client.
- `lib/api-spec`: OpenAPI source of truth and Orval configuration.
- `lib/api-client-react`, `lib/api-zod`: generated clients; do not hand-edit.
- `lib/db`: Drizzle schema and numbered SQL migrations.
- `lib/tax-engine`: shared satoshi-precision disposal and netting engine.
- `desktop-electron`: sandboxed Electron shell and native release workflow.
- `scripts`: source packaging and test orchestration.

## Security and privacy decisions

- Stripe webhooks use the raw request body and signature verification before JSON processing.
- License keys are accepted only in `X-License-Key` or bearer headers, never query strings. Web unlock uses a URL fragment; legacy query credentials are removed without being accepted.
- Device IDs alone never authorize sync. Device secrets and recovery codes use HMAC-SHA256 hashes; recovery rotation is atomic and old secrets cannot write or delete afterward.
- Rate limits are PostgreSQL-backed and fail closed with `503` when throttling storage is unavailable.
- Licensed disposal calculations are stateless and do not persist portfolio inputs.
- Alert events are recorded transactionally with one-shot trigger state. Browser and desktop notifications are delivered only by the running client.
- Pages use nonce-based script CSP, frame denial, no-referrer policy, MIME-sniffing protection, and restrictive permissions.
- Funnel measurement is first-party and session-scoped; it does not accept arbitrary metadata, license keys, email, wallet data, or portfolio contents.

## Product limits

Browser and desktop notifications require the app to be running; no always-on background notification service is promised. Triggered alert events remain available through optional authenticated sync. Tax outputs are educational federal estimates with stated assumptions, not tax returns. Market data can be delayed or unavailable. Public checkout, support, native installers, signing, notarization, and release URLs require operator configuration.

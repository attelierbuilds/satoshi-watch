# Satoshi Watch Desktop (Local Private Edition)

100% unlocked, local-only Bitcoin desktop software.

- Runs completely locally on your computer (`127.0.0.1`).
- Zero Stripe, zero paywall, zero login, zero wallet keys, zero tracking.
- Fetches live read-only Bitcoin prices, spreads, sentiment, and network fees directly from public endpoints.
- All portfolio lots, alerts, and tax calculations stay strictly on your machine.

## Run on Mac

1. Unzip this folder.
2. Double-click `Start-Mac.command` (or open Terminal in this folder and run `npm install && npm start`).

## Build a native macOS `.dmg` installer on your Mac

```bash
npm install
npm run dist:mac
```

The native `.dmg` appears in `dist/`.

import { Router } from "express";

const router = Router();

/**
 * Private-bank editorial storefront for Satoshi Watch.
 * Palette: Primary Navy (#11232F), Warm Paper (#EDE9E8), Warm White (#FAF8F7), Signal Orange (#FF5432).
 * Typography: Georgia editorial headings, system sans-serif UI/body, tabular monospace numerals.
 */
router.get("/store", (_req, res) => {
  const nonce = res.locals.cspNonce ?? "";
  res.setHeader("Cache-Control", "no-store");
  res.type("html").send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Satoshi Watch — Local-First Bitcoin Intelligence</title>
  <meta name="description" content="Monitor Bitcoin price, mempool conditions, UTXOs, and tax-lot scenarios. One-time purchase." />
  <style>
    :root {
      --navy: #11232F;
      --navy-soft: #1B3445;
      --paper: #EDE9E8;
      --surface: #FAF8F7;
      --white: #FFFFFF;
      --orange: #FF5432;
      --orange-hover: #E64525;
      --ink: #11232F;
      --muted: #526470;
      --border: rgba(17, 35, 47, 0.13);
      --border-dark: rgba(237, 233, 232, 0.14);
      --up: #1A7F5A;
      --down: #C23B22;
      --serif: Georgia, "Times New Roman", serif;
      --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body {
      margin: 0;
      background: var(--paper);
      color: var(--ink);
      font-family: var(--sans);
      -webkit-font-smoothing: antialiased;
      line-height: 1.6;
      overflow-x: hidden;
    }
    .num { font-family: var(--mono); font-variant-numeric: tabular-nums; }
    a { color: inherit; }
    :where(a, button, input, select, textarea):focus-visible {
      outline: 2px solid var(--orange);
      outline-offset: 2px;
    }

    /* Editorial Top Navigation */
    .nav {
      background: var(--navy);
      color: var(--paper);
      border-bottom: 1px solid var(--border-dark);
      position: sticky;
      top: 0;
      z-index: 30;
    }
    .nav-inner {
      max-width: 1120px;
      margin: 0 auto;
      padding: 0 24px;
      height: 60px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      text-decoration: none;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--white);
    }
    .nav-links {
      display: flex;
      align-items: center;
      gap: 24px;
      font-size: 13.5px;
      color: rgba(237, 233, 232, 0.78);
    }
    .nav-links a { text-decoration: none; }
    .nav-links a:hover { color: var(--white); }
    .ticker-pill {
      font-size: 12px;
      color: rgba(237, 233, 232, 0.78);
      border: 1px solid var(--border-dark);
      padding: 4px 10px;
      border-radius: 6px;
      white-space: nowrap;
    }

    .wrap { max-width: 1120px; margin: 0 auto; padding: 0 24px; }

    /* Above-the-fold Hero */
    .hero {
      padding: 56px 0 64px;
      display: grid;
      grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.92fr);
      gap: 44px;
      align-items: center;
      border-bottom: 1px solid var(--border);
    }
    .eyebrow {
      font-size: 11.5px;
      font-weight: 700;
      letter-spacing: 0.13em;
      text-transform: uppercase;
      color: var(--muted);
      margin-bottom: 14px;
    }
    h1 {
      font-family: var(--serif);
      font-size: clamp(34px, 4.4vw, 50px);
      font-weight: 400;
      letter-spacing: -0.025em;
      line-height: 1.09;
      margin: 0 0 18px;
      color: var(--navy);
    }
    .lead {
      font-size: 17px;
      color: var(--muted);
      max-width: 500px;
      margin: 0 0 28px;
      line-height: 1.62;
    }
    .hero-price-line {
      display: flex;
      align-items: baseline;
      gap: 10px;
      flex-wrap: wrap;
      margin-bottom: 16px;
    }
    .hero-price {
      font-family: var(--mono);
      font-size: 26px;
      font-weight: 700;
      color: var(--navy);
    }
    .hero-price-sub { font-size: 14px; color: var(--muted); }
    .cta-row {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: center;
      margin-bottom: 16px;
    }
    .btn-primary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 48px;
      padding: 0 24px;
      border-radius: 8px;
      border: 0;
      background: var(--orange);
      color: var(--white);
      font: inherit;
      font-size: 15px;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
      transition: background 0.15s ease;
    }
    .btn-primary:hover:not(:disabled) { background: var(--orange-hover); }
    .btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-secondary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 48px;
      padding: 0 20px;
      border-radius: 8px;
      border: 1px solid rgba(17, 35, 47, 0.25);
      background: var(--surface);
      color: var(--navy);
      font: inherit;
      font-size: 14.5px;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
    }
    .btn-secondary:hover { background: var(--white); border-color: var(--navy); }
    .hero-meta {
      font-size: 13px;
      color: var(--muted);
      line-height: 1.7;
    }
    .hero-meta strong { color: var(--navy); font-weight: 600; }

    /* Right Hero Terminal Snapshot */
    .terminal-card {
      background: var(--navy);
      color: var(--paper);
      border-radius: 12px;
      border: 1px solid var(--border-dark);
      overflow: hidden;
    }
    .terminal-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 18px;
      border-bottom: 1px solid var(--border-dark);
      font-size: 11.5px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: rgba(237, 233, 232, 0.65);
    }
    .terminal-badge {
      padding: 2px 8px;
      border-radius: 4px;
      border: 1px solid var(--border-dark);
      font-size: 10.5px;
      color: var(--paper);
    }
    .terminal-body { padding: 20px 20px 22px; }
    .term-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
      margin-bottom: 16px;
    }
    .term-cell {
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid var(--border-dark);
      border-radius: 8px;
      padding: 12px 14px;
    }
    .term-k { font-size: 11px; color: rgba(237, 233, 232, 0.62); text-transform: uppercase; letter-spacing: 0.07em; }
    .term-v { font-size: 20px; font-weight: 600; color: var(--white); margin-top: 4px; }
    .term-sub { font-size: 11.5px; color: rgba(237, 233, 232, 0.62); margin-top: 2px; }
    .term-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    .term-table th {
      text-align: left;
      font-size: 10.5px;
      text-transform: uppercase;
      letter-spacing: 0.07em;
      color: rgba(237, 233, 232, 0.55);
      padding: 6px 0;
      border-bottom: 1px solid var(--border-dark);
    }
    .term-table td {
      padding: 8px 0;
      border-bottom: 1px solid rgba(237, 233, 232, 0.07);
      color: var(--paper);
    }
    .term-table td:last-child, .term-table th:last-child { text-align: right; }

    /* Interactive 5-Tab Product Preview */
    .section { padding: 64px 0; border-bottom: 1px solid var(--border); }
    .section-head { max-width: 680px; margin-bottom: 28px; }
    h2 {
      font-family: var(--serif);
      font-size: clamp(26px, 3.2vw, 34px);
      font-weight: 400;
      letter-spacing: -0.02em;
      line-height: 1.18;
      margin: 0 0 10px;
      color: var(--navy);
    }
    .preview-frame {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow: hidden;
    }
    .preview-tabs {
      display: flex;
      flex-wrap: wrap;
      background: var(--navy);
      padding: 8px 12px 0;
      gap: 4px;
      border-bottom: 1px solid var(--border-dark);
    }
    .ptab {
      background: transparent;
      border: 0;
      border-bottom: 2px solid transparent;
      color: rgba(237, 233, 232, 0.7);
      font: inherit;
      font-size: 13.5px;
      font-weight: 600;
      padding: 10px 16px 12px;
      cursor: pointer;
    }
    .ptab:hover { color: var(--white); }
    .ptab.active { color: var(--white); border-bottom-color: var(--orange); }
    .preview-stage { padding: 24px; background: var(--white); }
    .preview-controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 20px;
      padding-bottom: 14px;
      border-bottom: 1px solid var(--border);
    }
    .pill-group { display: inline-flex; gap: 6px; flex-wrap: wrap; }
    .pill-btn {
      padding: 6px 12px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--navy);
      font: inherit;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .pill-btn.active { background: var(--navy); color: var(--white); border-color: var(--navy); }
    .worksheet { width: 100%; border-collapse: collapse; font-size: 13.5px; }
    .worksheet th {
      text-align: left;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.07em;
      color: var(--muted);
      padding: 10px 12px;
      border-bottom: 1px solid var(--border);
      background: var(--surface);
    }
    .worksheet td {
      padding: 11px 12px;
      border-bottom: 1px solid var(--border);
      color: var(--navy);
    }
    .worksheet td.r, .worksheet th.r { text-align: right; }
    .worksheet tr.selectable { cursor: pointer; }
    .worksheet tr.selectable:hover { background: var(--surface); }
    .worksheet tr.selected { background: rgba(17, 35, 47, 0.06); }
    .tag {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 600;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--navy);
    }
    .tag-up { color: var(--up); border-color: rgba(26, 127, 90, 0.25); background: rgba(26, 127, 90, 0.08); }
    .tag-down { color: var(--down); border-color: rgba(194, 59, 34, 0.25); background: rgba(194, 59, 34, 0.08); }
    .stat-strip {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 12px;
      margin-bottom: 18px;
    }
    .stat-box {
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 14px;
      background: var(--surface);
    }
    .stat-k { font-size: 11px; text-transform: uppercase; letter-spacing: 0.07em; color: var(--muted); }
    .stat-v { font-size: 20px; font-weight: 700; color: var(--navy); margin-top: 4px; }
    .outcome-bar {
      padding: 18px 24px;
      background: var(--surface);
      border-top: 1px solid var(--border);
      font-size: 14.5px;
      color: var(--muted);
    }
    .outcome-bar strong { color: var(--navy); display: block; margin-bottom: 2px; font-family: var(--serif); font-size: 17px; font-weight: 400; }

    /* Two-Column Trustworthy Paywall */
    .paywall-grid {
      display: grid;
      grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
      gap: 40px;
      align-items: start;
    }
    .spec-list { display: grid; gap: 18px; }
    .spec-block {
      border-top: 1px solid var(--border);
      padding-top: 16px;
    }
    .spec-block h3 {
      font-family: var(--serif);
      font-size: 19px;
      font-weight: 400;
      margin: 0 0 6px;
      color: var(--navy);
    }
    .spec-block p { margin: 0; font-size: 14.5px; color: var(--muted); }

    .sticky-card {
      position: sticky;
      top: 84px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 26px;
    }
    .card-price {
      font-family: var(--mono);
      font-size: 36px;
      font-weight: 700;
      color: var(--navy);
      line-height: 1.1;
    }
    .card-sub { font-size: 13.5px; color: var(--muted); margin: 4px 0 20px; }
    .full { width: 100%; }
    .msg { min-height: 20px; margin-top: 10px; font-size: 13px; color: var(--down); }
    .msg.ok { color: var(--up); }
    .divider { border: 0; border-top: 1px solid var(--border); margin: 22px 0; }
    .field-label { display: block; font-size: 12.5px; font-weight: 600; color: var(--navy); margin-bottom: 8px; }
    .input-row { display: grid; grid-template-columns: 1fr auto; gap: 8px; }
    input[type="text"], input[type="email"] {
      height: 42px;
      border-radius: 8px;
      border: 1px solid rgba(17, 35, 47, 0.22);
      background: var(--white);
      color: var(--navy);
      padding: 0 12px;
      font: inherit;
      font-size: 13.5px;
      min-width: 0;
    }
    .btn-navy {
      height: 42px;
      padding: 0 16px;
      border-radius: 8px;
      border: 0;
      background: var(--navy);
      color: var(--white);
      font: inherit;
      font-size: 13.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-navy:hover:not(:disabled) { background: var(--navy-soft); }
    .btn-navy:disabled { opacity: 0.45; cursor: not-allowed; }
    .link-btn {
      background: none;
      border: 0;
      padding: 0;
      color: var(--muted);
      font: inherit;
      font-size: 12.5px;
      text-decoration: underline;
      text-underline-offset: 3px;
      cursor: pointer;
    }
    .link-btn:hover { color: var(--navy); }
    .recover-form { display: none; gap: 8px; margin-top: 10px; }
    .recover-form.open { display: grid; }

    footer {
      padding: 36px 0 56px;
      font-size: 13px;
      color: var(--muted);
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 16px;
    }
    footer a { text-decoration: none; margin-left: 18px; }
    footer a:hover { color: var(--navy); text-decoration: underline; }

    @media (max-width: 860px) {
      .hero, .paywall-grid { grid-template-columns: 1fr; }
      .stat-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .sticky-card { position: static; }
    }
    @media (max-width: 520px) {
      .nav-inner { height: auto; padding: 12px 16px; }
      .wrap { padding: 0 16px; }
      .input-row, .term-grid { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <header class="nav">
    <div class="nav-inner">
      <a class="brand" href="/">Satoshi Watch</a>
      <nav class="nav-links">
        <a href="#purchase">Product</a>
        <a href="#preview">Preview</a>
        <a href="/api/legal/support">Support</a>
      </nav>
      <span class="ticker-pill num" id="liveTicker">BTC —</span>
    </div>
  </header>

  <main class="wrap">
    <!-- 1. Above the fold -->
    <section class="hero">
      <div>
        <div class="eyebrow">Local-First Bitcoin Intelligence</div>
        <h1>Quiet Bitcoin software for people who actually hold.</h1>
        <p class="lead">
          Monitor price, mempool conditions, UTXOs, and tax-lot scenarios. Built for clarity and permanence.
        </p>

        <div class="hero-price-line">
          <span class="hero-price" id="heroPrice">Loading price…</span>
          <span class="hero-price-sub" id="heroPriceSub">One-time purchase</span>
        </div>

        <div class="cta-row">
          <button class="btn-primary" id="heroBuyBtn" disabled>Buy Satoshi Watch</button>
          <a class="btn-secondary" href="#preview">Explore interactive preview</a>
          <button class="btn-secondary" id="heroRetryBtn" style="display:none">Retry pricing</button>
        </div>

        <div class="hero-meta">
          <strong>macOS, Windows, Linux, and Web</strong><br />
          One-time purchase. No subscriptions.
        </div>
        <div class="msg" id="heroMsg" role="status"></div>
      </div>

      <div class="terminal-card" aria-label="Product overview snapshot">
        <div class="terminal-bar">
          <span>Satoshi Watch Terminal</span>
          <span class="terminal-badge" id="snapStatus">Live feed</span>
        </div>
        <div class="terminal-body">
          <div class="term-grid">
            <div class="term-cell">
              <div class="term-k">BTC Spot (USD)</div>
              <div class="term-v num" id="snapPrice">—</div>
              <div class="term-sub num" id="snapDelta">24h —</div>
            </div>
            <div class="term-cell">
              <div class="term-k">Mempool 1-Hour</div>
              <div class="term-v num" id="snapFee">—</div>
              <div class="term-sub">sat/vB recommended</div>
            </div>
          </div>
          <table class="term-table">
            <thead>
              <tr><th>Sample Ledger</th><th>Term</th><th>Remaining</th></tr>
            </thead>
            <tbody>
              <tr><td>Cold Storage #1</td><td>Long-term</td><td class="num">0.4200 BTC</td></tr>
              <tr><td>DCA Q1 2025</td><td>Long-term</td><td class="num">0.1850 BTC</td></tr>
              <tr><td>Spot Add (Sep)</td><td>Short-term</td><td class="num">0.0650 BTC</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- 3. Interactive Framed Product Preview -->
    <section class="section" id="preview">
      <div class="section-head">
        <div class="eyebrow">Interactive Preview (Synthetic Data)</div>
        <h2>Inspect the actual workspace before you buy.</h2>
        <p style="margin:0;color:var(--muted);font-size:15px;">
          Switch timeframes, inspect individual lots, compare disposal methods, and test alert rules using sample data.
        </p>
      </div>

      <div class="preview-frame">
        <div class="preview-tabs" role="tablist">
          <button class="ptab active" role="tab" data-tab="signals">Signals</button>
          <button class="ptab" role="tab" data-tab="mempool">Mempool</button>
          <button class="ptab" role="tab" data-tab="ledger">Ledger</button>
          <button class="ptab" role="tab" data-tab="tax">Tax planner</button>
          <button class="ptab" role="tab" data-tab="alerts">Alerts</button>
        </div>

        <div class="preview-stage" id="previewStage"></div>
        <div class="outcome-bar" id="previewOutcome"></div>
      </div>
    </section>

    <!-- 4. Balanced Two-Column Trustworthy Paywall -->
    <section class="section" id="purchase" style="border-bottom:0;">
      <div class="section-head">
        <h2>Transparent scope. Straightforward terms.</h2>
      </div>

      <div class="paywall-grid">
        <div class="spec-list">
          <div class="spec-block" style="border-top:0;padding-top:0;">
            <h3>What is included</h3>
            <p>Full access to live multi-exchange spreads, customizable Cycle Signals (Fear &amp; Greed, 200-Day SMA, Mayer Multiple, RSI-14, Protocol Heartbeat), Watch-Only Stack Ledger, Mempool &amp; Consolidation estimator, Tax-Loss Harvesting &amp; IRS Form 8949 CSV worksheets, and Price/Fee Alerts.</p>
          </div>
          <div class="spec-block">
            <h3>Web and desktop delivery</h3>
            <p>Your purchase immediately unlocks the web application and grants access to the DRM-free offline Desktop package (.zip for macOS, Windows, and Linux, requiring Node.js until signed native installers are published).</p>
          </div>
          <div class="spec-block">
            <h3>Offline operation and privacy</h3>
            <p>Your downloaded desktop copy runs strictly on 127.0.0.1 with zero phone-home license checks and zero third-party ad trackers. Optional multi-device sync is encrypted with a hashed device secret and 128-bit recovery code and can be deleted at any time.</p>
          </div>
          <div class="spec-block">
            <h3>Refunds, revocation, and recovery</h3>
            <p>Payments are processed by Stripe. Full refunds or chargebacks revoke the web license key; won disputes reinstate it automatically. Lost keys can be rotated anytime with your checkout email and Stripe receipt ID.</p>
          </div>
        </div>

        <aside class="sticky-card">
          <div class="eyebrow" style="margin-bottom:8px;">Satoshi Watch</div>
          <div class="card-price" id="cardPrice">Loading…</div>
          <div class="card-sub" id="cardSub">One-time purchase, no recurring billing</div>

          <button class="btn-primary full" id="buyBtn" disabled>Buy Satoshi Watch</button>
          <button class="btn-secondary full" id="retryPriceBtn" style="display:none;margin-top:8px;">Retry pricing</button>
          <div class="msg" id="buyMsg" role="status"></div>

          <hr class="divider" />

          <label class="field-label" for="keyInput">Returning owner? Verify your key</label>
          <div class="input-row">
            <input id="keyInput" class="num" type="text" placeholder="SW-PRO-XXXX-XXXX-XXXX" autocomplete="off" />
            <button class="btn-navy" id="unlockBtn" type="button">Unlock</button>
          </div>
          <div class="msg" id="keyMsg" role="status"></div>

          <div style="margin-top:14px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
            <button class="link-btn" id="toggleRecover" type="button">Recover with Stripe receipt</button>
            <a class="link-btn" href="/api/legal/support">Contact support</a>
          </div>

          <form class="recover-form" id="recoverForm">
            <input id="recoverEmail" type="email" placeholder="Checkout email" required />
            <input id="recoverReceipt" class="num" type="text" placeholder="Stripe receipt ID (cs_… or pi_…)" required />
            <button class="btn-navy" id="recoverBtn" type="submit">Rotate &amp; recover key</button>
            <div class="msg" id="recoverMsg" role="status"></div>
          </form>
        </aside>
      </div>
    </section>

    <footer>
      <span>Satoshi Watch — Local-first Bitcoin intelligence. Informational only; not financial or tax advice.</span>
      <span>
        <a href="/">Web App</a>
        <a href="/api/legal/privacy">Privacy</a>
        <a href="/api/legal/terms">Terms</a>
        <a href="/api/legal/support">Support</a>
      </span>
    </footer>
  </main>

  <script nonce="${nonce}">
    (function () {
      var sessionId;
      try {
        sessionId = sessionStorage.getItem('sw.funnelSession');
        if (!sessionId) { sessionId = crypto.randomUUID(); sessionStorage.setItem('sw.funnelSession', sessionId); }
      } catch (_) { sessionId = crypto.randomUUID(); }
      function track(name) {
        fetch('/api/funnel/event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ eventName: name, surface: 'store', sessionId: sessionId }),
          keepalive: true
        }).catch(function () {});
      }
      track('store_view');

      /* 1. Canonical Stripe pricing (no hardcoded fallback) */
      var productLoaded = false;
      var heroPrice = document.getElementById('heroPrice');
      var cardPrice = document.getElementById('cardPrice');
      var heroBuyBtn = document.getElementById('heroBuyBtn');
      var buyBtn = document.getElementById('buyBtn');
      var heroRetryBtn = document.getElementById('heroRetryBtn');
      var retryPriceBtn = document.getElementById('retryPriceBtn');
      var buyMsg = document.getElementById('buyMsg');
      var heroMsg = document.getElementById('heroMsg');

      function formatExactPrice(unitAmount, currency) {
        var cur = (currency || 'USD').toUpperCase();
        var hasCents = unitAmount % 100 !== 0;
        return new Intl.NumberFormat('en-US', {
          style: 'currency', currency: cur,
          minimumFractionDigits: hasCents ? 2 : 0, maximumFractionDigits: 2
        }).format(unitAmount / 100);
      }

      function loadPrice() {
        productLoaded = false;
        heroPrice.textContent = 'Loading price…';
        cardPrice.textContent = 'Loading…';
        heroBuyBtn.disabled = true;
        buyBtn.disabled = true;
        heroRetryBtn.style.display = 'none';
        retryPriceBtn.style.display = 'none';
        buyMsg.textContent = '';
        heroMsg.textContent = '';
        fetch('/api/stripe/product').then(function (r) {
          if (!r.ok) throw new Error('unavailable');
          return r.json();
        }).then(function (p) {
          if (!p || typeof p.unitAmount !== 'number' || !p.currency) throw new Error('invalid');
          var formatted = formatExactPrice(p.unitAmount, p.currency);
          var cur = p.currency.toUpperCase();
          productLoaded = true;
          heroPrice.textContent = formatted + ' ' + cur;
          cardPrice.textContent = formatted + ' ' + cur;
          heroBuyBtn.textContent = 'Buy Satoshi Watch';
          buyBtn.textContent = 'Buy Satoshi Watch (' + formatted + ')';
          heroBuyBtn.disabled = false;
          buyBtn.disabled = false;
        }).catch(function () {
          heroPrice.textContent = 'Price unavailable';
          cardPrice.textContent = 'Unavailable';
          heroRetryBtn.style.display = 'inline-flex';
          retryPriceBtn.style.display = 'inline-flex';
          buyMsg.textContent = 'Canonical Stripe pricing is temporarily unavailable.';
        });
      }
      heroRetryBtn.addEventListener('click', loadPrice);
      retryPriceBtn.addEventListener('click', loadPrice);
      loadPrice();

      async function beginCheckout() {
        if (!productLoaded) return;
        track('checkout_started');
        heroBuyBtn.disabled = true;
        buyBtn.disabled = true;
        buyMsg.textContent = '';
        heroMsg.textContent = '';
        try {
          var r = await fetch('/api/stripe/checkout', { method: 'POST' });
          var d = await r.json();
          if (r.ok && d.url) { window.location.href = d.url; return; }
          throw new Error(d.error || 'Checkout is temporarily unavailable.');
        } catch (err) {
          var text = err && err.message ? err.message : 'Checkout is temporarily unavailable.';
          buyMsg.textContent = text;
          heroMsg.textContent = text;
          heroBuyBtn.disabled = false;
          buyBtn.disabled = false;
        }
      }
      heroBuyBtn.addEventListener('click', beginCheckout);
      buyBtn.addEventListener('click', beginCheckout);

      /* 2. Secondary live BTC snapshot */
      fetch('/api/btc/snapshot').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
        if (!d || typeof d.price !== 'number') return;
        var usd = '$' + Math.round(d.price).toLocaleString('en-US');
        document.getElementById('liveTicker').textContent = 'BTC ' + usd;
        document.getElementById('snapPrice').textContent = usd;
        if (typeof d.change24hPct === 'number') {
          var sign = d.change24hPct >= 0 ? '+' : '';
          document.getElementById('snapDelta').textContent = '24h ' + sign + d.change24hPct.toFixed(2) + '%';
        }
        if (d.stale) document.getElementById('snapStatus').textContent = 'Delayed feed';
      }).catch(function () {
        document.getElementById('snapStatus').textContent = 'Unavailable';
      });
      fetch('/api/btc/mempool').then(function (r) { return r.ok ? r.json() : null; }).then(function (m) {
        if (m && m.fees && typeof m.fees.hourFee === 'number') {
          document.getElementById('snapFee').textContent = String(m.fees.hourFee);
        }
      }).catch(function () {});

      /* 3. Interactive 5-Tab Framed Product Preview (Synthetic Data) */
      var stage = document.getElementById('previewStage');
      var outcome = document.getElementById('previewOutcome');
      var state = { tab: 'signals', tf: '90D', inputs: 6, selectedLot: 0, method: 'HIFO', alerts: [true, true, false] };

      var LOTS = [
        { date: '2023-11-14', label: 'Cold Storage #1', orig: 0.50, rem: 0.42, basis: 36800, term: 'Long-term', status: 'Partial' },
        { date: '2024-06-03', label: 'DCA Q2 2024', orig: 0.25, rem: 0.25, basis: 68400, term: 'Long-term', status: 'Original' },
        { date: '2025-09-18', label: 'Spot Add (Sep)', orig: 0.12, rem: 0.12, basis: 112500, term: 'Short-term', status: 'Original' },
        { date: '2024-01-20', label: 'Rebalance Lot', orig: 0.15, rem: 0.00, basis: 41600, term: 'Long-term', status: 'Consumed' }
      ];

      var TAX_MODELS = {
        HIFO: { proceeds: 22500, basis: 28125, net: -5625, ded: 3000, carry: 2625, note: 'Highest-cost lots disposed first to harvest short-term losses.' },
        FIFO: { proceeds: 22500, basis: 9200, net: 13300, ded: 0, carry: 0, note: 'Oldest long-term lots disposed first; realizes long-term capital gain.' },
        LIFO: { proceeds: 22500, basis: 27400, net: -4900, ded: 3000, carry: 1900, note: 'Most recently acquired lots disposed first.' },
        SpecID: { proceeds: 22500, basis: 21500, net: 1000, ded: 0, carry: 0, note: 'Explicit lot selection balances realized gain against holding term.' }
      };

      function renderPreview() {
        if (state.tab === 'signals') {
          var tfData = {
            '30D': { fng: '38 — Fear', sma: '$84,120', mayer: '1.07', rsi: '46.2', dd: '-14.8%' },
            '90D': { fng: '42 — Neutral', sma: '$81,640', mayer: '1.11', rsi: '51.4', dd: '-12.1%' },
            '1Y':  { fng: '54 — Neutral', sma: '$74,900', mayer: '1.21', rsi: '58.0', dd: '-9.4%' }
          }[state.tf];
          stage.innerHTML =
            '<div class="preview-controls">' +
              '<div style="font-weight:600;color:var(--navy);">Cycle Telemetry — Customizable Signals</div>' +
              '<div class="pill-group">' +
                ['30D','90D','1Y'].map(function(t){ return '<button class="pill-btn'+(state.tf===t?' active':'')+'" data-tf="'+t+'">'+t+'</button>'; }).join('') +
              '</div>' +
            '</div>' +
            '<div class="stat-strip">' +
              '<div class="stat-box"><div class="stat-k">Fear &amp; Greed (Locked)</div><div class="stat-v num">'+tfData.fng+'</div></div>' +
              '<div class="stat-box"><div class="stat-k">200-Day SMA</div><div class="stat-v num">'+tfData.sma+'</div></div>' +
              '<div class="stat-box"><div class="stat-k">Mayer Multiple</div><div class="stat-v num">'+tfData.mayer+'</div></div>' +
              '<div class="stat-box"><div class="stat-k">RSI-14 / Drawdown</div><div class="stat-v num">'+tfData.rsi+' — '+tfData.dd+'</div></div>' +
            '</div>';
          outcome.innerHTML = '<strong>Read market posture without noise.</strong>Keep Fear &amp; Greed pinned alongside the exact cycle indicators you use, each paired with a plain-English decision stance.';
          stage.querySelectorAll('[data-tf]').forEach(function(b){ b.addEventListener('click', function(){ state.tf = b.dataset.tf; renderPreview(); }); });
        } else if (state.tab === 'mempool') {
          var vb = state.inputs * 68 + 42;
          var feeSats = vb * 4;
          stage.innerHTML =
            '<div class="preview-controls">' +
              '<div style="font-weight:600;color:var(--navy);">Mempool &amp; UTXO Consolidation Estimator</div>' +
              '<label style="font-size:13px;color:var(--muted);">Inputs to merge: <strong class="num" style="color:var(--navy);">'+state.inputs+'</strong> <input id="pvInputs" type="range" min="2" max="24" value="'+state.inputs+'" style="vertical-align:middle;margin-left:8px;"></label>' +
            '</div>' +
            '<div class="stat-strip">' +
              '<div class="stat-box"><div class="stat-k">1-Hour Rate</div><div class="stat-v num">4 sat/vB</div></div>' +
              '<div class="stat-box"><div class="stat-k">Estimated Size</div><div class="stat-v num">'+vb+' vB</div></div>' +
              '<div class="stat-box"><div class="stat-k">Consolidation Cost</div><div class="stat-v num">'+feeSats.toLocaleString()+' sats</div></div>' +
              '<div class="stat-box"><div class="stat-k">Window Status</div><div class="stat-v" style="color:var(--up);font-size:16px;">Low-fee open</div></div>' +
            '</div>';
          outcome.innerHTML = '<strong>Move and consolidate UTXOs when block space is quiet.</strong>Estimate P2WPKH transaction size and fee drag across the next three projected blocks before broadcasting.';
          document.getElementById('pvInputs').addEventListener('input', function(e){ state.inputs = Number(e.target.value); renderPreview(); });
        } else if (state.tab === 'ledger') {
          var sel = LOTS[state.selectedLot];
          stage.innerHTML =
            '<div class="preview-controls"><div style="font-weight:600;color:var(--navy);">Watch-Only Cost-Basis Ledger</div><div style="font-size:12.5px;color:var(--muted);">Click any lot to inspect details</div></div>' +
            '<div style="overflow-x:auto;"><table class="worksheet"><thead><tr><th>Acquired</th><th>Label</th><th class="r">Original</th><th class="r">Remaining</th><th class="r">Basis (USD)</th><th>Term</th><th>Status</th></tr></thead><tbody>' +
            LOTS.map(function(l, i){
              return '<tr class="selectable'+(i===state.selectedLot?' selected':'')+'" data-lot="'+i+'">' +
                '<td class="num">'+l.date+'</td><td>'+l.label+'</td><td class="r num">'+l.orig.toFixed(4)+'</td><td class="r num">'+l.rem.toFixed(4)+'</td>' +
                '<td class="r num">$'+l.basis.toLocaleString()+'</td><td>'+l.term+'</td><td><span class="tag">'+l.status+'</span></td></tr>';
            }).join('') + '</tbody></table></div>' +
            '<div style="margin-top:12px;font-size:13px;color:var(--muted);">Selected: <strong style="color:var(--navy);">'+sel.label+'</strong> — '+sel.rem.toFixed(4)+' BTC remaining at $'+sel.basis.toLocaleString()+'/BTC ('+sel.term+').</div>';
          outcome.innerHTML = '<strong>Every satoshi accounted for, locally.</strong>Track original, partially consumed, and fully consumed lots without connecting a wallet or exchange API.';
          stage.querySelectorAll('[data-lot]').forEach(function(r){ r.addEventListener('click', function(){ state.selectedLot = Number(r.dataset.lot); renderPreview(); }); });
        } else if (state.tab === 'tax') {
          var tm = TAX_MODELS[state.method];
          stage.innerHTML =
            '<div class="preview-controls">' +
              '<div style="font-weight:600;color:var(--navy);">Disposal Reconciliation (0.2500 BTC @ $90,000)</div>' +
              '<div class="pill-group">' +
                ['HIFO','FIFO','LIFO','SpecID'].map(function(m){ return '<button class="pill-btn'+(state.method===m?' active':'')+'" data-method="'+m+'">'+m+'</button>'; }).join('') +
              '</div>' +
            '</div>' +
            '<div class="stat-strip">' +
              '<div class="stat-box"><div class="stat-k">Proceeds</div><div class="stat-v num">$'+tm.proceeds.toLocaleString()+'</div></div>' +
              '<div class="stat-box"><div class="stat-k">Cost Basis</div><div class="stat-v num">$'+tm.basis.toLocaleString()+'</div></div>' +
              '<div class="stat-box"><div class="stat-k">Net Gain / Loss</div><div class="stat-v num" style="color:'+(tm.net>=0?'var(--up)':'var(--down)')+';">'+(tm.net>=0?'+':'-')+'$'+Math.abs(tm.net).toLocaleString()+'</div></div>' +
              '<div class="stat-box"><div class="stat-k">Deductible / Carryfwd</div><div class="stat-v num">$'+tm.ded.toLocaleString()+' / $'+tm.carry.toLocaleString()+'</div></div>' +
            '</div>' +
            '<div style="font-size:13px;color:var(--muted);">'+tm.note+' Educational estimate; not tax advice.</div>';
          outcome.innerHTML = '<strong>Know what you can dispose of—and what remains.</strong>Compare FIFO, LIFO, HIFO, and SpecID side by side and export IRS Form 8949 worksheets without altering your ledger.';
          stage.querySelectorAll('[data-method]').forEach(function(b){ b.addEventListener('click', function(){ state.method = b.dataset.method; renderPreview(); }); });
        } else {
          var rules = [
            { name: 'Spot price below $80,000', channel: 'Desktop + Browser notification' },
            { name: 'Mempool 1-hour fee <= 5 sat/vB', channel: 'Low-fee consolidation window' },
            { name: 'Spot price above $120,000', channel: 'Cycle review trigger' }
          ];
          stage.innerHTML =
            '<div class="preview-controls"><div style="font-weight:600;color:var(--navy);">Local Price &amp; Mempool Rules</div><div style="font-size:12.5px;color:var(--muted);">Toggle rules to preview armed state</div></div>' +
            '<table class="worksheet"><thead><tr><th>Condition</th><th>Purpose</th><th class="r">Status</th></tr></thead><tbody>' +
            rules.map(function(r, i){
              var on = state.alerts[i];
              return '<tr><td>'+r.name+'</td><td style="color:var(--muted);">'+r.channel+'</td><td class="r"><button class="pill-btn'+(on?' active':'')+'" data-alert="'+i+'">'+(on?'Armed':'Paused')+'</button></td></tr>';
            }).join('') + '</tbody></table>';
          outcome.innerHTML = '<strong>Set clear thresholds and close the chart.</strong>Arm local price and low-fee alerts while the app runs, with zero marketing push noise.';
          stage.querySelectorAll('[data-alert]').forEach(function(b){ b.addEventListener('click', function(){ var idx = Number(b.dataset.alert); state.alerts[idx] = !state.alerts[idx]; renderPreview(); }); });
        }
      }
      document.querySelectorAll('.ptab').forEach(function(tab){
        tab.addEventListener('click', function(){
          document.querySelectorAll('.ptab').forEach(function(t){ t.classList.remove('active'); });
          tab.classList.add('active');
          state.tab = tab.dataset.tab;
          track('preview_open');
          renderPreview();
        });
      });
      renderPreview();

      /* 4. Returning-owner key verification & receipt recovery */
      var keyInput = document.getElementById('keyInput');
      var keyMsg = document.getElementById('keyMsg');
      document.getElementById('unlockBtn').addEventListener('click', async function () {
        var key = keyInput.value.trim().toUpperCase();
        if (!key) return;
        keyMsg.className = 'msg';
        keyMsg.textContent = 'Verifying…';
        track('returning_buyer');
        try {
          var r = await fetch('/api/stripe/license', { headers: { 'X-License-Key': key } });
          var d = await r.json();
          if (d && d.licensed) {
            window.location.href = '/#key=' + encodeURIComponent(key);
          } else {
            keyMsg.textContent = 'License key not found or revoked.';
          }
        } catch (_) {
          keyMsg.textContent = 'Unable to verify right now.';
        }
      });

      var recoverForm = document.getElementById('recoverForm');
      document.getElementById('toggleRecover').addEventListener('click', function () {
        recoverForm.classList.toggle('open');
      });
      recoverForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        track('recovery_started');
        var msg = document.getElementById('recoverMsg');
        msg.className = 'msg';
        msg.textContent = 'Verifying Stripe receipt…';
        try {
          var r = await fetch('/api/stripe/recover', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: document.getElementById('recoverEmail').value.trim(),
              receiptId: document.getElementById('recoverReceipt').value.trim()
            })
          });
          var d = await r.json();
          if (r.ok && d.recovered && d.licenseKey) {
            track('recovery_succeeded');
            msg.className = 'msg ok';
            msg.textContent = 'Key rotated and verified. Opening app…';
            window.location.href = '/#key=' + encodeURIComponent(d.licenseKey);
          } else {
            msg.textContent = d.error || 'Could not match that email and Stripe receipt ID.';
          }
        } catch (_) {
          msg.textContent = 'Unable to reach recovery service.';
        }
      });
    })();
  </script>
</body>
</html>`);
});

export default router;

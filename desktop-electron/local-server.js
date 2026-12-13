/**
 * Satoshi Watch — 100% Local Private Desktop Engine
 * Runs strictly on 127.0.0.1 (ephemeral port). Zero Stripe, zero telemetry,
 * zero remote backend server. Only direct read-only public Bitcoin market feeds.
 */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const APP_DIR = path.join(__dirname, "app");
const DAY_MS = 86_400_000;
const SATS_PER_BTC = 100_000_000;
const ORDINARY_INCOME_LOSS_CAP_USD = 3_000;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".woff2": "font/woff2",
};

const cache = new Map();
async function cached(key, ttlMs, fn) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now < hit.exp) return hit.val;
  try {
    const val = await fn();
    cache.set(key, { val, fetchedAt: now, exp: now + ttlMs });
    return val;
  } catch (err) {
    const maxStaleMs = Math.min(ttlMs * 5, 15 * 60_000);
    if (hit && now - hit.fetchedAt <= maxStaleMs) {
      if (hit.val && typeof hit.val === "object" && !Array.isArray(hit.val)) {
        return { ...hit.val, stale: true, observedAt: new Date(hit.fetchedAt).toISOString() };
      }
      return hit.val;
    }
    throw err;
  }
}

async function getJson(url, timeoutMs = 8000) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { Accept: "application/json", "User-Agent": "SatoshiWatch-Desktop/1.0" },
  });
  if (!res.ok) throw new Error(`${res.status} from ${url}`);
  return res.json();
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const MAX_BYTES = 1_000_000;
    let totalBytes = 0;
    let settled = false;
    const chunks = [];
    req.on("data", (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > MAX_BYTES) {
        settled = true;
        req.pause();
        req.destroy();
        reject(Object.assign(new Error("Body too large"), { statusCode: 413 }));
        return;
      }
      chunks.push(buf);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error("Invalid JSON"), { statusCode: 400 }));
      }
    });
    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

// Direct public Bitcoin market feeds (Kraken -> Coinbase -> CryptoCompare -> CoinGecko)
// Never fabricates supply, marketCap, block height, or FX rates when upstream fails (F20).
async function getSnapshot() {
  return cached("snapshot", 20_000, async () => {
    const [kraken, coinbase] = await Promise.all([
      getJson("https://api.kraken.com/0/public/Ticker?pair=XBTUSD").catch(() => null),
      getJson("https://api.exchange.coinbase.com/products/BTC-USD/stats").catch(() => null),
    ]);
    const k = kraken?.result?.XXBTZUSD;
    let price = k ? Number(k.c[0]) : coinbase ? Number(coinbase.last) : 0;
    let open = k ? Number(k.o) : coinbase ? Number(coinbase.open) : price;
    let high24h = k ? Number(k.h[1]) : coinbase ? Number(coinbase.high) : price;
    let low24h = k ? Number(k.l[1]) : coinbase ? Number(coinbase.low) : price;
    let volBtc = k ? Number(k.v[1]) : coinbase ? Number(coinbase.volume) : 0;

    if (!price || !Number.isFinite(price)) {
      const cc = await getJson("https://min-api.cryptocompare.com/data/pricemultifull?fsyms=BTC&tsyms=USD").catch(() => null);
      const raw = cc?.RAW?.BTC?.USD;
      if (raw?.PRICE) {
        price = Number(raw.PRICE);
        open = Number(raw.OPEN24HOUR) || price;
        high24h = Number(raw.HIGH24HOUR) || price;
        low24h = Number(raw.LOW24HOUR) || price;
        volBtc = Number(raw.VOLUME24HOUR) || 0;
      }
    }
    if (!price || !Number.isFinite(price)) {
      const cg = await getJson("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_24hr_change=true").catch(() => null);
      if (cg?.bitcoin?.usd) {
        price = Number(cg.bitcoin.usd);
        const pct = Number(cg.bitcoin.usd_24h_change) || 0;
        open = pct !== -100 ? price / (1 + pct / 100) : price;
        high24h = price;
        low24h = price;
      }
    }
    if (!price || !Number.isFinite(price)) {
      throw new Error("All public Bitcoin price providers unavailable");
    }
    const change24hPct = open > 0 ? ((price - open) / open) * 100 : 0;

    let change7dPct = null;
    let change30dPct = null;
    let ath = null;
    try {
      const daily = await getDaily(365);
      const pts = daily.points;
      if (pts.length > 7) change7dPct = ((price - pts[pts.length - 8].price) / pts[pts.length - 8].price) * 100;
      if (pts.length > 30) change30dPct = ((price - pts[pts.length - 31].price) / pts[pts.length - 31].price) * 100;
      ath = Math.max(price, ...pts.map((p) => p.price));
    } catch {
      // Optional enrichment
    }

    const athChangePct = ath && ath > 0 ? ((price - ath) / ath) * 100 : null;
    return {
      price,
      change24hPct,
      change7dPct,
      change30dPct,
      high24h,
      low24h,
      volume24h: volBtc > 0 ? volBtc * price : null,
      marketCap: null,
      ath,
      athChangePct,
      lastUpdated: new Date().toISOString(),
    };
  });
}

async function getChart(tf) {
  const map = {
    "1D": { interval: 15, count: 96 },
    "7D": { interval: 60, count: 168 },
    "30D": { interval: 240, count: 180 },
    "90D": { interval: 1440, count: 90 },
    "1Y": { interval: 1440, count: 365 },
  };
  const cfg = map[tf] || map["30D"];
  return cached(`chart:${tf}`, 60_000, async () => {
    const data = await getJson(`https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=${cfg.interval}`);
    const rows = (data?.result?.XXBTZUSD || []).slice(-cfg.count);
    return {
      timeframe: tf,
      points: rows.map((r) => ({ timestamp: Number(r[0]) * 1000, price: Number(r[4]) })),
    };
  });
}

async function getDaily(days = 365) {
  const d = Math.max(30, Math.min(720, Number(days) || 365));
  return cached(`daily:${d}`, 300_000, async () => {
    const data = await getJson("https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1440");
    const rows = (data?.result?.XXBTZUSD || []).slice(-d);
    return {
      points: rows.map((r) => ({ timestamp: Number(r[0]) * 1000, price: Number(r[4]) })),
    };
  });
}

async function getSpread() {
  return cached("spread", 15_000, async () => {
    const [cb, kr, bs, bn] = await Promise.all([
      getJson("https://api.exchange.coinbase.com/products/BTC-USD/ticker")
        .then((d) => ({ name: "Coinbase", pair: "BTC-USD", price: Number(d.price) }))
        .catch(() => null),
      getJson("https://api.kraken.com/0/public/Ticker?pair=XBTUSD")
        .then((d) => ({ name: "Kraken", pair: "XBT/USD", price: Number(d.result.XXBTZUSD.c[0]) }))
        .catch(() => null),
      getJson("https://www.bitstamp.net/api/v2/ticker/btcusd/")
        .then((d) => ({ name: "Bitstamp", pair: "BTC/USD", price: Number(d.last) }))
        .catch(() => null),
      getJson("https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT")
        .then((d) => ({ name: "Binance", pair: "BTC/USDT", price: Number(d.price) }))
        .catch(() => null),
    ]);
    const venues = [cb, kr, bs, bn].filter((v) => v && Number.isFinite(v.price) && v.price > 0);
    if (venues.length === 0) throw new Error("No exchange venues reachable");
    const prices = venues.map((v) => v.price);
    const hi = Math.max(...prices);
    const lo = Math.min(...prices);
    const avg = prices.reduce((a, b) => a + b, 0) / prices.length;
    const spreadUsd = hi - lo;
    const spreadBps = avg > 0 ? (spreadUsd / avg) * 10_000 : 0;
    const offshore = venues.filter((v) => v.name !== "Coinbase");
    const offshoreAvg = offshore.length
      ? offshore.reduce((a, v) => a + v.price, 0) / offshore.length
      : avg;
    const coinbasePremiumUsd = cb ? cb.price - offshoreAvg : 0;
    const coinbasePremiumBps = offshoreAvg > 0 ? (coinbasePremiumUsd / offshoreAvg) * 10_000 : 0;
    return {
      venues,
      spreadUsd,
      spreadBps,
      coinbasePremiumUsd,
      coinbasePremiumBps,
      lastUpdated: new Date().toISOString(),
    };
  });
}

async function getSentiment() {
  return cached("sentiment", 300_000, async () => {
    const data = await getJson("https://api.alternative.me/fng/?limit=8");
    const list = data?.data || [];
    if (!list.length) throw new Error("Fear & Greed feed unavailable");
    const cur = Number(list[0].value);
    const prev = Number(list[1]?.value ?? cur);
    const w = Number(list[7]?.value ?? prev);
    return {
      value: cur,
      classification: list[0].value_classification || "Neutral",
      previousValue: prev,
      delta7d: cur - w,
      lastUpdated: new Date().toISOString(),
    };
  });
}

async function getMempool() {
  return cached("mempool", 25_000, async () => {
    const [fees, backlog, height, blocks] = await Promise.all([
      getJson("https://mempool.space/api/v1/fees/recommended"),
      getJson("https://mempool.space/api/mempool"),
      getJson("https://mempool.space/api/blocks/tip/height").catch(() => null),
      getJson("https://mempool.space/api/v1/fees/mempool-blocks").catch(() => []),
    ]);
    return {
      fees: {
        fastestFee: fees.fastestFee ?? null,
        halfHourFee: fees.halfHourFee ?? null,
        hourFee: fees.hourFee ?? null,
        economyFee: fees.economyFee ?? null,
        minimumFee: fees.minimumFee ?? null,
      },
      backlog: {
        count: backlog.count || 0,
        vsizeMB: (backlog.vsize || 0) / 1_000_000,
        blockHeight: typeof height === "number" ? height : null,
      },
      blocks: Array.isArray(blocks)
        ? blocks.slice(0, 6).map((b) => ({
            nTx: b.nTx || 0,
            blockVSize: b.blockVSize || 0,
            medianFee: b.medianFee ?? null,
            feeRange: Array.isArray(b.feeRange) ? b.feeRange : [],
          }))
        : [],
    };
  });
}

async function getNetwork() {
  return cached("network", 60_000, async () => {
    const [height, diff, hr] = await Promise.all([
      getJson("https://mempool.space/api/blocks/tip/height"),
      getJson("https://mempool.space/api/v1/difficulty-adjustment").catch(() => null),
      getJson("https://mempool.space/api/v1/mining/hashrate/1w").catch(() => null),
    ]);
    const h = Number(height);
    if (!Number.isFinite(h) || h <= 0) throw new Error("Block height unavailable");
    let supply = 0;
    let rem = h + 1;
    let subsidy = 50;
    while (rem > 0 && subsidy > 0) {
      const take = Math.min(rem, 210_000);
      supply += take * subsidy;
      rem -= take;
      subsidy /= 2;
    }
    const maxSupplyBtc = 21_000_000;
    const latestHr = hr?.currentHashrate ? hr.currentHashrate / 1e18 : null;
    return {
      blockHeight: h,
      hashrateEh: latestHr,
      circulatingSupplyBtc: supply,
      maxSupplyBtc,
      supplyMinedPct: (supply / maxSupplyBtc) * 100,
      difficulty: diff
        ? {
            progressPct: diff.progressPercent ?? 0,
            estimatedChangePct: diff.difficultyChange ?? 0,
            remainingBlocks: diff.remainingBlocks ?? 0,
            estimatedRetargetDate: new Date(diff.estimatedRetargetDate || Date.now()).toISOString(),
          }
        : null,
    };
  });
}

async function getFx() {
  return cached("fx", 3_600_000, async () => {
    const data = await getJson("https://open.er-api.com/v6/latest/USD");
    const r = data?.rates;
    if (!r || !r.EUR || !r.GBP || !r.CAD) throw new Error("FX rates unavailable");
    return { USD: 1, EUR: Number(r.EUR), GBP: Number(r.GBP), CAD: Number(r.CAD) };
  });
}

async function getAddress(addr) {
  const clean = String(addr || "").trim();
  if (!/^(bc1|[13])[a-zA-Z0-9]{25,87}$/.test(clean)) {
    throw Object.assign(new Error("Invalid Bitcoin address"), { statusCode: 400 });
  }
  const [data, utxos] = await Promise.all([
    getJson(`https://mempool.space/api/address/${encodeURIComponent(clean)}`),
    getJson(`https://mempool.space/api/address/${encodeURIComponent(clean)}/utxo`).catch(() => []),
  ]);
  const chain = data.chain_stats || {};
  const mem = data.mempool_stats || {};
  const confirmedSats = (chain.funded_txo_sum || 0) - (chain.spent_txo_sum || 0);
  const unconfirmedSats = (mem.funded_txo_sum || 0) - (mem.spent_txo_sum || 0);
  const totalBtc = (confirmedSats + unconfirmedSats) / SATS_PER_BTC;
  const utxoList = Array.isArray(utxos) ? utxos : [];
  const utxoCount = utxoList.length;
  const smallUtxoCount = utxoList.filter((u) => typeof u?.value === "number" && u.value < 1_000_000).length;
  return {
    address: clean,
    totalBtc,
    balanceBtc: totalBtc,
    confirmedBtc: confirmedSats / SATS_PER_BTC,
    unconfirmedBtc: unconfirmedSats / SATS_PER_BTC,
    txCount: (chain.tx_count || 0) + (mem.tx_count || 0),
    utxoCount,
    smallUtxoCount,
  };
}

function btcToSats(value) {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round(value * SATS_PER_BTC);
}

// Exact IRS Rev. Rul. 66-7 calendar-anniversary holding period (identical to @workspace/tax-engine)
function holdingDetails(date, nowMs) {
  const acquiredMs = Date.parse(`${date}T00:00:00Z`);
  const now = new Date(nowMs);
  const todayUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const heldDays = Math.max(0, Math.floor((todayUtcMs - acquiredMs) / DAY_MS));
  const acquired = new Date(acquiredMs);
  const annivYear = acquired.getUTCFullYear() + 1;
  const annivMonth = acquired.getUTCMonth();
  const lastDay = new Date(Date.UTC(annivYear, annivMonth + 1, 0)).getUTCDate();
  const annivDay = Math.min(acquired.getUTCDate(), lastDay);
  const anniversaryUtcMs = Date.UTC(annivYear, annivMonth, annivDay);
  return { heldDays, longTerm: todayUtcMs > anniversaryUtcMs };
}

/**
 * Matches @workspace/tax-engine request & response contract 100% (F4 & F5):
 * Request:  { entries: [{ id, label, date, btc, priceUsd }], spotPrice, method, disposeBtc, selectedIds?, marginalRate, nowMs? }
 * Response: { consumed, requestedBtc, disposedBtc, unfilledBtc, shortTermGainLossUsd, longTermGainLossUsd, netGainLossUsd, deductibleLossUsd, capitalLossCarryforwardUsd, estimatedTaxOffsetUsd, ordinaryIncomeCapApplied }
 */
function computeLocalTaxDisposal(body) {
  const rawEntries = Array.isArray(body.entries) ? body.entries : [];
  const spotPrice = Number.isFinite(body.spotPrice) && body.spotPrice > 0 ? Number(body.spotPrice) : 0;
  const method = ["HIFO", "FIFO", "LIFO", "SpecID"].includes(body.method) ? body.method : "HIFO";
  const rawRate = body.marginalRate ?? 0;
  const marginalRate = Math.min(1, Math.max(0, Number.isFinite(Number(rawRate)) ? Number(rawRate) : 0));
  const requestedSats = btcToSats(Number(body.disposeBtc));
  const selectedIds = new Set(Array.isArray(body.selectedIds) ? body.selectedIds : []);
  const nowMs = typeof body.nowMs === "number" && Number.isFinite(body.nowMs) ? body.nowMs : Date.now();

  const available = rawEntries
    .filter(
      (lot) =>
        lot &&
        typeof lot.id === "string" &&
        lot.id.length > 0 &&
        Number.isFinite(lot.btc) &&
        lot.btc > 0 &&
        Number.isFinite(lot.priceUsd) &&
        lot.priceUsd > 0 &&
        /^\d{4}-\d{2}-\d{2}$/.test(lot.date) &&
        Number.isFinite(Date.parse(`${lot.date}T00:00:00Z`)),
    )
    .map((lot) => ({ ...lot, availableSats: btcToSats(lot.btc) }))
    .filter((lot) => lot.availableSats > 0);

  const ordered = [...available];
  if (method === "HIFO") {
    ordered.sort((a, b) => b.priceUsd - a.priceUsd || a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  } else if (method === "FIFO") {
    ordered.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  } else if (method === "LIFO") {
    ordered.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  }

  const candidates = method === "SpecID" ? ordered.filter((lot) => selectedIds.has(lot.id)) : ordered;

  let remainingSats = requestedSats;
  const consumed = [];

  for (const lot of candidates) {
    if (remainingSats <= 0) break;
    const takeSats = Math.min(lot.availableSats, remainingSats);
    if (takeSats <= 0) continue;
    remainingSats -= takeSats;
    const takeBtc = takeSats / SATS_PER_BTC;
    const lotRemainingBtc = (lot.availableSats - takeSats) / SATS_PER_BTC;
    const costBasisUsd = takeBtc * lot.priceUsd;
    const proceedsUsd = takeBtc * spotPrice;
    const { heldDays, longTerm } = holdingDetails(lot.date, nowMs);
    consumed.push({
      id: lot.id,
      label: lot.label || "",
      date: lot.date,
      consumedBtc: takeBtc,
      remainingBtc: lotRemainingBtc,
      costBasisUsd,
      proceedsUsd,
      gainLossUsd: proceedsUsd - costBasisUsd,
      heldDays,
      longTerm,
    });
  }

  const shortTermGainLossUsd = consumed.filter((l) => !l.longTerm).reduce((s, l) => s + l.gainLossUsd, 0);
  const longTermGainLossUsd = consumed.filter((l) => l.longTerm).reduce((s, l) => s + l.gainLossUsd, 0);
  const netGainLossUsd = shortTermGainLossUsd + longTermGainLossUsd;
  const netLossUsd = Math.max(0, -netGainLossUsd);
  const deductibleLossUsd = Math.min(ORDINARY_INCOME_LOSS_CAP_USD, netLossUsd);
  const capitalLossCarryforwardUsd = Math.max(0, netLossUsd - deductibleLossUsd);

  return {
    consumed,
    requestedBtc: requestedSats / SATS_PER_BTC,
    disposedBtc: (requestedSats - remainingSats) / SATS_PER_BTC,
    unfilledBtc: remainingSats / SATS_PER_BTC,
    shortTermGainLossUsd,
    longTermGainLossUsd,
    netGainLossUsd,
    deductibleLossUsd,
    capitalLossCarryforwardUsd,
    estimatedTaxOffsetUsd: deductibleLossUsd * marginalRate,
    ordinaryIncomeCapApplied: netLossUsd > ORDINARY_INCOME_LOSS_CAP_USD,
  };
}

function startLocalServer() {
  return new Promise((resolve, reject) => {
    let boundPort = 0;
    const server = http.createServer(async (req, res) => {
      try {
        const hostHeader = String(req.headers.host || "").toLowerCase();
        const allowedHosts = new Set([`127.0.0.1:${boundPort}`, `localhost:${boundPort}`]);
        if (!allowedHosts.has(hostHeader)) {
          return sendJson(res, 403, { error: "Forbidden host" });
        }
        const originHeader = req.headers.origin ? String(req.headers.origin).toLowerCase() : "";
        if (originHeader) {
          const allowedOrigins = new Set([`http://127.0.0.1:${boundPort}`, `http://localhost:${boundPort}`]);
          if (!allowedOrigins.has(originHeader)) {
            return sendJson(res, 403, { error: "Forbidden origin" });
          }
        }

        const parsed = new URL(req.url || "/", `http://127.0.0.1:${boundPort}`);
        const pathname = parsed.pathname;

        if (pathname.startsWith("/api/")) {
          if (pathname === "/api/stripe/license") {
            return sendJson(res, 200, { licensed: true, standalone: true });
          }
          if (pathname === "/api/stripe/product") {
            return sendJson(res, 503, { error: "Standalone local edition has no remote checkout." });
          }
          if (pathname === "/api/desktop/releases") {
            return sendJson(res, 200, { releases: {} });
          }
          if (pathname === "/api/funnel/event") {
            return sendJson(res, 200, { ok: true });
          }
          if (pathname === "/api/btc/snapshot") return sendJson(res, 200, await getSnapshot());
          if (pathname === "/api/btc/chart") return sendJson(res, 200, await getChart(parsed.searchParams.get("timeframe") || "30D"));
          if (pathname === "/api/btc/daily") return sendJson(res, 200, await getDaily(parsed.searchParams.get("days")));
          if (pathname === "/api/btc/spread") return sendJson(res, 200, await getSpread());
          if (pathname === "/api/btc/sentiment") return sendJson(res, 200, await getSentiment());
          if (pathname === "/api/btc/mempool") return sendJson(res, 200, await getMempool());
          if (pathname === "/api/btc/network") return sendJson(res, 200, await getNetwork());
          if (pathname === "/api/btc/fx") return sendJson(res, 200, await getFx());
          if (pathname.startsWith("/api/btc/address/")) {
            const addr = decodeURIComponent(pathname.slice("/api/btc/address/".length));
            return sendJson(res, 200, await getAddress(addr));
          }
          if (pathname === "/api/pro/tax-disposal" && req.method === "POST") {
            const body = await readBody(req);
            return sendJson(res, 200, computeLocalTaxDisposal(body));
          }
          return sendJson(res, 404, { error: "Not found" });
        }

        const cleanRel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
        let filePath = path.resolve(APP_DIR, cleanRel);
        const insideApp = filePath === APP_DIR || filePath.startsWith(APP_DIR + path.sep);
        const existsAsFile = insideApp && fs.existsSync(filePath) && !fs.statSync(filePath).isDirectory();
        if (!existsAsFile) {
          const looksLikeAsset = pathname.startsWith("/assets/") || /\.[a-z0-9]{1,8}$/i.test(pathname);
          if (looksLikeAsset) {
            res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
            res.end("Not found");
            return;
          }
          filePath = path.join(APP_DIR, "index.html");
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
        fs.createReadStream(filePath).pipe(res);
      } catch (err) {
        const status = Number.isInteger(err?.statusCode) ? err.statusCode : 502;
        sendJson(res, status, { error: err?.message || "Local feed unavailable" });
      }
    });

    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      boundPort = addr.port;
      resolve({ server, port: addr.port, origin: `http://127.0.0.1:${addr.port}` });
    });
  });
}

module.exports = { startLocalServer, computeLocalTaxDisposal };

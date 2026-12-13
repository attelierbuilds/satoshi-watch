import { Router, type IRouter } from "express";
import { getMonitorStatus } from "../lib/alertMonitor";
import { requireLicense } from "../lib/requireLicense";
import { logger } from "../lib/logger";

const router: IRouter = Router();

interface CacheEntry<T> {
  data: T;
  fetchedAt: number;
  ttlMs: number;
}

const MAX_CACHE_ENTRIES = 500;
const cache = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();

function setCacheBounded<T>(key: string, entry: CacheEntry<T>) {
  if (cache.size >= MAX_CACHE_ENTRIES && !cache.has(key)) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, entry);
}

async function getCached<T>(
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>,
): Promise<T> {
  const now = Date.now();
  const existing = cache.get(key) as CacheEntry<T> | undefined;
  if (existing && now - existing.fetchedAt < existing.ttlMs) {
    return existing.data;
  }

  const running = inflight.get(key) as Promise<T> | undefined;
  if (running) return running;

  const p = (async () => {
    try {
      const fresh = await fetcher();
      setCacheBounded(key, { data: fresh, fetchedAt: Date.now(), ttlMs });
      return fresh;
    } catch (err) {
      // Bounded stale-while-error: never serve stale data indefinitely, and flag it explicitly
      const maxStaleMs = Math.min(ttlMs * 5, 15 * 60 * 1000);
      if (existing && now - existing.fetchedAt <= maxStaleMs) {
        if (existing.data && typeof existing.data === "object" && !Array.isArray(existing.data)) {
          return {
            ...(existing.data as Record<string, unknown>),
            stale: true,
            observedAt: new Date(existing.fetchedAt).toISOString(),
          } as T;
        }
        return existing.data;
      }
      throw err;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, p);
  return p;
}

async function fetchJson<T>(url: string, timeoutMs = 7000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "SatoshiWatch/1.0",
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

interface PricePoint {
  timestamp: number;
  price: number;
}

async function fetchDailySeriesInternal(days: number): Promise<PricePoint[]> {
  // 1. Kraken OHLC daily (institutional uptime, no API key, up to 720 days)
  try {
    const since = Math.floor(Date.now() / 1000) - (days + 5) * 86400;
    const kraken = await fetchJson<{
      error: string[];
      result?: { XXBTZUSD?: Array<[number, string, string, string, string, string, string, number]> };
    }>(`https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1440&since=${since}`, 7000);
    const rows = kraken?.result?.XXBTZUSD;
    if (Array.isArray(rows) && rows.length >= 30) {
      return rows.slice(-days).map((r) => ({
        timestamp: r[0] * 1000,
        price: parseFloat(r[4]),
      }));
    }
  } catch {
    // Fall through
  }

  // 2. CryptoCompare histoday
  try {
    const cc = await fetchJson<{
      Data?: { Data?: Array<{ time: number; close: number }> };
    }>(`https://min-api.cryptocompare.com/data/v2/histoday?fsym=BTC&tsym=USD&limit=${days}`, 7000);
    const rows = cc?.Data?.Data;
    if (Array.isArray(rows) && rows.length >= 30) {
      return rows
        .filter((r) => r.close > 0)
        .map((r) => ({ timestamp: r.time * 1000, price: r.close }));
    }
  } catch {
    // Fall through
  }

  // 3. CoinGecko daily
  const cg = await fetchJson<{ prices: [number, number][] }>(
    `https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=usd&days=${days}&interval=daily`,
    8000,
  );
  if (Array.isArray(cg.prices) && cg.prices.length >= 30) {
    return cg.prices.map(([ts, px]) => ({ timestamp: ts, price: px }));
  }

  throw new Error("All daily history providers failed");
}

async function fetchMetaSlow(): Promise<{
  ath: number | null;
  change7dPct: number;
  change30dPct: number;
  marketCap: number | null;
  volume24h: number | null;
}> {
  // Slow-changing metadata (ATH, market cap, 7d/30d %) cached for 5 minutes
  return getCached("btc-meta-slow", 5 * 60 * 1000, async () => {
    try {
      const cg = await fetchJson<{
        market_data: {
          price_change_percentage_7d: number;
          price_change_percentage_30d: number;
          ath: { usd: number };
          market_cap: { usd: number };
          total_volume: { usd: number };
        };
      }>(
        "https://api.coingecko.com/api/v3/coins/bitcoin?localization=false&tickers=false&community_data=false&developer_data=false",
        7000,
      );
      const md = cg.market_data;
      if (md?.ath?.usd && md.ath.usd > 0) {
        return {
          ath: md.ath.usd,
          change7dPct: md.price_change_percentage_7d ?? 0,
          change30dPct: md.price_change_percentage_30d ?? 0,
          marketCap: md.market_cap?.usd && md.market_cap.usd > 0 ? md.market_cap.usd : null,
          volume24h: md.total_volume?.usd && md.total_volume.usd > 0 ? md.total_volume.usd : null,
        };
      }
    } catch {
      // Derive 7d / 30d from daily candles if CoinGecko is rate-limited; NEVER fabricate ATH or marketCap
    }

    const daily = await getCached("btc-daily-220", 10 * 60 * 1000, () =>
      fetchDailySeriesInternal(220),
    );
    const last = daily[daily.length - 1]?.price ?? 0;
    const d7 = daily[Math.max(0, daily.length - 8)]?.price ?? last;
    const d30 = daily[Math.max(0, daily.length - 31)]?.price ?? last;

    return {
      ath: null,
      change7dPct: d7 > 0 ? ((last - d7) / d7) * 100 : 0,
      change30dPct: d30 > 0 ? ((last - d30) / d30) * 100 : 0,
      marketCap: null,
      volume24h: null,
    };
  });
}

// 1. Live Spot Snapshot (15s cache, Kraken -> CryptoCompare -> Coinbase)
router.get("/btc/snapshot", async (_req, res) => {
  try {
    const data = await getCached("btc-snapshot", 15_000, async () => {
      const meta = await fetchMetaSlow().catch(() => ({
        ath: null as number | null,
        change7dPct: 0,
        change30dPct: 0,
        marketCap: null as number | null,
        volume24h: null as number | null,
      }));

      const computeAth = (spot: number) => {
        if (meta.ath === null || meta.ath <= 0) {
          return { ath: null, athChangePct: null };
        }
        const effectiveAth = Math.max(meta.ath, spot);
        return {
          ath: effectiveAth,
          athChangePct: ((spot - effectiveAth) / effectiveAth) * 100,
        };
      };

      // Primary: Kraken real-time ticker
      try {
        const kraken = await fetchJson<{
          error: string[];
          result?: {
            XXBTZUSD?: {
              c: [string, string];
              v: [string, string];
              p: [string, string];
              l: [string, string];
              h: [string, string];
              o: string;
            };
          };
        }>("https://api.kraken.com/0/public/Ticker?pair=XBTUSD", 6000);
        const t = kraken?.result?.XXBTZUSD;
        if (t && parseFloat(t.c[0]) > 0) {
          const price = parseFloat(t.c[0]);
          const open = parseFloat(t.o);
          const change24hPct = open > 0 ? ((price - open) / open) * 100 : 0;
          const high24h = parseFloat(t.h[1]) || price;
          const low24h = parseFloat(t.l[1]) || price;
          const { ath, athChangePct } = computeAth(price);
          const krakenVol = parseFloat(t.v[1]) * price;
          const volUsd =
            meta.volume24h !== null && meta.volume24h > 0
              ? meta.volume24h
              : krakenVol > 0
                ? krakenVol
                : null;
          return {
            price,
            change24hPct,
            change7dPct: meta.change7dPct,
            change30dPct: meta.change30dPct,
            high24h,
            low24h,
            ath,
            athChangePct,
            marketCap: meta.marketCap,
            volume24h: volUsd,
            lastUpdated: Date.now(),
            source: "kraken",
          };
        }
      } catch {
        // Fall through
      }

      // Secondary: CryptoCompare full ticker
      try {
        const cc = await fetchJson<{
          RAW?: {
            BTC?: {
              USD?: {
                PRICE: number;
                CHANGEPCT24HOUR: number;
                HIGH24HOUR: number;
                LOW24HOUR: number;
                MKTCAP: number;
                TOTALVOLUME24HTO: number;
              };
            };
          };
        }>("https://min-api.cryptocompare.com/data/pricemultifull?fsyms=BTC&tsyms=USD", 6000);
        const raw = cc?.RAW?.BTC?.USD;
        if (raw && raw.PRICE > 0) {
          const { ath, athChangePct } = computeAth(raw.PRICE);
          return {
            price: raw.PRICE,
            change24hPct: raw.CHANGEPCT24HOUR ?? 0,
            change7dPct: meta.change7dPct,
            change30dPct: meta.change30dPct,
            high24h: raw.HIGH24HOUR ?? raw.PRICE,
            low24h: raw.LOW24HOUR ?? raw.PRICE,
            ath,
            athChangePct,
            marketCap: raw.MKTCAP && raw.MKTCAP > 0 ? raw.MKTCAP : meta.marketCap,
            volume24h:
              raw.TOTALVOLUME24HTO && raw.TOTALVOLUME24HTO > 0
                ? raw.TOTALVOLUME24HTO
                : meta.volume24h,
            lastUpdated: Date.now(),
            source: "cryptocompare",
          };
        }
      } catch {
        // Fall through
      }

      // Tertiary: Coinbase Exchange stats (real 24h open/high/low/volume)
      const cb = await fetchJson<{ last?: string; open?: string; high?: string; low?: string; volume?: string }>(
        "https://api.exchange.coinbase.com/products/BTC-USD/stats",
        6000,
      );
      const price = parseFloat(cb.last ?? "0");
      if (price > 0) {
        const open = parseFloat(cb.open ?? "0");
        const { ath, athChangePct } = computeAth(price);
        const cbVol = parseFloat(cb.volume ?? "0") * price;
        return {
          price,
          change24hPct: open > 0 ? ((price - open) / open) * 100 : 0,
          change7dPct: meta.change7dPct,
          change30dPct: meta.change30dPct,
          high24h: parseFloat(cb.high ?? "0") || price,
          low24h: parseFloat(cb.low ?? "0") || price,
          ath,
          athChangePct,
          marketCap: meta.marketCap,
          volume24h:
            meta.volume24h !== null && meta.volume24h > 0
              ? meta.volume24h
              : cbVol > 0
                ? cbVol
                : null,
          lastUpdated: Date.now(),
          source: "coinbase",
        };
      }

      throw new Error("All spot providers failed");
    });

    res.json(data);
  } catch (err) {
    logger.error({ err }, "BTC snapshot provider failure");
    res.status(503).json({ error: "Live market data temporarily unavailable." });
  }
});

// 2. Chart History (2m cache, Kraken OHLC -> CryptoCompare -> CoinGecko)
router.get("/btc/chart", async (req, res) => {
  const tf = String(req.query.timeframe || "7D").toUpperCase();
  const validTfs = new Set(["1D", "7D", "30D", "90D", "1Y"]);
  const timeframe = validTfs.has(tf) ? tf : "7D";

  try {
    const points = await getCached<PricePoint[]>(`btc-chart-${timeframe}`, 2 * 60 * 1000, async () => {
      const krakenCfg: Record<string, { interval: number; lookbackSec: number }> = {
        "1D": { interval: 15, lookbackSec: 86400 },
        "7D": { interval: 60, lookbackSec: 7 * 86400 },
        "30D": { interval: 240, lookbackSec: 30 * 86400 },
        "90D": { interval: 1440, lookbackSec: 90 * 86400 },
        "1Y": { interval: 1440, lookbackSec: 365 * 86400 },
      };

      // Primary: Kraken OHLC
      try {
        const cfg = krakenCfg[timeframe];
        const since = Math.floor(Date.now() / 1000) - cfg.lookbackSec;
        const kraken = await fetchJson<{
          error: string[];
          result?: { XXBTZUSD?: Array<[number, string, string, string, string]> };
        }>(`https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=${cfg.interval}&since=${since}`, 7000);
        const rows = kraken?.result?.XXBTZUSD;
        if (Array.isArray(rows) && rows.length > 5) {
          const step = Math.max(1, Math.floor(rows.length / 80));
          const sampled: PricePoint[] = [];
          for (let i = 0; i < rows.length; i += step) {
            sampled.push({ timestamp: rows[i][0] * 1000, price: parseFloat(rows[i][4]) });
          }
          const last = rows[rows.length - 1];
          if (sampled[sampled.length - 1]?.timestamp !== last[0] * 1000) {
            sampled.push({ timestamp: last[0] * 1000, price: parseFloat(last[4]) });
          }
          return sampled;
        }
      } catch {
        // Fall through
      }

      // Secondary: CryptoCompare
      const ccCfg: Record<string, { ep: string; limit: number }> = {
        "1D": { ep: "histohour", limit: 24 },
        "7D": { ep: "histohour", limit: 168 },
        "30D": { ep: "histoday", limit: 30 },
        "90D": { ep: "histoday", limit: 90 },
        "1Y": { ep: "histoday", limit: 365 },
      };
      const p = ccCfg[timeframe];
      const cc = await fetchJson<{ Data?: { Data?: Array<{ time: number; close: number }> } }>(
        `https://min-api.cryptocompare.com/data/v2/${p.ep}?fsym=BTC&tsym=USD&limit=${p.limit}`,
        7000,
      );
      const rows = cc?.Data?.Data;
      if (Array.isArray(rows) && rows.length > 5) {
        return rows
          .filter((r) => r.close > 0)
          .map((r) => ({ timestamp: r.time * 1000, price: r.close }));
      }

      throw new Error("All chart providers failed");
    });

    res.json({ timeframe, points });
  } catch (err) {
    logger.error({ err, timeframe }, "BTC chart provider failure");
    res.status(503).json({ error: "Chart history temporarily unavailable." });
  }
});

// 3. Exact Daily Closing History (10m cache, un-downsampled for exact 200D SMA & Wilder RSI-14)
router.get("/btc/daily", requireLicense, async (req, res) => {
  const days = Math.max(30, Math.min(365, parseInt(String(req.query.days || "220"), 10) || 220));
  try {
    const points = await getCached<PricePoint[]>(`btc-daily-${days}`, 10 * 60 * 1000, () =>
      fetchDailySeriesInternal(days),
    );
    res.json({ days, points });
  } catch (err) {
    logger.error({ err, days }, "BTC daily history provider failure");
    res.status(503).json({ error: "Daily closing history temporarily unavailable." });
  }
});

// 4. Fear & Greed Index (10m cache)
router.get("/btc/sentiment", requireLicense, async (_req, res) => {
  try {
    const data = await getCached("btc-fng", 10 * 60 * 1000, async () => {
      const fng = await fetchJson<{
        data: Array<{ value: string; value_classification: string }>;
      }>("https://api.alternative.me/fng/?limit=7", 6000);
      const latest = parseInt(fng.data[0].value, 10);
      const prev = parseInt(fng.data[1]?.value ?? fng.data[0].value, 10);
      const weekAgo = parseInt(fng.data[fng.data.length - 1].value, 10);
      return {
        value: Number.isNaN(latest) ? 50 : latest,
        classification: fng.data[0].value_classification || "Neutral",
        previousValue: Number.isNaN(prev) ? latest : prev,
        delta7d: latest - weekAgo,
        timestamp: Date.now(),
      };
    });
    res.json(data);
  } catch (err) {
    logger.error({ err }, "BTC sentiment provider failure");
    res.status(503).json({ error: "Market sentiment temporarily unavailable." });
  }
});

// 5. Mempool.space Live Fees, Backlog, Block Height & Projected Next 3 Blocks (45s cache)
router.get("/btc/mempool", async (_req, res) => {
  try {
    const data = await getCached("btc-mempool", 45_000, async () => {
      const [fees, backlog, tipHeight, rawBlocks] = await Promise.all([
        fetchJson<{
          fastestFee?: number;
          halfHourFee?: number;
          hourFee?: number;
          economyFee?: number;
          minimumFee?: number;
        }>("https://mempool.space/api/v1/fees/recommended", 6000),
        fetchJson<{ count: number; vsize: number; total_fee: number }>(
          "https://mempool.space/api/mempool",
          6000,
        ),
        fetch("https://mempool.space/api/blocks/tip/height", { signal: AbortSignal.timeout(6000) })
          .then((r) => (r.ok ? r.text() : ""))
          .then((t) => parseInt(t.trim(), 10))
          .catch(() => 0),
        fetchJson<
          Array<{
            blockSize: number;
            blockVSize: number;
            nTx: number;
            medianFee?: number;
            feeRange?: number[];
          }>
        >("https://mempool.space/api/v1/fees/mempool-blocks", 6000).catch(() => []),
      ]);

      const finiteOrNull = (v: unknown): number | null =>
        typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

      const nextBlocks = Array.isArray(rawBlocks)
        ? rawBlocks.slice(0, 3).map((b, idx) => {
            const med = finiteOrNull(b.medianFee);
            const minRaw = finiteOrNull(b.feeRange?.[0]);
            const maxRaw = finiteOrNull(b.feeRange?.[b.feeRange.length - 1]);
            return {
              index: idx,
              label: idx === 0 ? "Next block" : idx === 1 ? "~20 min" : "~30 min",
              medianFee: med !== null ? Math.round(med) : null,
              minFee: minRaw !== null ? Math.round(minRaw) : med !== null ? Math.round(med) : null,
              maxFee: maxRaw !== null ? Math.round(maxRaw) : med !== null ? Math.round(med) : null,
              nTx: b.nTx || 0,
              fillPct: Math.min(100, Math.round(((b.blockVSize || 0) / 1_000_000) * 100)),
            };
          })
        : [];

      const fastestFee = finiteOrNull(fees.fastestFee);
      if (fastestFee === null) {
        throw new Error("Mempool fee response missing fastestFee");
      }

      return {
        fees: {
          fastestFee,
          halfHourFee: finiteOrNull(fees.halfHourFee),
          hourFee: finiteOrNull(fees.hourFee),
          economyFee: finiteOrNull(fees.economyFee),
          minimumFee: finiteOrNull(fees.minimumFee),
        },
        backlog: {
          count: backlog.count,
          vsizeMB: Math.round((backlog.vsize / 1_000_000) * 100) / 100,
          totalFeeBtc: Math.round((backlog.total_fee / 100_000_000) * 1000) / 1000,
          blockHeight: Number.isFinite(tipHeight) && tipHeight > 800000 ? tipHeight : undefined,
          nextBlocks,
          lastUpdated: Date.now(),
        },
      };
    });
    res.json(data);
  } catch (err) {
    logger.error({ err }, "Mempool provider failure");
    res.status(503).json({ error: "Mempool telemetry temporarily unavailable." });
  }
});

// 6. Historical BTC Price on a Specific Date (YYYY-MM-DD, Pro licensed, strict calendar validation)
router.get("/btc/price-on-date", requireLicense, async (req, res) => {
  const dateStr = String(req.query.date || "").trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) {
    res.status(400).json({ error: "Use YYYY-MM-DD format" });
    return;
  }

  const yr = Number(m[1]);
  const mo = Number(m[2]);
  const dy = Number(m[3]);
  const checkDate = new Date(Date.UTC(yr, mo - 1, dy));
  if (
    checkDate.getUTCFullYear() !== yr ||
    checkDate.getUTCMonth() !== mo - 1 ||
    checkDate.getUTCDate() !== dy
  ) {
    res.status(400).json({ error: "Invalid calendar date" });
    return;
  }

  const startMs = checkDate.getTime();
  const todayUtcMs = Date.UTC(
    new Date().getUTCFullYear(),
    new Date().getUTCMonth(),
    new Date().getUTCDate(),
  );
  if (startMs < Date.UTC(2011, 0, 1) || startMs > todayUtcMs) {
    res.status(400).json({ error: "Date must be between 2011-01-01 and today (UTC)" });
    return;
  }

  try {
    const result = await getCached(
      `btc-date-${dateStr}`,
      24 * 60 * 60 * 1000,
      async () => {
        // Primary: Coinbase Exchange daily candle (BTC-USD)
        try {
          const cb = await fetchJson<Array<[number, number, number, number, number, number]>>(
            `https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=86400&start=${dateStr}T00:00:00Z&end=${dateStr}T23:59:59Z`,
            7000,
          );
          const candle = Array.isArray(cb) ? cb[0] : null;
          if (candle && typeof candle[4] === "number" && candle[4] > 0) {
            return {
              date: dateStr,
              price: Math.round(candle[4] * 100) / 100,
              source: "coinbase",
            };
          }
        } catch {
          // Fall through
        }

        // Secondary: Binance Vision daily kline (BTCUSDT)
        try {
          const bn = await fetchJson<Array<[number, string, string, string, string]>>(
            `https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1d&startTime=${startMs}&limit=1`,
            7000,
          );
          const row = Array.isArray(bn) ? bn[0] : null;
          if (row && Math.abs(row[0] - startMs) < 86400 * 1000) {
            const closePx = parseFloat(row[4]);
            if (closePx > 0) {
              return {
                date: dateStr,
                price: Math.round(closePx * 100) / 100,
                source: "binance",
              };
            }
          }
        } catch {
          // Fall through
        }

        // Tertiary: Kraken daily OHLC — ONLY exact day match (never fall back to rows[0])
        const sinceSec = Math.floor(startMs / 1000) - 86400;
        const kraken = await fetchJson<{
          result?: { XXBTZUSD?: Array<[number, string, string, string, string]> };
        }>(`https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1440&since=${sinceSec}`, 7000);
        const rows = kraken?.result?.XXBTZUSD;
        if (Array.isArray(rows) && rows.length > 0) {
          const match = rows.find((r) => Math.abs(r[0] * 1000 - startMs) < 86400 * 1000);
          if (match) {
            const px = parseFloat(match[4]);
            if (px > 0) {
              return {
                date: dateStr,
                price: Math.round(px * 100) / 100,
                source: "kraken",
              };
            }
          }
        }

        return null;
      },
    );

    if (!result) {
      res.status(404).json({ error: "No historical price found for that date." });
      return;
    }

    res.json(result);
  } catch (err) {
    logger.error({ err }, "Historical price lookup failed");
    res.status(503).json({ error: "Historical price lookup temporarily unavailable." });
  }
});

// 7. Live FX Rates (USD base -> EUR, GBP, CAD, cached 6 hours)
router.get("/btc/fx", async (_req, res) => {
  try {
    const data = await getCached("btc-fx-usd", 6 * 60 * 60 * 1000, async () => {
      try {
        const er = await fetchJson<{
          rates?: Record<string, number>;
        }>("https://open.er-api.com/v6/latest/USD", 6000);
        if (er?.rates?.EUR && er?.rates?.GBP && er?.rates?.CAD) {
          return {
            USD: 1,
            EUR: Math.round(er.rates.EUR * 10000) / 10000,
            GBP: Math.round(er.rates.GBP * 10000) / 10000,
            CAD: Math.round(er.rates.CAD * 10000) / 10000,
            lastUpdated: Date.now(),
          };
        }
      } catch {
        // Fall through
      }

      // Secondary: Frankfurter (ECB daily rates, free, no key)
      const ff = await fetchJson<{
        rates?: Record<string, number>;
      }>("https://api.frankfurter.app/latest?from=USD&to=EUR,GBP,CAD", 6000);
      if (ff?.rates?.EUR && ff?.rates?.GBP && ff?.rates?.CAD) {
        return {
          USD: 1,
          EUR: ff.rates.EUR,
          GBP: ff.rates.GBP,
          CAD: ff.rates.CAD,
          lastUpdated: Date.now(),
        };
      }

      throw new Error("All FX providers failed");
    });

    res.json(data);
  } catch (err) {
    logger.error({ err }, "FX provider failure");
    res.status(503).json({ error: "Live FX rates temporarily unavailable." });
  }
});

// 8. Live Multi-Exchange Spread & Coinbase Premium Index (15s cache, Pro licensed)
router.get("/btc/spread", requireLicense, async (_req, res) => {
  try {
    const data = await getCached("btc-spread", 15_000, async () => {
      const [kraken, coinbase, binance, bitstamp] = await Promise.all([
        fetchJson<{ result?: { XXBTZUSD?: { c?: [string, string] } } }>(
          "https://api.kraken.com/0/public/Ticker?pair=XBTUSD",
          5000,
        )
          .then((r) => parseFloat(r?.result?.XXBTZUSD?.c?.[0] ?? "0"))
          .catch(() => 0),
        fetchJson<{ price?: string }>(
          "https://api.exchange.coinbase.com/products/BTC-USD/ticker",
          5000,
        )
          .then((r) => parseFloat(r?.price ?? "0"))
          .catch(() => 0),
        fetchJson<{ price?: string }>(
          "https://data-api.binance.vision/api/v3/ticker/price?symbol=BTCUSDT",
          5000,
        )
          .then((r) => parseFloat(r?.price ?? "0"))
          .catch(() => 0),
        fetchJson<{ last?: string }>(
          "https://www.bitstamp.net/api/v2/ticker/btcusd/",
          5000,
        )
          .then((r) => parseFloat(r?.last ?? "0"))
          .catch(() => 0),
      ]);

      const venues = [
        { name: "Coinbase", pair: "BTC-USD", price: coinbase },
        { name: "Kraken", pair: "XBT-USD", price: kraken },
        { name: "Bitstamp", pair: "BTC-USD", price: bitstamp },
        { name: "Binance", pair: "BTC-USDT", price: binance },
      ].filter((v) => Number.isFinite(v.price) && v.price > 0);

      const prices = venues.map((v) => v.price);
      const minPrice = prices.length ? Math.min(...prices) : 0;
      const maxPrice = prices.length ? Math.max(...prices) : 0;
      const spreadUsd = Math.round((maxPrice - minPrice) * 100) / 100;
      const spreadBps = minPrice > 0 ? Math.round(((maxPrice - minPrice) / minPrice) * 10_000 * 10) / 10 : 0;

      // Coinbase Premium vs global reference (Binance or Kraken)
      const refPrice = binance > 0 ? binance : kraken;
      const coinbasePremiumUsd =
        coinbase > 0 && refPrice > 0 ? Math.round((coinbase - refPrice) * 100) / 100 : 0;
      const coinbasePremiumBps =
        coinbase > 0 && refPrice > 0
          ? Math.round(((coinbase - refPrice) / refPrice) * 10_000 * 10) / 10
          : 0;

      return {
        venues,
        spreadUsd,
        spreadBps,
        coinbasePremiumUsd,
        coinbasePremiumBps,
        lastUpdated: Date.now(),
      };
    });
    res.json(data);
  } catch (err) {
    logger.error({ err }, "BTC spread provider failure");
    res.status(503).json({ error: "Exchange spread data temporarily unavailable." });
  }
});

// 9. Bitcoin Protocol Heartbeat: Hashrate, Difficulty Adjustment & Exact Supply (5m cache)
// Computed in exact integer satoshis (BigInt) so fractional BTC in current halving era is preserved.
export function computeCirculatingSupplyBtc(height: number): number {
  let remaining = BigInt(Math.max(0, Math.floor(height)));
  let subsidySats = 5_000_000_000n; // 50 BTC in satoshis
  let totalSats = 0n;
  const EPOCH_BLOCKS = 210_000n;
  while (remaining > 0n && subsidySats > 0n) {
    const blocksInEpoch = remaining < EPOCH_BLOCKS ? remaining : EPOCH_BLOCKS;
    totalSats += blocksInEpoch * subsidySats;
    remaining -= blocksInEpoch;
    subsidySats >>= 1n; // Exact Bitcoin Core integer right-shift halving
  }
  return Number(totalSats) / 1e8;
}

router.get("/btc/network", requireLicense, async (_req, res) => {
  try {
    const data = await getCached("btc-network", 5 * 60 * 1000, async () => {
      const [diff, hashrateResp, tipHeight] = await Promise.all([
        fetchJson<{
          progressPercent: number;
          difficultyChange: number;
          estimatedRetargetDate: number;
          remainingBlocks: number;
          remainingTime: number;
          previousRetarget: number;
        }>("https://mempool.space/api/v1/difficulty-adjustment", 6000).catch(() => null),
        fetchJson<{
          currentHashrate?: number;
          currentDifficulty?: number;
        }>("https://mempool.space/api/v1/mining/hashrate/1w", 6000).catch(() => null),
        fetch("https://mempool.space/api/blocks/tip/height", { signal: AbortSignal.timeout(6000) })
          .then((r) => (r.ok ? r.text() : ""))
          .then((t) => parseInt(t.trim(), 10))
          .catch(() => 0),
      ]);

      if (!Number.isFinite(tipHeight) || tipHeight <= 800_000) {
        throw new Error("Mempool tip height unavailable");
      }
      const height = tipHeight;
      const supplyBtc = computeCirculatingSupplyBtc(height);
      const hashrateEh = hashrateResp?.currentHashrate
        ? Math.round((hashrateResp.currentHashrate / 1e18) * 10) / 10
        : null;

      return {
        blockHeight: height,
        circulatingSupplyBtc: supplyBtc,
        maxSupplyBtc: 21_000_000,
        supplyMinedPct: Math.round((supplyBtc / 21_000_000) * 10000) / 100,
        hashrateEh,
        difficulty: diff
          ? {
              progressPct: Math.round(diff.progressPercent * 10) / 10,
              estimatedChangePct: Math.round(diff.difficultyChange * 100) / 100,
              remainingBlocks: diff.remainingBlocks,
              estimatedRetargetDate: diff.estimatedRetargetDate,
            }
          : null,
        lastUpdated: Date.now(),
      };
    });
    res.json(data);
  } catch (err) {
    logger.error({ err }, "BTC network provider failure");
    res.status(503).json({ error: "Bitcoin protocol telemetry temporarily unavailable." });
  }
});

// 10. Watch-Only Public Bitcoin Address On-Chain Balance & UTXO Scanner (60s cache)
const BTC_ADDRESS_REGEX = /^(bc1[a-zA-HJ-NP-Z0-9]{25,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/;

router.get("/btc/address/:addr", requireLicense, async (req, res) => {
  const addr = String(req.params.addr || "").trim();
  if (!BTC_ADDRESS_REGEX.test(addr)) {
    res.status(400).json({ error: "Enter a valid public Bitcoin address (bc1…, 1…, or 3…)." });
    return;
  }

  try {
    const data = await getCached(`btc-addr-${addr}`, 60_000, async () => {
      const [info, utxos] = await Promise.all([
        fetchJson<{
          chain_stats: { funded_txo_sum: number; spent_txo_sum: number; tx_count: number };
          mempool_stats: { funded_txo_sum: number; spent_txo_sum: number };
        }>(`https://mempool.space/api/address/${addr}`, 7000),
        fetchJson<Array<{ txid: string; vout: number; value: number }>>(
          `https://mempool.space/api/address/${addr}/utxo`,
          7000,
        ).catch(() => []),
      ]);

      const confirmedSats =
        (info.chain_stats?.funded_txo_sum ?? 0) - (info.chain_stats?.spent_txo_sum ?? 0);
      const unconfirmedSats =
        (info.mempool_stats?.funded_txo_sum ?? 0) - (info.mempool_stats?.spent_txo_sum ?? 0);
      const totalSats = Math.max(0, confirmedSats + unconfirmedSats);
      const utxoList = Array.isArray(utxos) ? utxos : [];
      const smallUtxoCount = utxoList.filter((u) => u.value < 1_000_000).length;

      return {
        address: addr,
        confirmedSats: Math.max(0, confirmedSats),
        unconfirmedSats,
        totalBtc: Math.round((totalSats / 100_000_000) * 1e8) / 1e8,
        utxoCount: utxoList.length,
        smallUtxoCount,
        txCount: info.chain_stats?.tx_count ?? 0,
      };
    });
    res.json(data);
  } catch (err) {
    res.status(503).json({ error: "Could not query Mempool.space for this address." });
  }
});

// 11. Live System Status & 24/7 Alert Monitor Diagnostics
router.get("/btc/status", (_req, res) => {
  const monitor = getMonitorStatus();
  res.json({
    ok: true,
    uptimeSec: Math.floor(process.uptime()),
    cacheEntries: cache.size,
    monitor,
    legal: {
      privacy: "/api/legal/privacy",
      terms: "/api/legal/terms",
      support: "/api/legal/support",
    },
  });
});

export default router;

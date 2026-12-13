import { useMemo, useState } from "react";
import { SlidersHorizontal, Lock, ChevronDown, ChevronUp } from "lucide-react";
import {
  useGetBtcDaily, getGetBtcDailyQueryKey,
  useGetBtcSentiment, getGetBtcSentimentQueryKey,
  useGetBtcNetwork, getGetBtcNetworkQueryKey,
  useGetBtcSnapshot, getGetBtcSnapshotQueryKey,
} from "@workspace/api-client-react";
import { Skel, ErrorBox, Row, Bar, StatusBadge } from "@/components/kit";
import { usePrefs, useLocalState, pct, tone } from "@/lib/prefs";

type OptionalSignalId = "sma200" | "mayer" | "rsi14" | "drawdown" | "network";

const OPTIONAL_SIGNALS: Array<{ id: OptionalSignalId; label: string }> = [
  { id: "sma200", label: "200-Day SMA" },
  { id: "mayer", label: "Mayer Multiple" },
  { id: "rsi14", label: "RSI-14" },
  { id: "drawdown", label: "ATH Drawdown" },
  { id: "network", label: "Protocol Heartbeat" },
];

const DEFAULT_ENABLED: OptionalSignalId[] = ["sma200", "mayer", "rsi14", "drawdown", "network"];

function rsi14(closes: number[]) {
  if (closes.length < 15) return null;
  let g = 0, l = 0;
  for (let i = 1; i <= 14; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) g += d;
    else l -= d;
  }
  g /= 14;
  l /= 14;
  for (let i = 15; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    g = (g * 13 + Math.max(d, 0)) / 14;
    l = (l * 13 + Math.max(-d, 0)) / 14;
  }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}

function decisionPillClass(stance: "buy" | "neutral" | "caution") {
  if (stance === "buy") return "bg-[#1A7F5A]/10 text-[#1A7F5A] border border-[#1A7F5A]/25";
  if (stance === "caution") return "bg-[#C23B22]/10 text-[#C23B22] border border-[#C23B22]/25";
  return "bg-[#11232F]/[0.06] text-[#11232F] border border-[#11232F]/15";
}

export default function SignalsPage() {
  const p = usePrefs();
  const [enabled, setEnabled] = useLocalState<OptionalSignalId[]>("sw.signals.enabled", DEFAULT_ENABLED);
  const [customizing, setCustomizing] = useState(false);
  const [expandedGuide, setExpandedGuide] = useState<Record<string, boolean>>({});

  const dailyQ = useGetBtcDaily({ days: 365 }, { query: { queryKey: getGetBtcDailyQueryKey({ days: 365 }) } });
  const sentQ = useGetBtcSentiment({ query: { queryKey: getGetBtcSentimentQueryKey() } });
  const netQ = useGetBtcNetwork({ query: { queryKey: getGetBtcNetworkQueryKey(), refetchInterval: 60_000 } });
  const { data: snap, isError: snapErr } = useGetBtcSnapshot({ query: { queryKey: getGetBtcSnapshotQueryKey() } });

  const enabledSet = useMemo(() => new Set(enabled), [enabled]);
  const toggleSignal = (id: OptionalSignalId) => {
    setEnabled(enabledSet.has(id) ? enabled.filter((x) => x !== id) : [...enabled, id]);
  };
  const toggleGuide = (key: string) =>
    setExpandedGuide((prev) => ({ ...prev, [key]: !prev[key] }));

  const m = useMemo(() => {
    const closes = (dailyQ.data?.points ?? []).map((x) => x.price);
    if (closes.length < 200) return null;
    const last = snap?.price ?? closes[closes.length - 1];
    const sma = closes.slice(-200).reduce((a, b) => a + b, 0) / 200;
    const ath = snap?.ath ?? Math.max(...closes);
    return { last, sma, mayer: last / sma, rsi: rsi14(closes), dd: ((last - ath) / ath) * 100, ath };
  }, [dailyQ.data, snap]);

  const tiles = useMemo(() => {
    if (!m) return [];
    const pctFromSma = ((m.last - m.sma) / m.sma) * 100;
    const all = [
      {
        id: "sma200" as const,
        k: "200-Day SMA",
        v: p.money(m.sma, { digits: 0 }),
        n: m.last - m.sma,
        bar: Math.min(100, (m.last / m.sma) * 50),
        stance: (pctFromSma <= -10 ? "buy" : pctFromSma >= 40 ? "caution" : "neutral") as "buy" | "neutral" | "caution",
        decision:
          pctFromSma <= -10
            ? "Below trend — Accumulation zone"
            : pctFromSma >= 40
              ? "Extended above trend — Caution"
              : m.last >= m.sma
                ? "Above trend — Healthy uptrend"
                : "Near 200-day average — Watch closely",
        sub: `Spot is ${pct(pctFromSma, 1)} from the 200-day moving average.`,
        what: "The average daily closing price of Bitcoin over the last 200 days. It separates long-term bull trends from bear markets.",
        how: "Long-term buyers often accumulate when price trades near or below the 200-day SMA, and avoid chasing when price is 40%+ above it.",
      },
      {
        id: "mayer" as const,
        k: "Mayer Multiple",
        v: m.mayer.toFixed(3),
        n: null,
        bar: Math.min(100, (m.mayer / 2.4) * 100),
        stance: (m.mayer < 0.85 ? "buy" : m.mayer > 2.0 ? "caution" : "neutral") as "buy" | "neutral" | "caution",
        decision:
          m.mayer < 0.85
            ? "Deep value — Historically cheap"
            : m.mayer < 1.0
              ? "Cool — Below 200-day baseline"
              : m.mayer > 2.4
                ? "Overheated — Historically frothy"
                : m.mayer > 2.0
                  ? "Hot — Elevated cycle risk"
                  : "Balanced — Mid-cycle range",
        sub: "Current spot price divided by the 200-Day SMA.",
        what: "Measures how stretched Bitcoin is relative to its 200-day average. Historical median sits near 1.0 to 1.3.",
        how: "Readings below 0.85 have historically marked strong long-term value zones; readings above 2.4 have historically signaled late-cycle overheating.",
      },
      {
        id: "rsi14" as const,
        k: "RSI-14",
        v: m.rsi != null ? m.rsi.toFixed(1) : "—",
        n: null,
        bar: m.rsi ?? 0,
        stance: (m.rsi != null && m.rsi <= 35 ? "buy" : m.rsi != null && m.rsi >= 70 ? "caution" : "neutral") as "buy" | "neutral" | "caution",
        decision:
          m.rsi == null
            ? "Pending daily data"
            : m.rsi <= 30
              ? "Oversold — Potential bounce zone"
              : m.rsi <= 40
                ? "Cooling momentum — Watch for dip"
                : m.rsi >= 75
                  ? "Overbought — Pullback risk high"
                  : m.rsi >= 65
                    ? "Strong momentum — Getting stretched"
                    : "Neutral momentum — Balanced",
        sub: "14-day Relative Strength Index (0 to 100 scale).",
        what: "Tracks the speed and size of recent 14-day price moves to spot short-term exhaustion in either direction.",
        how: "Below 30 signals sellers may be exhausted (oversold); above 70 signals buyers may be overextended (overbought). Best combined with trend signals.",
      },
      {
        id: "drawdown" as const,
        k: "ATH Drawdown",
        v: pct(m.dd, 1),
        n: m.dd,
        bar: Math.max(0, 100 + m.dd),
        stance: (m.dd <= -30 ? "buy" : m.dd >= -5 ? "caution" : "neutral") as "buy" | "neutral" | "caution",
        decision:
          m.dd <= -40
            ? "Deep discount — Historical bear zone"
            : m.dd <= -20
              ? "Meaningful pullback — DCA friendly"
              : m.dd >= -5
                ? "Near all-time highs — High euphoria risk"
                : "Moderate pullback — Mid-range",
        sub: `All-time high ${p.money(m.ath, { digits: 0 })}.`,
        what: "Shows how far Bitcoin is currently trading below its highest recorded price.",
        how: "Helps anchor perspective: -20% to -40% pullbacks are normal in Bitcoin cycles and often better DCA entries than buying right at new all-time highs.",
      },
    ];
    return all.filter((t) => enabledSet.has(t.id));
  }, [m, p, enabledSet]);

  const fngDecision = useMemo(() => {
    const v = sentQ.data?.value;
    if (v == null) return null;
    if (v <= 25) return { stance: "buy" as const, label: "Extreme Fear — Historically strong accumulation zone" };
    if (v <= 45) return { stance: "buy" as const, label: "Fear — Cautious market, favorable for steady DCA" };
    if (v >= 75) return { stance: "caution" as const, label: "Extreme Greed — Market overheated, avoid FOMO" };
    if (v >= 60) return { stance: "caution" as const, label: "Greed — Rising optimism, stick to your plan" };
    return { stance: "neutral" as const, label: "Neutral — Balanced sentiment, no extreme" };
  }, [sentQ.data]);

  const net = netQ.data;
  const feedState = snapErr ? "unavailable" : Boolean((snap as { stale?: boolean } | undefined)?.stale) ? "stale" : "live";

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b hairline pb-5">
        <div>
          <div className="eyebrow mb-1.5">Cycle Telemetry</div>
          <h1 className="font-serif text-3xl text-[#11232F] sm:text-4xl">Signals</h1>
          <p className="mt-1.5 max-w-xl text-sm text-[#526470]">
            Choose the signals you care about. Every metric includes what it measures, how to use it, and a live stance based on where it sits right now.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            data-testid="button-customize-signals"
            onClick={() => setCustomizing((v) => !v)}
            className="flex h-10 items-center gap-2 rounded-lg border border-[#11232F]/20 bg-[#FAF8F7] px-3.5 text-xs font-semibold text-[#11232F] hover:bg-white"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {customizing ? "Done customizing" : "Choose signals"}
          </button>
          <div className="rounded-lg border hairline bg-[#FAF8F7] px-4 py-2 text-right">
            <div className="flex items-center justify-end gap-2">
              <span className="eyebrow">Spot</span>
              <StatusBadge state={feedState} />
            </div>
            <div className="num text-base font-bold text-[#11232F]">{snap ? p.money(snap.price) : "—"}</div>
          </div>
        </div>
      </div>

      {customizing && (
        <div className="rounded-xl border hairline bg-[#FAF8F7] p-5">
          <div className="eyebrow">Visible Signals</div>
          <p className="mt-1 text-xs text-[#526470]">
            Toggle any indicator on or off. Fear &amp; Greed is always kept visible as your core sentiment anchor.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#11232F] px-3.5 py-2 text-xs font-semibold text-white">
              <Lock className="h-3 w-3" /> Fear &amp; Greed (Always on)
            </span>
            {OPTIONAL_SIGNALS.map((s) => {
              const on = enabledSet.has(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  data-testid={`toggle-signal-${s.id}`}
                  onClick={() => toggleSignal(s.id)}
                  className={`rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors ${
                    on
                      ? "border-[#11232F] bg-[#11232F]/10 text-[#11232F]"
                      : "border-[#11232F]/15 bg-white text-[#526470] hover:text-[#11232F]"
                  }`}
                >
                  {on ? "✓ " : "+ "}
                  {s.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Always-on Fear & Greed + Optional Network Row */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className={`rounded-xl border hairline bg-[#FAF8F7] p-6 ${enabledSet.has("network") ? "lg:col-span-5" : "lg:col-span-12"}`}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="eyebrow">Core Sentiment — Always On</div>
              <h2 className="mt-1 font-serif text-xl text-[#11232F]">Fear &amp; Greed Index</h2>
            </div>
            {fngDecision && (
              <span className={`rounded px-2.5 py-1 text-[11px] font-semibold ${decisionPillClass(fngDecision.stance)}`}>
                {sentQ.data?.classification}
              </span>
            )}
          </div>
          {sentQ.isLoading ? (
            <Skel className="mt-4 h-36" />
          ) : !sentQ.data ? (
            <ErrorBox onRetry={() => sentQ.refetch()} />
          ) : (
            <div className="mt-4">
              <div className="flex items-baseline gap-2.5">
                <div className="num text-5xl font-bold tracking-[-0.04em] text-[#11232F]" data-testid="text-signal-fng">
                  {sentQ.data.value}
                </div>
                <span className="num text-sm font-medium text-[#526470]">/ 100</span>
              </div>
              {fngDecision && (
                <div className={`mt-3 inline-block rounded px-2.5 py-1 text-xs font-medium ${decisionPillClass(fngDecision.stance)}`}>
                  {fngDecision.label}
                </div>
              )}
              <Bar className="my-5" value={sentQ.data.value} />
              <Row k="Previous reading" v={sentQ.data.previousValue} />
              <Row
                k="7-day delta"
                v={
                  <span className={tone(sentQ.data.delta7d)}>
                    {sentQ.data.delta7d > 0 ? "+" : ""}
                    {sentQ.data.delta7d}
                  </span>
                }
              />
              <div className="mt-4 rounded-lg border hairline bg-white p-3.5 text-xs leading-relaxed text-[#526470]">
                <div><strong className="text-[#11232F]">What it is:</strong> Aggregates volatility, momentum, volume, and dominance from 0 (Extreme Fear) to 100 (Extreme Greed).</div>
                <div className="mt-1.5"><strong className="text-[#11232F]">How to use it:</strong> Contrarian guide. Extreme Fear (&le;25) often aligns with panic selling and better long-term entries; Extreme Greed (&ge;75) warns against emotional chasing.</div>
              </div>
            </div>
          )}
        </div>

        {enabledSet.has("network") && (
          <div className="rounded-xl border hairline bg-[#FAF8F7] p-6 lg:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="eyebrow">Network — mempool.space</div>
                <h2 className="mt-1 font-serif text-xl text-[#11232F]">Bitcoin Protocol Heartbeat</h2>
              </div>
              {net?.difficulty && (
                <span className={`rounded px-2.5 py-1 text-[11px] font-semibold ${decisionPillClass(net.difficulty.estimatedChangePct >= 0 ? "neutral" : "buy")}`}>
                  {net.difficulty.estimatedChangePct >= 0 ? "Miners expanding" : "Difficulty easing"}
                </span>
              )}
            </div>
            {netQ.isLoading ? (
              <Skel className="mt-4 h-48" />
            ) : netQ.isError || !net ? (
              <ErrorBox onRetry={() => netQ.refetch()} />
            ) : (
              <>
                <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="rounded-lg border hairline bg-white p-4">
                    <div className="eyebrow">Hashrate (7d)</div>
                    <div className="num mt-2 text-2xl font-bold text-[#11232F]" data-testid="text-hashrate">
                      {net.hashrateEh != null ? net.hashrateEh.toFixed(1) : "—"}
                      <span className="ml-1 text-xs font-normal text-[#526470]">EH/s</span>
                    </div>
                    <p className="num mt-2 text-xs text-[#526470]">Block {net.blockHeight.toLocaleString()}</p>
                  </div>

                  <div className="rounded-lg border hairline bg-white p-4">
                    <div className="eyebrow">Next difficulty</div>
                    {net.difficulty ? (
                      <>
                        <div className={`num mt-2 text-2xl font-bold ${tone(net.difficulty.estimatedChangePct)}`} data-testid="text-difficulty">
                          {pct(net.difficulty.estimatedChangePct)}
                        </div>
                        <Bar className="my-3" value={net.difficulty.progressPct} />
                        <p className="num text-xs text-[#526470]">
                          {net.difficulty.remainingBlocks.toLocaleString()} blocks left
                        </p>
                      </>
                    ) : (
                      <div className="mt-2 text-sm text-[#526470]">—</div>
                    )}
                  </div>

                  <div className="rounded-lg border hairline bg-white p-4">
                    <div className="eyebrow">Circulating supply</div>
                    <div className="num mt-2 text-lg font-bold text-[#11232F]" data-testid="text-supply">
                      {net.circulatingSupplyBtc.toLocaleString("en-US", { maximumFractionDigits: 2 })}
                    </div>
                    <div className="num text-xs text-[#526470]">of {net.maxSupplyBtc.toLocaleString()} BTC</div>
                    <Bar className="my-3" value={net.supplyMinedPct} />
                    <p className="num text-xs font-semibold text-[#11232F]">{net.supplyMinedPct.toFixed(4)}% mined</p>
                  </div>
                </div>
                <div className="mt-4 rounded-lg border hairline bg-white p-3.5 text-xs leading-relaxed text-[#526470]">
                  <div><strong className="text-[#11232F]">What it is:</strong> Real-time proof-of-work security, mining difficulty retargeting, and exact issuance progress toward the 21M cap.</div>
                  <div className="mt-1.5"><strong className="text-[#11232F]">How to use it:</strong> Rising hashrate confirms strong network security. Sharp negative difficulty adjustments can signal miner capitulation near cycle bottoms.</div>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Customizable Cycle Indicator Cards */}
      {tiles.length > 0 && (
        dailyQ.isLoading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {tiles.map((t) => (
              <Skel key={t.id} className="h-52 rounded-xl" />
            ))}
          </div>
        ) : dailyQ.isError || !m ? (
          <ErrorBox onRetry={() => dailyQ.refetch()} label="Daily series unavailable" />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {tiles.map((t, i) => {
              const showGuide = expandedGuide[t.id] ?? true;
              return (
                <div
                  key={t.id}
                  className="rounded-xl border hairline bg-[#FAF8F7] p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-serif text-lg text-[#11232F]">{t.k}</span>
                    <span className={`rounded px-2.5 py-0.5 text-[11px] font-semibold ${decisionPillClass(t.stance)}`}>
                      {t.decision}
                    </span>
                  </div>
                  <div className={`num mt-3 text-3xl font-bold tracking-[-0.03em] ${tone(t.n)}`} data-testid={`text-signal-${i}`}>
                    {t.v}
                  </div>
                  <Bar className="my-4" value={t.bar} />
                  <p className="text-xs leading-relaxed text-[#526470]">{t.sub}</p>

                  <button
                    type="button"
                    onClick={() => toggleGuide(t.id)}
                    className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-[#526470] hover:text-[#11232F]"
                  >
                    {showGuide ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    {showGuide ? "Hide guide" : "What it is & how to use it"}
                  </button>

                  {showGuide && (
                    <div className="mt-2.5 rounded-lg border hairline bg-white p-3 text-xs leading-relaxed text-[#526470]">
                      <div><strong className="text-[#11232F]">What it is:</strong> {t.what}</div>
                      <div className="mt-1.5"><strong className="text-[#11232F]">How to use it:</strong> {t.how}</div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      )}
    </div>
  );
}

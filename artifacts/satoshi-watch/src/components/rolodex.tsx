import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Gauge,
  KeyRound,
  Layers,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { GetBtcChartTimeframe } from "@workspace/api-client-react";
import { Seg, Skel, ErrorBox } from "@/components/kit";
import { pct, tone, type usePrefs } from "@/lib/prefs";

const TFS = ["1D", "7D", "30D", "90D", "1Y"] as const;

const CARDS = [
  { id: "chart", label: "Live Chart", icon: Activity },
  { id: "stack", label: "My Stack", icon: Layers },
  { id: "alerts", label: "Alerts", icon: Bell },
  { id: "signals", label: "Signals", icon: Gauge },
  { id: "tax", label: "Tax Helper", icon: FileSpreadsheet },
  { id: "unlock", label: "Lifetime Access", icon: Sparkles },
] as const;

const INITIAL_STACK = [
  { id: "s1", date: "Jan 14", btc: 0.45, costPerBtc: 62_400 },
  { id: "s2", date: "Jun 02", btc: 0.65, costPerBtc: 54_100 },
  { id: "s3", date: "Oct 19", btc: 0.9, costPerBtc: 41_200 },
];

type AlertKind = "below" | "above" | "fee";

interface DemoAlert {
  id: string;
  kind: AlertKind;
  value: number;
  armed: boolean;
}

interface RolodexProps {
  header?: ReactNode;
  prefs: ReturnType<typeof usePrefs>;
  spotPrice: number | undefined;
  shown: number | undefined;
  tf: GetBtcChartTimeframe;
  setTf: (tf: GetBtcChartTimeframe) => void;
  tfChange: number | undefined;
  satsPerUnit: number | undefined;
  change24hPct: number | undefined;
  low24h: number | undefined;
  high24h: number | undefined;
  points: Array<{ t: number; v: number }>;
  chartLoading: boolean;
  chartError: boolean;
  onRetryChart: () => void;
  snapLoading: boolean;
  snapError: boolean;
  onRetrySnap: () => void;
  hover: { price: number; t: number } | null;
  setHover: (h: { price: number; t: number } | null) => void;
  fmtT: (t: number) => string;
  priceLabel: string;
  checkoutPending: boolean;
  checkoutError: string;
  onBuy: () => void;
}

export function ProductRolodex(props: RolodexProps) {
  const {
    header,
    prefs: p,
    spotPrice,
    shown,
    tf,
    setTf,
    tfChange,
    satsPerUnit,
    change24hPct,
    low24h,
    high24h,
    points,
    chartLoading,
    chartError,
    onRetryChart,
    snapLoading,
    snapError,
    onRetrySnap,
    hover,
    setHover,
    fmtT,
    priceLabel,
    checkoutPending,
    checkoutError,
    onBuy,
  } = props;

  const [active, setActive] = useState(0);
  const [flipDir, setFlipDir] = useState<1 | -1>(1);
  const [tick, setTick] = useState(0);

  const [quickAmt, setQuickAmt] = useState<number>(0.25);

  const [lots, setLots] = useState(INITIAL_STACK);
  const [newBtc, setNewBtc] = useState("0.25");
  const [newPrice, setNewPrice] = useState("44000");

  const [alerts, setAlerts] = useState<DemoAlert[]>([
    { id: "a1", kind: "below", value: 47_500, armed: true },
    { id: "a2", kind: "fee", value: 5, armed: true },
    { id: "a3", kind: "above", value: 52_000, armed: false },
  ]);
  const [alertKind, setAlertKind] = useState<AlertKind>("below");
  const [alertInput, setAlertInput] = useState("");
  const [testBanner, setTestBanner] = useState<string | null>(null);

  const [signalTab, setSignalTab] = useState<"mood" | "fees" | "cycle">("mood");
  const [benchmarkVenue, setBenchmarkVenue] = useState("Kraken");

  const [sampleBtc, setSampleBtc] = useState(0.75);
  const [taxMethod, setTaxMethod] = useState<"hifo" | "fifo" | "lifo">("hifo");
  const [showCsv, setShowCsv] = useState(false);

  const runwayRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef(active);
  const dragStartY = useRef<number | null>(null);
  const scrollLockRef = useRef<{ targetY: number; expiresAt: number } | null>(null);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 2500);
    return () => window.clearInterval(id);
  }, []);

  const scrollToCard = useCallback((idx: number) => {
    const el = runwayRef.current;
    if (!el) return;
    const runwayTop = el.getBoundingClientRect().top + window.scrollY;
    const scrollable = Math.max(1, el.offsetHeight - window.innerHeight);
    const ratio = (idx + 0.18) / CARDS.length;
    const targetY = Math.round(runwayTop + ratio * scrollable);
    scrollLockRef.current = { targetY, expiresAt: Date.now() + 750 };
    window.scrollTo({ top: targetY, behavior: "smooth" });
  }, []);

  const goTo = useCallback(
    (next: number) => {
      const normalized = Math.max(0, Math.min(CARDS.length - 1, next));
      if (normalized === activeRef.current) return;
      setFlipDir(normalized > activeRef.current ? 1 : -1);
      activeRef.current = normalized;
      setActive(normalized);
      scrollToCard(normalized);
    },
    [scrollToCard],
  );

  const step = useCallback(
    (dir: 1 | -1) => {
      const next = Math.max(0, Math.min(CARDS.length - 1, activeRef.current + dir));
      if (next === activeRef.current) return;
      setFlipDir(dir);
      activeRef.current = next;
      setActive(next);
      scrollToCard(next);
    },
    [scrollToCard],
  );

  useEffect(() => {
    let raf = 0;
    const syncFromScroll = () => {
      raf = 0;
      const lock = scrollLockRef.current;
      if (lock) {
        if (Date.now() < lock.expiresAt && Math.abs(window.scrollY - lock.targetY) > 10) {
          return;
        }
        scrollLockRef.current = null;
      }
      const el = runwayRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const scrollable = Math.max(1, el.offsetHeight - window.innerHeight);
      const progress = Math.min(0.9999, Math.max(0, -rect.top / scrollable));
      const nextIdx = Math.floor(progress * CARDS.length);
      if (nextIdx !== activeRef.current) {
        setFlipDir(nextIdx > activeRef.current ? 1 : -1);
        activeRef.current = nextIdx;
        setActive(nextIdx);
      }
    };
    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(syncFromScroll);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    syncFromScroll();
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  const isSats = p.unit === "sats";
  const up = (tfChange ?? 0) >= 0;
  const baseSpot = spotPrice ?? 47_500;

  const chartPoints = useMemo(() => {
    if (!isSats) return points;
    return points.map((pt) => ({ t: pt.t, v: pt.v > 0 ? Math.round(1e8 / pt.v) : 0 }));
  }, [points, isSats]);

  const activeSatsPerUnit = shown && shown > 0 ? Math.round(1e8 / shown) : satsPerUnit;

  const fmtAmt = (btcAmount: number) => {
    if (p.discreet) return isSats ? "••••••• sats" : "•.•• BTC";
    if (isSats) return `${Math.round(btcAmount * 1e8).toLocaleString("en-US")} sats`;
    return `${btcAmount.toFixed(2)} BTC`;
  };

  const fmtSignedMoney = (usdDelta: number) => {
    if (Math.abs(usdDelta) < 0.5) return "Benchmark";
    const sign = usdDelta > 0 ? "+" : "-";
    return `${sign}${p.money(Math.abs(usdDelta), { digits: 0 })}`;
  };

  const priceDeltas = [16, 38, -14, 54, -22, 41, -9, 29];
  const delta = priceDeltas[tick % priceDeltas.length];
  const liveTickSpot = baseSpot + delta;
  const feeSeq = [6, 4, 3, 5, 3, 4, 7, 3];
  const liveFee = feeSeq[tick % feeSeq.length];
  const feeIsCheap = liveFee <= 4;

  const totalStackBtc = lots.reduce((acc, l) => acc + l.btc, 0);
  const totalCostUsd = lots.reduce((acc, l) => acc + l.btc * l.costPerBtc, 0);
  const totalValueUsd = totalStackBtc * liveTickSpot;
  const avgBuyUsd = totalStackBtc > 0 ? totalCostUsd / totalStackBtc : 0;
  const unrealizedUsd = totalValueUsd - totalCostUsd;
  const unrealizedPct = totalCostUsd > 0 ? (unrealizedUsd / totalCostUsd) * 100 : 0;

  const rawVenues = [
    { name: "Coinbase", price: liveTickSpot + [34, 48, 27, 56, 39, 45, 31, 52][tick % 8], tag: "US Spot" },
    { name: "Kraken", price: liveTickSpot, tag: "US / EU" },
    { name: "Bitstamp", price: liveTickSpot - [7, 12, 5, 10, 8, 11, 6, 9][tick % 8], tag: "Europe" },
    { name: "Binance", price: liveTickSpot - [17, 24, 13, 29, 20, 18, 15, 25][tick % 8], tag: "Global" },
  ];
  const anchorPrice = rawVenues.find((v) => v.name === benchmarkVenue)?.price ?? liveTickSpot;
  const venues = rawVenues.map((v) => ({
    ...v,
    diff: Math.round(v.price - anchorPrice),
  }));
  const moodScore = [34, 36, 35, 39, 37, 34, 36, 38][tick % 8];
  const moodAngle = -115 + (moodScore / 100) * 230;

  const activeTaxLots = lots.length > 0 ? lots : INITIAL_STACK;
  const maxSellBtc = Math.max(0.2, Number(activeTaxLots.reduce((a, l) => a + l.btc, 0).toFixed(2)));
  const clampedSellBtc = Math.min(sampleBtc, maxSellBtc);

  const orderedLots =
    taxMethod === "hifo"
      ? [...activeTaxLots].sort((a, b) => b.costPerBtc - a.costPerBtc)
      : taxMethod === "lifo"
        ? [...activeTaxLots].reverse()
        : [...activeTaxLots];

  let remaining = clampedSellBtc;
  const lotUsage = orderedLots.map((lot) => {
    const used = Math.min(lot.btc, Math.max(0, remaining));
    remaining -= used;
    const gainLoss = used * (liveTickSpot - lot.costPerBtc);
    return { ...lot, used, gainLoss };
  });
  const totalGainLoss = lotUsage.reduce((acc, l) => acc + l.gainLoss, 0);

  let fifoRem = clampedSellBtc;
  const fifoGainLoss = activeTaxLots.reduce((acc, lot) => {
    const used = Math.min(lot.btc, Math.max(0, fifoRem));
    fifoRem -= used;
    return acc + used * (liveTickSpot - lot.costPerBtc);
  }, 0);
  const hifoSavings = Math.max(0, Math.round((fifoGainLoss - totalGainLoss) * 0.24));
  const taxImpact = totalGainLoss < 0 ? Math.round(Math.abs(totalGainLoss) * 0.24) : 0;

  const hasPrev = active > 0;
  const hasNext = active < CARDS.length - 1;
  const hasAfterNext = active < CARDS.length - 2;

  const formatAlertLabel = (a: DemoAlert) => {
    if (a.kind === "fee") return `Transfer fees under ${a.value} sat/vB`;
    if (a.kind === "below") return `BTC drops below ${p.money(a.value)}`;
    return `BTC rises above ${p.money(a.value)}`;
  };

  const triggerTestAlert = () => {
    const firstArmed = alerts.find((a) => a.armed) ?? alerts[0];
    const msg = firstArmed
      ? `Alert triggered: ${formatAlertLabel(firstArmed)}`
      : `Alert triggered: BTC reached ${p.money(liveTickSpot)}`;
    setTestBanner(msg);
    window.setTimeout(() => setTestBanner(null), 4000);
  };

  const spotlightClass = active === 5 ? "bg-white/[0.05]" : "bg-white/[0.03]";

  return (
    <div ref={runwayRef} className="relative" style={{ height: "420vh" }}>
      <section
        aria-label="Satoshi Watch Desktop Showcase"
        className="sticky top-14 flex min-h-[calc(100dvh-3.5rem)] flex-col justify-center space-y-3 py-2"
      >
        {header}

        <style>{`
          @keyframes rdxNext {
            0% { opacity: 0.25; transform: perspective(1500px) rotateX(-12deg) translateY(22px) scale(0.97); }
            100% { opacity: 1; transform: perspective(1500px) rotateX(0deg) translateY(0) scale(1); }
          }
          @keyframes rdxPrev {
            0% { opacity: 0.25; transform: perspective(1500px) rotateX(12deg) translateY(-22px) scale(0.97); }
            100% { opacity: 1; transform: perspective(1500px) rotateX(0deg) translateY(0) scale(1); }
          }
          .rdx-next { animation: rdxNext 260ms cubic-bezier(0.22, 1, 0.36, 1) both; }
          .rdx-prev { animation: rdxPrev 260ms cubic-bezier(0.22, 1, 0.36, 1) both; }
        `}</style>

        {/* Clean Rolodex Navigation Rail */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Satoshi Watch views">
            {CARDS.map((c, idx) => {
              const Icon = c.icon;
              const isCurrent = idx === active;
              const isSaleTab = idx === CARDS.length - 1;
              return (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  data-testid={`rolodex-tab-${c.id}`}
                  onClick={() => goTo(idx)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all duration-200 ${
                    isCurrent
                      ? "bg-[#11232F] text-white"
                      : isSaleTab
                        ? "border border-[#11232F]/25 bg-[#FAF8F7] text-[#11232F] hover:bg-white"
                        : "border border-transparent bg-[#FAF8F7]/80 text-[#526470] hover:border-[#11232F]/15 hover:text-[#11232F]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{c.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous slide"
              data-testid="rolodex-prev"
              disabled={!hasPrev}
              onClick={() => step(-1)}
              className="flex h-7 w-7 items-center justify-center rounded-md border hairline bg-[#FAF8F7] text-[#526470] transition-colors hover:bg-white hover:text-[#11232F] disabled:opacity-30"
            >
              <ChevronUp className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Next slide"
              data-testid="rolodex-next"
              disabled={!hasNext}
              onClick={() => step(1)}
              className="flex h-7 w-7 items-center justify-center rounded-md border hairline bg-[#FAF8F7] text-[#526470] transition-colors hover:bg-white hover:text-[#11232F] disabled:opacity-30"
            >
              <ChevronDown className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Physical 3D Perspective Desktop App Stack */}
        <div
          onPointerDown={(e) => {
            const target = e.target as HTMLElement | null;
            if (target?.closest("button, input, a, select")) return;
            dragStartY.current = e.clientY;
          }}
          onPointerUp={(e) => {
            if (dragStartY.current == null) return;
            const dy = e.clientY - dragStartY.current;
            dragStartY.current = null;
            if (Math.abs(dy) > 40) step(dy < 0 ? 1 : -1);
          }}
          className="relative pt-4 pb-9 select-none"
          style={{ perspective: "1500px" }}
          data-testid="product-rolodex"
        >
          {/* Ambient Brand Spotlight */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-10 top-6 bottom-10 rounded-full blur-3xl transition-colors duration-700 ${spotlightClass}`}
          />

          {/* Previous Card (-1) Fanned Above */}
          {hasPrev && (
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label={`Previous: ${CARDS[active - 1].label}`}
              className="group absolute inset-x-6 top-0 flex h-12 items-start justify-between rounded-t-2xl border border-b-0 border-white/[0.14] bg-gradient-to-b from-[#13131A] to-[#07070A] px-5 pt-2 text-left transition-all hover:border-white/[0.32]"
              style={{ transform: "rotateX(10deg)" }}
            >
              <span className="text-[11px] font-medium text-[#71717A] transition-colors group-hover:text-white">
                {CARDS[active - 1].label}
              </span>
              <ChevronUp className="h-3.5 w-3.5 text-[#52525B] transition-colors group-hover:text-white" />
            </button>
          )}

          {/* Deep Next Card (+2) Fanned Below */}
          {hasAfterNext && (
            <button
              type="button"
              onClick={() => goTo(active + 2)}
              aria-label={`Jump to ${CARDS[active + 2].label}`}
              className="group absolute inset-x-12 bottom-0 flex h-12 items-end justify-between rounded-b-2xl border border-t-0 border-white/[0.08] bg-[#040406] px-5 pb-1.5 text-left transition-all hover:border-white/[0.22]"
              style={{ transform: "rotateX(-8deg)" }}
            >
              <span className="text-[10px] font-medium text-[#3F3F46] group-hover:text-[#71717A]">
                {CARDS[active + 2].label}
              </span>
            </button>
          )}

          {/* Immediate Next Card (+1) Fanned Beneath Front Card */}
          {hasNext && (
            <button
              type="button"
              onClick={() => step(1)}
              aria-label={`Next: ${CARDS[active + 1].label}`}
              className="group absolute inset-x-6 bottom-4 flex h-14 items-end justify-between rounded-b-2xl border border-t-0 border-white/[0.16] bg-gradient-to-t from-[#13131A] to-[#08080C] px-5 pb-2.5 text-left transition-all hover:border-white/[0.35]"
              style={{ transform: "rotateX(-4deg)" }}
            >
              <span className="text-[11px] font-medium text-[#A1A1AA] transition-colors group-hover:text-white">
                {CARDS[active + 1].label}
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-[#71717A] transition-colors group-hover:text-white" />
            </button>
          )}

          {/* ACTIVE DESKTOP APPLICATION WINDOW */}
          <div
            key={`${CARDS[active].id}-${active}`}
            className={`relative z-10 min-h-[372px] overflow-hidden rounded-2xl border bg-[#08080A] shadow-[0_36px_100px_rgba(0,0,0,0.96)] ${
              active === 5 ? "border-white/[0.24]" : "border-white/[0.16]"
            } ${flipDir === 1 ? "rdx-next" : "rdx-prev"}`}
          >
            {/* Specular top edge highlight */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent"
            />

            {/* Authentic Satoshi Watch Desktop Window Chrome */}
            <div className="flex items-center justify-between border-b border-white/[0.08] bg-black/80 px-4 py-2 text-[11px]">
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
                <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
                <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
              </div>
              <div className="flex items-center gap-2 font-medium text-[#D4D4D8]">
                <img src={`${import.meta.env.BASE_URL}mark-on-dark.svg`} alt="" className="h-4 w-4" />
                <span>Satoshi Watch</span>
                <span className="text-[#52525B]">/</span>
                <span className="text-[#8E8E93]">{CARDS[active].label}</span>
              </div>
              <div className="num text-[11px] font-medium text-[#A1A1AA]">
                {isSats
                  ? `${activeSatsPerUnit?.toLocaleString("en-US") ?? "..."} sats/${p.sym}1`
                  : p.money(baseSpot)}
              </div>
            </div>

            <div className="p-5 sm:p-6">
              {/* ── SLIDE 01: LIVE CHART & INSTANT CONVERTER ─────────────────── */}
              {active === 0 && (
                <div className="flex h-full flex-col justify-between gap-3">
                  <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                      <div className="mb-1 flex items-center gap-2 text-xs text-[#8E8E93]">
                        <span className="font-semibold text-white">Bitcoin</span>
                        <span>{isSats ? `sats / ${p.sym}1` : "BTC Spot"}</span>
                        {hover && (
                          <span className="rounded bg-white/[0.08] px-1.5 py-0.5 text-[11px] text-white">
                            {fmtT(hover.t)}
                          </span>
                        )}
                      </div>
                      {snapLoading ? (
                        <Skel className="h-12 w-56" />
                      ) : snapError ? (
                        <ErrorBox onRetry={onRetrySnap} />
                      ) : (
                        <div className="flex flex-wrap items-baseline gap-3">
                          <div
                            className="num text-[40px] font-bold leading-none tracking-[-0.035em] text-white sm:text-[44px]"
                            data-testid="text-spot-price"
                          >
                            {isSats
                              ? activeSatsPerUnit != null
                                ? `${activeSatsPerUnit.toLocaleString("en-US")} sats`
                                : "..."
                              : shown != null
                                ? `${p.sym}${shown.toLocaleString("en-US", { maximumFractionDigits: 0 })}`
                                : "..."}
                          </div>
                          <span
                            className={`num text-sm font-medium ${tone(tfChange)}`}
                            data-testid="text-tf-change"
                          >
                            {pct(tfChange)} <span className="text-xs text-[#8E8E93]">{tf}</span>
                          </span>
                        </div>
                      )}
                      <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-xs text-[#8E8E93]">
                        {isSats ? (
                          <span>
                            1 BTC ={" "}
                            <span className="num text-[#D4D4D8]" data-testid="text-sats-per-unit">
                              {shown != null
                                ? `${p.sym}${shown.toLocaleString("en-US", { maximumFractionDigits: 0 })}`
                                : "..."}
                            </span>
                          </span>
                        ) : (
                          <span>
                            <span className="num text-[#D4D4D8]" data-testid="text-sats-per-unit">
                              {activeSatsPerUnit?.toLocaleString("en-US") ?? "..."}
                            </span>{" "}
                            sats / {p.sym}1
                          </span>
                        )}
                        {change24hPct != null && (
                          <span>
                            24h <span className={`num ${tone(change24hPct)}`}>{pct(change24hPct)}</span>
                          </span>
                        )}
                        {low24h != null && high24h != null && (
                          <span>
                            Range{" "}
                            <span className="num text-[#D4D4D8]">
                              {p.money(low24h)} to {p.money(high24h)}
                            </span>
                          </span>
                        )}
                      </div>
                    </div>
                    <Seg testid="toggle-timeframe" value={tf} options={TFS} onChange={setTf} />
                  </div>

                  <div className="relative h-[156px] w-full">
                    {chartLoading ? (
                      <Skel className="h-full w-full" />
                    ) : chartError ? (
                      <div className="p-4">
                        <ErrorBox onRetry={onRetryChart} />
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                          data={chartPoints}
                          margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
                          onMouseMove={(e) => {
                            const idx = e?.activeTooltipIndex;
                            const orig = typeof idx === "number" ? points[idx] : undefined;
                            if (orig) setHover({ price: orig.v, t: orig.t });
                          }}
                          onMouseLeave={() => setHover(null)}
                        >
                          <defs>
                            <linearGradient id="gfill-rolodex" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={up ? "#30D158" : "#FF453A"} stopOpacity={0.24} />
                              <stop offset="100%" stopColor="#08080A" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <XAxis
                            dataKey="t"
                            tickFormatter={fmtT}
                            tick={{ fill: "#636366", fontSize: 11, fontFamily: "Inter" }}
                            axisLine={false}
                            tickLine={false}
                            minTickGap={80}
                          />
                          <YAxis
                            domain={["auto", "auto"]}
                            orientation="right"
                            tick={{ fill: "#636366", fontSize: 11, fontFamily: "Inter" }}
                            axisLine={false}
                            tickLine={false}
                            width={64}
                            tickFormatter={(v: number) =>
                              isSats ? `${Math.round(v).toLocaleString("en-US")}` : `${p.sym}${(v / 1000).toFixed(1)}k`
                            }
                          />
                          <Tooltip
                            content={() => null}
                            cursor={{ stroke: "rgba(255,255,255,0.34)", strokeWidth: 1, strokeDasharray: "2 4" }}
                          />
                          <Area
                            type="monotone"
                            dataKey="v"
                            stroke={up ? "#30D158" : "#FF453A"}
                            strokeWidth={2}
                            fill="url(#gfill-rolodex)"
                            activeDot={{ r: 4, fill: "#FFFFFF", stroke: up ? "#30D158" : "#FF453A", strokeWidth: 2 }}
                            isAnimationActive={false}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    )}
                  </div>

                  {/* Playable Quick Stack Converter */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t hairline pt-3 text-xs">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[#8E8E93]">Quick check:</span>
                      {[0.1, 0.25, 0.5, 1].map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setQuickAmt(amt)}
                          className={`num rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                            quickAmt === amt
                              ? "bg-white text-black"
                              : "bg-white/[0.05] text-[#A1A1AA] hover:bg-white/[0.1] hover:text-white"
                          }`}
                        >
                          {isSats ? `${(amt * 100).toFixed(0)}M sats` : `${amt} BTC`}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="num font-semibold text-white">
                        {fmtAmt(quickAmt)} = {p.money(quickAmt * baseSpot, { mask: true })}
                      </span>
                      <button
                        type="button"
                        onClick={() => goTo(1)}
                        className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/[0.08] px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-white/[0.16]"
                      >
                        Open My Stack <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* ── SLIDE 02: PLAYABLE LOCAL PORTFOLIO MANAGER (MY STACK) ────── */}
              {active === 1 && (
                <div className="flex min-h-[312px] flex-col justify-between gap-4">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <span className="text-xs font-semibold tracking-wide text-[#8E8E93] uppercase">
                        Local Stack Manager
                      </span>
                      <h2 className="mt-1 text-2xl font-bold tracking-[-0.025em] text-white">
                        Log your Bitcoin buys locally. Zero wallet logins.
                      </h2>
                    </div>
                    <div className="rounded-lg border hairline bg-black px-3 py-1.5 text-right">
                      <div className="text-[10px] text-[#8E8E93]">Live Stack Value</div>
                      <div className="num text-base font-bold text-white">
                        {p.money(totalValueUsd, { mask: true })}{" "}
                        <span className={`text-xs font-semibold ${tone(unrealizedUsd)}`}>
                          {pct(unrealizedPct, 1)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1.2fr_0.8fr]">
                    <div className="space-y-2 rounded-xl border hairline bg-black p-3.5">
                      <div className="flex items-center justify-between text-[11px] text-[#8E8E93]">
                        <span>Recorded buys ({lots.length})</span>
                        <span className="num text-[#D4D4D8]">
                          Total: {fmtAmt(totalStackBtc)} — Avg {p.money(avgBuyUsd)}
                        </span>
                      </div>

                      <div className="max-h-[146px] space-y-1.5 overflow-y-auto pr-0.5">
                        {lots.map((lot) => {
                          const lotPnl = lot.btc * (liveTickSpot - lot.costPerBtc);
                          return (
                            <div
                              key={lot.id}
                              className="flex items-center justify-between rounded-lg border hairline bg-[#0A0A0E] px-3 py-2 text-xs"
                            >
                              <div>
                                <span className="num font-semibold text-white">{fmtAmt(lot.btc)}</span>
                                <span className="ml-2 text-[#8E8E93]">
                                  @ {p.money(lot.costPerBtc)} ({lot.date})
                                </span>
                              </div>
                              <div className="flex items-center gap-2.5">
                                <span className={`num font-semibold ${tone(lotPnl)}`}>
                                  {lotPnl >= 0 ? "+" : "-"}
                                  {p.money(Math.abs(lotPnl), { mask: true })}
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Remove ${lot.date} buy`}
                                  onClick={() => setLots((prev) => prev.filter((item) => item.id !== lot.id))}
                                  className="rounded p-1 text-[#636366] transition-colors hover:bg-white/[0.08] hover:text-white"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                        {lots.length === 0 && (
                          <div className="rounded-lg border border-dashed hairline py-6 text-center text-xs text-[#636366]">
                            Add a sample buy on the right to see live profit and cost basis.
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col justify-between rounded-xl border hairline bg-black p-4">
                      <div>
                        <div className="text-xs font-semibold text-white">Try adding a buy</div>
                        <p className="mt-0.5 text-[11px] text-[#8E8E93]">
                          Feeds directly into your Tax Helper tab.
                        </p>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const b = Number(newBtc);
                            const pr = Number(newPrice);
                            if (!Number.isFinite(b) || b <= 0 || !Number.isFinite(pr) || pr <= 0) return;
                            setLots((prev) => [
                              { id: `lot-${Date.now()}`, date: "Today", btc: b, costPerBtc: pr },
                              ...prev,
                            ]);
                          }}
                          className="mt-3 space-y-2"
                        >
                          <div className="grid grid-cols-2 gap-2">
                            <label className="block">
                              <span className="text-[10px] text-[#8E8E93]">Amount (BTC)</span>
                              <input
                                type="number"
                                step="0.01"
                                min="0.01"
                                value={newBtc}
                                onChange={(e) => setNewBtc(e.target.value)}
                                className="num mt-1 h-8 w-full rounded-lg border hairline bg-[#0B0B0F] px-2.5 text-xs text-white focus:border-[#FF6A33]/60 focus:outline-none"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[10px] text-[#8E8E93]">Buy Price ({p.currency})</span>
                              <input
                                type="number"
                                step="100"
                                min="100"
                                value={newPrice}
                                onChange={(e) => setNewPrice(e.target.value)}
                                className="num mt-1 h-8 w-full rounded-lg border hairline bg-[#0B0B0F] px-2.5 text-xs text-white focus:border-[#FF6A33]/60 focus:outline-none"
                              />
                            </label>
                          </div>
                          <button
                            type="submit"
                            className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-white px-3 text-xs font-semibold text-black transition-opacity hover:opacity-90"
                          >
                            <Plus className="h-3.5 w-3.5" /> Add to Local Stack
                          </button>
                        </form>
                      </div>
                      <div className="mt-3 flex items-center justify-between border-t hairline pt-2.5 text-[11px]">
                        <span className="text-[#8E8E93]">Unrealized P&amp;L</span>
                        <span className={`num font-semibold ${tone(unrealizedUsd)}`}>
                          {unrealizedUsd >= 0 ? "+" : "-"}
                          {p.money(Math.abs(unrealizedUsd), { mask: true })}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ── SLIDE 03: PLAYABLE ALERTS ENGINE ─────────────────────────── */}
              {active === 2 && (
                <div className="flex min-h-[312px] flex-col justify-between gap-4">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <span className="text-xs font-semibold tracking-wide text-[#8E8E93] uppercase">
                        Price &amp; Low-Fee Alerts
                      </span>
                      <h2 className="mt-1 text-2xl font-bold tracking-[-0.025em] text-white">
                        Set your targets once. Get notified the moment they hit.
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={triggerTestAlert}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-black transition-opacity hover:opacity-90"
                    >
                      <Bell className="h-3.5 w-3.5" /> Test Alert Now
                    </button>
                  </div>

                  {testBanner && (
                    <div className="flex items-center justify-between rounded-xl border border-[#FF6A33]/50 bg-[#FF6A33]/15 px-3.5 py-2 text-xs text-white">
                      <span className="flex items-center gap-2 font-medium">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[#FF6A33]" />
                        {testBanner}
                      </span>
                      <span className="num text-[10px] font-bold tracking-wider text-[#FF6A33]">JUST NOW</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1.15fr_0.85fr]">
                    <div className="space-y-2 rounded-xl border hairline bg-black p-3.5">
                      <div className="flex items-center justify-between text-[11px] text-[#8E8E93]">
                        <span>Active rules ({alerts.filter((a) => a.armed).length} armed)</span>
                        <span className="num text-[#D4D4D8]">
                          Live: {p.money(liveTickSpot)} ({liveFee} sat/vB)
                        </span>
                      </div>

                      {alerts.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() =>
                            setAlerts((prev) =>
                              prev.map((a) => (a.id === item.id ? { ...a, armed: !a.armed } : a)),
                            )
                          }
                          className="flex w-full items-center justify-between rounded-lg border hairline bg-[#0A0A0D] px-3.5 py-2.5 text-left transition-colors hover:border-white/25"
                        >
                          <span className="text-xs font-medium text-white sm:text-sm">
                            {formatAlertLabel(item)}
                          </span>
                          <span
                            aria-hidden="true"
                            className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
                              item.armed ? "bg-[#FF6A33]" : "bg-white/15"
                            }`}
                          >
                            <span
                              className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
                                item.armed ? "translate-x-4" : "translate-x-0"
                              }`}
                            />
                          </span>
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-col justify-between rounded-xl border hairline bg-black p-4">
                      <div>
                        <div className="text-xs font-semibold text-white">Create a custom alert</div>
                        <div className="mt-2 flex gap-1">
                          {([
                            ["below", "Below"],
                            ["above", "Above"],
                            ["fee", "Low Fee"],
                          ] as const).map(([k, lbl]) => (
                            <button
                              key={k}
                              type="button"
                              onClick={() => setAlertKind(k)}
                              className={`flex-1 rounded-md py-1 text-[11px] font-medium transition-colors ${
                                alertKind === k
                                  ? "bg-white text-black"
                                  : "bg-white/[0.05] text-[#8E8E93] hover:text-white"
                              }`}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const num = Number(alertInput.replace(/[^0-9.]/g, ""));
                            if (!Number.isFinite(num) || num <= 0) return;
                            setAlerts((prev) => [
                              { id: `u-${Date.now()}`, kind: alertKind, value: num, armed: true },
                              ...prev.slice(0, 2),
                            ]);
                            setAlertInput("");
                          }}
                          className="mt-2.5 flex gap-1.5"
                        >
                          <input
                            type="text"
                            value={alertInput}
                            onChange={(e) => setAlertInput(e.target.value)}
                            placeholder={alertKind === "fee" ? "4 sat/vB" : p.money(45_000)}
                            className="num h-8 min-w-0 flex-1 rounded-lg border hairline bg-[#0B0B0F] px-2.5 text-xs text-white placeholder:text-[#52525B] focus:border-[#FF6A33]/60 focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-white px-3 text-xs font-semibold text-black hover:opacity-90"
                          >
                            <Plus className="h-3.5 w-3.5" /> Arm
                          </button>
                        </form>
                      </div>
                      <p className="mt-3 text-[11px] text-[#71717A]">
                        Toggle any rule on the left or press Test Alert Now above.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* ── SLIDE 04: PLAYABLE SIGNALS & EXCHANGE SPREADS ────────────── */}
              {active === 3 && (
                <div className="flex min-h-[312px] flex-col justify-between gap-4">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <span className="text-xs font-semibold tracking-wide text-[#8E8E93] uppercase">
                        Market Signals &amp; Exchange Prices
                      </span>
                      <h2 className="mt-1 text-2xl font-bold tracking-[-0.025em] text-white">
                        Read market mood and compare live exchange prices.
                      </h2>
                    </div>
                    <div className="flex items-center gap-1 rounded-lg border hairline bg-black p-1">
                      {([
                        ["mood", "Market Mood"],
                        ["fees", "Send Fees"],
                        ["cycle", "Cycle"],
                      ] as const).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setSignalTab(id)}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            signalTab === id ? "bg-white text-black" : "text-[#8E8E93] hover:text-white"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-[240px_1fr]">
                    <div className="flex flex-col items-center justify-center rounded-xl border hairline bg-black p-4 text-center">
                      {signalTab === "mood" && (
                        <>
                          <div className="relative h-[126px] w-[150px]">
                            <svg viewBox="-90 -90 180 140" className="h-full w-full">
                              {Array.from({ length: 25 }, (_, i) => {
                                const a = -115 + (i / 24) * 230;
                                const activeTick = a <= moodAngle;
                                const tickColor = i < 10 ? "#52CEA7" : i < 18 ? "#FBB849" : "#FF6A33";
                                return (
                                  <line
                                    key={a}
                                    x1="0"
                                    y1={i % 6 === 0 ? -64 : -68}
                                    x2="0"
                                    y2="-74"
                                    transform={`rotate(${a})`}
                                    stroke={activeTick ? tickColor : "rgba(255,255,255,0.12)"}
                                    strokeWidth={i % 6 === 0 ? 2 : 1.2}
                                  />
                                );
                              })}
                              <line
                                x1="0"
                                y1="6"
                                x2="0"
                                y2="-56"
                                transform={`rotate(${moodAngle})`}
                                stroke="#FFFFFF"
                                strokeWidth="2"
                                strokeLinecap="round"
                                style={{ transition: "transform 600ms cubic-bezier(0.22, 1, 0.36, 1)" }}
                              />
                              <circle r="4" fill="#FF6A33" />
                            </svg>
                            <div className="absolute inset-x-0 bottom-0">
                              <div className="num text-2xl font-bold text-white">{moodScore}</div>
                              <div className="text-[11px] font-medium text-[#52CEA7]">Cool, Calm Zone</div>
                            </div>
                          </div>
                          <p className="mt-2 text-[11px] text-[#8E8E93]">
                            Below 40 marks fearful, calmer accumulation territory.
                          </p>
                        </>
                      )}

                      {signalTab === "fees" && (
                        <div className="w-full space-y-2.5 text-left">
                          <div className="text-[11px] text-[#8E8E93]">Live Bitcoin Network Fees</div>
                          <div className={`num text-3xl font-bold ${feeIsCheap ? "text-[#52CEA7]" : "text-[#FBB849]"}`}>
                            {liveFee} <span className="text-xs font-normal text-[#8E8E93]">sat/vB</span>
                          </div>
                          <div className="space-y-1.5 border-t hairline pt-2 text-xs">
                            <div className="flex justify-between">
                              <span className="text-[#8E8E93]">Fast (~10 min)</span>
                              <span className="num text-white">{liveFee + 2} sat/vB</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-[#8E8E93]">Standard (~30 min)</span>
                              <span className="num text-white">{liveFee} sat/vB</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-[#8E8E93]">Economy</span>
                              <span className="num text-[#52CEA7]">{Math.max(1, liveFee - 2)} sat/vB</span>
                            </div>
                          </div>
                        </div>
                      )}

                      {signalTab === "cycle" && (
                        <div className="w-full space-y-2.5 text-left">
                          <div className="text-[11px] text-[#8E8E93]">Halving Cycle Progress</div>
                          <div className="num text-3xl font-bold text-white">46.8%</div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                            <div className="h-full w-[46.8%] rounded-full bg-[#FF6A33]" />
                          </div>
                          <p className="text-[11px] leading-relaxed text-[#8E8E93]">
                            Tracks block height and distance from prior highs in one view.
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col justify-between rounded-xl border hairline bg-black p-4">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-white">Click any exchange to compare spread</span>
                        <span className="text-[11px] text-[#8E8E93]">Base: {benchmarkVenue}</span>
                      </div>
                      <div className="mt-2.5 space-y-2">
                        {venues.map((v) => {
                          const isBase = v.name === benchmarkVenue;
                          const barPct = Math.min(100, Math.max(16, 52 + v.diff * 0.75));
                          return (
                            <button
                              key={v.name}
                              type="button"
                              onClick={() => setBenchmarkVenue(v.name)}
                              className={`w-full rounded-lg border px-3 py-1.5 text-left transition-all ${
                                isBase
                                  ? "border-[#FF6A33]/40 bg-[#FF6A33]/[0.08]"
                                  : "border-transparent bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.05]"
                              }`}
                            >
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-medium text-white">
                                  {v.name} <span className="text-[11px] font-normal text-[#636366]">({v.tag})</span>
                                </span>
                                <span className="num font-semibold text-white">
                                  {p.money(v.price)}{" "}
                                  <span
                                    className={`ml-1.5 text-[11px] ${
                                      isBase
                                        ? "text-[#FF6A33]"
                                        : v.diff > 0
                                          ? "text-[#52CEA7]"
                                          : "text-[#FBB849]"
                                    }`}
                                  >
                                    {fmtSignedMoney(v.diff)}
                                  </span>
                                </span>
                              </div>
                              <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
                                <div
                                  className={`h-full rounded-full transition-all duration-500 ${
                                    isBase ? "bg-[#FF6A33]" : v.diff > 0 ? "bg-[#52CEA7]" : "bg-white/40"
                                  }`}
                                  style={{ width: `${barPct}%` }}
                                />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ── SLIDE 05: PLAYABLE TAX HELPER ────────────────────────────── */}
              {active === 4 && (
                <div className="flex min-h-[312px] flex-col justify-between gap-4">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <span className="text-xs font-semibold tracking-wide text-[#8E8E93] uppercase">
                        Tax-Loss Helper &amp; CSV Export
                      </span>
                      <h2 className="mt-1 text-2xl font-bold tracking-[-0.025em] text-white">
                        Compare lot methods before you sell. Export clean CSVs.
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowCsv((v) => !v)}
                      className="rounded-lg border hairline bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/[0.14]"
                    >
                      {showCsv ? "Back to Lots" : "Preview CSV"}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1.15fr_0.85fr]">
                    <div className="space-y-3 rounded-xl border hairline bg-black p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          {([
                            ["hifo", "Highest-Cost"],
                            ["fifo", "Oldest"],
                            ["lifo", "Newest"],
                          ] as const).map(([m, label]) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setTaxMethod(m)}
                              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                taxMethod === m
                                  ? "bg-white text-black"
                                  : "bg-white/[0.06] text-[#8E8E93] hover:text-white"
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        <span className="num text-xs font-semibold text-white">
                          Sell {fmtAmt(clampedSellBtc)} ({p.money(clampedSellBtc * liveTickSpot, { mask: true })})
                        </span>
                      </div>

                      <input
                        type="range"
                        min={0.1}
                        max={maxSellBtc}
                        step={0.05}
                        value={clampedSellBtc}
                        onChange={(e) => setSampleBtc(Number(e.target.value))}
                        aria-label="Sample Bitcoin sale amount"
                        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/15 accent-[#FF6A33]"
                      />

                      {showCsv ? (
                        <div className="rounded-lg border hairline bg-[#0A0A0D] p-3 font-mono text-[11px] leading-relaxed text-[#D4D4D8]">
                          <div className="text-[#636366]">DATE,LOT_BTC,COST_BASIS,PROCEEDS,GAIN_LOSS</div>
                          {lotUsage
                            .filter((l) => l.used > 0)
                            .map((l) => (
                              <div key={l.id} className="truncate">
                                {l.date},{l.used.toFixed(2)},{Math.round(l.used * l.costPerBtc * p.rate)},
                                {Math.round(l.used * liveTickSpot * p.rate)},
                                {Math.round(l.gainLoss * p.rate)}
                              </div>
                            ))}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {lotUsage.slice(0, 3).map((lot) => {
                            const pctUsed = Math.round((lot.used / lot.btc) * 100);
                            return (
                              <div key={lot.id} className="rounded-lg border hairline bg-[#0A0A0D] px-3 py-2 text-xs">
                                <div className="flex items-center justify-between">
                                  <span className="text-[#D4D4D8]">
                                    {lot.date}{" "}
                                    <span className="num text-[#8E8E93]">
                                      {fmtAmt(lot.btc)} @ {p.money(lot.costPerBtc)}
                                    </span>
                                  </span>
                                  <span
                                    className={`num font-semibold ${
                                      lot.used === 0
                                        ? "text-[#52525B]"
                                        : lot.gainLoss < 0
                                          ? "text-[#52CEA7]"
                                          : "text-[#FBB849]"
                                    }`}
                                  >
                                    {lot.used > 0
                                      ? `${lot.gainLoss < 0 ? "-" : "+"}${p.money(Math.abs(lot.gainLoss), { mask: true })}`
                                      : "Untouched"}
                                  </span>
                                </div>
                                <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/[0.07]">
                                  <div
                                    className={`h-full rounded-full transition-all duration-500 ${
                                      lot.gainLoss < 0 ? "bg-[#52CEA7]" : "bg-[#FF6A33]"
                                    }`}
                                    style={{ width: `${pctUsed}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col justify-between rounded-xl border hairline bg-black p-4">
                      <div className="space-y-3">
                        <div>
                          <div className="text-[11px] text-[#636366]">
                            {taxMethod === "hifo"
                              ? "Estimated Tax Savings vs. Oldest"
                              : "Estimated Tax Benefit"}
                          </div>
                          <div className="num mt-1 text-2xl font-bold text-[#52CEA7]">
                            {taxMethod === "hifo"
                              ? `+${p.money(Math.max(taxImpact, hifoSavings), { mask: true })}`
                              : p.money(taxImpact, { mask: true })}
                          </div>
                        </div>
                        <div className="flex items-center justify-between border-t hairline pt-2.5 text-xs">
                          <span className="text-[#8E8E93]">Net Gain / Loss</span>
                          <span className={`num font-semibold ${totalGainLoss < 0 ? "text-[#52CEA7]" : "text-white"}`}>
                            {totalGainLoss < 0 ? "-" : "+"}
                            {p.money(Math.abs(totalGainLoss), { mask: true })}
                          </span>
                        </div>
                      </div>
                      <p className="mt-3 text-[11px] leading-relaxed text-[#71717A]">
                        Uses your buys from My Stack. Informational estimate only, not tax advice.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* ── SLIDE 06: 10/10 CLOSING SALE CARD ────────────────────────── */}
              {active === 5 && (
                <div className="relative flex min-h-[312px] flex-col items-center justify-center text-center">
                  <img
                    src={`${import.meta.env.BASE_URL}mark-on-dark.svg`}
                    alt="Satoshi Watch"
                    className="h-12 w-12"
                  />

                  <h2 className="mt-3 max-w-[540px] text-3xl font-bold leading-[1.08] tracking-[-0.038em] text-white sm:text-4xl">
                    Own Satoshi Watch forever.
                  </h2>

                  <div className="mt-3 flex flex-wrap items-baseline justify-center gap-2.5">
                    <span className="text-sm text-[#71717A] line-through">$228/yr trackers</span>
                    <span className="num text-5xl font-bold tracking-[-0.04em] text-white">{priceLabel}</span>
                    <span className="text-sm text-[#A1A1AA]">once. zero subscriptions.</span>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs text-[#D4D4D8]">
                    {[
                      "Plan disposals before selling",
                      "Catch low-fee windows",
                      "Keep your stack local",
                    ].map((item) => (
                      <span
                        key={item}
                        className="inline-flex items-center gap-1.5 rounded-full border hairline bg-white/[0.04] px-3 py-1"
                      >
                        <Check className="h-3 w-3 text-white" />
                        {item}
                      </span>
                    ))}
                  </div>

                  <div className="mt-5 flex w-full max-w-[420px] flex-col items-center gap-2.5">
                    <button
                      type="button"
                      data-testid="button-rolodex-buy"
                      disabled={checkoutPending}
                      onClick={onBuy}
                      className="inline-flex h-14 w-full items-center justify-center rounded-xl bg-white px-6 text-[15px] font-semibold text-black transition-all hover:bg-[#EAEAEA] disabled:opacity-50"
                    >
                      {checkoutPending ? "Opening Stripe Checkout…" : `Get Satoshi Watch ${priceLabel}`}
                    </button>
                    {checkoutError && <p className="text-xs text-[#FF453A]">{checkoutError}</p>}
                    <div className="flex items-center gap-4 text-[11px] text-[#8E8E93]">
                      <span className="inline-flex items-center gap-1">
                        <ShieldCheck className="h-3.5 w-3.5 text-[#A1A1AA]" /> Secured by Stripe
                      </span>
                      <a
                        href="#paywall-unlock"
                        className="inline-flex items-center gap-1 text-[#D4D4D8] transition-colors hover:text-white"
                      >
                        <KeyRound className="h-3 w-3" /> Have a key?
                      </a>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

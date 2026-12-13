import { useMemo, useState } from "react";
import { Link } from "wouter";
import { ArrowUpRight, Compass } from "lucide-react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  useGetBtcSnapshot, getGetBtcSnapshotQueryKey,
  useGetBtcChart, getGetBtcChartQueryKey,
  useGetBtcSpread, getGetBtcSpreadQueryKey,
  useGetBtcSentiment, getGetBtcSentimentQueryKey,
  useGetBtcMempool, getGetBtcMempoolQueryKey,
  type GetBtcChartTimeframe,
} from "@workspace/api-client-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Panel, Seg, Skel, ErrorBox, Row, Bar, Stat, StatusBadge } from "@/components/kit";
import { Paywall } from "@/components/paywall";
import { ProductRolodex } from "@/components/rolodex";
import { GuidedOnboarding } from "@/components/onboarding";
import { usePrefs, useLocalState, pct, tone, halvingInfo } from "@/lib/prefs";
import { useLicense } from "@/lib/license";
import type { Entry } from "@/components/stack/ledger";

type LocalAlert =
  | { id: string; kind: "price"; dir: "above" | "below"; target: number; active: boolean; created: number; triggered?: boolean }
  | { id: string; kind: "fee"; target: number; active: boolean; created: number; triggered?: boolean };

const TFS = ["1D", "7D", "30D", "90D", "1Y"] as const;

export default function BitcoinPage() {
  const p = usePrefs();
  const { isUnlocked, product, startCheckout, checkoutPending, checkoutError } = useLicense();
  const [tf, setTf] = useState<GetBtcChartTimeframe>("30D");
  const [hover, setHover] = useState<{ price: number; t: number } | null>(null);
  const [inspect, setInspect] = useState(false);
  const [onboarded, setOnboarded] = useLocalState<boolean>("sw.onboarding.done", false);
  const [ledgerEntries, setLedgerEntries] = useLocalState<Entry[]>("sw.ledger", []);
  const [localAlerts, setLocalAlerts] = useLocalState<LocalAlert[]>("sw.alerts", []);

  const priceLabel = product && typeof product.unitAmount === "number" && product.currency
    ? new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: product.currency.toUpperCase(),
        minimumFractionDigits: product.unitAmount % 100 === 0 ? 0 : 2,
        maximumFractionDigits: 2,
      }).format(product.unitAmount / 100)
    : "";

  const snapQ = useGetBtcSnapshot({ query: { queryKey: getGetBtcSnapshotQueryKey(), refetchInterval: 30_000 } });
  const chartQ = useGetBtcChart({ timeframe: tf }, { query: { queryKey: getGetBtcChartQueryKey({ timeframe: tf }) } });
  const spreadQ = useGetBtcSpread({ query: { queryKey: getGetBtcSpreadQueryKey(), enabled: isUnlocked, refetchInterval: 20_000 } });
  const sentQ = useGetBtcSentiment({ query: { queryKey: getGetBtcSentimentQueryKey(), enabled: isUnlocked } });
  const memQ = useGetBtcMempool({ query: { queryKey: getGetBtcMempoolQueryKey(), enabled: isUnlocked, refetchInterval: 30_000 } });

  const snap = snapQ.data;
  const points = useMemo(() => (chartQ.data?.points ?? []).map((pt) => ({ t: pt.timestamp, v: pt.price * p.rate })), [chartQ.data, p.rate]);
  const first = points[0]?.v;
  const shown = hover ? hover.price : snap ? snap.price * p.rate : undefined;
  const tfChange = first && shown ? ((shown - first) / first) * 100 : undefined;
  const satsPerUnit = snap ? Math.round(1e8 / (snap.price * p.rate)) : undefined;
  const up = (tfChange ?? 0) >= 0;

  const fmtT = (t: number) => new Date(t).toLocaleString("en-US", tf === "1D" ? { hour: "2-digit", minute: "2-digit" } : { month: "short", day: "numeric", year: tf === "1Y" ? "2-digit" : undefined });

  return (
    <div className="space-y-6">
      {!isUnlocked ? (
        <>
          <ProductRolodex
            header={
              <section className="flex flex-col gap-3 border-b hairline pb-4 lg:flex-row lg:items-end lg:justify-between">
                <div className="max-w-[640px]">
                  <div className="eyebrow mb-1.5">Local-First Bitcoin Intelligence</div>
                  <h1 className="font-serif text-[30px] leading-[1.1] text-[#11232F] sm:text-[36px]">
                    Quiet Bitcoin software for people who actually hold.
                  </h1>
                  <p className="mt-1.5 text-[14.5px] leading-relaxed text-[#526470]">
                    Monitor price, mempool conditions, UTXOs, and tax-lot scenarios.
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-stretch gap-1.5 sm:flex-row sm:items-center lg:flex-col lg:items-end">
                  <button
                    type="button"
                    data-testid="button-hero-buy"
                    disabled={checkoutPending || !priceLabel}
                    onClick={startCheckout}
                    className="inline-flex h-12 items-center justify-center rounded-lg bg-[#FF5432] px-6 text-[15px] font-semibold text-white transition-colors hover:bg-[#E64525] disabled:opacity-50"
                  >
                    {checkoutPending ? "Opening Stripe…" : priceLabel ? `Buy Satoshi Watch (${priceLabel})` : "Price unavailable"}
                  </button>
                  <div className="flex items-center justify-center gap-3 text-xs text-[#526470] lg:justify-end">
                    <span>One-time purchase</span>
                    <a
                      href="#paywall-unlock"
                      className="font-semibold text-[#11232F] underline underline-offset-2"
                    >
                      Have a key?
                    </a>
                  </div>
                </div>
              </section>
            }
            prefs={p}
            spotPrice={snap?.price}
            shown={shown}
            tf={tf}
            setTf={setTf}
            tfChange={tfChange}
            satsPerUnit={satsPerUnit}
            change24hPct={snap?.change24hPct}
            low24h={snap?.low24h}
            high24h={snap?.high24h}
            points={points}
            chartLoading={chartQ.isLoading}
            chartError={chartQ.isError}
            onRetryChart={() => chartQ.refetch()}
            snapLoading={snapQ.isLoading}
            snapError={snapQ.isError}
            onRetrySnap={() => snapQ.refetch()}
            hover={hover}
            setHover={setHover}
            fmtT={fmtT}
            priceLabel={priceLabel}
            checkoutPending={checkoutPending}
            checkoutError={checkoutError}
            onBuy={startCheckout}
          />

          <Paywall compact featureTitle="Own Satoshi Watch once. Use it forever." />
        </>
      ) : (
        <>
          {/* Tailored Hand-Guided First-Time Setup & Showcase */}
          {!onboarded ? (
            <GuidedOnboarding
              spotPrice={snap?.price ?? null}
              entries={ledgerEntries}
              onEntriesChange={setLedgerEntries}
              alerts={localAlerts}
              onAlertsChange={setLocalAlerts}
              onComplete={() => setOnboarded(true)}
            />
          ) : (
            <div className="flex items-center justify-end">
              <button
                type="button"
                data-testid="button-reopen-onboarding"
                onClick={() => setOnboarded(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border hairline bg-[#FAF8F7] px-3 py-1.5 text-xs font-semibold text-[#11232F] transition-colors hover:border-[#11232F]/40 hover:bg-white"
              >
                <Compass className="h-3.5 w-3.5 text-[#FF5432]" />
                <span>Setup Guide</span>
              </button>
            </div>
          )}

          {/* 1. Portfolio / Value Summary & Alert Attention Strip (Section 5 Hierarchy) */}
          {(() => {
            const totalBtc = ledgerEntries.reduce((s, e) => s + e.btc, 0);
            const totalCost = ledgerEntries.reduce((s, e) => s + e.btc * e.priceUsd, 0);
            const valUsd = snap ? totalBtc * snap.price : null;
            const pnlUsd = valUsd != null ? valUsd - totalCost : null;
            const armedCount = localAlerts.filter((a) => a.active !== false && !a.triggered).length;
            const triggeredCount = localAlerts.filter((a) => a.triggered).length;
            return (
              <section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
                <Link href="/stack" className="rounded-xl border hairline bg-[#FAF8F7] p-4 transition-colors hover:border-[#11232F]/35">
                  <div className="eyebrow">Portfolio Value</div>
                  <div className="num mt-1.5 text-xl font-bold text-[#11232F]">
                    {valUsd != null && totalBtc > 0 ? p.money(valUsd, { mask: true, digits: 0 }) : "—"}
                  </div>
                  <div className="num mt-0.5 text-xs text-[#526470]">
                    {totalBtc > 0 ? p.btc(totalBtc, { mask: true }) : "No lots recorded yet"}
                  </div>
                </Link>
                <Link href="/stack" className="rounded-xl border hairline bg-[#FAF8F7] p-4 transition-colors hover:border-[#11232F]/35">
                  <div className="eyebrow">Unrealized P&amp;L</div>
                  <div className={`num mt-1.5 text-xl font-bold ${pnlUsd != null && totalBtc > 0 ? tone(pnlUsd) : "text-[#11232F]"}`}>
                    {pnlUsd != null && totalBtc > 0 ? `${pnlUsd >= 0 ? "+" : ""}${p.money(pnlUsd, { mask: true, digits: 0 })}` : "—"}
                  </div>
                  <div className="num mt-0.5 text-xs text-[#526470]">
                    {totalCost > 0 ? `Basis ${p.money(totalCost, { mask: true, digits: 0 })}` : "Add buys in Stack"}
                  </div>
                </Link>
                <Link href="/stack" className="rounded-xl border hairline bg-[#FAF8F7] p-4 transition-colors hover:border-[#11232F]/35">
                  <div className="eyebrow">Mempool (1-Hour)</div>
                  <div className="num mt-1.5 text-xl font-bold text-[#11232F]">
                    {memQ.data?.fees.hourFee != null ? `${memQ.data.fees.hourFee} sat/vB` : "—"}
                  </div>
                  <div className="mt-0.5 text-xs text-[#526470]">
                    {memQ.data?.fees.hourFee != null
                      ? memQ.data.fees.hourFee <= 5
                        ? "Low-fee window open"
                        : memQ.data.fees.hourFee <= 15
                          ? "Moderate block space"
                          : "Elevated fees"
                      : "Unavailable"}
                  </div>
                </Link>
                <Link href="/alerts" className="rounded-xl border hairline bg-[#FAF8F7] p-4 transition-colors hover:border-[#11232F]/35">
                  <div className="eyebrow">Alerts</div>
                  <div className="num mt-1.5 text-xl font-bold text-[#11232F]">
                    {triggeredCount > 0 ? `${triggeredCount} triggered` : `${armedCount} armed`}
                  </div>
                  <div className="mt-0.5 text-xs text-[#526470]">
                    {triggeredCount > 0 ? "Requires review" : "Local rules active"}
                  </div>
                </Link>
              </section>
            );
          })()}

          {/* 2. BTC Market State */}
          <section className="rounded-xl border hairline bg-[#FAF8F7] p-6">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_auto] lg:items-end">
              <div>
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-[#526470]">
                  <span className="font-semibold text-[#11232F]">Bitcoin (BTC)</span>
                  <StatusBadge
                    state={
                      snapQ.isError
                        ? "unavailable"
                        : Boolean((snap as { stale?: boolean } | undefined)?.stale)
                          ? "stale"
                          : "live"
                    }
                  />
                  {snap?.lastUpdated && (
                    <span className="num">
                      Updated {new Date(snap.lastUpdated).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                    </span>
                  )}
                  {hover && <span className="num font-semibold text-[#11232F]">{fmtT(hover.t)}</span>}
                </div>
                {snapQ.isLoading ? <Skel className="h-14 w-72" /> : snapQ.isError ? <ErrorBox onRetry={() => snapQ.refetch()} /> : (
                  <div className="flex flex-wrap items-baseline gap-4">
                    <h1 className="num text-[44px] font-bold leading-none tracking-[-0.03em] text-[#11232F] sm:text-[52px]" data-testid="text-spot-price">
                      {shown != null
                        ? p.unit === "sats"
                          ? `${Math.round(1e8 / shown).toLocaleString("en-US")} sats`
                          : `${p.sym}${shown.toLocaleString("en-US", { maximumFractionDigits: 0 })}`
                        : "—"}
                    </h1>
                    <span className={`num text-base font-semibold ${tone(tfChange)}`} data-testid="text-tf-change">
                      {tfChange != null ? pct(tfChange) : "—"} <span className="text-xs font-normal text-[#526470]">{tf}</span>
                    </span>
                  </div>
                )}
                <div className="mt-2.5 flex flex-wrap gap-x-6 gap-y-1 text-xs text-[#526470]">
                  {p.unit === "sats" ? (
                    <span>
                      per {p.sym}1,{" "}
                      <span className="num font-medium text-[#11232F]" data-testid="text-sats-per-unit">
                        1 BTC = {shown != null ? `${p.sym}${shown.toLocaleString("en-US", { maximumFractionDigits: 0 })}` : "—"}
                      </span>
                    </span>
                  ) : (
                    <span><span className="num font-medium text-[#11232F]" data-testid="text-sats-per-unit">{satsPerUnit?.toLocaleString() ?? "—"}</span> sats / {p.sym}1</span>
                  )}
                  <span>24h <span className={`num font-medium ${tone(snap?.change24hPct)}`}>{snap ? pct(snap.change24hPct) : "—"}</span></span>
                  <span>Range <span className="num font-medium text-[#11232F]">{snap ? `${p.money(snap.low24h)} – ${p.money(snap.high24h)}` : "—"}</span></span>
                  <span className="text-[#526470]/80">Sources: Kraken, Coinbase, Bitstamp, Binance</span>
                </div>
              </div>
              <Seg testid="toggle-timeframe" value={tf} options={TFS} onChange={setTf} />
            </div>

            {/* Chart with direct period labels and readable axes */}
            <div className="relative mt-5 h-[300px] w-full overflow-hidden rounded-lg border hairline bg-white p-2">
              {chartQ.isLoading ? <Skel className="h-full w-full" /> : chartQ.isError ? <div className="p-6"><ErrorBox onRetry={() => chartQ.refetch()} /></div> : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={points} margin={{ top: 14, right: 8, bottom: 4, left: 0 }}
                    onMouseMove={(e) => { const pl = e?.activePayload?.[0]?.payload as { t: number; v: number } | undefined; if (pl) setHover({ price: pl.v, t: pl.t }); }}
                    onMouseLeave={() => setHover(null)}>
                    <defs>
                      <linearGradient id="gfill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={up ? "#1A7F5A" : "#C23B22"} stopOpacity={0.18} />
                        <stop offset="100%" stopColor="#FAF8F7" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="t" tickFormatter={fmtT} tick={{ fill: "#526470", fontSize: 11 }} axisLine={{ stroke: "rgba(17,35,47,0.12)" }} tickLine={false} minTickGap={80} />
                    <YAxis domain={["auto", "auto"]} orientation="right" tick={{ fill: "#526470", fontSize: 11 }} axisLine={false} tickLine={false} width={60}
                      tickFormatter={(v: number) => `${p.sym}${(v / 1000).toFixed(1)}k`} />
                    <Tooltip content={() => null} cursor={{ stroke: "rgba(17,35,47,0.35)", strokeWidth: 1, strokeDasharray: "2 4" }} />
                    <Area type="monotone" dataKey="v" stroke={up ? "#1A7F5A" : "#C23B22"} strokeWidth={1.8} fill="url(#gfill)" isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Spread */}
          <Panel className="lg:col-span-5" eyebrow="Cross-Venue" title="Multi-exchange spread"
            action={<button data-testid="button-inspect-spread" onClick={() => setInspect(true)} className="flex items-center gap-1 text-xs font-semibold text-[#11232F] hover:underline">Inspect <ArrowUpRight className="h-3 w-3" /></button>}>
            {spreadQ.isLoading ? <Skel className="h-40" /> : spreadQ.isError || !spreadQ.data ? <ErrorBox onRetry={() => spreadQ.refetch()} /> : (
              <>
                <div className="mb-5 grid grid-cols-2 gap-6">
                  <Stat label="Spread" testid="text-spread" value={p.money(spreadQ.data.spreadUsd, { digits: 2 })} sub={`${spreadQ.data.spreadBps.toFixed(1)} bps`} />
                  <Stat label="Coinbase premium" testid="text-premium" value={<span className={tone(spreadQ.data.coinbasePremiumUsd)}>{p.money(spreadQ.data.coinbasePremiumUsd, { digits: 2 })}</span>} sub={`${spreadQ.data.coinbasePremiumBps.toFixed(1)} bps vs. offshore`} />
                </div>
                {spreadQ.data.venues.map((v) => <Row key={v.name} k={v.name} v={p.money(v.price, { digits: 2 })} testid={`text-venue-${v.name.toLowerCase()}`} />)}
              </>
            )}
          </Panel>

          {/* Fees */}
          <Panel className="lg:col-span-7" eyebrow="mempool.space" title="Mempool and fee conditions"
            action={<Link href="/stack" data-testid="link-fees-detail" className="flex items-center gap-1 text-xs font-semibold text-[#11232F] hover:underline">Consolidation <ArrowUpRight className="h-3 w-3" /></Link>}>
            {memQ.isLoading ? <Skel className="h-40" /> : memQ.isError || !memQ.data ? <ErrorBox onRetry={() => memQ.refetch()} /> : (
              <>
                <div className="mb-4 grid grid-cols-3 gap-4">
                  {([["Next block", memQ.data.fees.fastestFee], ["30 min", memQ.data.fees.halfHourFee], ["Economy", memQ.data.fees.economyFee]] as const).map(([k, v]) => (
                    <div key={k} className="rounded-lg border hairline bg-white p-3.5">
                      <div className="eyebrow mb-1">{k}</div>
                      <div className={`num text-2xl font-bold ${v == null ? "text-[#526470]" : v <= 5 ? "text-up" : v >= 50 ? "text-down" : "text-[#11232F]"}`}>
                        {v != null ? v : "—"}
                        {v != null && <span className="ml-1 text-xs font-normal text-[#526470]">sat/vB</span>}
                      </div>
                    </div>
                  ))}
                </div>
                <Row k="Pending transactions" v={memQ.data.backlog.count.toLocaleString()} />
                <Row k="Backlog" v={`${memQ.data.backlog.vsizeMB.toFixed(1)} vMB`} />
                <Row k="Block height" v={memQ.data.backlog.blockHeight?.toLocaleString() ?? "—"} />
              </>
            )}
          </Panel>

          {/* Mood */}
          <Panel className="lg:col-span-7" eyebrow="Sentiment" title="Market mood">
            {sentQ.isLoading ? <Skel className="h-36" /> : sentQ.isError || !sentQ.data ? <ErrorBox onRetry={() => sentQ.refetch()} /> : (
              <div className="grid grid-cols-1 gap-8 md:grid-cols-[200px_1fr]">
                <Dial value={sentQ.data.value} label={sentQ.data.classification} />
                <div>
                  <Row k="Fear & Greed" v={`${sentQ.data.value} / 100`} testid="text-fng" />
                  <Row k="Previous reading" v={sentQ.data.previousValue} />
                  <Row k="7-day delta" v={<span className={tone(sentQ.data.delta7d)}>{sentQ.data.delta7d > 0 ? "+" : ""}{sentQ.data.delta7d}</span>} />
                  {snap && (
                    <Row
                      k="Distance from ATH"
                      v={
                        snap.athChangePct != null ? (
                          <span className={tone(snap.athChangePct)}>{pct(snap.athChangePct, 1)}</span>
                        ) : (
                          <span className="text-[#526470]">—</span>
                        )
                      }
                    />
                  )}
                  {memQ.data?.backlog.blockHeight && <Row k="Halving epoch elapsed" v={`${halvingInfo(memQ.data.backlog.blockHeight).progress.toFixed(1)}%`} />}
                  <p className="mt-3 text-xs leading-relaxed text-[#526470]">Cycle context is descriptive only. It records where the market sits, not where it goes.</p>
                </div>
              </div>
            )}
          </Panel>

          {/* Price drivers */}
          <Panel className="lg:col-span-5" eyebrow="Context" title="Price drivers">
            {!snap ? <Skel className="h-40" /> : <Drivers />}
          </Panel>
        </div>
        </>
      )}

      <Sheet open={inspect} onOpenChange={setInspect}>
        <SheetContent className="w-[480px] border-l hairline bg-[#FAF8F7] text-[#11232F] sm:max-w-[480px]">
          <SheetHeader>
            <SheetTitle className="font-serif text-2xl text-[#11232F]">Spread inspector</SheetTitle>
            <SheetDescription className="text-[#526470]">Deviation of each venue from the cross-venue median.</SheetDescription>
          </SheetHeader>
          {spreadQ.data && <SpreadDetail />}
        </SheetContent>
      </Sheet>
    </div>
  );

  function SpreadDetail() {
    const venues = spreadQ.data!.venues;
    const sorted = [...venues].map((v) => v.price).sort((a, b) => a - b);
    const median = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
    return (
      <div className="mt-8 space-y-5 px-4">
        {venues.map((v) => {
          const bps = ((v.price - median) / median) * 10_000;
          return (
            <div key={v.name}>
              <div className="mb-1.5 flex justify-between text-sm"><span>{v.name} <span className="num text-xs text-muted-foreground">{v.pair}</span></span><span className={`num ${tone(bps)}`}>{bps > 0 ? "+" : ""}{bps.toFixed(2)} bps</span></div>
              <Bar value={50 + bps * 5} color={bps >= 0 ? "emerald" : "crimson"} />
            </div>
          );
        })}
        <p className="pt-4 text-xs text-muted-foreground">Updated {new Date(spreadQ.data!.lastUpdated).toLocaleTimeString()}. A positive Coinbase premium indicates US spot demand above offshore venues.</p>
      </div>
    );
  }

  function Drivers() {
    const s = snap!;
    const sp = spreadQ.data;
    const f = sentQ.data;
    const m = memQ.data;
    const hasTurnover =
      s.marketCap != null && s.marketCap > 0 && s.volume24h != null && s.volume24h > 0;
    const turnover = hasTurnover ? (s.volume24h! / s.marketCap!) * 100 : null;
    const items = [
      { k: "Momentum, 7 days", v: pct(s.change7dPct), n: s.change7dPct, note: "Trailing week return" },
      { k: "Momentum, 30 days", v: pct(s.change30dPct), n: s.change30dPct, note: "Trailing month return" },
      {
        k: "Turnover",
        v: turnover != null && Number.isFinite(turnover) ? `${turnover.toFixed(2)}%` : "Unavailable",
        n: null,
        note: hasTurnover
          ? `${p.money(s.volume24h!, { compact: true })} traded on ${p.money(s.marketCap!, { compact: true })} cap`
          : "Market cap metadata temporarily unavailable",
      },
      { k: "US spot demand", v: sp ? `${sp.coinbasePremiumBps.toFixed(1)} bps` : "—", n: sp?.coinbasePremiumBps ?? null, note: "Coinbase premium" },
      { k: "Positioning", v: f ? `${f.value}` : "—", n: null, note: f?.classification ?? "Fear & Greed" },
      {
        k: "Block space",
        v: m && m.fees.halfHourFee != null ? `${m.fees.halfHourFee} sat/vB` : "—",
        n: null,
        note: m ? `${m.backlog.count.toLocaleString()} pending` : "Mempool",
      },
    ];
    return (
      <div className="grid grid-cols-1 gap-x-10 md:grid-cols-2">
        {items.map((i) => (
          <div key={i.k} className="flex items-baseline justify-between border-b hairline py-3">
            <div><div className="text-sm">{i.k}</div><div className="text-xs text-muted-foreground">{i.note}</div></div>
            <div className={`num text-sm ${tone(i.n)}`}>{i.v}</div>
          </div>
        ))}
      </div>
    );
  }
}

function Dial({ value, label }: { value: number; label: string }) {
  const angle = -120 + (value / 100) * 240;
  const ticks = Array.from({ length: 41 }, (_, i) => -120 + i * 6);
  return (
    <div className="relative mx-auto h-[180px] w-[180px]">
      <svg viewBox="-100 -100 200 200" className="h-full w-full">
        <circle r="96" fill="none" stroke="hsl(40 12% 13%)" />
        {ticks.map((a, i) => (
          <line key={a} x1="0" y1={i % 5 === 0 ? -86 : -90} x2="0" y2="-94" transform={`rotate(${a})`}
            stroke={a <= angle ? "hsl(42 68% 58%)" : "hsl(40 8% 22%)"} strokeWidth={i % 5 === 0 ? 1.6 : 0.8} />
        ))}
        <line x1="0" y1="10" x2="0" y2="-78" transform={`rotate(${angle})`} stroke="hsl(42 68% 58%)" strokeWidth="1.4" style={{ transition: "transform 1s" }} />
        <circle r="3.5" fill="hsl(42 68% 58%)" />
      </svg>
      <div className="absolute inset-x-0 bottom-6 text-center">
        <div className="num text-3xl">{value}</div>
        <div className="eyebrow">{label}</div>
      </div>
    </div>
  );
}

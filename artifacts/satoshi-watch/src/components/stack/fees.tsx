import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { useGetBtcMempool, getGetBtcMempoolQueryKey } from "@workspace/api-client-react";
import { Panel, Skel, ErrorBox, Bar, Row } from "@/components/kit";
import { usePrefs, halvingInfo } from "@/lib/prefs";
import type { Entry } from "./ledger";

const MIN_OUTPUT_SATS = 1_000_000;

export default function Fees({ entries, price }: { entries: Entry[]; price?: number }) {
  const p = usePrefs();
  const q = useGetBtcMempool({ query: { queryKey: getGetBtcMempoolQueryKey(), refetchInterval: 20_000 } });
  const [consOpen, setConsOpen] = useState(true);
  const [inputs, setInputs] = useState(Math.max(2, entries.length));

  if (q.isLoading) return <Skel className="h-96" />;
  if (q.isError || !q.data) return <ErrorBox onRetry={() => q.refetch()} />;
  const { fees, backlog } = q.data;
  const h = backlog.blockHeight ? halvingInfo(backlog.blockHeight) : null;

  // Consolidation: P2WPKH approx 68 vB/input + 31 vB output + 11 overhead
  const vbytes = inputs * 68 + 31 + 11;
  const feeNow = fees.hourFee != null ? vbytes * fees.hourFee : null;
  const feeEco = fees.economyFee != null ? vbytes * fees.economyFee : null;
  const smallSats = entries.filter((e) => e.btc * 1e8 < MIN_OUTPUT_SATS).length;
  const windowLabel =
    fees.hourFee == null
      ? "Unavailable"
      : fees.hourFee <= 5
        ? "Low-fee window open"
        : fees.hourFee <= 15
          ? "Moderate"
          : "Elevated";

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <Panel className="lg:col-span-8" eyebrow="Mempool" title="Network fees">
        <div className="mb-8 grid grid-cols-5 gap-4">
          {([["Fastest", fees.fastestFee], ["30 min", fees.halfHourFee], ["1 hour", fees.hourFee], ["Economy", fees.economyFee], ["Minimum", fees.minimumFee]] as const).map(([k, v]) => (
            <div key={k}>
              <div className="eyebrow mb-1">{k}</div>
              <div className={`num text-2xl font-light ${v == null ? "text-muted-foreground" : v <= 5 ? "text-up" : v >= 50 ? "text-down" : ""}`}>
                {v != null ? v : "—"}
              </div>
              <div className="text-[10px] text-muted-foreground">sat/vB</div>
            </div>
          ))}
        </div>
        <div className="eyebrow mb-3">Next 3 projected blocks</div>
        <div className="grid grid-cols-3 gap-4">
          {(backlog.nextBlocks ?? []).slice(0, 3).map((b, i) => (
            <div key={b.index} className="rise relative overflow-hidden rounded-xl border hairline p-4" style={{ animationDelay: `${i * 80}ms` }} data-testid={`card-block-${b.index}`}>
              <div className="absolute inset-x-0 bottom-0 bg-[hsl(var(--gold)/0.07)]" style={{ height: `${b.fillPct}%` }} />
              <div className="relative">
                <div className="eyebrow">{b.label}</div>
                <div className="num mt-2 text-3xl font-light">
                  {b.medianFee != null ? `~${Math.round(b.medianFee)}` : "—"}
                  {b.medianFee != null && <span className="ml-1 text-xs text-muted-foreground">sat/vB</span>}
                </div>
                <div className="num mt-1 text-xs text-muted-foreground">
                  {b.minFee != null && b.maxFee != null ? `${Math.round(b.minFee)} – ${Math.round(b.maxFee)} range` : "Range unavailable"}
                </div>
                <div className="num mt-3 text-xs">{b.nTx.toLocaleString()} tx — {b.fillPct.toFixed(0)}% full</div>
              </div>
            </div>
          ))}
          {!backlog.nextBlocks?.length && <div className="col-span-3 text-sm text-muted-foreground">Projection unavailable.</div>}
        </div>

        {/* Consolidation nested sub-item */}
        <div className="mt-8 rounded-xl border border-[hsl(var(--gold)/0.25)]">
          <button data-testid="button-toggle-consolidation" onClick={() => setConsOpen(!consOpen)} className="flex w-full items-center justify-between px-5 py-4">
            <span className="flex items-center gap-3"><span className="h-px w-4 bg-gold" /><span className="text-sm">Consolidation</span><span className={`num text-xs ${fees.hourFee != null && fees.hourFee <= 5 ? "text-up" : "text-muted-foreground"}`}>{windowLabel}</span></span>
            <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${consOpen ? "rotate-180" : ""}`} />
          </button>
          {consOpen && (
            <div className="grid grid-cols-1 gap-8 border-t hairline px-5 py-5 md:grid-cols-2">
              <div>
                <div className="eyebrow mb-2">Inputs to merge</div>
                <input data-testid="input-consolidation-inputs" type="range" min={2} max={50} value={inputs} onChange={(e) => setInputs(Number(e.target.value))} className="w-full accent-[hsl(42_68%_58%)]" />
                <div className="num mt-1 text-sm">{inputs} inputs — ~{vbytes} vB</div>
                <p className="mt-4 text-xs leading-relaxed text-muted-foreground">Economic heuristic (not a Bitcoin protocol rule): targeting consolidated outputs of at least <span className="num text-gold">1,000,000 sats (0.01 BTC)</span> helps avoid high fee drag later. Size estimate assumes P2WPKH (~68 vB/input + 31 vB output + 11 vB overhead).</p>
              </div>
              <div>
                <Row k="Cost at 1-hour rate" v={feeNow != null ? `${feeNow.toLocaleString()} sats — ${price ? p.money((feeNow / 1e8) * price, { digits: 2 }) : ""}` : "Unavailable"} />
                <Row k="Cost at economy rate" v={feeEco != null ? `${feeEco.toLocaleString()} sats — ${price ? p.money((feeEco / 1e8) * price, { digits: 2 }) : ""}` : "Unavailable"} />
                <Row k="Target output heuristic" v="1,000,000 sats" />
                <Row k="Ledger entries below target" v={<span className={smallSats ? "text-down" : "text-up"}>{smallSats}</span>} testid="text-small-utxos" />
              </div>
            </div>
          )}
        </div>
      </Panel>

      <Panel className="lg:col-span-4" eyebrow="Epoch" title="Halving progress" delay={80}>
        {!h ? <div className="text-sm text-muted-foreground">Block height unavailable.</div> : (
          <>
            <div className="num text-5xl font-light text-gold" data-testid="text-halving-pct">{h.progress.toFixed(2)}%</div>
            <Bar className="my-5" value={h.progress} />
            <Row k="Current height" v={backlog.blockHeight!.toLocaleString()} />
            <Row k="Next halving block" v={h.next.toLocaleString()} />
            <Row k="Blocks remaining" v={h.remaining.toLocaleString()} />
            <Row k="Estimated date" v={h.eta.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} />
            <Row k="Subsidy" v={`${h.subsidy} → ${h.subsidy / 2} BTC`} />
            <Row k="Pending" v={`${backlog.count.toLocaleString()} tx — ${backlog.vsizeMB.toFixed(1)} vMB`} />
          </>
        )}
      </Panel>
    </div>
  );
}

import { useDeferredValue, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Plus, Trash2 } from "lucide-react";
import { customFetch } from "@workspace/api-client-react";
import {
  calculateRemainingLots,
  EMPTY_DISPOSAL_PLAN,
  type DisposalAllocation,
  type DisposalPlan,
  type TaxLotInput,
  type TaxMethod,
} from "@workspace/tax-engine";
import { Input } from "@/components/ui/input";
import { Panel, Seg, Stat } from "@/components/kit";
import { usePrefs, useLocalState, downloadCsv, tone } from "@/lib/prefs";
import { useLicense } from "@/lib/license";
import type { Entry } from "./ledger";

type Bracket = "15" | "24" | "32" | "37";
interface ConsumedLotRecord { lotId: string; consumedBtc: number }
interface DisposalRecord {
  id: string;
  asset: "Spot BTC" | "BTC ETF";
  sold: string;
  method: TaxMethod;
  disposedBtc: number;
  amountUsd: number;
  realizedGainLossUsd: number;
  lotIds: string[];
  consumedLots?: ConsumedLotRecord[];
  planFingerprint?: string;
}

const DAY = 86_400_000;

function validateDisposals(raw: unknown): DisposalRecord[] | null {
  if (!Array.isArray(raw)) return null;
  const valid: DisposalRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    if (
      typeof r.id !== "string" ||
      (r.asset !== "Spot BTC" && r.asset !== "BTC ETF") ||
      typeof r.sold !== "string" ||
      !Number.isFinite(r.amountUsd) ||
      !Number.isFinite(r.disposedBtc) ||
      !Array.isArray(r.lotIds)
    ) continue;
    const consumedLots = Array.isArray(r.consumedLots)
      ? r.consumedLots.flatMap((value): ConsumedLotRecord[] => {
          if (!value || typeof value !== "object") return [];
          const c = value as Record<string, unknown>;
          return typeof c.lotId === "string" && typeof c.consumedBtc === "number" && Number.isFinite(c.consumedBtc) && c.consumedBtc > 0
            ? [{ lotId: c.lotId, consumedBtc: c.consumedBtc }]
            : [];
        })
      : undefined;
    valid.push({
      id: r.id,
      asset: r.asset,
      sold: r.sold,
      method: r.method === "HIFO" || r.method === "FIFO" || r.method === "LIFO" || r.method === "SpecID" ? r.method : "HIFO",
      disposedBtc: r.disposedBtc as number,
      amountUsd: r.amountUsd as number,
      realizedGainLossUsd: typeof r.realizedGainLossUsd === "number" && Number.isFinite(r.realizedGainLossUsd) ? r.realizedGainLossUsd : 0,
      lotIds: r.lotIds.filter((x): x is string => typeof x === "string"),
      consumedLots,
      planFingerprint: typeof r.planFingerprint === "string" ? r.planFingerprint : undefined,
    });
  }
  return valid;
}

/** Migrates v6 records by allocating their total in the original consumed-lot order. */
function allocationsForRecord(record: DisposalRecord, entries: Entry[]): DisposalAllocation[] {
  if (record.consumedLots?.length) return record.consumedLots;
  let remaining = record.disposedBtc;
  const allocations: DisposalAllocation[] = [];
  for (const lotId of record.lotIds) {
    const original = entries.find((entry) => entry.id === lotId);
    if (!original || remaining <= 0) continue;
    const consumedBtc = Math.min(original.btc, remaining);
    allocations.push({ lotId, consumedBtc });
    remaining -= consumedBtc;
  }
  return allocations;
}

export default function Tax({ entries, price }: { entries: Entry[]; price?: number }) {
  const p = usePrefs();
  const { isUnlocked } = useLicense();
  const [method, setMethod] = useState<TaxMethod>("HIFO");
  const [bracket, setBracket] = useState<Bracket>("24");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [log, setLog] = useLocalState<DisposalRecord[]>("sw.reentry", [], validateDisposals);
  const [asset, setAsset] = useState<"Spot BTC" | "BTC ETF">("Spot BTC");
  const [disposeInput, setDisposeInput] = useState("");
  const [sellFeeInput, setSellFeeInput] = useState("");
  const lastFingerprint = useRef("");
  const sellFeeUsd = useMemo(() => {
    const n = Number(sellFeeInput);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [sellFeeInput]);

  const allocations = useMemo(() => log.flatMap((record) => allocationsForRecord(record, entries)), [log, entries]);
  const remainingLots = useMemo(() => calculateRemainingLots(entries, allocations), [entries, allocations]);
  const openEntries = useMemo(() => remainingLots.filter((entry) => entry.btc > 0), [remainingLots]);
  const maxAvailableBtc = useMemo(() => openEntries.reduce((sum, entry) => sum + entry.btc, 0), [openEntries]);

  const effectiveDisposeBtc = useMemo(() => {
    if (!disposeInput.trim()) return maxAvailableBtc;
    const parsed = Number(disposeInput);
    return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, maxAvailableBtc) : 0;
  }, [disposeInput, maxAvailableBtc]);

  const requestBody = useMemo(() => ({
    entries: openEntries.map(({ id, label, date, btc, priceUsd }): TaxLotInput => ({ id, label, date, btc, priceUsd })),
    spotPrice: price ?? 0,
    method,
    disposeBtc: effectiveDisposeBtc,
    selectedIds: method === "SpecID" ? Array.from(picked).sort() : undefined,
    marginalRate: Number(bracket) / 100,
  }), [openEntries, price, method, effectiveDisposeBtc, picked, bracket]);
  const deferredBody = useDeferredValue(requestBody);
  const canCalculate = isUnlocked && deferredBody.entries.length > 0 && deferredBody.spotPrice > 0 && deferredBody.disposeBtc > 0;

  const planQ = useQuery<DisposalPlan>({
    queryKey: ["licensed-tax-disposal", deferredBody],
    enabled: canCalculate,
    staleTime: 5_000,
    retry: 1,
    placeholderData: (previous) => previous,
    queryFn: ({ signal }) => customFetch<DisposalPlan>("/api/pro/tax-disposal", {
      method: "POST",
      body: JSON.stringify(deferredBody),
      signal,
    }),
  });
  const plan = canCalculate ? (planQ.data ?? EMPTY_DISPOSAL_PLAN) : EMPTY_DISPOSAL_PLAN;
  const planStale = planQ.isFetching || planQ.isPlaceholderData || planQ.isError;
  const consumedById = useMemo(() => new Map(plan.consumed.map((consumed) => [consumed.id, consumed])), [plan.consumed]);
  const planFingerprint = useMemo(() => JSON.stringify({
    logCount: log.length,
    method,
    spot: price,
    openBalances: openEntries.map((entry) => [entry.id, Number(entry.btc.toFixed(8))]),
    lots: plan.consumed.map((consumed) => [consumed.id, consumed.consumedBtc, consumed.remainingBtc]),
  }), [log.length, method, price, openEntries, plan.consumed]);

  const handleLogDisposal = () => {
    if (!plan.consumed.length || !price || planStale) return;
    if (lastFingerprint.current === planFingerprint) return;
    lastFingerprint.current = planFingerprint;
    const record: DisposalRecord = {
      id: `disp-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`,
      asset,
      sold: new Date().toISOString().slice(0, 10),
      method,
      disposedBtc: plan.disposedBtc,
      amountUsd: plan.consumed.reduce((total, consumed) => total + consumed.proceedsUsd, 0),
      realizedGainLossUsd: plan.netGainLossUsd,
      lotIds: plan.consumed.map((consumed) => consumed.id),
      consumedLots: plan.consumed.map((consumed) => ({ lotId: consumed.id, consumedBtc: consumed.consumedBtc })),
      planFingerprint,
    };
    setLog([record, ...log]);
    setPicked(new Set());
    setDisposeInput("");
  };

  const [showExportPreview, setShowExportPreview] = useState(false);

  const exportRows = useMemo(() => {
    if (!plan.consumed.length) return [];
    return plan.consumed.map((consumed) => ({
      label: consumed.label || "Unlabeled lot",
      date: consumed.date,
      disposedBtc: consumed.consumedBtc.toFixed(8),
      remainingBtc: consumed.remainingBtc.toFixed(8),
      basisUsd: consumed.costBasisUsd.toFixed(2),
      proceedsUsd: consumed.proceedsUsd.toFixed(2),
      gainLossUsd: consumed.gainLossUsd.toFixed(2),
      term: consumed.longTerm ? "Long-term" : "Short-term",
    }));
  }, [plan.consumed]);

  const exportCsv = () => {
    if (!plan.consumed.length || planStale) return;
    downloadCsv("satoshi-watch-tax-model.csv", [
      ["Educational Estimate — Not Tax Advice", "Method", method, "Ordinary marginal rate", `${bracket}%`],
      ["Current-plan assumptions", "No other gains, losses, or carryforwards", "Net gain/loss USD", plan.netGainLossUsd.toFixed(2), "Deductible loss USD", plan.deductibleLossUsd.toFixed(2), "Carryforward USD", plan.capitalLossCarryforwardUsd.toFixed(2)],
      ["Label", "Acquired", "Disposed BTC", "Remaining BTC", "Cost basis USD", "Proceeds at spot USD", "Gain/Loss USD", "Holding days", "Term"],
      ...plan.consumed.map((consumed) => [
        consumed.label, consumed.date, consumed.consumedBtc.toFixed(8), consumed.remainingBtc.toFixed(8),
        consumed.costBasisUsd.toFixed(2), consumed.proceedsUsd.toFixed(2), consumed.gainLossUsd.toFixed(2),
        consumed.heldDays, consumed.longTerm ? "Long" : "Short",
      ]),
      [],
      ["Logged Disposals & 31-day Conservative Re-entry"],
      ["Asset", "Method", "Sold", "BTC", "Proceeds USD", "Gain/Loss USD", "Earliest conservative re-entry"],
      ...log.map((record) => [
        record.asset, record.method, record.sold, record.disposedBtc.toFixed(8), record.amountUsd.toFixed(2),
        record.realizedGainLossUsd.toFixed(2), new Date(new Date(record.sold).getTime() + 31 * DAY).toISOString().slice(0, 10),
      ]),
    ]);
  };

  const exportForm8949Csv = () => {
    if (!plan.consumed.length || planStale) return;
    const soldDate = new Date().toISOString().slice(0, 10);
    const totalBtcDisposed = plan.consumed.reduce((s, c) => s + c.consumedBtc, 0) || 1;
    downloadCsv("satoshi-watch-form-8949.csv", [
      [
        "IRS Form 8949 Worksheet (Educational Estimate — Not Tax Advice)",
        "Method",
        method,
        "Selling Fee USD",
        sellFeeUsd.toFixed(2),
      ],
      [
        "Part",
        "(a) Description of property",
        "(b) Date acquired",
        "(c) Date sold or disposed of",
        "(d) Proceeds (sales price)",
        "(e) Cost or other basis",
        "(f) Code(s)",
        "(g) Amount of adjustment",
        "(h) Gain or (loss)",
      ],
      ...plan.consumed.map((consumed) => {
        const feeShare = sellFeeUsd * (consumed.consumedBtc / totalBtcDisposed);
        const netProceeds = Math.max(0, consumed.proceedsUsd - feeShare);
        const excessFee = Math.max(0, feeShare - consumed.proceedsUsd);
        const adjustedBasis = consumed.costBasisUsd + excessFee;
        const netGain = netProceeds - adjustedBasis;
        return [
          consumed.longTerm ? "Part II (Long-term)" : "Part I (Short-term)",
          `${consumed.consumedBtc.toFixed(8)} BTC (${consumed.label || "Bitcoin"})`,
          consumed.date,
          soldDate,
          netProceeds.toFixed(2),
          adjustedBasis.toFixed(2),
          "",
          "0.00",
          netGain.toFixed(2),
        ];
      }),
    ]);
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <Panel
        className="lg:col-span-8"
        eyebrow="Educational Estimate — Not Tax Advice"
        title="Disposal & Tax-Loss Modeler"
        action={
          <div className="flex flex-wrap gap-2">
            <button data-testid="button-export-8949" onClick={exportForm8949Csv} disabled={!plan.consumed.length || planStale} className="flex min-h-11 items-center gap-1.5 rounded-full border hairline px-4 text-xs text-muted-foreground hover:text-foreground disabled:opacity-40"><Download className="h-3.5 w-3.5" /> Form 8949 CSV</button>
            <button data-testid="button-export-cpa" onClick={exportCsv} disabled={!plan.consumed.length || planStale} className="flex min-h-11 items-center gap-1.5 rounded-full border hairline px-4 text-xs text-muted-foreground hover:text-foreground disabled:opacity-40"><Download className="h-3.5 w-3.5" /> Export CSV</button>
          </div>
        }
      >
        <div className="mb-6 flex flex-wrap items-center gap-4">
          <Seg testid="toggle-method" value={method} options={["HIFO", "FIFO", "LIFO", "SpecID"] as const} onChange={setMethod} />
          <Seg testid="toggle-bracket" value={bracket} options={[{ value: "15" as const, label: "15%" }, { value: "24" as const, label: "24%" }, { value: "32" as const, label: "32%" }, { value: "37" as const, label: "37%" }]} onChange={setBracket} />
          <div className="flex items-center gap-2">
            <label htmlFor="dispose-btc" className="eyebrow">Dispose BTC</label>
            <Input id="dispose-btc" data-testid="input-dispose-btc" type="number" step="0.00000001" min="0" max={maxAvailableBtc} value={disposeInput} onChange={(event) => setDisposeInput(event.target.value)} placeholder={maxAvailableBtc > 0 ? maxAvailableBtc.toFixed(8) : "0"} className="num h-11 w-36 bg-white text-xs text-[#11232F]" />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="sell-fee-usd" className="eyebrow">Fee USD</label>
            <Input id="sell-fee-usd" data-testid="input-sell-fee" type="number" step="0.01" min="0" value={sellFeeInput} onChange={(event) => setSellFeeInput(event.target.value)} placeholder="0.00" className="num h-11 w-24 bg-white text-xs text-[#11232F]" />
          </div>
        </div>

        {planQ.isError && <div role="alert" className="mb-5 rounded-lg border border-[#C23B22]/35 bg-[#C23B22]/10 p-3 text-sm text-down">The licensed calculation service could not be reached. No estimate is being shown as current.</div>}

        {/* Compact Assumptions Summary (Section 6) */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border hairline bg-white px-3.5 py-2.5 text-xs text-[#526470]">
          <span>
            <strong className="text-[#11232F]">Assumptions:</strong> {method} method — {bracket}% ordinary marginal rate — ${sellFeeUsd.toFixed(2)} selling fee — No other capital activity
          </span>
          {plan.consumed.length > 0 && !planStale && (
            <button
              type="button"
              data-testid="button-preview-tax-csv"
              onClick={() => setShowExportPreview((v) => !v)}
              className="font-semibold text-[#11232F] underline underline-offset-2"
            >
              {showExportPreview ? "Hide export preview" : "Preview CSV export"}
            </button>
          )}
        </div>

        {/* Reconciliation Panel (Section 6) */}
        <div className="mb-6 grid grid-cols-2 gap-4 rounded-lg border hairline bg-white p-4 md:grid-cols-3">
          <Stat label="Short-term gain / loss" value={<span className={tone(plan.shortTermGainLossUsd)}>{p.money(plan.shortTermGainLossUsd, { mask: true, digits: 0 })}</span>} />
          <Stat label="Long-term gain / loss" value={<span className={tone(plan.longTermGainLossUsd)}>{p.money(plan.longTermGainLossUsd, { mask: true, digits: 0 })}</span>} />
          <Stat label="Net capital gain / loss" value={<span className={tone(plan.netGainLossUsd)}>{p.money(plan.netGainLossUsd, { mask: true, digits: 0 })}</span>} />
          <Stat label="Current-year deductible loss" value={p.money(plan.deductibleLossUsd, { mask: true, digits: 0 })} sub="$3,000 ordinary-income cap" />
          <Stat label="Estimated carryforward" value={p.money(plan.capitalLossCarryforwardUsd, { mask: true, digits: 0 })} />
          <Stat label="Est. current-year tax offset" testid="text-tax-savings" value={<span className="text-up">{p.money(plan.estimatedTaxOffsetUsd, { mask: true, digits: 0 })}</span>} sub={`at ${bracket}% ordinary rate${planQ.isFetching ? " — updating" : ""}`} />
        </div>

        {showExportPreview && exportRows.length > 0 && (
          <div className="mb-5 overflow-x-auto rounded-lg border hairline bg-white">
            <div className="border-b hairline bg-[#FAF8F7] px-3.5 py-2 text-xs font-semibold text-[#11232F]">
              Export Preview — {exportRows.length} lot(s) — {method} — Selling fee ${sellFeeUsd.toFixed(2)}
            </div>
            <table className="w-full border-collapse text-xs">
              <thead className="sticky top-0 bg-[#FAF8F7]">
                <tr className="border-b hairline text-left text-[10.5px] uppercase tracking-wider text-[#526470]">
                  <th className="px-3 py-2">Acquired</th>
                  <th className="px-3 py-2">Label</th>
                  <th className="px-3 py-2 text-right">Disposed BTC</th>
                  <th className="px-3 py-2 text-right">Remaining BTC</th>
                  <th className="px-3 py-2 text-right">Basis</th>
                  <th className="px-3 py-2 text-right">Proceeds</th>
                  <th className="px-3 py-2 text-right">Gain / Loss</th>
                  <th className="px-3 py-2">Term</th>
                </tr>
              </thead>
              <tbody>
                {exportRows.map((r, i) => (
                  <tr key={i} className="border-b hairline last:border-0">
                    <td className="num px-3 py-2">{r.date}</td>
                    <td className="px-3 py-2">{r.label}</td>
                    <td className="num px-3 py-2 text-right">{r.disposedBtc}</td>
                    <td className="num px-3 py-2 text-right">{r.remainingBtc}</td>
                    <td className="num px-3 py-2 text-right">${r.basisUsd}</td>
                    <td className="num px-3 py-2 text-right">${r.proceedsUsd}</td>
                    <td className={`num px-3 py-2 text-right ${Number(r.gainLossUsd) >= 0 ? "text-up" : "text-down"}`}>${r.gainLossUsd}</td>
                    <td className="px-3 py-2">{r.term}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {openEntries.length === 0 ? (
          <div className="rounded-lg border hairline bg-white p-6 text-sm text-[#526470]">{entries.length === 0 ? "Add ledger entries to model lot disposals." : "All current ledger lots have been fully disposed."}</div>
        ) : (
          <div className="max-h-[420px] overflow-auto rounded-lg border hairline bg-white">
            <table className="w-full min-w-[720px] border-collapse text-sm">
              <thead className="sticky top-0 z-10 bg-[#FAF8F7]"><tr className="eyebrow border-b hairline text-left"><th className="px-3 py-2.5 font-semibold">{method === "SpecID" ? "Pick" : "Order"}</th><th className="px-3 py-2.5 font-semibold">Lot</th><th className="px-3 py-2.5 font-semibold">Acquired</th><th className="px-3 py-2.5 text-right font-semibold">Available</th><th className="px-3 py-2.5 text-right font-semibold">Consumed</th><th className="px-3 py-2.5 text-right font-semibold">Basis / BTC</th><th className="px-3 py-2.5 text-right font-semibold">Gain / loss</th><th className="px-3 py-2.5 text-right font-semibold">Term</th></tr></thead>
              <tbody>
                {openEntries.map((entry, index) => {
                  const consumed = consumedById.get(entry.id);
                  const held = consumed?.heldDays ?? 0;
                  const long = consumed?.longTerm ?? false;
                  return (
                    <tr key={entry.id} className={`border-t hairline ${consumed ? "" : "opacity-60"}`}>
                      <td className="px-3 py-2.5">{method === "SpecID" ? <input aria-label={`Select ${entry.label || entry.id}`} data-testid={`checkbox-lot-${entry.id}`} type="checkbox" checked={picked.has(entry.id)} onChange={() => { const next = new Set(picked); if (next.has(entry.id)) next.delete(entry.id); else next.add(entry.id); setPicked(next); }} className="h-4 w-4 accent-[#FF5432]" /> : <span className="num text-[#526470]">{index + 1}</span>}</td>
                      <td className="px-3 py-2.5 font-medium text-[#11232F]">
                        {entry.label || "Unlabeled"}
                        <span className="ml-2 inline-block rounded border hairline bg-[#FAF8F7] px-1.5 py-0.5 text-[10px] font-semibold text-[#526470]">
                          {entry.disposedBtc > 0 ? "Partial" : "Original"}
                        </span>
                      </td>
                      <td className="num px-3 py-2.5 text-[#526470]">{entry.date}</td>
                      <td className="num px-3 py-2.5 text-right">{entry.btc.toFixed(8)}</td>
                      <td className="num px-3 py-2.5 text-right">{consumed ? consumed.consumedBtc.toFixed(8) : "—"}</td>
                      <td className="num px-3 py-2.5 text-right">{p.money(entry.priceUsd, { digits: 0 })}</td>
                      <td className={`num px-3 py-2.5 text-right ${tone(consumed?.gainLossUsd ?? 0)}`}>{consumed ? p.money(consumed.gainLossUsd, { mask: true, digits: 0 }) : "—"}</td>
                      <td className="num px-3 py-2.5 text-right text-xs">{consumed ? (long ? "Long-term" : `Short — ${held}d`) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-5 max-w-[75ch] text-xs leading-relaxed text-muted-foreground">Server-calculated, stateless estimate. Only the lots and amounts entered for this calculation are transmitted; they are not persisted. Assumes no other capital activity or prior carryforwards. Tax rules vary by taxpayer and jurisdiction.</p>
      </Panel>

      <div className="space-y-6 lg:col-span-4">
        <Panel eyebrow="Rule breakdown" title="Spot BTC vs. ETF" delay={60}>
          <div className="space-y-3 text-sm"><p><span className="text-muted-foreground">Spot BTC (property):</span> §1091 not currently applied</p><p><span className="text-muted-foreground">Spot ETF shares (securities):</span> §1091 applies</p><p><span className="text-muted-foreground">ETF window:</span> 30 days before / after</p></div>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Educational model only. Net capital losses exceeding the annual ordinary-income limit generally carry forward. Confirm filing treatment with a qualified tax professional.</p>
        </Panel>
        <Panel eyebrow="Disposal Ledger" title="31-day re-entry log" delay={120}>
          <div className="mb-4 flex flex-wrap gap-2">
            <Seg testid="toggle-reentry-asset" size="xs" value={asset} options={["Spot BTC", "BTC ETF"] as const} onChange={setAsset} />
            <button data-testid="button-log-harvest" disabled={!plan.consumed.length || !price || planStale} onClick={handleLogDisposal} className="ml-auto flex min-h-11 items-center gap-1 text-xs text-gold disabled:opacity-40"><Plus className="h-3.5 w-3.5" /> Log disposal</button>
          </div>
          {log.length === 0 ? <p className="text-xs text-muted-foreground">No disposals logged.</p> : log.map((record) => {
            const reentry = new Date(new Date(record.sold).getTime() + 31 * DAY);
            const left = Math.ceil((reentry.getTime() - Date.now()) / DAY);
            return (
              <div key={record.id} className="flex items-center justify-between gap-3 border-t hairline py-3 text-xs">
                <div><div>{record.asset} — {record.method} — <span className="num">{record.sold}</span></div><div className="num text-muted-foreground">{record.disposedBtc.toFixed(8)} BTC — {p.money(record.amountUsd, { mask: true, digits: 0 })} ({record.lotIds.length} lot{record.lotIds.length === 1 ? "" : "s"})</div></div>
                <div className="flex items-center gap-3"><span className={`num ${left <= 0 ? "text-up" : "text-gold"}`}>{left <= 0 ? "Clear" : `${left}d`}</span><button aria-label={`Delete disposal ${record.id}`} data-testid={`button-delete-reentry-${record.id}`} onClick={() => setLog(log.filter((item) => item.id !== record.id))} className="flex min-h-11 min-w-11 items-center justify-center text-muted-foreground hover:text-down"><Trash2 className="h-4 w-4" /></button></div>
              </div>
            );
          })}
        </Panel>
      </div>
    </div>
  );
}

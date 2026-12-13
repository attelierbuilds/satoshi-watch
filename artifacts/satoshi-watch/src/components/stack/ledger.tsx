import { useEffect, useRef, useState } from "react";
import { Plus, Pencil, Trash2, Download, Upload, ShieldCheck, Search } from "lucide-react";
import {
  useGetBtcPriceOnDate, getGetBtcPriceOnDateQueryKey,
  useGetBtcAddressBalance, getGetBtcAddressBalanceQueryKey,
} from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Panel, Stat } from "@/components/kit";
import { usePrefs, downloadCsv, tone, pct } from "@/lib/prefs";

export interface Entry { id: string; label: string; date: string; btc: number; priceUsd: number; address?: string }

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseExchangeCsv(text: string): Entry[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];
  // Skip preamble lines (e.g. Coinbase top summary rows) until a real header row is found
  const headerIdx = lines.findIndex((l) => /date|timestamp|time/i.test(l) && /btc|amount|quantity|vol/i.test(l));
  if (headerIdx === -1) return [];
  const headers = parseCsvLine(lines[headerIdx]).map((h) => h.toLowerCase());
  const findCol = (re: RegExp) => headers.findIndex((h) => re.test(h));

  const dateCol = findCol(/^(date|timestamp|time|received|created)/);
  const btcCol = findCol(/(quantity transacted|btc|amount|vol|quantity|received amount)/);
  const priceCol = findCol(/(spot price|price usd|price|rate|cost per)/);
  const totalCol = findCol(/(subtotal|total|cost basis|usd|sent amount)/);
  const feeCol = findCol(/fee/);
  const labelCol = findCol(/(label|notes|type|txid|reference|source)/);
  const assetCol = findCol(/^(asset|currency|pair|received currency)$/);
  const typeCol = findCol(/^(transaction type|type|action)$/);

  const imported: Entry[] = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length < 2) continue;
    if (assetCol >= 0 && cols[assetCol] && !/btc|xbt|bitcoin/i.test(cols[assetCol])) continue;
    if (typeCol >= 0 && cols[typeCol] && /sell|send|withdraw|withdrawal/i.test(cols[typeCol])) continue;

    const rawDate = (dateCol >= 0 ? cols[dateCol] : "").trim();
    if (!rawDate) continue;
    let isoDate: string | null = null;
    if (/^\d{4}-\d{2}-\d{2}/.test(rawDate)) {
      const candidate = rawDate.slice(0, 10);
      const [y, m, d] = candidate.split("-").map(Number);
      const check = new Date(Date.UTC(y, m - 1, d));
      if (check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d) {
        isoDate = candidate;
      }
    } else {
      const parsedDate = new Date(rawDate);
      if (!Number.isNaN(parsedDate.getTime())) {
        isoDate = parsedDate.toISOString().slice(0, 10);
      }
    }
    if (!isoDate) continue;

    const num = (v?: string) => Number((v || "").replace(/[$,\s]/g, ""));
    const btc = Math.abs(num(btcCol >= 0 ? cols[btcCol] : ""));
    if (!Number.isFinite(btc) || btc <= 0) continue;

    let priceUsd = priceCol >= 0 ? Math.abs(num(cols[priceCol])) : 0;
    const totalUsd = totalCol >= 0 ? Math.abs(num(cols[totalCol])) : 0;
    const feeUsd = feeCol >= 0 ? Math.abs(num(cols[feeCol])) : 0;
    if ((!priceUsd || !Number.isFinite(priceUsd)) && totalUsd > 0) {
      priceUsd = totalUsd / btc;
    }
    if (feeUsd > 0 && Number.isFinite(feeUsd)) {
      priceUsd += feeUsd / btc;
    }
    if (!Number.isFinite(priceUsd) || priceUsd <= 0) continue;

    const label = (labelCol >= 0 && cols[labelCol]) ? cols[labelCol].slice(0, 60) : "Imported CSV";
    imported.push({
      id: `csv-${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      label,
      date: isoDate,
      btc,
      priceUsd,
    });
  }
  return imported;
}

export default function Ledger({ entries, setEntries, price }: { entries: Entry[]; setEntries: (e: Entry[]) => void; price?: number }) {
  const p = usePrefs();
  const [editing, setEditing] = useState<Entry | null>(null);
  const [open, setOpen] = useState(false);
  const [del, setDel] = useState<Entry | null>(null);
  const [importMsg, setImportMsg] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleImportCsv = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseExchangeCsv(text);
      if (parsed.length === 0) {
        setImportMsg("No BTC buy rows recognized. Include Date, BTC, and Price or Cost Basis columns.");
        return;
      }
      setEntries([...entries, ...parsed]);
      setImportMsg(`Imported ${parsed.length} lot${parsed.length === 1 ? "" : "s"} from ${file.name}.`);
    } catch {
      setImportMsg("Could not read CSV file.");
    }
  };

  const totalBtc = entries.reduce((a, e) => a + e.btc, 0);
  const cost = entries.reduce((a, e) => a + e.btc * e.priceUsd, 0);
  const value = price ? totalBtc * price : 0;
  const pnl = value - cost;

  const save = (e: Entry) => {
    setEntries(entries.some((x) => x.id === e.id) ? entries.map((x) => (x.id === e.id ? e : x)) : [...entries, e]);
    setOpen(false);
  };

  const exportCsv = () => downloadCsv("satoshi-watch-ledger.csv", [
    ["Label", "Date", "BTC", "Price USD", "Cost basis USD", "Address"],
    ...entries.map((e) => [e.label, e.date, e.btc.toFixed(8), e.priceUsd.toFixed(2), (e.btc * e.priceUsd).toFixed(2), e.address ?? ""]),
  ]);

  return (
    <div className="min-w-0 space-y-6">
      <Panel eyebrow="Watch-only" title="Holdings" action={
        <div className="flex flex-wrap gap-2">
          <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={handleImportCsv} className="hidden" />
          <button data-testid="button-import-ledger" onClick={() => fileRef.current?.click()} className="flex min-h-11 items-center gap-1.5 rounded-full border hairline px-4 text-xs text-muted-foreground hover:text-foreground"><Upload className="h-3.5 w-3.5" /> Import CSV</button>
          <button data-testid="button-export-ledger" onClick={exportCsv} disabled={!entries.length} className="flex min-h-11 items-center gap-1.5 rounded-full border hairline px-4 text-xs text-muted-foreground hover:text-foreground disabled:opacity-40"><Download className="h-3.5 w-3.5" /> CSV</button>
          <button data-testid="button-add-entry" onClick={() => { setEditing(null); setOpen(true); }} className="flex min-h-11 items-center gap-1.5 rounded-full bg-gold px-4 text-xs font-medium text-black"><Plus className="h-3.5 w-3.5" /> Add entry</button>
        </div>}>
        {importMsg && <p className="mb-4 text-xs text-[#A1A1AA]">{importMsg}</p>}
        <div className="grid grid-cols-2 gap-8 md:grid-cols-4">
          <Stat label="Stack" testid="text-stack-btc" value={<span className={p.discreet ? "masked" : ""}>{p.btc(totalBtc, { mask: true })}</span>} />
          <Stat label="Market value" testid="text-stack-value" value={p.money(value, { mask: true, digits: 0 })} />
          <Stat label="Cost basis" value={p.money(cost, { mask: true, digits: 0 })} />
          <Stat label="Unrealized" value={<span className={tone(pnl)}>{p.money(pnl, { mask: true, digits: 0 })}</span>} sub={cost ? pct((pnl / cost) * 100) : undefined} />
        </div>
      </Panel>

      <Panel eyebrow={`${entries.length} entries`} title="UTXO & entry ledger" delay={60}>
        {entries.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center rounded-xl border hairline text-center">
            <div className="text-[16px] font-semibold text-white">No entries yet</div>
            <p className="mt-2 max-w-sm text-sm text-muted-foreground">Record each purchase or UTXO with its date and amount. Add a public address to verify it on-chain. No keys, ever.</p>
          </div>
        ) : (
          <div className="w-full max-w-full overflow-x-auto" role="region" aria-label="UTXO ledger, horizontally scrollable" tabIndex={0}>
            <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="eyebrow text-left"><th className="pb-3 font-normal">Label</th><th className="font-normal">Date</th><th className="text-right font-normal">Amount</th><th className="text-right font-normal">Entry</th><th className="text-right font-normal">Value</th><th className="text-right font-normal">P/L</th><th className="font-normal pl-6">On-chain</th><th /></tr></thead>
            <tbody>
              {entries.map((e) => {
                const v = price ? e.btc * price : 0;
                const pl = v - e.btc * e.priceUsd;
                return (
                  <tr key={e.id} className="border-t hairline" data-testid={`row-entry-${e.id}`}>
                    <td className="py-3.5">{e.label || <span className="text-muted-foreground">Unlabeled</span>}</td>
                    <td className="num text-muted-foreground">{e.date}</td>
                    <td className="num text-right">{p.btc(e.btc, { mask: true })}</td>
                    <td className="num text-right">{p.money(e.priceUsd, { digits: 0 })}</td>
                    <td className="num text-right">{p.money(v, { mask: true, digits: 0 })}</td>
                    <td className={`num text-right ${tone(pl)}`}>{p.money(pl, { mask: true, digits: 0 })}</td>
                    <td className="pl-6">{e.address ? <Verify addr={e.address} expect={e.btc} /> : <span className="text-xs text-muted-foreground">—</span>}</td>
                    <td className="text-right">
                      <button aria-label={`Edit ${e.label || "ledger entry"}`} data-testid={`button-edit-entry-${e.id}`} onClick={() => { setEditing(e); setOpen(true); }} className="inline-flex min-h-11 min-w-11 items-center justify-center text-muted-foreground hover:text-gold"><Pencil className="h-3.5 w-3.5" /></button>
                      <button aria-label={`Delete ${e.label || "ledger entry"}`} data-testid={`button-delete-entry-${e.id}`} onClick={() => setDel(e)} className="inline-flex min-h-11 min-w-11 items-center justify-center text-muted-foreground hover:text-down"><Trash2 className="h-3.5 w-3.5" /></button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="border hairline bg-[hsl(40_10%_3%)] sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl font-light">{editing ? "Edit entry" : "Add entry"}</DialogTitle>
            <DialogDescription>Watch-only record. Nothing leaves this device except a public price or address lookup.</DialogDescription>
          </DialogHeader>
          {open && <EntryForm initial={editing} onSave={save} />}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!del} onOpenChange={(o) => !o && setDel(null)}>
        <AlertDialogContent className="border hairline bg-[hsl(40_10%_3%)]">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display font-light">Remove this entry?</AlertDialogTitle>
            <AlertDialogDescription>{del?.label || "Unlabeled"} — {del?.date}. This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete">Keep</AlertDialogCancel>
            <AlertDialogAction data-testid="button-confirm-delete" className="bg-destructive" onClick={() => { setEntries(entries.filter((x) => x.id !== del?.id)); setDel(null); }}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function EntryForm({ initial, onSave }: { initial: Entry | null; onSave: (e: Entry) => void }) {
  const [label, setLabel] = useState(initial?.label ?? "");
  const [date, setDate] = useState(initial?.date ?? new Date().toISOString().slice(0, 10));
  const [btc, setBtc] = useState(initial ? String(initial.btc) : "");
  const [price, setPrice] = useState(initial ? String(initial.priceUsd) : "");
  const [address, setAddress] = useState(initial?.address ?? "");
  const [lookup, setLookup] = useState(false);
  const q = useGetBtcPriceOnDate({ date }, { query: { enabled: lookup && !!date, queryKey: getGetBtcPriceOnDateQueryKey({ date }) } });

  useEffect(() => {
    if (lookup && q.data) { setPrice(q.data.price.toFixed(2)); setLookup(false); }
  }, [lookup, q.data]);

  const valid = Number(btc) > 0 && Number(price) > 0 && date;
  const field = "num mt-2 h-10 bg-white text-[#11232F]";
  return (
    <form className="mt-2 space-y-4" onSubmit={(e) => {
      e.preventDefault();
      if (!valid) return;
      onSave({ id: initial?.id ?? Math.random().toString(36).slice(2, 10), label: label.trim(), date, btc: Number(btc), priceUsd: Number(price), address: address.trim() || undefined });
    }}>
      <div><label className="eyebrow">Label</label><Input data-testid="input-entry-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. hardware wallet, exchange" className="mt-2 h-10 bg-white text-[#11232F]" /></div>
      <div className="grid grid-cols-2 gap-4">
        <div><label className="eyebrow">Date</label><Input data-testid="input-entry-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} /></div>
        <div><label className="eyebrow">Amount (BTC)</label><Input data-testid="input-entry-btc" type="number" step="0.00000001" value={btc} onChange={(e) => setBtc(e.target.value)} placeholder="0.05000000" className={field} /></div>
      </div>
      <div>
        <label className="eyebrow">Entry price (USD per BTC)</label>
        <div className="flex gap-2">
          <Input data-testid="input-entry-price" type="number" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className={field} />
          <button type="button" data-testid="button-lookup-price" onClick={() => setLookup(true)} className="mt-2 flex shrink-0 items-center gap-1.5 rounded-md border hairline px-3 text-xs text-gold hover:bg-[hsl(40_10%_7%)]">
            <Search className="h-3.5 w-3.5" /> {q.isFetching ? "Looking up" : "Price on date"}
          </button>
        </div>
        {q.isError && <p className="mt-1 text-xs text-down">No historical close found for that date.</p>}
      </div>
      <div><label className="eyebrow">Public address (optional)</label><Input data-testid="input-entry-address" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="bc1q…" className={field} /></div>
      <button type="submit" disabled={!valid} data-testid="button-save-entry" className="h-10 w-full rounded-full bg-gold text-sm font-medium text-black disabled:opacity-40">{initial ? "Save changes" : "Add to ledger"}</button>
    </form>
  );
}

function Verify({ addr, expect }: { addr: string; expect: number }) {
  const p = usePrefs();
  const [on, setOn] = useState(false);
  const q = useGetBtcAddressBalance(addr, { query: { enabled: on, queryKey: getGetBtcAddressBalanceQueryKey(addr) } });
  if (!on) return <button data-testid="button-verify-address" onClick={() => setOn(true)} className="flex items-center gap-1 text-xs text-gold hover:underline"><ShieldCheck className="h-3.5 w-3.5" /> Verify</button>;
  if (q.isLoading) return <span className="text-xs text-muted-foreground">Checking…</span>;
  if (q.isError || !q.data) return <button onClick={() => q.refetch()} className="text-xs text-down">Failed — retry</button>;
  const match = Math.abs(q.data.totalBtc - expect) < 1e-8;
  return (
    <span className="num text-xs" title={`${q.data.utxoCount} UTXOs — ${q.data.smallUtxoCount} below 1,000,000 sats — ${q.data.txCount} txs`}>
      <span className={match ? "text-up" : "text-gold"}>{p.btc(q.data.totalBtc, { mask: true })}</span>
      <span className="ml-2 text-muted-foreground">{q.data.utxoCount} UTXO</span>
    </span>
  );
}

import { useMemo, useState } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { Input } from "@/components/ui/input";
import { Panel, Seg, Row, Stat } from "@/components/kit";
import { usePrefs, tone } from "@/lib/prefs";
import type { Entry } from "./ledger";

const PRESETS = [50_000, 100_000, 150_000, 250_000, 500_000, 1_000_000];
type Ltcg = "0" | "15" | "20";
type Stcg = "22" | "24" | "32" | "37";
const DAY_MS = 86_400_000;

export default function Scenario({ entries, price }: { entries: Entry[]; price?: number }) {
  const p = usePrefs();
  const [target, setTarget] = useState(100_000);
  const [ltcg, setLtcg] = useState<Ltcg>("15");
  const [stcg, setStcg] = useState<Stcg>("24");
  const [monthly, setMonthly] = useState("500");

  const { btc, value, stGain, ltGain, gain, tax, net } = useMemo(() => {
    const now = Date.now();
    let totalBtc = 0;
    let shortTermGain = 0;
    let longTermGain = 0;

    for (const e of entries) {
      totalBtc += e.btc;
      const lotGain = e.btc * (target - e.priceUsd);
      const ts = new Date(e.date).getTime();
      const heldDays = Number.isFinite(ts) ? (now - ts) / DAY_MS : 0;
      if (heldDays > 365) {
        longTermGain += lotGain;
      } else {
        shortTermGain += lotGain;
      }
    }

    const grossValue = totalBtc * target;
    const totalGain = shortTermGain + longTermGain;
    const estTax =
      Math.max(0, shortTermGain) * (Number(stcg) / 100) +
      Math.max(0, longTermGain) * (Number(ltcg) / 100);

    return {
      btc: totalBtc,
      value: grossValue,
      stGain: shortTermGain,
      ltGain: longTermGain,
      gain: totalGain,
      tax: estTax,
      net: grossValue - estTax,
    };
  }, [entries, target, ltcg, stcg]);

  const dca = useMemo(() => {
    const m = Number(monthly) || 0;
    const start = price ?? target;
    let acc = 0, spent = 0;
    return Array.from({ length: 12 }, (_, i) => {
      const px = start + ((target - start) * (i + 1)) / 12;
      acc += m / px; spent += m;
      return { month: `M${i + 1}`, px, acc, spent, value: acc * px };
    });
  }, [monthly, price, target]);
  const last = dca[dca.length - 1];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <Panel className="lg:col-span-5" eyebrow="Hypothetical — Simplified Federal Estimator" title="Scenario modeler">
        <div className="eyebrow mb-2">BTC price scenario (USD)</div>
        <div className="mb-5 flex flex-wrap gap-2">
          {PRESETS.map((v) => (
            <button key={v} data-testid={`button-preset-${v}`} onClick={() => setTarget(v)}
              className={`num rounded-full border px-3 py-1 text-xs ${target === v ? "border-[hsl(var(--gold))] text-gold" : "hairline text-muted-foreground hover:text-foreground"}`}>
              ${v >= 1e6 ? "1M" : `${v / 1000}k`}
            </button>
          ))}
        </div>
        <div className="mb-3 flex items-center gap-3">
          <span className="eyebrow">STCG (&le;365d)</span>
          <Seg testid="toggle-stcg" value={stcg} options={[{ value: "22" as const, label: "22%" }, { value: "24" as const, label: "24%" }, { value: "32" as const, label: "32%" }, { value: "37" as const, label: "37%" }]} onChange={setStcg} />
        </div>
        <div className="mb-6 flex items-center gap-3">
          <span className="eyebrow">LTCG (&gt;365d)</span>
          <Seg testid="toggle-ltcg" value={ltcg} options={[{ value: "0" as const, label: "0%" }, { value: "15" as const, label: "15%" }, { value: "20" as const, label: "20%" }]} onChange={setLtcg} />
        </div>
        <Row k="Stack" v={p.btc(btc, { mask: true })} />
        <Row k="Gross value" v={p.money(value, { mask: true, digits: 0 })} />
        <Row k="Short-term gain" v={<span className={tone(stGain)}>{p.money(stGain, { mask: true, digits: 0 })}</span>} />
        <Row k="Long-term gain" v={<span className={tone(ltGain)}>{p.money(ltGain, { mask: true, digits: 0 })}</span>} />
        <Row k="Total gain over basis" v={<span className={tone(gain)}>{p.money(gain, { mask: true, digits: 0 })}</span>} />
        <Row k={`Hypothetical tax (${stcg}% ST / ${ltcg}% LT)`} v={<span className="text-down">{p.money(-tax, { mask: true, digits: 0 })}</span>} />
        <div className="mt-4 flex items-baseline justify-between"><span className="eyebrow">After-tax net</span><span className="num text-3xl font-light text-gold" data-testid="text-after-tax">{p.money(net, { mask: true, digits: 0 })}</span></div>
        <p className="mt-4 text-xs text-muted-foreground">Simplified hypothetical federal tax estimator split by each lot&apos;s acquisition date. Excludes state tax, NIIT, and loss netting.</p>
      </Panel>

      <Panel className="lg:col-span-7" eyebrow="12 months" title="DCA simulator" delay={80}>
        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4 xl:items-end">
          <div className="min-w-0">
            <label className="eyebrow block truncate">Monthly ({p.currency === "USD" ? "USD" : "USD-eq."})</label>
            <Input data-testid="input-dca-monthly" type="number" value={monthly} onChange={(e) => setMonthly(e.target.value)} className="num mt-2 h-10 w-full bg-white text-[#11232F]" />
          </div>
          <Stat label="Accumulated" value={p.btc(last.acc)} />
          <Stat label="Deployed" value={p.money(last.spent, { digits: 0 })} />
          <Stat label="Value at month 12" value={p.money(last.value, { digits: 0 })} />
        </div>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={dca} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
              <defs><linearGradient id="dcaf" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="hsl(152 58% 46%)" stopOpacity={0.25} /><stop offset="100%" stopColor="#000000" stopOpacity={0} /></linearGradient></defs>
              <XAxis dataKey="month" tick={{ fill: "hsl(40 8% 40%)", fontSize: 10, fontFamily: "Geist Mono" }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={{ background: "hsl(40 10% 4%)", border: "1px solid hsl(40 12% 14%)", borderRadius: 8, fontSize: 12 }}
                formatter={(v: number) => p.money(v, { digits: 0 })} />
              <Area type="monotone" dataKey="spent" stroke="hsl(40 8% 45%)" strokeDasharray="3 3" fill="none" />
              <Area type="monotone" dataKey="value" stroke="hsl(152 58% 46%)" fill="url(#dcaf)" strokeWidth={1.4} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Assumes a straight-line path from spot to the selected scenario price. Real paths are not straight.</p>
      </Panel>
    </div>
  );
}

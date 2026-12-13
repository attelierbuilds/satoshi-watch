import { useState } from "react";
import { useGetBtcSnapshot, getGetBtcSnapshotQueryKey } from "@workspace/api-client-react";
import { useLocalState, usePrefs } from "@/lib/prefs";
import { cn } from "@/lib/utils";
import Ledger, { type Entry } from "@/components/stack/ledger";
import Fees from "@/components/stack/fees";
import Tax from "@/components/stack/tax";
import Scenario from "@/components/stack/scenario";
import Backup from "@/components/stack/backup";
import License from "@/components/stack/license";

const IS_STANDALONE = import.meta.env.VITE_STANDALONE === "true";

const ALL_TABS = [
  { id: "ledger", label: "Ledger" },
  { id: "fees", label: "Network fees", sub: "Consolidation" },
  { id: "tax", label: "Tax-loss harvesting" },
  { id: "scenario", label: "Scenarios & DCA" },
  { id: "backup", label: "Backup & Sync" },
  { id: "license", label: IS_STANDALONE ? "Desktop info" : "Desktop license" },
] as const;
type Tab = (typeof ALL_TABS)[number]["id"];

export default function StackPage() {
  const p = usePrefs();
  const [tab, setTab] = useState<Tab>("ledger");
  const [entries, setEntries] = useLocalState<Entry[]>("sw.ledger", []);
  const { data: snap } = useGetBtcSnapshot({ query: { queryKey: getGetBtcSnapshotQueryKey(), refetchInterval: 30_000 } });
  const price = snap?.price;
  const totalBtc = entries.reduce((sum, e) => sum + e.btc, 0);

  return (
    <div className="grid grid-cols-1 gap-7 lg:grid-cols-[240px_1fr]">
      <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <div className="rounded-xl border hairline bg-[#11232F] p-5 text-[#EDE9E8]">
          <div className="text-[11px] font-bold tracking-[0.11em] text-[#EDE9E8]/65 uppercase">Local Stack</div>
          <h1 className="mt-1 font-serif text-2xl text-white">My Stack</h1>
          <div className="mt-3.5 border-t border-[#EDE9E8]/15 pt-3">
            <div className="text-[11px] text-[#EDE9E8]/65">Total tracked</div>
            <div className="num mt-0.5 text-lg font-bold text-white">
              {price != null && totalBtc > 0 ? p.money(totalBtc * price, { mask: true }) : "—"}
            </div>
            <div className="num text-xs text-[#EDE9E8]/75">
              {totalBtc > 0 ? p.btc(totalBtc, { mask: true }) : "0.0000 BTC"}
            </div>
          </div>
        </div>

        <nav className="space-y-1 rounded-xl border hairline bg-[#FAF8F7] p-2">
          {ALL_TABS.map((t) => (
            <div key={t.id}>
              <button
                data-testid={`tab-${t.id}`}
                onClick={() => setTab(t.id)}
                className={cn(
                  "flex w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-left text-sm font-medium transition-colors",
                  tab === t.id
                    ? "bg-[#11232F] font-semibold text-white"
                    : "text-[#526470] hover:bg-[#11232F]/[0.06] hover:text-[#11232F]",
                )}
              >
                <span>{t.label}</span>
              </button>
              {"sub" in t && (
                <button
                  data-testid="tab-consolidation"
                  onClick={() => setTab(t.id)}
                  className="mt-0.5 block w-full rounded-md py-1.5 pl-6 text-left text-xs text-[#526470] transition-colors hover:text-[#11232F]"
                >
                  {t.sub}
                </button>
              )}
            </div>
          ))}
        </nav>
      </aside>

      <div key={tab} className="min-w-0 rounded-xl border hairline bg-[#FAF8F7] p-5 sm:p-7">
        {tab === "ledger" && <Ledger entries={entries} setEntries={setEntries} price={price} />}
        {tab === "fees" && <Fees entries={entries} price={price} />}
        {tab === "tax" && <Tax entries={entries} price={price} />}
        {tab === "scenario" && <Scenario entries={entries} price={price} />}
        {tab === "backup" && <Backup entries={entries} setEntries={setEntries} />}
        {tab === "license" && <License />}
      </div>
    </div>
  );
}

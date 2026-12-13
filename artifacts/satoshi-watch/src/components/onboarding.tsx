import { useState } from "react";
import { useLocation } from "wouter";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  Compass,
  Eye,
  EyeOff,
  Layers,
  LineChart,
  Plus,
  Sparkles,
  TrendingUp,
  X,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { useLocalState, usePrefs, type Currency, type Unit } from "@/lib/prefs";
import type { Entry } from "@/components/stack/ledger";

type OptionalSignalId = "sma200" | "mayer" | "rsi14" | "drawdown" | "network";

const SIGNAL_CHOICES: { id: OptionalSignalId; label: string; hint: string }[] = [
  { id: "sma200", label: "200-Day SMA", hint: "Long-term trend line for spotting accumulation zones" },
  { id: "mayer", label: "Mayer Multiple", hint: "Spot price relative to 200-day baseline" },
  { id: "rsi14", label: "RSI-14 Momentum", hint: "Flags oversold dips and overbought rallies" },
  { id: "drawdown", label: "Drawdown from ATH", hint: "Current discount off the all-time high" },
  { id: "network", label: "Protocol Heartbeat", hint: "Block height, hashrate, and halving countdown" },
];

const DEFAULT_SIGNALS: OptionalSignalId[] = ["sma200", "mayer", "rsi14", "drawdown", "network"];

type AlertItem =
  | { id: string; kind: "price"; dir: "above" | "below"; target: number; active: boolean; created: number }
  | { id: string; kind: "fee"; target: number; active: boolean; created: number };

const CURRENCIES: Currency[] = ["USD", "EUR", "GBP", "CAD"];
const UNITS: Unit[] = ["BTC", "sats"];

interface GuidedOnboardingProps {
  spotPrice: number | null;
  entries: Entry[];
  onEntriesChange: (next: Entry[]) => void;
  alerts: AlertItem[];
  onAlertsChange: (next: AlertItem[]) => void;
  onComplete: () => void;
}

export function GuidedOnboarding({
  spotPrice,
  entries,
  onEntriesChange,
  alerts,
  onAlertsChange,
  onComplete,
}: GuidedOnboardingProps) {
  const p = usePrefs();
  const [, setLocation] = useLocation();
  const [step, setStep] = useState(0);
  const [enabledSignals, setEnabledSignals] = useLocalState<OptionalSignalId[]>(
    "sw.signals.enabled",
    DEFAULT_SIGNALS,
  );

  // Step 2 inline quick-add lot state
  const [label, setLabel] = useState("Cold Storage");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [btcAmt, setBtcAmt] = useState("0.10");
  const [priceUsd, setPriceUsd] = useState(() => (spotPrice ? String(Math.round(spotPrice)) : "85000"));
  const [addedNotice, setAddedNotice] = useState<string | null>(null);

  const totalSteps = 4;
  const spot = spotPrice ?? 85000;

  const toggleSignal = (id: OptionalSignalId) => {
    setEnabledSignals(
      enabledSignals.includes(id)
        ? enabledSignals.filter((x) => x !== id)
        : [...enabledSignals, id],
    );
  };

  const addQuickLot = () => {
    const b = Number(btcAmt);
    const pr = Number(priceUsd);
    if (!Number.isFinite(b) || b <= 0 || !Number.isFinite(pr) || pr <= 0 || !date) return;
    const next: Entry = {
      id: `lot-${Math.random().toString(36).slice(2, 9)}`,
      label: label.trim() || "My Bitcoin",
      date,
      btc: b,
      priceUsd: pr,
    };
    onEntriesChange([next, ...entries]);
    setAddedNotice(`Added ${b} BTC (${next.label}) to your Stack.`);
  };

  const loadSamplePortfolio = () => {
    const samples: Entry[] = [
      { id: "sample-1", label: "Sample: Cold Storage", date: "2024-02-14", btc: 0.42, priceUsd: 51800 },
      { id: "sample-2", label: "Sample: Monthly DCA", date: "2024-10-08", btc: 0.185, priceUsd: 62400 },
      { id: "sample-3", label: "Sample: Dip Buy", date: "2025-03-19", btc: 0.065, priceUsd: Math.round(spot * 1.08) },
    ];
    const withoutOldSamples = entries.filter((e) => !e.id.startsWith("sample-"));
    onEntriesChange([...samples, ...withoutOldSamples]);
    setAddedNotice("Loaded 3 sample lots so you can see Portfolio Value, P&L, and Tax Helper live. Delete them anytime in Stack.");
  };

  const armStarterAlert = (preset: "dip" | "rally" | "fee") => {
    const now = Date.now();
    if (preset === "fee") {
      if (alerts.some((a) => a.kind === "fee" && a.target === 5)) return;
      onAlertsChange([{ id: `al-${now}`, kind: "fee", target: 5, active: true, created: now }, ...alerts]);
      return;
    }
    const target = Math.round(spot * (preset === "dip" ? 0.9 : 1.15));
    const dir = preset === "dip" ? "below" : "above";
    if (alerts.some((a) => a.kind === "price" && a.dir === dir && Math.abs(a.target - target) < 250)) return;
    onAlertsChange([{ id: `al-${now}`, kind: "price", dir, target, active: true, created: now }, ...alerts]);
  };

  const hasDipAlert = alerts.some((a) => a.kind === "price" && a.dir === "below");
  const hasRallyAlert = alerts.some((a) => a.kind === "price" && a.dir === "above");
  const hasFeeAlert = alerts.some((a) => a.kind === "fee");

  const finishAndGo = (path?: string) => {
    onComplete();
    if (path) setLocation(path);
  };

  return (
    <section
      data-testid="guided-onboarding"
      className="overflow-hidden rounded-2xl border border-[#11232F]/20 bg-[#FAF8F7] shadow-[0_18px_50px_rgba(17,35,47,0.10)]"
    >
      {/* Top Navy Progress Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-[#11232F] px-6 py-4 text-[#EDE9E8]">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FF5432] text-white">
            <Compass className="h-4 w-4" />
          </div>
          <div>
            <div className="text-[11px] font-bold tracking-[0.12em] text-[#EDE9E8]/70 uppercase">
              Quick Setup — Step {step + 1} of {totalSteps}
            </div>
            <div className="font-serif text-lg text-white">
              {step === 0 && "Tailor Satoshi Watch to how you track Bitcoin"}
              {step === 1 && "Bring your dashboard to life with a first lot"}
              {step === 2 && "Choose your cycle signals and arm a starter alert"}
              {step === 3 && "You are set — here is how every tab works together"}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-1.5 sm:flex" aria-label="Setup progress">
            {[0, 1, 2, 3].map((idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setStep(idx)}
                aria-label={`Go to step ${idx + 1}`}
                className={`h-2 rounded-full transition-all ${
                  idx === step
                    ? "w-7 bg-[#FF5432]"
                    : idx < step
                      ? "w-2.5 bg-[#1A7F5A]"
                      : "w-2.5 bg-white/25 hover:bg-white/40"
                }`}
              />
            ))}
          </div>
          <button
            type="button"
            data-testid="button-skip-onboarding"
            onClick={onComplete}
            className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-[#EDE9E8]/75 transition-colors hover:bg-white/10 hover:text-white"
          >
            <span>Skip</span>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Step Body */}
      <div className="p-6">
        {/* STEP 1: PERSONALIZE DISPLAY */}
        {step === 0 && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.2fr_0.8fr]">
            <div className="space-y-5">
              <p className="text-sm leading-relaxed text-[#526470]">
                Pick your home currency and how you prefer to read Bitcoin amounts. Everything updates live across charts, your ledger, and CSV exports.
              </p>

              <div className="space-y-2">
                <div className="eyebrow">1. Home currency</div>
                <div className="flex flex-wrap gap-2">
                  {CURRENCIES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => p.setCurrency(c)}
                      className={`num rounded-lg border px-4 py-2 text-sm font-semibold transition-colors ${
                        p.currency === c
                          ? "border-[#11232F] bg-[#11232F] text-white"
                          : "hairline bg-white text-[#11232F] hover:border-[#11232F]/40"
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="eyebrow">2. Bitcoin unit</div>
                <div className="flex flex-wrap gap-2">
                  {UNITS.map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => p.setUnit(u)}
                      className={`rounded-lg border px-4 py-2 text-sm font-semibold transition-colors ${
                        p.unit === u
                          ? "border-[#11232F] bg-[#11232F] text-white"
                          : "hairline bg-white text-[#11232F] hover:border-[#11232F]/40"
                      }`}
                    >
                      {u === "BTC" ? "Whole Bitcoin (BTC)" : "Satoshis (sats)"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border hairline bg-white px-4 py-3">
                <div className="flex items-center gap-3">
                  {p.discreet ? (
                    <EyeOff className="h-4 w-4 text-[#11232F]" />
                  ) : (
                    <Eye className="h-4 w-4 text-[#526470]" />
                  )}
                  <div>
                    <div className="text-sm font-semibold text-[#11232F]">Discreet Balance Mode</div>
                    <div className="text-xs text-[#526470]">Hides your stack totals if someone glances at your screen.</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => p.setDiscreet(!p.discreet)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    p.discreet
                      ? "bg-[#11232F] text-white"
                      : "border hairline bg-[#FAF8F7] text-[#11232F] hover:bg-white"
                  }`}
                >
                  {p.discreet ? "Masked" : "Visible"}
                </button>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-xl border hairline bg-white p-5">
              <div>
                <div className="eyebrow">Live Preview</div>
                <div className="mt-3 text-xs text-[#526470]">Current Bitcoin spot</div>
                <div className="num mt-0.5 text-3xl font-bold text-[#11232F]">
                  {spotPrice ? p.money(spotPrice, { digits: 0 }) : "—"}
                </div>
                <div className="mt-4 border-t hairline pt-4">
                  <div className="text-xs text-[#526470]">Sample 0.25 BTC holding</div>
                  <div className="num mt-1 text-lg font-bold text-[#11232F]">
                    {p.btc(0.25, { mask: true })}
                  </div>
                  <div className="num text-xs text-[#1A7F5A]">
                    {p.money(0.25 * spot, { mask: true, digits: 0 })}
                  </div>
                </div>
              </div>
              <p className="mt-4 text-[11px] leading-relaxed text-[#526470]">
                You can change currency, BTC/sats, or Discreet Mode anytime from the top bar.
              </p>
            </div>
          </div>
        )}

        {/* STEP 2: ADD FIRST LOT OR LOAD SAMPLE */}
        {step === 1 && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.25fr_0.75fr]">
            <div className="space-y-4">
              <p className="text-sm leading-relaxed text-[#526470]">
                Recording a buy unlocks live Portfolio Value, Unrealized P&amp;L, and exact Tax-Loss Harvesting worksheets. Enter one real purchase below, or load sample lots to explore first.
              </p>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="eyebrow">Label</label>
                  <Input
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="e.g. Cold Storage, Kraken DCA"
                    className="mt-1.5 h-10 bg-white text-[#11232F]"
                  />
                </div>
                <div>
                  <label className="eyebrow">Purchase Date</label>
                  <Input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="num mt-1.5 h-10 bg-white text-[#11232F]"
                  />
                </div>
                <div>
                  <label className="eyebrow">Amount (BTC)</label>
                  <Input
                    type="number"
                    step="0.0001"
                    value={btcAmt}
                    onChange={(e) => setBtcAmt(e.target.value)}
                    className="num mt-1.5 h-10 bg-white text-[#11232F]"
                  />
                </div>
                <div>
                  <label className="eyebrow">Buy Price (USD / BTC)</label>
                  <Input
                    type="number"
                    step="1"
                    value={priceUsd}
                    onChange={(e) => setPriceUsd(e.target.value)}
                    className="num mt-1.5 h-10 bg-white text-[#11232F]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  data-testid="button-onboarding-add-lot"
                  onClick={addQuickLot}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#11232F] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#1B3445]"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Lot to My Stack
                </button>
                <button
                  type="button"
                  data-testid="button-onboarding-sample"
                  onClick={loadSamplePortfolio}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border hairline bg-white px-4 text-xs font-semibold text-[#11232F] transition-colors hover:border-[#11232F]/40"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#FF5432]" /> Load 3 Sample Lots to Explore
                </button>
              </div>

              {addedNotice && (
                <div className="flex items-center gap-2 rounded-lg border border-[#1A7F5A]/30 bg-[#1A7F5A]/10 px-3.5 py-2.5 text-xs font-medium text-[#1A7F5A]">
                  <Check className="h-4 w-4 shrink-0" />
                  <span>{addedNotice}</span>
                </div>
              )}
            </div>

            <div className="rounded-xl border hairline bg-white p-5">
              <div className="eyebrow">Your Stack Right Now</div>
              <div className="num mt-2 text-2xl font-bold text-[#11232F]">
                {entries.length > 0
                  ? p.btc(entries.reduce((s, e) => s + e.btc, 0), { mask: true })
                  : "0.00000000 BTC"}
              </div>
              <div className="mt-1 text-xs text-[#526470]">
                {entries.length} {entries.length === 1 ? "lot" : "lots"} recorded
              </div>
              <div className="mt-4 space-y-2 border-t hairline pt-3">
                <div className="text-xs font-semibold text-[#11232F]">Have an exchange CSV?</div>
                <p className="text-xs leading-relaxed text-[#526470]">
                  You can bulk-import Coinbase, Kraken, Strike, or River CSVs inside the <strong>Stack</strong> tab anytime.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: SIGNALS & STARTER ALERT */}
        {step === 2 && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="space-y-3">
              <div className="eyebrow">1. Pick your Cycle Signals</div>
              <p className="text-xs leading-relaxed text-[#526470]">
                <strong>Fear &amp; Greed</strong> is always pinned at the top of Signals. Toggle which extra indicators you want alongside it:
              </p>
              <div className="space-y-2">
                {SIGNAL_CHOICES.map((sig) => {
                  const active = enabledSignals.includes(sig.id);
                  return (
                    <button
                      key={sig.id}
                      type="button"
                      onClick={() => toggleSignal(sig.id)}
                      className={`flex w-full items-center justify-between rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                        active
                          ? "border-[#11232F] bg-white"
                          : "hairline bg-[#FAF8F7] opacity-70 hover:opacity-100"
                      }`}
                    >
                      <div>
                        <div className="text-xs font-semibold text-[#11232F]">{sig.label}</div>
                        <div className="text-[11px] text-[#526470]">{sig.hint}</div>
                      </div>
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                          active ? "bg-[#11232F] text-white" : "border hairline bg-white text-transparent"
                        }`}
                      >
                        <Check className="h-3 w-3" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3">
              <div className="eyebrow">2. Arm a one-click starter alert (optional)</div>
              <p className="text-xs leading-relaxed text-[#526470]">
                Stop checking price charts all day. Tap any preset below to arm an automatic alert while Satoshi Watch is open:
              </p>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => armStarterAlert("dip")}
                  className={`flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition-colors ${
                    hasDipAlert
                      ? "border-[#1A7F5A]/40 bg-[#1A7F5A]/10"
                      : "hairline bg-white hover:border-[#11232F]/40"
                  }`}
                >
                  <div>
                    <div className="text-xs font-semibold text-[#11232F]">Buy-the-dip alert (-10%)</div>
                    <div className="num text-[11px] text-[#526470]">
                      Notify if BTC drops below {p.money(spot * 0.9, { digits: 0 })}
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-[#1A7F5A]">
                    {hasDipAlert ? "Armed" : "Arm"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => armStarterAlert("rally")}
                  className={`flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition-colors ${
                    hasRallyAlert
                      ? "border-[#1A7F5A]/40 bg-[#1A7F5A]/10"
                      : "hairline bg-white hover:border-[#11232F]/40"
                  }`}
                >
                  <div>
                    <div className="text-xs font-semibold text-[#11232F]">Breakout alert (+15%)</div>
                    <div className="num text-[11px] text-[#526470]">
                      Notify if BTC rises above {p.money(spot * 1.15, { digits: 0 })}
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-[#1A7F5A]">
                    {hasRallyAlert ? "Armed" : "Arm"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => armStarterAlert("fee")}
                  className={`flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition-colors ${
                    hasFeeAlert
                      ? "border-[#1A7F5A]/40 bg-[#1A7F5A]/10"
                      : "hairline bg-white hover:border-[#11232F]/40"
                  }`}
                >
                  <div>
                    <div className="text-xs font-semibold text-[#11232F]">Quiet mempool window</div>
                    <div className="num text-[11px] text-[#526470]">
                      Notify when 1-hour fees drop to 5 sat/vB or less
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-[#1A7F5A]">
                    {hasFeeAlert ? "Armed" : "Arm"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 4: 4-TAB QUICK TOUR */}
        {step === 3 && (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-[#526470]">
              Your workspace is configured. Here is where to go for each job:
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <button
                type="button"
                onClick={() => finishAndGo("/")}
                className="flex flex-col justify-between rounded-xl border hairline bg-white p-4 text-left transition-colors hover:border-[#11232F]/40"
              >
                <div>
                  <LineChart className="h-4 w-4 text-[#FF5432]" />
                  <div className="mt-2.5 text-sm font-semibold text-[#11232F]">Bitcoin</div>
                  <p className="mt-1 text-xs leading-relaxed text-[#526470]">
                    Daily morning check: live spot, exchange spreads, portfolio value, and 1-hour mempool fees.
                  </p>
                </div>
                <span className="mt-3 text-xs font-semibold text-[#11232F] underline underline-offset-2">
                  Stay on dashboard
                </span>
              </button>

              <button
                type="button"
                onClick={() => finishAndGo("/signals")}
                className="flex flex-col justify-between rounded-xl border hairline bg-white p-4 text-left transition-colors hover:border-[#11232F]/40"
              >
                <div>
                  <TrendingUp className="h-4 w-4 text-[#1A7F5A]" />
                  <div className="mt-2.5 text-sm font-semibold text-[#11232F]">Signals</div>
                  <p className="mt-1 text-xs leading-relaxed text-[#526470]">
                    Zoom out before buying or selling: Fear &amp; Greed plus your selected cycle indicators.
                  </p>
                </div>
                <span className="mt-3 text-xs font-semibold text-[#11232F] underline underline-offset-2">
                  Open Signals
                </span>
              </button>

              <button
                type="button"
                onClick={() => finishAndGo("/stack")}
                className="flex flex-col justify-between rounded-xl border hairline bg-white p-4 text-left transition-colors hover:border-[#11232F]/40"
              >
                <div>
                  <Layers className="h-4 w-4 text-[#11232F]" />
                  <div className="mt-2.5 text-sm font-semibold text-[#11232F]">Stack</div>
                  <p className="mt-1 text-xs leading-relaxed text-[#526470]">
                    Your full ledger, UTXO consolidation fee planner, scenario simulator, and Form 8949 tax CSVs.
                  </p>
                </div>
                <span className="mt-3 text-xs font-semibold text-[#11232F] underline underline-offset-2">
                  Open My Stack
                </span>
              </button>

              <button
                type="button"
                onClick={() => finishAndGo("/alerts")}
                className="flex flex-col justify-between rounded-xl border hairline bg-white p-4 text-left transition-colors hover:border-[#11232F]/40"
              >
                <div>
                  <Bell className="h-4 w-4 text-[#FF5432]" />
                  <div className="mt-2.5 text-sm font-semibold text-[#11232F]">Alerts</div>
                  <p className="mt-1 text-xs leading-relaxed text-[#526470]">
                    Manage price targets and low-fee consolidation triggers with desktop notifications.
                  </p>
                </div>
                <span className="mt-3 text-xs font-semibold text-[#11232F] underline underline-offset-2">
                  Open Alerts
                </span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Footer Navigation */}
      <div className="flex items-center justify-between border-t hairline bg-white px-6 py-3.5">
        <div>
          {step > 0 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border hairline bg-[#FAF8F7] px-3.5 text-xs font-semibold text-[#11232F] transition-colors hover:bg-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back
            </button>
          ) : (
            <span className="text-xs text-[#526470]">Takes about 60 seconds</span>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          {step < totalSteps - 1 ? (
            <button
              type="button"
              data-testid="button-onboarding-next"
              onClick={() => setStep((s) => Math.min(totalSteps - 1, s + 1))}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#FF5432] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#E44525]"
            >
              <span>Continue</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              data-testid="button-onboarding-finish"
              onClick={() => finishAndGo()}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#FF5432] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#E44525]"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Finish Setup</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

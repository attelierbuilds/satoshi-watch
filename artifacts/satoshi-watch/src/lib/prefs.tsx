import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useGetBtcFx, getGetBtcFxQueryKey } from "@workspace/api-client-react";

export type Currency = "USD" | "EUR" | "GBP" | "CAD";
export type Unit = "BTC" | "sats";

const SYM: Record<Currency, string> = { USD: "$", EUR: "€", GBP: "£", CAD: "C$" };

export function useLocalState<T>(
  key: string,
  init: T,
  validate?: (raw: unknown) => T | null,
) {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return init;
      const parsed: unknown = JSON.parse(raw);
      if (validate) {
        const checked = validate(parsed);
        if (checked === null) {
          localStorage.removeItem(key);
          return init;
        }
        return checked;
      }
      if (Array.isArray(init) && !Array.isArray(parsed)) {
        localStorage.removeItem(key);
        return init;
      }
      if (typeof init === "boolean" && typeof parsed !== "boolean") return init;
      if (typeof init === "string" && typeof parsed !== "string") return init;
      if (typeof init === "number" && (typeof parsed !== "number" || !Number.isFinite(parsed))) return init;
      return parsed as T;
    } catch {
      try { localStorage.removeItem(key); } catch { /* ignore */ }
      return init;
    }
  });
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* ignore */ }
  }, [key, v]);
  return [v, setV] as const;
}

interface Prefs {
  currency: Currency;
  setCurrency: (c: Currency) => void;
  unit: Unit;
  setUnit: (u: Unit) => void;
  discreet: boolean;
  setDiscreet: (d: boolean) => void;
  rate: number;
  sym: string;
  /** convert a USD value into selected currency and format */
  money: (usd: number, opts?: { digits?: number; mask?: boolean; compact?: boolean }) => string;
  btc: (amount: number, opts?: { mask?: boolean }) => string;
}

const Ctx = createContext<Prefs | null>(null);

const CURRENCIES: Currency[] = ["USD", "EUR", "GBP", "CAD"];
const UNITS: Unit[] = ["BTC", "sats"];

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [currency, setCurrency] = useLocalState<Currency>("sw.currency", "USD", (r) =>
    typeof r === "string" && CURRENCIES.includes(r as Currency) ? (r as Currency) : null,
  );
  const [unit, setUnit] = useLocalState<Unit>("sw.unit", "BTC", (r) =>
    typeof r === "string" && UNITS.includes(r as Unit) ? (r as Unit) : null,
  );
  const [discreet, setDiscreet] = useLocalState<boolean>("sw.discreet", false);
  const { data: fx } = useGetBtcFx({ query: { queryKey: getGetBtcFxQueryKey(), refetchInterval: 300_000 } });

  const rate = useMemo(() => {
    if (!fx || currency === "USD") return 1;
    const usd = fx.USD || 1;
    const r = fx[currency];
    return r ? r / usd : 1;
  }, [fx, currency]);

  const value = useMemo<Prefs>(() => {
    const sym = SYM[currency];
    const money: Prefs["money"] = (usd, o = {}) => {
      if (o.mask && discreet) return `${sym}••••••`;
      if (!Number.isFinite(usd)) return "—";
      const v = usd * rate;
      const digits = o.digits ?? (Math.abs(v) < 100 ? 2 : 0);
      if (o.compact) {
        return `${v < 0 ? "-" : ""}${sym}${new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(Math.abs(v))}`;
      }
      return `${v < 0 ? "-" : ""}${sym}${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
    };
    const btc: Prefs["btc"] = (amount, o = {}) => {
      if (o.mask && discreet) return unit === "BTC" ? "•.•••••••• BTC" : "••••••• sats";
      if (!Number.isFinite(amount)) return "—";
      return unit === "BTC"
        ? `${amount.toLocaleString("en-US", { minimumFractionDigits: 8, maximumFractionDigits: 8 })} BTC`
        : `${Math.round(amount * 1e8).toLocaleString("en-US")} sats`;
    };
    return { currency, setCurrency, unit, setUnit, discreet, setDiscreet, rate, sym, money, btc };
  }, [currency, unit, discreet, rate, setCurrency, setUnit, setDiscreet]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePrefs() {
  const c = useContext(Ctx);
  if (!c) throw new Error("PrefsProvider missing");
  return c;
}

export const pct = (n: number | null | undefined, d = 2) =>
  n == null || !Number.isFinite(n) ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(d)}%`;

export const tone = (n: number | null | undefined) =>
  n == null ? "" : n > 0 ? "text-up" : n < 0 ? "text-down" : "";

function sanitizeCsvCell(value: string | number): string {
  const raw = String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function downloadCsv(name: string, rows: (string | number)[][]) {
  const csv = rows.map((r) => r.map(sanitizeCsvCell).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const HALVING_INTERVAL = 210_000;
export function halvingInfo(height: number) {
  const epoch = Math.floor(height / HALVING_INTERVAL);
  const next = (epoch + 1) * HALVING_INTERVAL;
  const remaining = next - height;
  return {
    epoch,
    next,
    remaining,
    progress: ((height % HALVING_INTERVAL) / HALVING_INTERVAL) * 100,
    eta: new Date(Date.now() + remaining * 600_000),
    subsidy: 50 / 2 ** epoch,
  };
}

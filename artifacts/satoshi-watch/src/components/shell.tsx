import { useEffect, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { Download, Eye, EyeOff, Lock, Shield } from "lucide-react";
import { useGetBtcSnapshot, getGetBtcSnapshotQueryKey } from "@workspace/api-client-react";
import { usePrefs } from "@/lib/prefs";
import { useLicense } from "@/lib/license";
import { Seg } from "./kit";
import { cn } from "@/lib/utils";

const IS_STANDALONE = import.meta.env.VITE_STANDALONE === "true";

const NAV = [
  { href: "/", label: "Bitcoin", locked: false },
  { href: "/signals", label: "Signals", locked: true },
  { href: "/stack", label: "Stack", locked: true },
  { href: "/alerts", label: "Alerts", locked: true },
];

export function Shell({ children }: { children: ReactNode }) {
  const [loc] = useLocation();
  const p = usePrefs();
  const { isUnlocked, downloadDesktop, downloadPending } = useLicense();
  const { data: snap, isError: snapErr } = useGetBtcSnapshot({
    query: { queryKey: getGetBtcSnapshotQueryKey(), refetchInterval: 30_000 },
  });

  const isStale = Boolean((snap as { stale?: boolean } | undefined)?.stale);
  const headerReadout = snap
    ? p.unit === "sats"
      ? `${Math.round(1e8 / (snap.price * p.rate)).toLocaleString("en-US")} sats / ${p.sym}1`
      : p.money(snap.price)
    : "—";

  useEffect(() => {
    document.title = snap ? `${headerReadout} - Satoshi Watch` : "Satoshi Watch";
  }, [headerReadout, snap]);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [loc]);

  return (
    <div className="min-h-[100dvh] overflow-x-clip bg-[#EDE9E8] text-[#11232F]">
      <header className="sticky top-0 z-40 border-b border-[#EDE9E8]/15 bg-[#11232F] text-[#EDE9E8]">
        <div className="mx-auto flex h-14 max-w-[1120px] items-center justify-between gap-3 px-4 sm:gap-6 sm:px-6">
          <Link href="/" className="flex shrink-0 items-center gap-2.5 whitespace-nowrap" data-testid="link-home">
            <img src={`${import.meta.env.BASE_URL}mark-on-dark.svg`} alt="Satoshi Watch" className="h-7 w-7 shrink-0" />
            <span className="text-[12.5px] font-bold tracking-[0.12em] text-white uppercase">Satoshi Watch</span>
          </Link>

          <nav className="hidden items-center gap-1 sm:flex">
            {NAV.map((n) => {
              const active = n.href === "/" ? loc === "/" : loc.startsWith(n.href);
              const showLock = n.locked && !isUnlocked;
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  data-testid={`link-nav-${n.label.toLowerCase()}`}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors whitespace-nowrap",
                    active
                      ? "bg-white/12 text-white border-b-2 border-[#FF5432]"
                      : "text-[#EDE9E8]/75 hover:text-white",
                  )}
                >
                  {n.label}
                  {showLock && <Lock className="h-3 w-3 opacity-60" />}
                </Link>
              );
            })}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-2">
            {IS_STANDALONE && (
              <span
                className="hidden items-center gap-1 rounded border border-[#EDE9E8]/20 bg-white/8 px-2 py-0.5 text-[11px] font-medium text-[#EDE9E8] md:inline-flex"
                title="Running locally on 127.0.0.1"
              >
                <Shield className="h-3 w-3 text-[#FF5432]" />
                Local-Only
              </span>
            )}
            {isUnlocked && !IS_STANDALONE && (
              <button
                type="button"
                disabled={downloadPending}
                onClick={() => void downloadDesktop()}
                data-testid="link-header-download"
                className="hidden h-7 items-center gap-1.5 rounded-md bg-[#FF5432] px-2.5 text-[11px] font-semibold text-white hover:bg-[#E64525] disabled:opacity-50 lg:inline-flex"
              >
                <Download className="h-3 w-3" />
                {downloadPending ? "Downloading…" : "Desktop ZIP"}
              </button>
            )}
            <span
              className="num hidden items-center gap-1.5 text-xs font-medium text-[#EDE9E8] lg:inline-flex"
              data-testid="text-header-price"
            >
              {headerReadout}
              {snapErr ? (
                <span className="rounded bg-[#C23B22]/25 px-1.5 py-0.5 text-[10px] font-semibold text-[#FCA5A5]">
                  Unavailable
                </span>
              ) : isStale ? (
                <span className="rounded bg-[#B45309]/30 px-1.5 py-0.5 text-[10px] font-semibold text-[#FCD34D]">
                  Stale
                </span>
              ) : snap ? (
                <span className="rounded bg-[#1A7F5A]/30 px-1.5 py-0.5 text-[10px] font-semibold text-[#86EFAC]">
                  Live
                </span>
              ) : null}
            </span>
            <Seg testid="toggle-unit" size="xs" value={p.unit} options={["BTC", "sats"] as const} onChange={p.setUnit} />
            <div className="hidden md:block">
              <Seg testid="toggle-currency" size="xs" value={p.currency} options={["USD", "EUR", "GBP", "CAD"] as const} onChange={p.setCurrency} />
            </div>
            <button
              data-testid="button-discreet"
              onClick={() => p.setDiscreet(!p.discreet)}
              title="Discreet mode"
              aria-label="Discreet mode"
              className={cn(
                "flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium transition-colors",
                p.discreet ? "bg-[#FF5432] text-white" : "bg-white/10 text-[#EDE9E8]/80 hover:text-white",
              )}
            >
              {p.discreet ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
        <nav className="flex items-center justify-between gap-1 border-t border-[#EDE9E8]/15 px-4 py-1.5 sm:hidden">
          {NAV.map((n) => {
            const active = n.href === "/" ? loc === "/" : loc.startsWith(n.href);
            const showLock = n.locked && !isUnlocked;
            return (
              <Link
                key={n.href}
                href={n.href}
                className={cn(
                  "inline-flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1.5 text-[12px] font-medium transition-colors whitespace-nowrap",
                  active ? "bg-white/12 text-white" : "text-[#EDE9E8]/75 hover:text-white",
                )}
              >
                {n.label}
                {showLock && <Lock className="h-3 w-3 opacity-60" />}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto max-w-[1120px] px-4 py-7 sm:px-6 sm:py-9">{children}</main>

      <footer className="mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-4 border-t hairline px-4 py-6 text-xs text-[#526470] sm:px-6">
        <span>Saved privately on this device. No wallet keys required. Readings are informational only.</span>
        {!IS_STANDALONE && (
          <span className="flex items-center gap-4">
            <a href="/api/store" className="hover:text-[#11232F]">Storefront</a>
            <a href="/api/legal/privacy" className="hover:text-[#11232F]">Privacy</a>
            <a href="/api/legal/terms" className="hover:text-[#11232F]">Terms</a>
            <a href="/api/legal/support" className="hover:text-[#11232F]">Support</a>
          </span>
        )}
      </footer>
    </div>
  );
}

import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { useLicense } from "@/lib/license";
import { trackFunnel } from "@/lib/funnel";

const INCLUDED = [
  {
    title: "What is included",
    body: "Live multi-exchange spreads, customizable Cycle Signals (Fear & Greed, 200-Day SMA, Mayer Multiple, RSI-14, Protocol Heartbeat), Watch-Only Stack Ledger, Mempool & UTXO consolidation estimator, Tax-Loss Harvesting & Form 8949 CSV worksheets, and Price/Fee Alerts.",
  },
  {
    title: "Web and desktop delivery",
    body: "Unlocks the full web application immediately and grants access to the DRM-free offline Desktop package (.zip for macOS, Windows, and Linux; requires Node.js until signed native installers are published).",
  },
  {
    title: "License, offline use, and privacy",
    body: "The downloaded desktop copy runs strictly on 127.0.0.1 with zero phone-home checks. Your lots and alerts stay on your device unless you opt into encrypted multi-device sync, which you can delete anytime.",
  },
  {
    title: "Straightforward refunds & recovery",
    body: "Payments are processed by Stripe. Full refunds or chargebacks revoke the web license; won disputes reinstate it automatically.",
  },
];

export function Paywall({
  featureTitle = "Quiet Bitcoin software for people who actually hold.",
  compact = false,
}: {
  featureTitle?: string;
  compact?: boolean;
}) {
  const {
    product,
    productLoading,
    productError,
    retryProduct,
    startCheckout,
    checkoutPending,
    checkoutError,
    licenseKey,
    setLicenseKey,
    retryLicense,
    isChecking,
    isUnlocked,
    licenseError,
  } = useLicense();

  const [inputKey, setInputKey] = useState(licenseKey);
  const [submitted, setSubmitted] = useState(false);
  const [showRecover, setShowRecover] = useState(false);
  const [recoverEmail, setRecoverEmail] = useState("");
  const [recoverReceipt, setRecoverReceipt] = useState("");
  const [recoverBusy, setRecoverBusy] = useState(false);
  const [recoverMsg, setRecoverMsg] = useState("");

  useEffect(() => {
    trackFunnel("paywall_view", "web");
  }, []);

  const handleRecover = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = recoverEmail.trim();
    const cleanReceipt = recoverReceipt.trim();
    if (!cleanEmail || !cleanReceipt) return;
    setRecoverBusy(true);
    setRecoverMsg("");
    try {
      const res = await fetch("/api/stripe/recover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail, receiptId: cleanReceipt }),
      });
      const json = (await res.json()) as {
        recovered?: boolean;
        licenseKey?: string;
        error?: string;
      };
      if (res.ok && json.recovered && json.licenseKey) {
        setInputKey(json.licenseKey);
        setLicenseKey(json.licenseKey);
        setRecoverMsg("License rotated and verified. Unlocking now.");
      } else {
        setRecoverMsg(json.error || "Could not match that email and Stripe receipt ID.");
      }
    } catch {
      setRecoverMsg("Could not reach server. Try again.");
    } finally {
      setRecoverBusy(false);
    }
  };

  const priceUnavailable = productError || (!productLoading && !product);
  const priceLabel =
    product && typeof product.unitAmount === "number" && product.currency
      ? `${new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: product.currency.toUpperCase(),
          minimumFractionDigits: product.unitAmount % 100 === 0 ? 0 : 2,
          maximumFractionDigits: 2,
        }).format(product.unitAmount / 100)} ${product.currency.toUpperCase()}`
      : productLoading
        ? "Loading…"
        : "Unavailable";

  const handleVerify = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    trackFunnel("returning_buyer", "web");
    if (licenseError && inputKey.trim().toUpperCase() === licenseKey) retryLicense();
    else setLicenseKey(inputKey);
  };

  const invalidKey = submitted && Boolean(licenseKey) && !isChecking && !isUnlocked && !licenseError;

  return (
    <section
      className={
        compact
          ? "rounded-xl border hairline bg-[#FAF8F7] p-6 sm:p-8"
          : "mx-auto max-w-[980px] rounded-xl border hairline bg-[#FAF8F7] p-6 sm:p-10"
      }
    >
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
        {/* Left Column: Purchase Decision */}
        <div>
          <div className="eyebrow">Satoshi Watch License</div>
          <h2 className="mt-2 font-serif text-[28px] leading-[1.15] text-[#11232F] sm:text-[32px]">
            {featureTitle}
          </h2>
          <p className="mt-2.5 text-sm leading-relaxed text-[#526470]">
            One payment unlocks the web application and includes the DRM-free offline desktop download. No subscriptions, no accounts, and no wallet keys.
          </p>

          <div className="mt-6 space-y-5">
            {INCLUDED.map((item) => (
              <div key={item.title} className="border-t hairline pt-4">
                <h3 className="font-serif text-[17px] text-[#11232F]">{item.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-[#526470]">{item.body}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Right Column: Quiet Sticky Purchase Card */}
        <aside className="rounded-xl border hairline bg-white p-6 lg:sticky lg:top-20">
          <div className="eyebrow">Satoshi Watch</div>
          <div className="num mt-2 text-3xl font-bold tracking-[-0.03em] text-[#11232F]">
            {priceLabel}
          </div>
          <div className="mt-1 text-xs text-[#526470]">One-time purchase, secured by Stripe</div>

          <button
            type="button"
            data-testid="button-buy-license"
            disabled={checkoutPending || priceUnavailable || !product}
            onClick={startCheckout}
            className="mt-5 flex h-12 w-full items-center justify-center rounded-lg bg-[#FF5432] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#E64525] disabled:opacity-50"
          >
            {checkoutPending
              ? "Opening Stripe Checkout…"
              : priceUnavailable
                ? "Checkout temporarily unavailable"
                : productLoading
                  ? "Loading price…"
                  : "Buy Satoshi Watch"}
          </button>

          {priceUnavailable && (
            <div className="mt-2.5 flex items-center justify-between text-xs text-[#C23B22]">
              <span>Could not load canonical pricing.</span>
              <button type="button" onClick={retryProduct} className="underline underline-offset-2 text-[#11232F]">
                Retry
              </button>
            </div>
          )}
          {checkoutError && <p className="mt-2.5 text-xs text-[#C23B22]">{checkoutError}</p>}

          <hr className="my-5 border-t hairline" />

          {/* Returning owner verification */}
          <div id="paywall-unlock" className="scroll-mt-20">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#11232F]">
              <KeyRound className="h-3.5 w-3.5 text-[#526470]" />
              <span>Returning owner? Enter your key</span>
            </div>
            <form onSubmit={handleVerify} className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                data-testid="input-paywall-license-key"
                value={inputKey}
                onChange={(e) => {
                  setInputKey(e.target.value);
                  setSubmitted(false);
                }}
                placeholder="SW-PRO-XXXX-XXXX-XXXX"
                autoComplete="off"
                className="num h-10 flex-1 rounded-lg border border-[#11232F]/20 bg-[#FAF8F7] px-3 text-xs text-[#11232F] placeholder:text-[#526470]/60"
              />
              <button
                type="submit"
                data-testid="button-unlock-license"
                disabled={!inputKey.trim() || isChecking}
                className="h-10 rounded-lg bg-[#11232F] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#1B3445] disabled:opacity-40"
              >
                {isChecking ? "Verifying…" : "Unlock"}
              </button>
            </form>
            {licenseError && (
              <p className="mt-2 text-xs text-[#C23B22]">
                Could not verify license right now. Check your connection and try again.
              </p>
            )}
            {invalidKey && (
              <p className="mt-2 text-xs text-[#C23B22]">
                License key not found. Check your Stripe receipt or recover below.
              </p>
            )}

            <div className="mt-3 flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                data-testid="button-toggle-recover"
                onClick={() => {
                  setShowRecover((v) => !v);
                  setRecoverMsg("");
                }}
                className="text-[#526470] underline underline-offset-2 hover:text-[#11232F]"
              >
                {showRecover ? "Hide key recovery" : "Recover with Stripe receipt"}
              </button>
              <a href="/api/legal/support" className="text-[#526470] underline underline-offset-2 hover:text-[#11232F]">
                Support
              </a>
            </div>

            {showRecover && (
              <form onSubmit={handleRecover} className="mt-3 grid grid-cols-1 gap-2">
                <input
                  type="email"
                  data-testid="input-recover-email"
                  value={recoverEmail}
                  onChange={(e) => setRecoverEmail(e.target.value)}
                  placeholder="Checkout email"
                  className="h-9 rounded-lg border border-[#11232F]/20 bg-[#FAF8F7] px-3 text-xs text-[#11232F]"
                />
                <input
                  type="text"
                  data-testid="input-recover-receipt"
                  value={recoverReceipt}
                  onChange={(e) => setRecoverReceipt(e.target.value)}
                  placeholder="Stripe receipt ID (cs_… or pi_…)"
                  className="num h-9 rounded-lg border border-[#11232F]/20 bg-[#FAF8F7] px-3 text-xs text-[#11232F]"
                />
                <button
                  type="submit"
                  data-testid="button-recover-submit"
                  disabled={!recoverEmail.trim() || !recoverReceipt.trim() || recoverBusy}
                  className="h-9 rounded-lg bg-[#11232F] px-4 text-xs font-semibold text-white hover:bg-[#1B3445] disabled:opacity-40"
                >
                  {recoverBusy ? "Verifying…" : "Rotate & recover key"}
                </button>
              </form>
            )}
            {recoverMsg && (
              <p className={`mt-2 text-xs ${recoverMsg.includes("verified") ? "text-[#1A7F5A]" : "text-[#C23B22]"}`}>
                {recoverMsg}
              </p>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}

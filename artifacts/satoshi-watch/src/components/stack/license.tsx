import { useState } from "react";
import { Download, KeyRound } from "lucide-react";
import { useGetDesktopProduct, getGetDesktopProductQueryKey } from "@workspace/api-client-react";
import { Panel, Skel, ErrorBox, Row } from "@/components/kit";
import { useLicense, type DesktopPlatform } from "@/lib/license";

const PLATFORM_NAMES: Record<DesktopPlatform, string> = {
  "mac-arm64": "macOS — Apple Silicon",
  "mac-x64": "macOS — Intel",
  "win-x64": "Windows — x64 installer",
  "linux-x64": "Linux — x64 AppImage",
  source: "Source edition — Node.js 24",
};

const IS_STANDALONE = import.meta.env.VITE_STANDALONE === "true";

export default function License() {
  const productQ = useGetDesktopProduct({
    query: { queryKey: getGetDesktopProductQueryKey(), enabled: !IS_STANDALONE },
  });
  const {
    isUnlocked, isChecking, licenseError, licenseKey, setLicenseKey, retryLicense,
    startCheckout, checkoutPending, checkoutError, downloadDesktop, downloadPending, releases,
  } = useLicense();
  const [keyInput, setKeyInput] = useState(licenseKey);
  const [downloadErr, setDownloadErr] = useState("");
  const [platform, setPlatform] = useState<DesktopPlatform>("source");
  const product = productQ.data && typeof productQ.data.unitAmount === "number" && productQ.data.currency ? productQ.data : undefined;

  if (IS_STANDALONE) {
    return (
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel eyebrow="Standalone Local Edition" title="Satoshi Watch Desktop">
          <Row k="Status" v={<span className="text-up">Active — Unlocked</span>} testid="text-license-status" />
          <Row k="Mode" v="100% Local (127.0.0.1)" />
          <Row k="Telemetry" v="None" />
          <Row k="Wallet keys" v="Never requested" />
          <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
            This desktop copy runs privately on your computer with all Signals, Stack, Tax-Loss Harvesting, and Alert tools unlocked out of the box.
          </p>
        </Panel>
        <Panel eyebrow="Shortcuts & Tips" title="Desktop controls" delay={80}>
          <Row k="Toggle window" v={<span className="num">Cmd / Ctrl + Shift + B</span>} />
          <Row k="Menu-bar ticker" v="Updates every 20s" />
          <Row k="Data storage" v="Local device only" />
          <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
            Use the Backup &amp; Sync tab to export a full portable JSON backup of your lots, alerts, and preferences at any time.
          </p>
        </Panel>
      </div>
    );
  }

  const handleDownload = async () => {
    setDownloadErr("");
    try { await downloadDesktop(platform); }
    catch (error) { setDownloadErr(error instanceof Error ? error.message : "Download failed. Try again."); }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <Panel eyebrow="One-time license" title={product?.name ?? "Satoshi Watch Owner’s Edition"}>
        {productQ.isLoading ? <Skel className="h-40" /> : productQ.isError || !product ? <ErrorBox onRetry={() => productQ.refetch()} label="Live product price unavailable" /> : (
          <>
            <div className="num text-5xl font-light text-gold" data-testid="text-product-price">{(product.unitAmount / 100).toLocaleString("en-US", { style: "currency", currency: product.currency.toUpperCase() })}</div>
            <div className="eyebrow mt-2">Personal lifetime license — No subscription</div>
            {product.description && <p className="mt-4 text-sm text-muted-foreground">{product.description}</p>}
            <button data-testid="button-checkout" disabled={checkoutPending} onClick={startCheckout} className="mt-6 min-h-12 w-full rounded-full bg-gold px-5 text-sm font-semibold text-black disabled:opacity-50">
              {checkoutPending ? "Opening Stripe Checkout…" : "Purchase securely with Stripe"}
            </button>
            {(checkoutError) && <p role="alert" className="mt-3 text-xs text-down">{checkoutError}</p>}
            <p className="mt-4 text-xs leading-relaxed text-muted-foreground">Stripe collects your checkout email and payment details. Your verified license key appears on the return page. Desktop artifacts are listed below only when published.</p>
          </>
        )}
      </Panel>

      <Panel eyebrow="Returning owner" title="Verify & download" delay={80}>
        <label htmlFor="license-key" className="sr-only">License key</label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input id="license-key" data-testid="input-license-key" value={keyInput} onChange={(event) => setKeyInput(event.target.value)} placeholder="SW-PRO-XXXX-XXXX-XXXX" autoComplete="off" className="num min-h-12 min-w-0 flex-1 rounded-lg border hairline bg-white px-3 text-sm text-[#11232F] outline-none focus:border-[#FF5432]" />
          <button data-testid="button-verify-license" onClick={() => setLicenseKey(keyInput.trim())} className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-full border hairline px-5 text-sm text-gold"><KeyRound className="h-4 w-4" /> Verify</button>
        </div>
        <div className="mt-6">
          {!licenseKey ? <p className="text-sm text-muted-foreground">Enter your key to unlock licensed tools and downloads.</p>
            : isChecking ? <Skel className="h-24" />
            : licenseError ? <ErrorBox onRetry={retryLicense} label="License service unavailable" />
            : isUnlocked ? (
              <>
                <Row k="Status" v={<span className="text-up">Licensed</span>} testid="text-license-status" />
                <Row k="Key" v={<span className="num break-all">{licenseKey}</span>} />
                <label htmlFor="desktop-platform" className="mt-5 block text-xs text-muted-foreground">Desktop platform</label>
                <select id="desktop-platform" value={platform} onChange={(event) => setPlatform(event.target.value as DesktopPlatform)} className="mt-2 min-h-12 w-full rounded-lg border hairline bg-white px-3 text-sm text-[#11232F]">
                  {(Object.keys(PLATFORM_NAMES) as DesktopPlatform[]).map((value) => <option key={value} value={value} disabled={releases ? !releases[value].available : false}>{PLATFORM_NAMES[value]}{releases && !releases[value].available ? " — not published" : ""}</option>)}
                </select>
                {!releases && <p className="mt-2 text-xs text-muted-foreground">Loading release availability…</p>}
                <button type="button" data-testid="link-download-desktop" disabled={downloadPending || !releases || !releases[platform].available} onClick={handleDownload} className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-gold text-sm font-medium text-black disabled:opacity-50">
                  <Download className="h-4 w-4" /> {downloadPending ? "Preparing download…" : "Download selected edition"}
                </button>
                {downloadErr && <p role="alert" className="mt-3 text-xs text-down">{downloadErr}</p>}
                <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Source edition is not an installer and requires Node.js 24. Verify published checksums before installing native releases.</p>
              </>
            ) : <Row k="Status" v={<span className="text-down">Not recognized</span>} testid="text-license-status" />}
        </div>
      </Panel>
    </div>
  );
}

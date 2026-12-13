import { useQuery } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  useGetDesktopLicense,
  getGetDesktopLicenseQueryKey,
  useGetDesktopProduct,
  getGetDesktopProductQueryKey,
  useCreateDesktopCheckout,
  type DesktopProduct,
} from "@workspace/api-client-react";
import { trackFunnel } from "./funnel";

export type DesktopPlatform = "mac-arm64" | "mac-x64" | "win-x64" | "linux-x64" | "source";
export interface DesktopRelease { available: boolean; filename: string }

const STORAGE_KEY = "sw.licenseKey";
const IS_STANDALONE = import.meta.env.VITE_STANDALONE === "true";

interface LicenseContextValue {
  isUnlocked: boolean;
  isChecking: boolean;
  licenseError: boolean;
  licenseKey: string;
  setLicenseKey: (key: string) => void;
  retryLicense: () => void;
  clearLicense: () => void;
  product: DesktopProduct | undefined;
  productLoading: boolean;
  productError: boolean;
  retryProduct: () => void;
  startCheckout: () => Promise<void>;
  checkoutPending: boolean;
  checkoutError: string;
  downloadDesktop: (platform?: DesktopPlatform) => Promise<void>;
  downloadPending: boolean;
  releases: Record<DesktopPlatform, DesktopRelease> | undefined;
}

const LicenseCtx = createContext<LicenseContextValue | null>(null);

function readInitialKey(): string {
  if (typeof window === "undefined") return "";
  // Prefer URL fragment (#key=...) so keys never touch server logs or Referer headers
  const hash = window.location.hash.replace(/^#/, "");
  const hashParams = new URLSearchParams(hash);
  const hashKey = hashParams.get("key")?.trim().toUpperCase();
  if (hashKey) {
    try {
      localStorage.removeItem(STORAGE_KEY);
      sessionStorage.setItem(STORAGE_KEY, hashKey);
    } catch {
      // ignore
    }
    window.history.replaceState({}, "", window.location.pathname + window.location.search);
    return hashKey;
  }

  // Legacy query-string credentials are never accepted. Strip ALL credential-like params (F18).
  const searchParams = new URLSearchParams(window.location.search);
  let stripped = false;
  for (const param of ["key", "license", "licenseKey", "license_key", "token"]) {
    if (searchParams.has(param)) {
      searchParams.delete(param);
      stripped = true;
    }
  }
  if (stripped) {
    const clean = `${window.location.pathname}${searchParams.toString() ? `?${searchParams.toString()}` : ""}${window.location.hash}`;
    window.history.replaceState({}, "", clean);
  }

  try {
    // F26: Migrate any legacy localStorage key into session-scoped storage so shared devices don't persist credentials
    const legacy = localStorage.getItem(STORAGE_KEY);
    if (legacy) {
      localStorage.removeItem(STORAGE_KEY);
      sessionStorage.setItem(STORAGE_KEY, legacy.trim().toUpperCase());
    }
    return (sessionStorage.getItem(STORAGE_KEY) || "").trim().toUpperCase();
  } catch {
    return "";
  }
}

export function LicenseProvider({ children }: { children: ReactNode }) {
  const [licenseKey, setLicenseKeyState] = useState<string>(readInitialKey);
  const [checkoutError, setCheckoutError] = useState("");
  const [downloadPending, setDownloadPending] = useState(false);

  const setLicenseKey = (raw: string) => {
    const clean = raw.trim().toUpperCase();
    setLicenseKeyState(clean);
    try {
      localStorage.removeItem(STORAGE_KEY);
      if (clean) sessionStorage.setItem(STORAGE_KEY, clean);
      else sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const clearLicense = () => setLicenseKey("");

  const productQ = useGetDesktopProduct({
    query: { queryKey: getGetDesktopProductQueryKey(), staleTime: 5 * 60_000, enabled: !IS_STANDALONE },
  });
  const releasesQ = useQuery({
    queryKey: ["desktop-release-catalog"],
    staleTime: 30_000,
    enabled: !IS_STANDALONE,
    queryFn: async () => {
      const response = await fetch("/api/desktop/releases");
      if (!response.ok) throw new Error("Release catalog unavailable");
      return response.json() as Promise<{ releases: Record<DesktopPlatform, DesktopRelease> }>;
    },
  });

  const licenseQ = useGetDesktopLicense({
    query: {
      queryKey: [...getGetDesktopLicenseQueryKey(), licenseKey],
      enabled: !IS_STANDALONE && licenseKey.length > 0,
      retry: false,
    },
  });

  const checkoutMut = useCreateDesktopCheckout();

  const startCheckout = async () => {
    setCheckoutError("");
    trackFunnel("checkout_started", "web");
    try {
      const res = await checkoutMut.mutateAsync({ data: {} });
      if (res?.url) {
        window.location.href = res.url;
      } else {
        setCheckoutError("Could not start Stripe Checkout.");
      }
    } catch {
      setCheckoutError("Could not reach checkout right now. Please try again.");
    }
  };

  const downloadDesktop = async (platform: DesktopPlatform = "source") => {
    if (!licenseKey || downloadPending) return;
    setDownloadPending(true);
    try {
      const res = await fetch(`/api/download/desktop?platform=${platform}`, {
        headers: { "X-License-Key": licenseKey },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null) as { error?: string } | null;
        throw new Error(body?.error || "Download failed");
      }
      const contentType = res.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const remote = await res.json() as { downloadUrl?: string };
        if (!remote.downloadUrl?.startsWith("https://")) throw new Error("Release URL unavailable");
        const a = document.createElement("a");
        a.href = remote.downloadUrl;
        a.rel = "noreferrer";
        a.click();
        trackFunnel("download_started", "web", platform);
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get("content-disposition") ?? "";
      const filename = disposition.match(/filename="?([^";]+)"?/i)?.[1] ?? "satoshi-watch-desktop";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      trackFunnel("download_started", "web", platform);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setDownloadPending(false);
    }
  };

  const isUnlocked = IS_STANDALONE || Boolean(licenseKey && licenseQ.data?.licensed);
  const isChecking = !IS_STANDALONE && Boolean(licenseKey && licenseQ.isFetching);
  const licenseError = !IS_STANDALONE && Boolean(licenseKey && licenseQ.isError);
  const verifiedKey = useRef("");
  useEffect(() => {
    if (!IS_STANDALONE && isUnlocked && verifiedKey.current !== licenseKey) {
      verifiedKey.current = licenseKey;
      trackFunnel("license_verified", "web");
    }
  }, [isUnlocked, licenseKey]);

  const value = useMemo<LicenseContextValue>(
    () => ({
      isUnlocked,
      isChecking,
      licenseError,
      licenseKey,
      setLicenseKey,
      retryLicense: () => { void licenseQ.refetch(); },
      clearLicense,
      product: productQ.data,
      productLoading: !IS_STANDALONE && productQ.isLoading,
      productError: !IS_STANDALONE && productQ.isError,
      retryProduct: () => { void productQ.refetch(); },
      startCheckout,
      checkoutPending: checkoutMut.isPending,
      checkoutError,
      downloadDesktop,
      downloadPending,
      releases: releasesQ.data?.releases,
    }),
    [
      isUnlocked,
      isChecking,
      licenseError,
      licenseKey,
      productQ.data,
      productQ.isLoading,
      productQ.isError,
      checkoutMut.isPending,
      checkoutError,
      downloadPending,
      releasesQ.data,
    ],
  );

  return <LicenseCtx.Provider value={value}>{children}</LicenseCtx.Provider>;
}

export function useLicense() {
  const ctx = useContext(LicenseCtx);
  if (!ctx) throw new Error("LicenseProvider missing");
  return ctx;
}

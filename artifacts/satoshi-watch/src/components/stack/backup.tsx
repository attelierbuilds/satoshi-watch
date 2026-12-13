import { useRef, useState } from "react";
import { Download, Upload, RefreshCw, Shield, Trash2, Copy, Check } from "lucide-react";
import { Panel } from "@/components/kit";
import { Input } from "@/components/ui/input";
import type { Entry } from "./ledger";

const BACKUP_KEYS = ["sw.ledger", "sw.alerts", "sw.reentry", "sw.prefs"] as const;
const SYNC_CREDS_KEY = "sw.sync.creds";
const IS_STANDALONE = import.meta.env.VITE_STANDALONE === "true";

interface SyncCreds {
  deviceId: string;
  deviceSecret: string;
  recoveryCode?: string;
  revision: number;
}

function loadSyncCreds(): SyncCreds | null {
  try {
    try { localStorage.removeItem(SYNC_CREDS_KEY); } catch { /* purge legacy localStorage secret */ }
    const raw = sessionStorage.getItem(SYNC_CREDS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SyncCreds;
    return parsed?.deviceId && parsed?.deviceSecret ? parsed : null;
  } catch {
    return null;
  }
}

function saveSyncCreds(creds: SyncCreds | null) {
  try {
    try { localStorage.removeItem(SYNC_CREDS_KEY); } catch { /* ignore */ }
    if (creds) sessionStorage.setItem(SYNC_CREDS_KEY, JSON.stringify(creds));
    else sessionStorage.removeItem(SYNC_CREDS_KEY);
  } catch {
    // ignore
  }
}

export default function Backup({
  entries,
  setEntries,
}: {
  entries: Entry[];
  setEntries: (next: Entry[]) => void;
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [backupMsg, setBackupMsg] = useState("");
  const [creds, setCreds] = useState<SyncCreds | null>(loadSyncCreds);
  const [syncMsg, setSyncMsg] = useState("");
  const [syncBusy, setSyncBusy] = useState(false);
  const [restoreCode, setRestoreCode] = useState("");
  const [copied, setCopied] = useState(false);

  const exportBackup = () => {
    const data: Record<string, unknown> = {};
    for (const k of BACKUP_KEYS) {
      try {
        const raw = localStorage.getItem(k);
        if (raw != null) data[k] = JSON.parse(raw);
      } catch {
        // skip
      }
    }
    const payload = {
      app: "Satoshi Watch",
      version: 1,
      exportedAt: new Date().toISOString(),
      data,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `satoshi-watch-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setBackupMsg("Full local backup exported.");
  };

  const importBackup = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as { version?: unknown; data?: unknown };
      if (!parsed || typeof parsed !== "object" || !parsed.data || typeof parsed.data !== "object" || Array.isArray(parsed.data)) {
        setBackupMsg("Invalid Satoshi Watch backup file.");
        return;
      }
      const rawData = parsed.data as Record<string, unknown>;
      const validCurrencies = new Set(["USD", "EUR", "GBP", "CAD"]);
      const validUnits = new Set(["BTC", "sats"]);
      const validIsoDate = (v: unknown): v is string =>
        typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
      const isValidEntry = (item: unknown): item is Entry => {
        if (!item || typeof item !== "object" || Array.isArray(item)) return false;
        const e = item as Record<string, unknown>;
        return (
          typeof e.id === "string" && e.id.length > 0 && e.id.length <= 128 &&
          typeof e.label === "string" && e.label.length <= 120 &&
          validIsoDate(e.date) &&
          typeof e.btc === "number" && Number.isFinite(e.btc) && e.btc > 0 &&
          typeof e.priceUsd === "number" && Number.isFinite(e.priceUsd) && e.priceUsd > 0 &&
          (e.address === undefined || (typeof e.address === "string" && e.address.length <= 128))
        );
      };
      const isValidAlert = (item: unknown): boolean => {
        if (!item || typeof item !== "object" || Array.isArray(item)) return false;
        const a = item as Record<string, unknown>;
        if (typeof a.id !== "string" || typeof a.active !== "boolean" || typeof a.target !== "number" || !Number.isFinite(a.target) || a.target <= 0) return false;
        if (a.kind === "price") return a.dir === "above" || a.dir === "below";
        if (a.kind === "fee") return true;
        return false;
      };
      const isValidDisposal = (item: unknown): boolean => {
        if (!item || typeof item !== "object" || Array.isArray(item)) return false;
        const d = item as Record<string, unknown>;
        return (
          typeof d.id === "string" &&
          validIsoDate(d.sold) &&
          typeof d.disposedBtc === "number" && Number.isFinite(d.disposedBtc) && d.disposedBtc > 0 &&
          typeof d.amountUsd === "number" && Number.isFinite(d.amountUsd) && d.amountUsd >= 0 &&
          Array.isArray(d.lotIds)
        );
      };

      const validated: Record<string, unknown> = {};
      for (const k of BACKUP_KEYS) {
        const val = rawData[k];
        if (val === undefined) continue;
        if (k === "sw.ledger") {
          if (!Array.isArray(val) || !val.every(isValidEntry)) {
            setBackupMsg("Backup rejected: ledger entries failed schema validation.");
            return;
          }
          validated[k] = val;
        } else if (k === "sw.alerts") {
          if (!Array.isArray(val) || !val.every(isValidAlert)) {
            setBackupMsg("Backup rejected: alert rules failed schema validation.");
            return;
          }
          validated[k] = val;
        } else if (k === "sw.reentry") {
          if (!Array.isArray(val) || !val.every(isValidDisposal)) {
            setBackupMsg("Backup rejected: disposal log failed schema validation.");
            return;
          }
          validated[k] = val;
        } else if (k === "sw.prefs") {
          if (!val || typeof val !== "object" || Array.isArray(val)) {
            setBackupMsg("Backup rejected: preferences object failed schema validation.");
            return;
          }
          const prefs = val as Record<string, unknown>;
          if (prefs.currency !== undefined && (typeof prefs.currency !== "string" || !validCurrencies.has(prefs.currency))) {
            setBackupMsg("Backup rejected: unsupported currency value.");
            return;
          }
          if (prefs.unit !== undefined && (typeof prefs.unit !== "string" || !validUnits.has(prefs.unit))) {
            setBackupMsg("Backup rejected: unsupported unit value.");
            return;
          }
          if (prefs.discreet !== undefined && typeof prefs.discreet !== "boolean") {
            setBackupMsg("Backup rejected: invalid discreet mode flag.");
            return;
          }
          validated[k] = {
            ...(prefs.currency !== undefined ? { currency: prefs.currency } : {}),
            ...(prefs.unit !== undefined ? { unit: prefs.unit } : {}),
            ...(prefs.discreet !== undefined ? { discreet: prefs.discreet } : {}),
          };
        }
      }

      if (Object.keys(validated).length === 0) {
        setBackupMsg("Backup file contained no recognized Satoshi Watch data.");
        return;
      }
      for (const [k, val] of Object.entries(validated)) {
        localStorage.setItem(k, JSON.stringify(val));
      }
      if (Array.isArray(validated["sw.ledger"])) {
        setEntries(validated["sw.ledger"] as Entry[]);
      }
      setBackupMsg("Backup validated and restored. Reload if preferences or alerts changed.");
    } catch {
      setBackupMsg("Could not parse backup file.");
    }
  };

  const enableSync = async () => {
    setSyncBusy(true);
    setSyncMsg("");
    try {
      const deviceId = `sw_${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
      const res = await fetch("/api/sync/register", {
        method: "POST",
        headers: { "X-Device-Id": deviceId },
      });
      const json = (await res.json()) as {
        deviceId?: string;
        deviceSecret?: string;
        recoveryCode?: string;
        revision?: number;
        error?: string;
      };
      if (!res.ok || !json.deviceId || !json.deviceSecret) {
        setSyncMsg(json.error || "Could not enable sync right now.");
        return;
      }
      const next: SyncCreds = {
        deviceId: json.deviceId,
        deviceSecret: json.deviceSecret,
        recoveryCode: json.recoveryCode,
        revision: json.revision || 1,
      };
      saveSyncCreds(next);
      setCreds(next);
      setSyncMsg("Optional device sync enabled. Save your 128-bit recovery code offline.");
    } catch {
      setSyncMsg("Could not reach sync service.");
    } finally {
      setSyncBusy(false);
    }
  };

  const pushSync = async () => {
    if (!creds) return;
    setSyncBusy(true);
    setSyncMsg("");
    try {
      const res = await fetch("/api/sync/state", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-Device-Id": creds.deviceId,
          "X-Device-Secret": creds.deviceSecret,
        },
        body: JSON.stringify({
          baseRevision: creds.revision,
          lots: entries.map((e, i) => ({
            id: e.id,
            label: e.label || "",
            utxoRef: e.address || "",
            dateIso: e.date,
            btcAmount: e.btc,
            buyPriceUsd: e.priceUsd,
            source: "Ledger",
            dateLabel: e.date,
            createdAt: Date.now() - i,
          })),
        }),
      });
      const json = (await res.json()) as { revision?: number; error?: string };
      if (!res.ok) {
        setSyncMsg(json.error || "Sync upload failed.");
        return;
      }
      const next = { ...creds, revision: json.revision || creds.revision + 1 };
      saveSyncCreds(next);
      setCreds(next);
      setSyncMsg(`Synced ${entries.length} lots (revision ${next.revision}).`);
    } catch {
      setSyncMsg("Could not reach sync service.");
    } finally {
      setSyncBusy(false);
    }
  };

  const restoreFromCode = async () => {
    const code = restoreCode.trim().toUpperCase();
    if (!code) return;
    setSyncBusy(true);
    setSyncMsg("");
    try {
      const deviceId = `sw_${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
      const res = await fetch("/api/sync/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Device-Id": deviceId },
        body: JSON.stringify({ recoveryCode: code }),
      });
      const json = (await res.json()) as {
        deviceId?: string;
        deviceSecret?: string;
        recoveryCode?: string;
        revision?: number;
        state?: { lots?: Array<{ id: string; label?: string; dateIso?: string; dateLabel?: string; btcAmount: number; buyPriceUsd: number; utxoRef?: string }> };
        error?: string;
      };
      if (!res.ok || !json.deviceId || !json.deviceSecret) {
        setSyncMsg(json.error || "Recovery code not recognized.");
        return;
      }
      const next: SyncCreds = {
        deviceId: json.deviceId,
        deviceSecret: json.deviceSecret,
        recoveryCode: json.recoveryCode,
        revision: json.revision || 1,
      };
      saveSyncCreds(next);
      setCreds(next);
      if (Array.isArray(json.state?.lots)) {
        setEntries(
          json.state.lots.map((l) => ({
            id: l.id,
            label: l.label || "",
            date: l.dateIso || l.dateLabel || new Date().toISOString().slice(0, 10),
            btc: l.btcAmount,
            priceUsd: l.buyPriceUsd,
            address: l.utxoRef || undefined,
          })),
        );
      }
      setRestoreCode("");
      setSyncMsg("Restored synced lots and rotated your recovery code. Save the new code offline.");
    } catch {
      setSyncMsg("Could not reach sync service.");
    } finally {
      setSyncBusy(false);
    }
  };

  const deleteSyncData = async () => {
    if (!creds) return;
    setSyncBusy(true);
    setSyncMsg("");
    try {
      const res = await fetch("/api/sync/device", {
        method: "DELETE",
        headers: {
          "X-Device-Id": creds.deviceId,
          "X-Device-Secret": creds.deviceSecret,
        },
      });
      if (!res.ok) {
        let errText = `Remote deletion failed (HTTP ${res.status}). Local credentials were kept so you can retry.`;
        try {
          const json = (await res.json()) as { error?: string };
          if (json?.error) errText = json.error;
        } catch {
          // ignore non-JSON error body
        }
        setSyncMsg(errText);
        return;
      }
      saveSyncCreds(null);
      setCreds(null);
      setSyncMsg("Remote sync record deleted. Your local data remains untouched.");
    } catch {
      setSyncMsg("Could not reach sync service. Remote record was not confirmed deleted.");
    } finally {
      setSyncBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Panel eyebrow="Local Portability" title="Backup & Restore (.json)">
        <p className="max-w-xl text-sm text-[#A1A1AA]">
          Export all local lots, alerts, disposal logs, and preferences into a single portable JSON file, or restore a backup onto a new computer.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <input ref={fileRef} type="file" accept=".json,application/json" onChange={importBackup} className="hidden" />
          <button
            type="button"
            data-testid="button-export-backup"
            onClick={exportBackup}
            className="flex h-11 items-center gap-2 rounded-xl bg-white px-5 text-xs font-semibold text-black hover:bg-[#EAEAEA]"
          >
            <Download className="h-4 w-4" /> Export Full Backup (.json)
          </button>
          <button
            type="button"
            data-testid="button-import-backup"
            onClick={() => fileRef.current?.click()}
            className="flex h-11 items-center gap-2 rounded-xl border hairline bg-white/[0.05] px-5 text-xs font-medium text-white hover:bg-white/[0.1]"
          >
            <Upload className="h-4 w-4" /> Restore from Backup
          </button>
        </div>
        {backupMsg && <p className="mt-3 text-xs text-[#A1A1AA]">{backupMsg}</p>}
      </Panel>

      {!IS_STANDALONE && (
        <Panel eyebrow="Optional — Opt-in" title="Multi-Device Sync & 128-bit Recovery" delay={60}>
          <p className="max-w-xl text-sm text-[#A1A1AA]">
            Off by default. Enable only if you want to sync your watch-only ledger across browsers using a 128-bit recovery code. You can delete remote sync data anytime.
          </p>

          {!creds ? (
            <div className="mt-5 space-y-4">
              <button
                type="button"
                disabled={syncBusy}
                onClick={enableSync}
                className="flex h-11 items-center gap-2 rounded-xl border border-white/20 bg-white/[0.08] px-5 text-xs font-semibold text-white hover:bg-white/[0.14] disabled:opacity-50"
              >
                <Shield className="h-4 w-4" /> {syncBusy ? "Registering…" : "Enable Optional Device Sync"}
              </button>

              <div className="border-t hairline pt-4">
                <div className="mb-2 text-xs text-[#8E8E93]">Already have a 128-bit recovery code?</div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    value={restoreCode}
                    onChange={(e) => setRestoreCode(e.target.value)}
                    placeholder="SW-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                    className="num h-10 bg-white text-xs text-[#11232F]"
                  />
                  <button
                    type="button"
                    disabled={syncBusy || !restoreCode.trim()}
                    onClick={restoreFromCode}
                    className="h-10 shrink-0 rounded-xl bg-white px-4 text-xs font-semibold text-black disabled:opacity-40"
                  >
                    Restore
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              {creds.recoveryCode && (
                <div className="rounded-xl border hairline bg-white p-4">
                  <div className="text-[11px] font-medium text-[#8E8E93]">128-bit Recovery Code (save offline)</div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <code className="num break-all text-xs text-white">{creds.recoveryCode}</code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(creds.recoveryCode || "");
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1800);
                      }}
                      className="flex h-8 shrink-0 items-center gap-1 rounded-lg border hairline px-2.5 text-xs text-[#D4D4D8] hover:text-white"
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? "Copied" : "Copy"}
                    </button>
                  </div>
                </div>
              )}
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={syncBusy}
                  onClick={pushSync}
                  className="flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-black disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> {syncBusy ? "Syncing…" : "Sync Now"}
                </button>
                <button
                  type="button"
                  disabled={syncBusy}
                  onClick={deleteSyncData}
                  className="flex h-10 items-center gap-2 rounded-xl border hairline px-4 text-xs text-[#FF453A] hover:bg-white/[0.05] disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete Remote Sync Data
                </button>
              </div>
            </div>
          )}
          {syncMsg && <p className="mt-3 text-xs text-[#A1A1AA]">{syncMsg}</p>}
        </Panel>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { Bell, Trash2, Plus } from "lucide-react";
import { useGetBtcSnapshot, getGetBtcSnapshotQueryKey, useGetBtcMempool, getGetBtcMempoolQueryKey } from "@workspace/api-client-react";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Seg, Bar } from "@/components/kit";
import { usePrefs, useLocalState } from "@/lib/prefs";

type Alert =
  | { id: string; kind: "price"; dir: "above" | "below"; target: number; active: boolean; created: number }
  | { id: string; kind: "fee"; target: number; active: boolean; created: number };

export default function AlertsPage() {
  const p = usePrefs();
  const { toast } = useToast();
  const [alerts, setAlerts] = useLocalState<Alert[]>("sw.alerts", []);
  const [kind, setKind] = useState<"price" | "fee">("price");
  const [dir, setDir] = useState<"above" | "below">("below");
  const [target, setTarget] = useState("");
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | "unsupported">(() =>
    typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported",
  );
  const { data: snap } = useGetBtcSnapshot({ query: { queryKey: getGetBtcSnapshotQueryKey(), refetchInterval: 30_000 } });
  const { data: mem } = useGetBtcMempool({ query: { queryKey: getGetBtcMempoolQueryKey(), refetchInterval: 30_000 } });
  const fired = useRef(new Set<string>());

  const requestNotif = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
  };

  const price = snap?.price;
  const fee = mem?.fees.hourFee;

  const hit = (a: Alert) => {
    if (a.kind === "fee") return fee != null && fee <= a.target;
    if (price == null) return false;
    return a.dir === "above" ? price >= a.target : price <= a.target;
  };

  useEffect(() => {
    alerts.forEach((a) => {
      if (a.active && hit(a) && !fired.current.has(a.id)) {
        fired.current.add(a.id);
        const title = a.kind === "fee" ? "Low-fee window open" : `BTC ${a.dir} ${p.money(a.target, { digits: 0 })}`;
        const description = a.kind === "fee" ? `Hour fee at ${fee} sat/vB.` : `Spot at ${p.money(price ?? 0, { digits: 0 })}.`;
        toast({ title, description });
        if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
          try {
            new Notification(title, { body: description, icon: `${import.meta.env.BASE_URL}icon-192.png` });
          } catch {
            // ignore OS notification error
          }
        }
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [price, fee, alerts]);

  const add = () => {
    const n = Number(target);
    if (!n || n <= 0) return;
    const usd = kind === "price" ? n / p.rate : n;
    const id = Math.random().toString(36).slice(2, 10);
    setAlerts([
      kind === "price"
        ? { id, kind, dir, target: usd, active: true, created: Date.now() }
        : { id, kind, target: n, active: true, created: Date.now() },
      ...alerts,
    ]);
    setTarget("");
  };

  const addPreset = (
    preset:
      | { kind: "price"; dir: "above" | "below"; target: number }
      | { kind: "fee"; target: number },
  ) => {
    const id = Math.random().toString(36).slice(2, 10);
    setAlerts([{ ...preset, id, active: true, created: Date.now() }, ...alerts]);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b hairline pb-5">
        <div>
          <div className="eyebrow mb-1.5">Local Alert Engine</div>
          <h1 className="font-serif text-3xl text-[#11232F] sm:text-4xl">Alerts</h1>
          <p className="mt-1.5 text-sm text-[#526470]">
            Set price targets and low-fee consolidation windows. Stored privately on this device.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {price != null && (
            <div className="rounded-lg border hairline bg-[#FAF8F7] px-4 py-2 text-right">
              <div className="eyebrow">Live Spot</div>
              <div className="num text-sm font-bold text-[#11232F]">{p.money(price)}</div>
            </div>
          )}
          {fee != null && (
            <div className="rounded-lg border hairline bg-[#FAF8F7] px-4 py-2 text-right">
              <div className="eyebrow">Hour Fee</div>
              <div className="num text-sm font-bold text-[#1A7F5A]">{fee} sat/vB</div>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[400px_1fr]">
        <div className="rounded-xl border hairline bg-[#FAF8F7] p-6">
          <div className="eyebrow">New Alert</div>
          <h2 className="mt-1 font-serif text-xl text-[#11232F]">Set a mark</h2>

          <div className="mt-5 space-y-5">
            <Seg
              testid="toggle-alert-kind"
              value={kind}
              options={[
                { value: "price" as const, label: "Price target" },
                { value: "fee" as const, label: "Low-fee window" },
              ]}
              onChange={setKind}
            />
            {kind === "price" && (
              <Seg
                testid="toggle-alert-dir"
                value={dir}
                options={[
                  { value: "below" as const, label: "Drops below" },
                  { value: "above" as const, label: "Rises above" },
                ]}
                onChange={setDir}
              />
            )}
            <div>
              <label className="text-xs font-medium text-[#A1A1AA]">
                {kind === "price" ? `Target (${p.currency})` : "Hour fee at or below (sat/vB)"}
              </label>
              <Input
                data-testid="input-alert-target"
                type="number"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && add()}
                placeholder={kind === "price" ? (price ? String(Math.round(price * p.rate)) : "") : "4"}
                className="num mt-2 h-11 rounded-lg border-[#11232F]/20 bg-white text-[#11232F] focus:border-[#FF5432]"
              />
            </div>

            <button
              data-testid="button-add-alert"
              onClick={add}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-white text-sm font-semibold text-black transition-all hover:bg-[#EAEAEA]"
            >
              <Plus className="h-4 w-4" /> Arm Alert
            </button>

            {price != null && (
              <div className="border-t hairline pt-4">
                <div className="mb-2 text-[11px] font-medium text-[#8E8E93]">One-tap presets</div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => addPreset({ kind: "price", dir: "below", target: Math.round(price * 0.95) })}
                    className="rounded-lg border hairline bg-white/[0.04] px-2.5 py-1.5 text-xs text-[#D4D4D8] hover:bg-white/[0.1] hover:text-white"
                  >
                    -5% Dip ({p.money(Math.round(price * 0.95))})
                  </button>
                  <button
                    type="button"
                    onClick={() => addPreset({ kind: "price", dir: "above", target: Math.round(price * 1.1) })}
                    className="rounded-lg border hairline bg-white/[0.04] px-2.5 py-1.5 text-xs text-[#D4D4D8] hover:bg-white/[0.1] hover:text-white"
                  >
                    +10% Breakout ({p.money(Math.round(price * 1.1))})
                  </button>
                  <button
                    type="button"
                    onClick={() => addPreset({ kind: "fee", target: 4 })}
                    className="rounded-lg border hairline bg-white/[0.04] px-2.5 py-1.5 text-xs text-[#D4D4D8] hover:bg-white/[0.1] hover:text-white"
                  >
                    Fees &le; 4 sat/vB
                  </button>
                </div>
              </div>
            )}

            {notifPerm !== "unsupported" && (
              <div className="flex items-center justify-between gap-2 rounded-lg border hairline bg-white px-3.5 py-2.5 text-xs">
                <span className="text-[#A1A1AA]">
                  {notifPerm === "granted"
                    ? "Browser notifications active"
                    : notifPerm === "denied"
                      ? "Browser notifications blocked"
                      : "Desktop browser popups"}
                </span>
                {notifPerm === "default" && (
                  <button
                    type="button"
                    onClick={() => void requestNotif()}
                    className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/20"
                  >
                    Enable
                  </button>
                )}
              </div>
            )}

            <p className="text-xs text-[#71717A]">
              Stored locally on this device. Alerts trigger while Satoshi Watch is open.
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-white/[0.12] bg-gradient-to-b from-[#0C0C12] to-[#050507] p-6">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold tracking-wide text-[#8E8E93] uppercase">
                {alerts.length} Configured
              </div>
              <h2 className="mt-1 text-xl font-bold text-white">Active Rules</h2>
            </div>
            <Bell className="h-5 w-5 text-[#71717A]" />
          </div>

          {alerts.length === 0 ? (
            <div className="mt-6 flex h-56 flex-col items-center justify-center rounded-xl border border-dashed hairline bg-white text-center">
              <div className="text-base font-semibold text-white">No alerts armed yet</div>
              <p className="mt-1.5 max-w-xs text-xs text-[#8E8E93]">
                Add a price target or click a one-tap preset on the left to start watching automatically.
              </p>
            </div>
          ) : (
            <div className="mt-5 divide-y hairline">
              {alerts.map((a) => {
                const isHit = hit(a);
                let dist: number | null = null;
                if (a.kind === "price" && price) dist = ((a.target - price) / price) * 100;
                if (a.kind === "fee" && fee != null) dist = fee - a.target;
                return (
                  <div key={a.id} className="flex items-center gap-5 py-4" data-testid={`row-alert-${a.id}`}>
                    <Switch
                      data-testid={`switch-alert-${a.id}`}
                      checked={a.active}
                      onCheckedChange={(v) => setAlerts(alerts.map((x) => (x.id === a.id ? { ...x, active: v } : x)))}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-white">
                        {a.kind === "price" ? (
                          <>
                            BTC {a.dir} <span className="num font-semibold">{p.money(a.target, { digits: 0 })}</span>
                          </>
                        ) : (
                          <>
                            Hour fee at or below <span className="num font-semibold">{a.target} sat/vB</span>
                          </>
                        )}
                      </div>
                      <div className="mt-2 flex items-center gap-3">
                        <Bar
                          className="max-w-xs"
                          value={
                            isHit
                              ? 100
                              : dist == null
                                ? 0
                                : Math.max(4, 100 - Math.abs(dist * 5))
                          }
                          color={isHit ? "emerald" : "gold"}
                        />
                        <span className="num text-xs text-[#8E8E93]">
                          {isHit ? (
                            <span className="font-semibold text-[#52CEA7]">Reached</span>
                          ) : dist == null ? (
                            "..."
                          ) : a.kind === "price" ? (
                            `${Math.abs(dist).toFixed(2)}% away`
                          ) : (
                            `${dist.toFixed(0)} sat/vB above`
                          )}
                        </span>
                      </div>
                    </div>
                    <button
                      data-testid={`button-delete-alert-${a.id}`}
                      onClick={() => setAlerts(alerts.filter((x) => x.id !== a.id))}
                      className="rounded-lg p-1.5 text-[#71717A] transition-colors hover:bg-white/[0.06] hover:text-[#FF453A]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import type { ReactNode } from "react";
import { RotateCw } from "lucide-react";
import { cn } from "@/lib/utils";

export function Panel({ title, eyebrow, action, children, className }: {
  title?: ReactNode; eyebrow?: string; action?: ReactNode; children: ReactNode; className?: string; delay?: number;
}) {
  return (
    <section className={cn("panel min-w-0", className)}>
      {(title || action) && (
        <header className="mb-5 flex flex-wrap items-baseline justify-between gap-4 border-b hairline pb-3.5">
          <div className="min-w-0">
            {eyebrow && <div className="eyebrow mb-1">{eyebrow}</div>}
            {title && <h2 className="font-serif text-[20px] leading-snug text-[#11232F]">{title}</h2>}
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function Seg<T extends string>({ value, options, onChange, testid, size = "sm" }: {
  value: T; options: readonly NoInfer<T>[] | readonly { value: NoInfer<T>; label: string }[]; onChange: (v: NoInfer<T>) => void; testid?: string; size?: "sm" | "xs";
}) {
  const opts = (options as (T | { value: T; label: string })[]).map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  return (
    <div className="inline-flex items-center gap-0.5 rounded-md border border-[#11232F]/15 bg-[#EDE9E8]/70 p-0.5" data-testid={testid}>
      {opts.map((o) => (
        <button
          key={o.value}
          type="button"
          data-testid={`${testid ?? "seg"}-${o.value}`}
          onClick={() => onChange(o.value)}
          className={cn(
            "num rounded font-medium transition-colors",
            size === "sm" ? "px-2.5 py-1 text-xs" : "px-2 py-0.5 text-[11px]",
            value === o.value ? "bg-[#11232F] text-white" : "text-[#526470] hover:text-[#11232F]",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Stat({ label, value, sub, className, testid }: { label: string; value: ReactNode; sub?: ReactNode; className?: string; testid?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="eyebrow mb-1 truncate">{label}</div>
      <div className="num text-[17px] font-semibold text-[#11232F]" data-testid={testid}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-[#526470]">{sub}</div>}
    </div>
  );
}

export function Skel({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-[#11232F]/[0.08]", className)} />;
}

export function ErrorBox({ onRetry, label = "Feed unavailable" }: { onRetry?: () => void; label?: string }) {
  return (
    <div className="flex items-center justify-between rounded-lg border border-[#C23B22]/30 bg-[#C23B22]/[0.06] px-4 py-3 text-sm">
      <span className="text-down font-medium">{label}</span>
      {onRetry && (
        <button onClick={onRetry} data-testid="button-retry" className="flex items-center gap-1.5 text-xs font-semibold text-[#11232F] hover:underline">
          <RotateCw className="h-3 w-3" /> Retry
        </button>
      )}
    </div>
  );
}

export function Bar({ value, className, color = "gold" }: { value: number; className?: string; color?: "gold" | "emerald" | "crimson" }) {
  return (
    <div className={cn("h-[4px] w-full overflow-hidden rounded-full bg-[#11232F]/10", className)}>
      <div
        className="h-full origin-left rounded-full transition-transform duration-700"
        style={{
          width: "100%",
          transform: `scaleX(${Math.max(0, Math.min(100, value)) / 100})`,
          background: color === "gold" ? "#11232F" : `hsl(var(--${color}))`,
        }}
      />
    </div>
  );
}

export function Row({ k, v, testid }: { k: ReactNode; v: ReactNode; testid?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b hairline py-2.5 text-sm last:border-0">
      <span className="text-[#526470]">{k}</span>
      <span className="num text-right font-medium text-[#11232F]" data-testid={testid}>{v}</span>
    </div>
  );
}

export function StatusBadge({ state }: { state: "live" | "stale" | "unavailable" }) {
  if (state === "live") {
    return (
      <span className="inline-flex items-center rounded border border-[#1A7F5A]/30 bg-[#1A7F5A]/10 px-2 py-0.5 text-[10.5px] font-semibold text-[#1A7F5A]">
        Live
      </span>
    );
  }
  if (state === "stale") {
    return (
      <span className="inline-flex items-center rounded border border-[#B45309]/30 bg-[#B45309]/10 px-2 py-0.5 text-[10.5px] font-semibold text-[#B45309]">
        Stale
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded border border-[#C23B22]/30 bg-[#C23B22]/10 px-2 py-0.5 text-[10.5px] font-semibold text-[#C23B22]">
      Unavailable
    </span>
  );
}

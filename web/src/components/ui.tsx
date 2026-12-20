import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { animate, motion, useReducedMotion } from "motion/react";
import { AlertTriangle, CheckCircle2, Clock, Table2, LineChart as LineIcon } from "lucide-react";
import { arrow, signedMoney, signedPct, tone } from "../lib/format";
import { Print, Roll } from "./motion";
import type { Num } from "../lib/data";

export function Panel({
  title,
  takeaway,
  children,
  actions,
  table,
  className = "",
  pad = true,
}: {
  title?: ReactNode;
  takeaway?: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  table?: ReactNode;
  className?: string;
  pad?: boolean;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <Print className={`min-w-0 ${className}`}>
    <section className={`panel h-full min-w-0 ${pad ? "p-4 sm:p-5" : ""}`}>
      {(title || actions || table) && (
        <header className={`flex flex-wrap items-start justify-between gap-3 ${pad ? "" : "px-5 pt-5"} mb-3`}>
          <div className="min-w-0 max-w-[68ch]">
            {title && <h3 className="text-[15px] font-medium text-ink">{title}</h3>}
            {takeaway && <p className="mt-1 text-[13px] leading-relaxed text-muted">{takeaway}</p>}
          </div>
          <div className="flex items-center gap-2">
            {actions}
            {table && (
              <button
                onClick={() => setShowTable((s) => !s)}
                className="inline-flex items-center gap-1.5 rounded-lg border hairline px-2 py-1 text-xs text-muted hover:text-ink"
                aria-pressed={showTable}
              >
                {showTable ? <LineIcon size={13} /> : <Table2 size={13} />}
                {showTable ? "Chart" : "Table"}
              </button>
            )}
          </div>
        </header>
      )}
      {showTable && table ? <div className="max-h-[360px] overflow-auto scroll-thin">{table}</div> : children}
    </section>
    </Print>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = "sm",
  label,
}: {
  options: { value: T; label: ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  size?: "sm" | "md";
  label?: string;
}) {
  const id = useId();
  return (
    <div role="tablist" aria-label={label} className="inline-flex rounded-xl border hairline bg-raised/60 p-0.5">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={`relative rounded-[10px] ${size === "sm" ? "px-2.5 py-1 text-xs" : "px-3.5 py-1.5 text-sm"} ${
              active ? "text-bg" : "text-muted hover:text-ink"
            } transition-colors duration-200`}
          >
            {active && (
              <motion.span
                layoutId={`seg-${id}`}
                className="absolute inset-0 rounded-[10px] bg-ink"
                transition={{ type: "spring", stiffness: 500, damping: 38 }}
              />
            )}
            <span className="relative z-10 whitespace-nowrap">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Ticker({ value, format, className = "" }: { value: number; format: (v: number) => string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef(value);
  const reduce = useReducedMotion();
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (reduce) {
      node.textContent = format(value);
      prev.current = value;
      return;
    }
    const ctl = animate(prev.current, value, {
      duration: 0.9,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => (node.textContent = format(v)),
    });
    prev.current = value;
    return () => ctl.stop();
  }, [value, format, reduce]);
  return (
    <span ref={ref} className={`num ${className}`}>
      {format(value)}
    </span>
  );
}

export function Delta({ v, pctV, digits = 0, className = "" }: { v?: number; pctV?: number; digits?: number; className?: string }) {
  const s = v ?? pctV ?? 0;
  return (
    <span className={`num inline-flex items-center gap-1 ${tone(s)} ${className}`}>
      <span aria-hidden className="text-[0.7em]">
        {arrow(s)}
      </span>
      {v != null && signedMoney(v, digits)}
      {v != null && pctV != null && <span className="opacity-80">({signedPct(pctV)})</span>}
      {v == null && pctV != null && signedPct(pctV)}
    </span>
  );
}

export function Stat({ label, value, sub, hint }: { label: string; value: ReactNode; sub?: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0" title={hint}>
      <div className="text-xs text-muted">{label}</div>
      <div className="display mt-1 text-[22px] leading-none text-ink num sm:text-[26px]">{typeof value === "string" ? <Roll text={value} /> : value}</div>
      {sub && <div className="mt-1.5 text-xs text-muted">{sub}</div>}
    </div>
  );
}

export function Sparkline({ data, width = 96, height = 28, color }: { data: Num[]; width?: number; height?: number; color?: string }) {
  const vals = data.filter((v): v is number => v != null);
  if (vals.length < 2) return <svg width={width} height={height} />;
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const step = width / (vals.length - 1);
  const pts = vals.map((v, i) => `${(i * step).toFixed(1)},${(height - 3 - ((v - min) / span) * (height - 6)).toFixed(1)}`);
  const up = vals[vals.length - 1] >= vals[0];
  const c = color || (up ? "var(--gain)" : "var(--loss)");
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
      <polyline className="draw" pathLength={1} points={pts.join(" ")} fill="none" stroke={c} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { cls: string; icon: ReactNode }> = {
    Matched: { cls: "text-gain", icon: <CheckCircle2 size={13} /> },
    Match: { cls: "text-gain", icon: <CheckCircle2 size={13} /> },
    "Within tolerance": { cls: "text-muted", icon: <Clock size={13} /> },
    Break: { cls: "text-loss", icon: <AlertTriangle size={13} /> },
  };
  const m = map[status] || map["Within tolerance"];
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${m.cls}`}>
      {m.icon}
      {status}
    </span>
  );
}

export function Skeleton({ h = 200, className = "" }: { h?: number; className?: string }) {
  return <div className={`skeleton rounded-xl ${className}`} style={{ height: h }} />;
}

export function Bar({ value, max, color = "var(--accent)" }: { value: number; max: number; color?: string }) {
  const w = Math.max(0, Math.min(1, max ? value / max : 0));
  return (
    <div className="h-1.5 w-full rounded-full bg-raised">
      <motion.div
        className="h-1.5 rounded-full"
        style={{ background: color }}
        initial={{ width: 0 }}
        animate={{ width: `${w * 100}%` }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
      />
    </div>
  );
}

export function Th({ children, right, onClick, active, dir }: { children: ReactNode; right?: boolean; onClick?: () => void; active?: boolean; dir?: 1 | -1 }) {
  return (
    <th
      scope="col"
      className={`sticky top-0 z-10 bg-surface px-3 py-2 text-xs font-normal text-muted ${right ? "text-right" : "text-left"} ${onClick ? "cursor-pointer select-none hover:text-ink" : ""}`}
      onClick={onClick}
      aria-sort={active ? (dir === 1 ? "ascending" : "descending") : undefined}
    >
      {children}
      {active && <span className="ml-1 text-accent">{dir === 1 ? "\u2191" : "\u2193"}</span>}
    </th>
  );
}

export function useSort<T>(rows: T[], initial: keyof T, initialDir: 1 | -1 = -1) {
  const [key, setKey] = useState<keyof T>(initial);
  const [dir, setDir] = useState<1 | -1>(initialDir);
  const sorted = [...rows].sort((a, b) => {
    const x = a[key] as any;
    const y = b[key] as any;
    if (typeof x === "number" && typeof y === "number") return (x - y) * dir;
    return String(x).localeCompare(String(y)) * dir;
  });
  const by = (k: keyof T) => {
    if (k === key) setDir((d) => (d === 1 ? -1 : 1));
    else {
      setKey(k);
      setDir(-1);
    }
  };
  return { sorted, key, dir, by };
}

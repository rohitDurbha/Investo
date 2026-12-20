import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { motion, useInView, useReducedMotion } from "motion/react";
import type { Market, Num } from "../lib/data";
import { signedPct } from "../lib/format";

/**
 * Odometer style number. Every digit is a vertical reel that spins to its new
 * value, so a change of range or portfolio reads like a counter ticking over.
 */
export const Roll = memo(function Roll({ text, className = "" }: { text: string; className?: string }) {
  const reduce = useReducedMotion();
  const chars = text.split("");
  // key digits from the right so the ones column stays the ones column as width changes
  return (
    <span className={`num inline-flex items-start overflow-hidden align-baseline leading-none ${className}`} style={{ height: "1em", verticalAlign: "-0.12em" }} aria-label={text}>
      {chars.map((c, i) => {
        const k = chars.length - i;
        if (!/[0-9]/.test(c)) {
          return (
            <span key={`s${k}`} aria-hidden className="inline-block h-[1em] leading-none">
              {c === " " ? "\u00a0" : c}
            </span>
          );
        }
        const d = Number(c);
        return (
          <span key={`d${k}`} aria-hidden className="relative inline-block h-[1em] overflow-hidden leading-none" style={{ width: "0.62em" }}>
            <motion.span
              className="absolute left-0 top-0 flex flex-col"
              initial={reduce ? false : { y: "0em" }}
              animate={{ y: `${-d}em` }}
              transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 140, damping: 22, mass: 0.9, delay: Math.min(i * 0.025, 0.3) }}
            >
              {Array.from({ length: 10 }, (_, n) => (
                <span key={n} className="block h-[1em] leading-none">
                  {n}
                </span>
              ))}
            </motion.span>
          </span>
        );
      })}
    </span>
  );
});

/** Content prints into view top to bottom, like a statement coming off a ledger printer. */
export function Print({ children, className = "", delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "0px 0px -8% 0px" });
  const reduce = useReducedMotion();
  if (reduce) return <div className={className}>{children}</div>;
  return (
    <motion.div
      ref={ref}
      className={className}
      initial={{ clipPath: "inset(0 0 100% 0 round 14px)", opacity: 0.4 }}
      animate={seen ? { clipPath: "inset(0 0 0% 0 round 14px)", opacity: 1 } : undefined}
      transition={{ duration: 0.75, ease: [0.65, 0, 0.35, 1], delay }}
    >
      {children}
    </motion.div>
  );
}

/** One document level listener feeds the spotlight position to whichever panel is under the cursor. */
export function useSpotlight() {
  useEffect(() => {
    if (matchMedia("(pointer: coarse)").matches) return;
    let raf = 0;
    const on = (e: PointerEvent) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const el = (e.target as HTMLElement)?.closest?.(".panel") as HTMLElement | null;
        if (!el) return;
        const r = el.getBoundingClientRect();
        el.style.setProperty("--mx", `${e.clientX - r.left}px`);
        el.style.setProperty("--my", `${e.clientY - r.top}px`);
      });
    };
    addEventListener("pointermove", on, { passive: true });
    return () => removeEventListener("pointermove", on);
  }, []);
}

/** Scrolling tape of the last session's moves across the whole universe. */
export function TickerTape({ m }: { m: Market | null }) {
  const items = useMemo(() => {
    if (!m) return [];
    const n = m.dates.length - 1;
    return Object.keys(m.securities)
      .map((t) => {
        const c = m.close[t];
        const a = c?.[n - 1];
        const b = c?.[n];
        return a && b ? { t: t.replace("^", ""), px: b, r: b / a - 1 } : null;
      })
      .filter(Boolean) as { t: string; px: number; r: number }[];
  }, [m]);
  if (!items.length) return <div className="h-8 border-b hairline" />;
  const row = (dup: boolean) => (
    <div className="flex shrink-0 items-center gap-7 pr-7" aria-hidden={dup}>
      {items.map((x) => (
        <span key={x.t} className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs">
          <span className="text-ink">{x.t}</span>
          <span className="num text-faint">{x.px.toFixed(2)}</span>
          <span className={`num ${x.r >= 0 ? "text-gain" : "text-loss"}`}>{signedPct(x.r)}</span>
        </span>
      ))}
    </div>
  );
  return (
    <div className="tape overflow-hidden border-b hairline py-2" aria-label="Last session moves">
      <div className="tape-track flex w-max">
        {row(false)}
        {row(true)}
      </div>
    </div>
  );
}

/**
 * The portfolio's own value history drawn as a faint line behind the headline
 * number. It draws itself in when a portfolio opens.
 */
export function HeroTrace({ values, id }: { values: Num[]; id: string }) {
  const d = useMemo(() => {
    const v = values.filter((x): x is number => x != null);
    if (v.length < 2) return "";
    const step = Math.max(1, Math.floor(v.length / 400));
    const pts = v.filter((_, i) => i % step === 0 || i === v.length - 1);
    const min = Math.min(...pts);
    const max = Math.max(...pts);
    return pts
      .map((y, i) => `${i ? "L" : "M"}${((i / (pts.length - 1)) * 1000).toFixed(1)},${(190 - ((y - min) / (max - min || 1)) * 170).toFixed(1)}`)
      .join(" ");
  }, [values]);
  const reduce = useReducedMotion();
  if (!d) return null;
  return (
    <svg className="pointer-events-none absolute inset-x-0 top-2 -z-0 h-[200px] w-full opacity-60" viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id="trace-fade" x1="0" x2="1">
          <stop offset="0" stopColor="var(--ink)" stopOpacity="0" />
          <stop offset="0.35" stopColor="var(--ink)" stopOpacity="0.08" />
          <stop offset="1" stopColor="var(--ink)" stopOpacity="0.28" />
        </linearGradient>
      </defs>
      <motion.path
        key={id}
        d={d}
        fill="none"
        stroke="url(#trace-fade)"
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
        initial={reduce ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1.8, ease: [0.22, 1, 0.36, 1] }}
      />
    </svg>
  );
}

/** Text that types itself out, used for instant answers in Ask Investo. */
export function Typewriter({ text, onDone }: { text: string; onDone?: () => void }) {
  const [n, setN] = useState(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) {
      setN(text.length);
      return;
    }
    setN(0);
    let i = 0;
    const id = setInterval(() => {
      i += Math.max(1, Math.round(text.length / 90));
      setN(Math.min(i, text.length));
      if (i >= text.length) {
        clearInterval(id);
        onDone?.();
      }
    }, 16);
    return () => clearInterval(id);
  }, [text, reduce]);
  return (
    <>
      {text.slice(0, n)}
      {n < text.length && <span className="ml-0.5 inline-block h-3.5 w-[2px] translate-y-0.5 animate-pulse bg-ink" />}
    </>
  );
}

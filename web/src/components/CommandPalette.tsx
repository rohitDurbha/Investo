import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Search } from "lucide-react";
import { useData, type Meta, type Portfolio } from "../lib/data";
import { go } from "../lib/router";

interface Item {
  label: string;
  hint: string;
  run: () => void;
}

export default function CommandPalette({ open, onClose, onAsk }: { open: boolean; onClose: () => void; onAsk: () => void }) {
  const { data: meta } = useData<Meta>("meta.json");
  const { data: g } = useData<Portfolio>("portfolio_growth.json");
  const { data: inc } = useData<Portfolio>("portfolio_income.json");
  const { data: bal } = useData<Portfolio>("portfolio_balanced.json");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    const tabs = ["overview", "holdings", "performance", "risk", "bonds", "reconciliation", "transactions"];
    for (const p of meta?.portfolios || []) for (const t of tabs) out.push({ label: `${p.name}, ${t === "bonds" ? "fixed income" : t === "transactions" ? "ledger" : t}`, hint: "Portfolio", run: () => go(`p/${p.id}/${t}`) });
    for (const pf of [g, inc, bal]) if (pf) for (const h of pf.holdings) out.push({ label: `${h.ticker} in ${pf.name}`, hint: h.name, run: () => go(`p/${pf.id}/holdings?t=${encodeURIComponent(h.ticker)}`) });
    out.push({ label: "Market brief and heat map", hint: "Market", run: () => go("market") });
    out.push({ label: "Build your own portfolio", hint: "Tool", run: () => go("build") });
    out.push({ label: "SQL Lab", hint: "Tool", run: () => go("sql") });
    out.push({ label: "How Investo works", hint: "About", run: () => go("data") });
    out.push({ label: "Ask Investo a question", hint: "AI", run: onAsk });
    return out;
  }, [meta, g, inc, bal, onAsk]);

  const shown = items.filter((i) => (i.label + " " + i.hint).toLowerCase().includes(q.toLowerCase())).slice(0, 9);
  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
      setTimeout(() => input.current?.focus(), 30);
    }
  }, [open]);
  useEffect(() => setSel(0), [q]);

  const pick = (i: Item) => {
    i.run();
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/40 px-4 pt-[14vh]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div
            role="dialog"
            aria-label="Jump to"
            className="w-full max-w-lg overflow-hidden rounded-2xl border hairline bg-surface shadow-2xl"
            initial={{ y: -8, scale: 0.98 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: -8, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 500, damping: 36 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b hairline px-4">
              <Search size={15} className="text-faint" />
              <input
                ref={input}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(shown.length - 1, s + 1)); }
                  if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
                  if (e.key === "Enter" && shown[sel]) pick(shown[sel]);
                  if (e.key === "Escape") onClose();
                }}
                placeholder="Search tickers, portfolios and tools"
                className="h-12 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-faint"
                aria-label="Search"
              />
            </div>
            <ul className="max-h-[50vh] overflow-y-auto p-1.5">
              {shown.map((i, k) => (
                <li key={i.label}>
                  <button onMouseEnter={() => setSel(k)} onClick={() => pick(i)} className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm ${k === sel ? "bg-raised text-ink" : "text-muted"}`}>
                    <span className="truncate">{i.label}</span>
                    <span className="ml-3 shrink-0 text-xs text-faint">{i.hint}</span>
                  </button>
                </li>
              ))}
              {!shown.length && <li className="px-3 py-6 text-center text-sm text-muted">No match. Try a ticker like AAPL.</li>}
            </ul>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

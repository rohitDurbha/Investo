import { Roll } from "../components/motion";
import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, RotateCcw, Sparkles } from "lucide-react";
import Chart, { axisX, axisY } from "../components/Chart";
import { Panel, Segmented, Skeleton, StatusBadge } from "../components/ui";
import { useData, type AI, type Portfolio, type Recon as R } from "../lib/data";
import { money, niceDate, num, pct, shortDate, signedMoney, tone } from "../lib/format";
import type { Palette } from "../lib/theme";

function useResolved(key: string) {
  const [set, setSet] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) || "[]"));
    } catch {
      return new Set();
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify([...set]));
    } catch {}
  }, [key, set]);
  const toggle = (id: string) => setSet((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  return { set, toggle };
}

export default function Recon({ pf }: { pf: Portfolio }) {
  const { data: rc } = useData<R>("recon.json");
  const { data: ai } = useData<AI>("ai.json");
  const [filter, setFilter] = useState<"All" | "Break" | "Matched">("All");
  const { set: resolved, toggle } = useResolved(`investo-resolved-${pf.id}`);
  const histOpt = useCallback(
    (p: Palette) => {
      const h = rc?.portfolios[pf.id]?.history || [];
      return {
        tooltip: { formatter: (ps: any[]) => `${shortDate(ps[0].axisValue)}<br/><b>${ps[0].value}</b> breaks worth ${money(h[ps[0].dataIndex].value)}` },
        xAxis: { type: "category", data: h.map((x) => x.date), ...axisX(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: string) => shortDate(v) } }) },
        yAxis: { type: "value", minInterval: 1, ...axisY(p) },
        series: [{ type: "bar", data: h.map((x) => x.breaks), itemStyle: { color: p.series[1], borderRadius: [4, 4, 0, 0] }, barMaxWidth: 16 }],
      };
    },
    [rc, pf.id],
  );
  if (!rc) return <Skeleton h={400} />;
  const r = rc.portfolios[pf.id];
  const L = r.latest;
  const open = L.breaks.filter((b) => !resolved.has(b.id));
  const notes = ai?.breaks.notes || {};
  const rows = L.rows.filter((x) => filter === "All" || (filter === "Break" ? x.status === "Break" : x.status !== "Break"));
  const avg = r.history.reduce((s, h) => s + h.breaks, 0) / Math.max(r.history.length, 1);

  return (
    <div className="grid gap-5">
      <div className="panel grid grid-cols-2 gap-6 p-5 md:grid-cols-5">
        {[
          ["Positions matched", pct(L.match_rate, 0), `${L.rows.filter((x) => x.status !== "Break").length} of ${L.rows.length} lines agree`],
          ["Open breaks", String(open.length), `${L.breaks.length - open.length} marked resolved by you`],
          ["Gross break value", money(L.gross_break_value), "absolute sum of every difference"],
          ["Cash difference", signedMoney(L.cash_diff, 2), `book ${money(L.cash_book)}`],
          ["Price vendor check", `${rc.prices.checked - rc.prices.breaks}/${rc.prices.checked}`, rc.prices.checked ? `closes agree with ${rc.prices.source}` : rc.prices.source],
        ].map(([l, v, d]) => (
          <div key={l}>
            <div className="text-xs text-muted">{l}</div>
            <div className="display mt-1 text-xl num text-ink sm:text-2xl"><Roll text={v} /></div>
            <div className="mt-1 text-xs text-faint">{d}</div>
          </div>
        ))}
      </div>

      <Panel
        title="Breaks to work through"
        takeaway={<>The book of record for {niceDate(L.as_of)} compared with the custodian statement. The custodian feed is simulated from the same real prices and cash events, with the kinds of breaks operations teams see every day. Explanations come from {ai?.breaks.model === "rules" ? "the rule based fallback" : ai?.breaks.model || "the AI model"}.</>}
      >
        {L.breaks.length === 0 && <p className="text-sm text-muted">Everything matches today. Nothing to chase.</p>}
        <ul className="grid gap-3">
          <AnimatePresence initial={false}>
            {L.breaks.map((b) => {
              const done = resolved.has(b.id);
              const n = notes[b.id];
              return (
                <motion.li key={b.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className={`rounded-xl border hairline p-4 transition-opacity ${done ? "opacity-50" : ""}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-ink">{b.ticker}</span>
                        <span className="rounded-md bg-raised px-2 py-0.5 text-xs text-muted">{b.kind}</span>
                        {b.expected_to_clear && <span className="text-xs text-faint">expected to clear on its own</span>}
                      </div>
                      <p className="mt-1 text-sm text-muted">{b.detail}</p>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <div className={`num text-sm ${tone(b.diff_mv)}`}>{signedMoney(b.diff_mv, 2)}</div>
                        {b.diff_qty !== 0 && <div className="num text-xs text-faint">{b.diff_qty > 0 ? "+" : ""}{num(b.diff_qty, 3)} shares</div>}
                      </div>
                      <button onClick={() => toggle(b.id)} className="inline-flex items-center gap-1.5 rounded-lg border hairline px-2.5 py-1.5 text-xs text-muted hover:text-ink">
                        {done ? <><RotateCcw size={12} /> Reopen</> : <><Check size={12} /> Mark resolved</>}
                      </button>
                    </div>
                  </div>
                  {n && (
                    <div className="mt-3 grid gap-2 rounded-lg bg-raised/60 p-3 text-sm md:grid-cols-2">
                      <div><div className="mb-0.5 flex items-center gap-1 text-xs text-accent"><Sparkles size={12} /> Why it happened</div><div className="text-ink/90">{n.explanation}</div></div>
                      <div><div className="mb-0.5 text-xs text-accent">Next step</div><div className="text-ink/90">{n.next_step}</div></div>
                    </div>
                  )}
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      </Panel>

      <div className="grid gap-5 lg:grid-cols-5">
        <Panel className="lg:col-span-2" title="Breaks over the last 30 sessions" takeaway={`About ${avg.toFixed(1)} breaks a day on average. Timing breaks spike right after trades and dividends.`}>
          <Chart option={histOpt} height={240} ariaLabel="Daily break count" />
        </Panel>
        <Panel
          className="lg:col-span-3"
          pad={false}
          title="Line by line match"
          takeaway="Quantities must agree within 0.001 shares and values within one dollar or 0.01%."
          actions={<Segmented options={[{ value: "All", label: "All" }, { value: "Break", label: "Breaks" }, { value: "Matched", label: "Matched" }]} value={filter} onChange={setFilter} label="Status filter" />}
        >
          <div className="max-h-[300px] overflow-auto scroll-thin">
            <table className="w-full min-w-[620px] text-xs num">
              <thead><tr className="text-muted">{["Holding", "Book qty", "Custodian qty", "Book value", "Custodian value", "Difference", "Status"].map((h, i) => <th key={h} className={`sticky top-0 bg-surface px-3 py-2 font-normal ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.ticker} className="border-t hairline">
                    <td className="px-3 py-2 text-ink">{x.ticker}</td>
                    <td className="px-3 text-right">{num(x.qty_book, 3)}</td>
                    <td className="px-3 text-right">{num(x.qty_cust, 3)}</td>
                    <td className="px-3 text-right">{money(x.mv_book, 2)}</td>
                    <td className="px-3 text-right">{money(x.mv_cust, 2)}</td>
                    <td className={`px-3 text-right ${tone(x.diff_mv)}`}>{signedMoney(x.diff_mv, 2)}</td>
                    <td className="px-3 text-right"><StatusBadge status={x.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>

      <Panel
        pad={false}
        title="Price check against a second vendor"
        takeaway={rc.prices.checked ? `Yahoo closes for ${rc.prices.checked} tickers compared with ${rc.prices.source} over the last five sessions. Anything more than 0.5% apart is flagged.` : `No second vendor answered on this run (${rc.prices.source}). Adding a free Alpha Vantage key turns this check on.`}
      >
        {rc.prices.checked > 0 && (
          <div className="max-h-[280px] overflow-auto scroll-thin">
            <table className="w-full text-xs num">
              <thead><tr className="text-muted">{["Ticker", "Date", "Yahoo", "Second vendor", "Gap", "Status"].map((h, i) => <th key={h} className={`sticky top-0 bg-surface px-3 py-2 font-normal ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
              <tbody>
                {rc.prices.rows.map((x) => (
                  <tr key={x.ticker} className="border-t hairline">
                    <td className="px-3 py-2 text-ink">{x.ticker}</td><td className="px-3 text-right">{x.date}</td>
                    <td className="px-3 text-right">{num(x.yahoo)}</td><td className="px-3 text-right">{num(x.other)}</td>
                    <td className="px-3 text-right">{pct(x.diff_pct, 2)}</td><td className="px-3 text-right"><StatusBadge status={x.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

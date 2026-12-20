import { motion } from "motion/react";
import { useCallback, useMemo, useState } from "react";
import { Search, Sparkles } from "lucide-react";
import Chart, { axisX, axisY } from "../components/Chart";
import Drawer from "../components/Drawer";
import { Bar, Delta, Panel, Segmented, Sparkline, Th, useSort } from "../components/ui";
import { useData, type AI, type Holding, type Market, type Portfolio } from "../lib/data";
import { money, num, pct, shortDate, signedMoney, signedPct, tone } from "../lib/format";
import { useRoute, go } from "../lib/router";
import type { Palette } from "../lib/theme";

export default function Holdings({ pf }: { pf: Portfolio }) {
  const route = useRoute();
  const selected = route.query.get("t");
  const [q, setQ] = useState("");
  const [cls, setCls] = useState("All");
  const classes = ["All", ...Array.from(new Set(pf.holdings.map((h) => h.asset_class)))];
  const rows = pf.holdings.filter(
    (h) => (cls === "All" || h.asset_class === cls) && (h.ticker + h.name).toLowerCase().includes(q.toLowerCase()),
  );
  const { sorted, key, dir, by } = useSort<Holding>(rows, "mv");
  const maxW = Math.max(...pf.holdings.map((h) => h.weight));
  const open = (t: string | null) => go(`p/${pf.id}/holdings${t ? `?t=${encodeURIComponent(t)}` : ""}`);
  const h = pf.holdings.find((x) => x.ticker === selected) || pf.closed.find((x) => x.ticker === selected);
  const winners = pf.holdings.filter((x) => x.unrealized > 0).length;

  return (
    <div className="grid gap-5">
      <Panel
        pad={false}
        title="Positions"
        takeaway={`${pf.holdings.length} open positions worth ${money(pf.summary.invested)} plus ${money(pf.summary.cash)} in cash. ${winners} of them sit above their cost basis. Select a row for tax lots, price history and an AI note.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter" aria-label="Filter positions"
                className="w-36 rounded-lg border hairline bg-raised py-1.5 pl-7 pr-2 text-xs text-ink placeholder:text-faint" />
            </label>
            <Segmented options={classes.map((c) => ({ value: c, label: c }))} value={cls} onChange={setCls} label="Asset class" />
          </div>
        }
      >
        <ul className="divide-y divide-[var(--line)] border-t hairline md:hidden">
          {sorted.map((x, i) => (
            <motion.li key={x.ticker} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i * 0.03, 0.5) }}>
              <button onClick={() => open(x.ticker)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-ink">{x.kind === "Bond" ? x.name : x.ticker}</div>
                  <div className="text-xs text-faint num">{pct(x.weight, 1)} of value</div>
                </div>
                <Sparkline data={x.spark} width={64} height={24} />
                <div className="w-28 text-right">
                  <div className="num text-sm text-ink">{money(x.mv)}</div>
                  <div className={`num text-xs ${tone(x.total_pnl)}`}>{signedMoney(x.total_pnl)}</div>
                </div>
              </button>
            </motion.li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto scroll-thin md:block">
          <table className="w-full min-w-[980px] text-sm">
            <thead>
              <tr className="border-b hairline">
                <Th onClick={() => by("ticker")} active={key === "ticker"} dir={dir}>Holding</Th>
                <Th>Last 90 days</Th>
                <Th right onClick={() => by("price")} active={key === "price"} dir={dir}>Price</Th>
                <Th right onClick={() => by("day_pnl")} active={key === "day_pnl"} dir={dir}>Today</Th>
                <Th right onClick={() => by("mv")} active={key === "mv"} dir={dir}>Value</Th>
                <Th onClick={() => by("weight")} active={key === "weight"} dir={dir}>Weight</Th>
                <Th right onClick={() => by("unrealized")} active={key === "unrealized"} dir={dir}>Unrealized</Th>
                <Th right onClick={() => by("income")} active={key === "income"} dir={dir}>Income</Th>
                <Th right onClick={() => by("total_pnl")} active={key === "total_pnl"} dir={dir}>Total P&L</Th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((x, i) => (
                <motion.tr key={x.ticker} layout="position" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i * 0.03, 0.5), duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                  onClick={() => open(x.ticker)} className="cursor-pointer border-b hairline transition-colors hover:bg-raised/60"
                  tabIndex={0} onKeyDown={(e) => e.key === "Enter" && open(x.ticker)}>
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-ink">{x.kind === "Bond" ? x.name : x.ticker}</div>
                    <div className="text-xs text-faint">{x.kind === "Bond" ? `${x.sector} bond` : x.name}</div>
                  </td>
                  <td className="px-3"><Sparkline data={x.spark} /></td>
                  <td className="px-3 text-right num">{num(x.price)}</td>
                  <td className="px-3 text-right"><Delta v={x.day_pnl} /><div className={`text-xs num ${tone(x.day_ret)}`}>{signedPct(x.day_ret)}</div></td>
                  <td className="px-3 text-right num text-ink">{money(x.mv)}</td>
                  <td className="w-32 px-3"><div className="mb-1 text-xs num text-muted">{pct(x.weight, 1)}</div><Bar value={x.weight} max={maxW} /></td>
                  <td className={`px-3 text-right num ${tone(x.unrealized)}`}>{signedMoney(x.unrealized)}<div className="text-xs opacity-80">{signedPct(x.unrealized_pct, 1)}</div></td>
                  <td className="px-3 text-right num text-muted">{money(x.income)}</td>
                  <td className={`px-3 text-right num font-medium ${tone(x.total_pnl)}`}>{signedMoney(x.total_pnl)}</td>
                </motion.tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      {pf.closed.length > 0 && (
        <Panel title="Closed positions" takeaway={`Positions that were sold or matured still count toward lifetime profit. Together they produced ${signedMoney(pf.closed.reduce((s, c) => s + c.total_pnl, 0))}.`}>
          <div className="flex flex-wrap gap-2">
            {pf.closed.map((c) => (
              <button key={c.ticker} onClick={() => open(c.ticker)} className="rounded-lg border hairline px-3 py-2 text-left text-sm hover:bg-raised">
                <div className="text-ink">{c.kind === "Bond" ? c.name : c.ticker}</div>
                <div className={`num text-xs ${tone(c.total_pnl)}`}>{signedMoney(c.total_pnl)} realized and income</div>
              </button>
            ))}
          </div>
        </Panel>
      )}

      <Drawer open={!!h} onClose={() => open(null)} title={h ? <div><div className="display text-2xl text-ink">{h.kind === "Bond" ? h.name : h.ticker}</div><div className="text-xs text-muted">{h.kind === "Bond" ? h.sector : h.name} in {pf.name}</div></div> : null}>
        {h && <HoldingDetail pf={pf} h={h} />}
      </Drawer>
    </div>
  );
}

function HoldingDetail({ pf, h }: { pf: Portfolio; h: Holding }) {
  const { data: m } = useData<Market>("market.json");
  const { data: ai } = useData<AI>("ai.json");
  const note = ai?.reviews[pf.id]?.holding_notes?.[h.ticker];
  const pnl = pf.holding_pnl[h.ticker] || [];
  const firstIdx = Math.max(0, pnl.findIndex((v) => v !== 0 && v != null) - 1);
  const pnlDates = pf.series.dates.slice(firstIdx);
  const pnlVals = pnl.slice(firstIdx);

  const priceOpt = useCallback(
    (p: Palette) => {
      let dates: string[] = [];
      let vals: (number | null)[] = [];
      if (m && m.close[h.ticker]) {
        const i0 = Math.max(0, m.dates.length - 252);
        dates = m.dates.slice(i0);
        vals = m.close[h.ticker].slice(i0);
      } else {
        dates = pf.series.dates.slice(-h.spark.length);
        vals = h.spark;
      }
      const lots = (h.lots || []).filter((l) => l[0] >= dates[0]);
      return {
        tooltip: { formatter: (ps: any[]) => `${shortDate(ps[0].axisValue)}<br/><b>${num(ps[0].value)}</b>` },
        xAxis: { type: "category", data: dates, boundaryGap: false, ...axisX(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: string) => shortDate(v) } }) },
        yAxis: { type: "value", scale: true, ...axisY(p) },
        series: [
          {
            type: "line", data: vals, showSymbol: false, lineStyle: { width: 2, color: p.series[0] }, itemStyle: { color: p.series[0] },
            markLine: h.avg_cost ? { symbol: "none", silent: true, label: { color: p.muted, fontSize: 10, formatter: "Average cost" }, lineStyle: { color: p.accent, type: "dashed" }, data: [{ yAxis: h.avg_cost }] } : undefined,
            markPoint: lots.length ? { symbol: "circle", symbolSize: 8, itemStyle: { color: p.accent, borderColor: p.surface, borderWidth: 2 }, label: { show: false },
              data: lots.slice(-24).map((l) => ({ coord: [l[0], l[2]], value: "Buy" })) } : undefined,
          },
        ],
      };
    },
    [m, h, pf],
  );

  const pnlOpt = useCallback(
    (p: Palette) => ({
      tooltip: { formatter: (ps: any[]) => `${shortDate(ps[0].axisValue)}<br/><b>${signedMoney(ps[0].value)}</b>` },
      xAxis: { type: "category", data: pnlDates, boundaryGap: false, ...axisX(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: string) => v.slice(0, 7) } }) },
      yAxis: { type: "value", ...axisY(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: number) => signedMoney(v) } }) },
      series: (() => {
        const c = ((pnlVals[pnlVals.length - 1] as number) ?? 0) >= 0 ? p.gain : p.loss;
        return [{ type: "line", data: pnlVals, showSymbol: false, lineStyle: { width: 1.5, color: c }, itemStyle: { color: c }, areaStyle: { color: c, opacity: 0.15 } }];
      })(),
    }),
    [pnlDates, pnlVals],
  );

  const lotsRows = (h.lots || []).map((l) => ({ opened: l[0], qty: l[1], cost: l[2], value: l[1] * h.price, gain: l[1] * (h.price - l[2]) }));
  const longTerm = lotsRows.filter((l) => (Date.now() - new Date(l.opened).getTime()) / 864e5 > 365);
  return (
    <div className="grid gap-6">
      <div className="grid grid-cols-3 gap-4">
        <div><div className="text-xs text-muted">Value</div><div className="display text-xl num">{money(h.mv)}</div></div>
        <div><div className="text-xs text-muted">Quantity</div><div className="display text-xl num">{num(h.qty, h.kind === "Bond" ? 0 : 2)}{h.kind === "Bond" ? " units" : ""}</div></div>
        <div><div className="text-xs text-muted">Average cost</div><div className="display text-xl num">{h.avg_cost ? num(h.avg_cost) : "n/a"}</div></div>
        <div><div className="text-xs text-muted">Unrealized</div><div className={`display text-xl num ${tone(h.unrealized)}`}>{signedMoney(h.unrealized)}</div></div>
        <div><div className="text-xs text-muted">Realized</div><div className={`display text-xl num ${tone(h.realized)}`}>{signedMoney(h.realized)}</div></div>
        <div><div className="text-xs text-muted">Income received</div><div className="display text-xl num">{money(h.income)}</div></div>
      </div>
      {note && (
        <div className="rounded-xl border hairline bg-raised/60 p-4 text-sm leading-relaxed text-ink">
          <div className="mb-1 flex items-center gap-1.5 text-xs text-accent"><Sparkles size={13} /> AI note</div>
          {note}
        </div>
      )}
      <div>
        <div className="mb-1 text-sm text-ink">Price over the last year</div>
        <div className="mb-2 text-xs text-muted">The dashed line is your average cost. Dots mark purchases.</div>
        <Chart option={priceOpt} height={220} ariaLabel={`Price history for ${h.ticker}`} />
      </div>
      <div>
        <div className="mb-1 text-sm text-ink">Lifetime profit on this position</div>
        <div className="mb-2 text-xs text-muted">Unrealized gain, realized gain and income added together, day by day since the first purchase.</div>
        <Chart option={pnlOpt} height={180} ariaLabel={`Profit history for ${h.ticker}`} />
      </div>
      {lotsRows.length > 0 && (
        <div>
          <div className="mb-1 text-sm text-ink">Tax lots, first in first out</div>
          <div className="mb-2 text-xs text-muted">{lotsRows.length} open lots. {longTerm.length} are older than a year and would count as long term if sold.</div>
          <div className="max-h-64 overflow-auto rounded-lg border hairline scroll-thin">
            <table className="w-full text-xs num">
              <thead><tr><Th>Opened</Th><Th right>Quantity</Th><Th right>Cost</Th><Th right>Value</Th><Th right>Gain</Th></tr></thead>
              <tbody>
                {lotsRows.slice().reverse().map((l, i) => (
                  <tr key={i} className="border-t hairline"><td className="px-3 py-1.5">{l.opened}</td><td className="px-3 text-right">{num(l.qty, 4)}</td><td className="px-3 text-right">{num(l.cost)}</td><td className="px-3 text-right">{money(l.value)}</td><td className={`px-3 text-right ${tone(l.gain)}`}>{signedMoney(l.gain)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

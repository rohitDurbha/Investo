import { useCallback, useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import Chart, { axisX, axisY } from "../components/Chart";
import { Delta, Panel, Segmented, Stat } from "../components/ui";
import { useData, type AI, type Portfolio } from "../lib/data";
import { compact, money, pct, shortDate, signedMoney, signedPct } from "../lib/format";
import { RANGES, rangeStart, rangeWords, type RangeKey } from "../lib/range";
import type { Palette } from "../lib/theme";

export default function Overview({ pf }: { pf: Portfolio }) {
  const [range, setRange] = useState<RangeKey>("1Y");
  const { data: ai } = useData<AI>("ai.json");
  const s = pf.series;
  const i0 = rangeStart(s.dates, range);
  const dates = s.dates.slice(i0);
  const nav = s.nav.slice(i0) as number[];
  const dep = s.deposits.slice(i0) as number[];
  const added = dep[dep.length - 1] - dep[0];
  const gain = nav[nav.length - 1] - nav[0] - added;
  const twr = (s.twr[s.twr.length - 1]! / s.twr[i0]!) - 1;
  const bench = (s.bench[s.bench.length - 1]! / s.bench[i0]!) - 1;
  const m = pf.metrics.ALL;

  const valueOpt = useCallback(
    (p: Palette) => ({
      tooltip: {
        formatter: (ps: any[]) =>
          `<div style="font-size:11px;opacity:.7">${shortDate(ps[0].axisValue)}</div>` +
          ps.map((x) => `<div>${x.marker} ${x.seriesName} <b>${money(x.value)}</b></div>`).join(""),
      },
      legend: { show: true, top: 0, right: 0, textStyle: { color: p.muted, fontSize: 11 }, icon: "roundRect", itemWidth: 10, itemHeight: 3 },
      grid: { top: 30 },
      xAxis: { type: "category", data: dates, boundaryGap: false, ...axisX(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: string) => shortDate(v) } }) },
      yAxis: { type: "value", scale: true, ...axisY(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: number) => compact(v) } }) },
      series: [
        {
          name: "Portfolio value",
          type: "line",
          data: nav,
          showSymbol: false,
          smooth: 0.15,
          lineStyle: { width: 2, color: p.accent },
          itemStyle: { color: p.accent },
          areaStyle: {
            color: {
              type: "linear", x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [{ offset: 0, color: p.accent + "40" }, { offset: 1, color: p.accent + "00" }],
            },
          },
        },
        { name: "Money put in", type: "line", step: "end", data: dep, showSymbol: false, lineStyle: { width: 1.5, color: p.faint, type: "dashed" }, itemStyle: { color: p.faint } },
      ],
    }),
    [dates, nav, dep],
  );

  const perfOpt = useCallback(
    (p: Palette) => {
      const base = s.twr[i0]!;
      const bb = s.bench[i0]!;
      const a = s.twr.slice(i0).map((v) => +(((v as number) / base) * 100).toFixed(2));
      const b = s.bench.slice(i0).map((v) => +(((v as number) / bb) * 100).toFixed(2));
      return {
        tooltip: {
          formatter: (ps: any[]) =>
            `<div style="font-size:11px;opacity:.7">${shortDate(ps[0].axisValue)}</div>` +
            ps.map((x) => `<div>${x.marker} ${x.seriesName} <b>${signedPct(x.value / 100 - 1)}</b></div>`).join(""),
        },
        legend: { top: 0, right: 0, textStyle: { color: p.muted, fontSize: 11 }, icon: "roundRect", itemWidth: 10, itemHeight: 3 },
        grid: { top: 30, right: 56 },
        xAxis: { type: "category", data: dates, boundaryGap: false, ...axisX(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: string) => shortDate(v) } }) },
        yAxis: { type: "value", scale: true, ...axisY(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: number) => signedPct(v / 100 - 1, 0) } }) },
        series: [
          { name: pf.name, type: "line", data: a, showSymbol: false, lineStyle: { width: 2, color: p.series[0] }, itemStyle: { color: p.series[0] },
            endLabel: { show: true, color: p.ink, fontSize: 11, formatter: (x: any) => signedPct(x.value / 100 - 1, 1) } },
          { name: `Benchmark (${pf.benchmark})`, type: "line", data: b, showSymbol: false, lineStyle: { width: 2, color: p.series[1] }, itemStyle: { color: p.series[1] },
            endLabel: { show: true, color: p.muted, fontSize: 11, formatter: (x: any) => signedPct(x.value / 100 - 1, 1) } },
        ],
      };
    },
    [dates, s, i0, pf.name, pf.benchmark],
  );

  const movers = useMemo(() => [...pf.holdings].sort((a, b) => b.day_pnl - a.day_pnl), [pf]);
  const review = ai?.reviews[pf.id];
  const byClass = pf.allocation.asset_class;
  const rawAlloc = byClass.filter((a) => a.name !== "Cash").length <= 1 ? pf.allocation.sector : byClass;
  // six series colors at most, the rest fold into Other so a color never repeats
  const alloc = rawAlloc.length <= 6 ? rawAlloc : [...rawAlloc.slice(0, 5), rawAlloc.slice(5).reduce((o, a) => ({ name: "Other", value: o.value + a.value, weight: o.weight + a.weight }), { name: "Other", value: 0, weight: 0 })];

  return (
    <div className="grid gap-5">
      <div className="panel grid grid-cols-2 gap-6 p-5 lg:grid-cols-4">
        <Stat label="Total profit" value={signedMoney(pf.summary.total_pnl)} sub={`on ${money(pf.summary.deposits)} contributed since ${pf.start.slice(0, 4)}`} />
        <Stat label="Time weighted return" value={signedPct(pf.summary.twr, 1)} sub={`${signedPct(m.ann_return, 1)} a year, the manager's skill measure`} />
        <Stat label="Money weighted return" value={pf.summary.mwr == null ? "n/a" : signedPct(pf.summary.mwr, 1)} sub="a year, your actual experience with cash flows" />
        <Stat label="Income in the last year" value={money(pf.summary.income_ttm)} sub={`${pct(pf.summary.yield_ttm, 2)} yield from dividends, coupons and interest`} />
      </div>

      <Panel
        title="Value and money put in"
        takeaway={
          <>
            Over {rangeWords[range]} the portfolio moved from {money(nav[0])} to {money(nav[nav.length - 1])}.
            {added > 0 ? ` Contributions added ${money(added)}, so markets` : " Markets"} account for{" "}
            <span className={gain >= 0 ? "text-gain" : "text-loss"}>{signedMoney(gain)}</span> of the change.
          </>
        }
        actions={<Segmented options={RANGES} value={range} onChange={setRange} label="Date range" />}
        table={
          <table className="w-full text-sm num">
            <thead><tr className="text-muted text-xs"><th className="text-left p-2">Date</th><th className="text-right p-2">Value</th><th className="text-right p-2">Put in</th></tr></thead>
            <tbody>{dates.filter((_, i) => i % 5 === 0 || i === dates.length - 1).map((d) => { const k = dates.indexOf(d); return <tr key={d} className="border-t hairline"><td className="p-2">{d}</td><td className="p-2 text-right">{money(nav[k])}</td><td className="p-2 text-right">{money(dep[k])}</td></tr>; })}</tbody>
          </table>
        }
      >
        <Chart option={valueOpt} height={300} ariaLabel="Portfolio value over time against money contributed" />
      </Panel>

      <div className="grid gap-5 lg:grid-cols-5">
        <Panel
          className="lg:col-span-3"
          title="Return against the benchmark"
          takeaway={
            <>
              Time weighted, the portfolio returned {signedPct(twr, 1)} over {rangeWords[range]} against {signedPct(bench, 1)} for {pf.benchmark},{" "}
              {twr >= bench ? "ahead" : "behind"} by {pct(Math.abs(twr - bench), 1)}.
            </>
          }
        >
          <Chart option={perfOpt} height={260} ariaLabel="Cumulative return compared with the benchmark" />
        </Panel>
        <Panel className="lg:col-span-2" title="What it holds" takeaway={`${rawAlloc === byClass ? "" : "By sector, "}${alloc[0]?.name} is ${pct(alloc[0]?.weight, 0)} of the portfolio across ${pf.summary.positions} positions, with ${pct(pf.summary.cash / pf.summary.nav, 1)} in cash.`}>
          <div className="flex h-3 w-full overflow-hidden rounded-full" aria-hidden>
            {alloc.map((a, i) => (
              <div key={a.name} style={{ width: `${a.weight * 100}%`, background: `var(--s${(i % 6) + 1})` }} className="h-full border-r-2 border-surface last:border-r-0" />
            ))}
          </div>
          <ul className="mt-4 grid gap-2 text-sm">
            {alloc.map((a, i) => (
              <li key={a.name} className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 text-ink"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: `var(--s${(i % 6) + 1})` }} />{a.name}</span>
                <span className="num text-muted">{money(a.value)} <span className="ml-2 inline-block w-12 text-right text-ink">{pct(a.weight, 1)}</span></span>
              </li>
            ))}
          </ul>
          <div className="mt-5 border-t hairline pt-4">
            <div className="mb-2 text-xs text-muted">Moved the most on the last close</div>
            <ul className="grid gap-1.5 text-sm">
              {[...movers.slice(0, 3), ...movers.slice(-2).reverse()].filter((h, i, arr) => arr.findIndex((x) => x.ticker === h.ticker) === i).map((h) => (
                <li key={h.ticker} className="flex items-center justify-between">
                  <a href={`#/p/${pf.id}/holdings?t=${encodeURIComponent(h.ticker)}`} className="text-ink hover:text-accent">{h.ticker}<span className="ml-2 text-xs text-faint">{h.name}</span></a>
                  <Delta v={h.day_pnl} pctV={h.day_ret} />
                </li>
              ))}
            </ul>
          </div>
        </Panel>
      </div>

      {review && (
        <Panel
          title={<span className="inline-flex items-center gap-2"><Sparkles size={15} className="text-accent" /> AI review of this portfolio</span>}
          takeaway={<span>Written today by <span className="text-ink">{review.model === "rules" ? "the rule based fallback" : review.model}</span> from the numbers on this page. It describes a demo portfolio and is not advice.</span>}
        >
          <p className="max-w-[78ch] text-[15px] leading-relaxed text-ink">{review.summary}</p>
          <div className="mt-5 grid gap-5 md:grid-cols-3">
            {([["Working well", review.strengths], ["Worth watching", review.risks], ["Questions to explore", review.ideas]] as const).map(([t, items]) => (
              <div key={t}>
                <div className="mb-2 text-xs text-muted">{t}</div>
                <ul className="grid gap-2 text-sm leading-relaxed text-ink/90">
                  {(items || []).map((x, i) => <li key={i} className="border-l-2 border-line pl-3">{x}</li>)}
                </ul>
              </div>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
}

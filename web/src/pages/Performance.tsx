import { Roll } from "../components/motion";
import { useCallback, useMemo, useState } from "react";
import Chart, { axisX, axisY } from "../components/Chart";
import { Panel, Segmented } from "../components/ui";
import type { Portfolio } from "../lib/data";
import { compact, money, monthName, pct, shortDate, signedMoney, signedPct, tone } from "../lib/format";
import { RANGES, rangeStart, rangeWords, type RangeKey } from "../lib/range";
import type { Palette } from "../lib/theme";

export default function Performance({ pf }: { pf: Portfolio }) {
  const [range, setRange] = useState<RangeKey>("1Y");
  const [heat, setHeat] = useState<"abs" | "excess">("abs");
  const s = pf.series;
  const i0 = rangeStart(s.dates, range);
  const last = s.dates.length - 1;
  const total = (s.pnl.slice(i0 + 1) as number[]).reduce((a, b) => a + b, 0);

  const attribution = useMemo(() => {
    const rows = Object.entries(pf.holding_pnl).map(([t, arr]) => ({ ticker: t, pnl: (arr[last] ?? 0) - (arr[i0] ?? 0) }));
    const explained = rows.reduce((a, r) => a + r.pnl, 0);
    rows.push({ ticker: "Cash interest", pnl: total - explained });
    return rows.filter((r) => Math.abs(r.pnl) >= 1).sort((a, b) => b.pnl - a.pnl);
  }, [pf, i0, last, total]);

  const startMonth = s.dates[i0].slice(0, 7);
  const inc = pf.income_monthly.filter((m) => m.month > startMonth || (range === "ALL" && m.month >= startMonth));
  const incSum = inc.reduce((a, m) => ({ d: a.d + m.dividend, c: a.c + m.coupon, i: a.i + m.interest }), { d: 0, c: 0, i: 0 });
  const priceChange = total - incSum.d - incSum.c - incSum.i;

  const labelOf = (t: string) => pf.holdings.find((h) => h.ticker === t)?.kind === "Bond" || pf.closed.find((h) => h.ticker === t)?.kind === "Bond" ? t : t;

  const attrOpt = useCallback(
    (p: Palette) => {
      const rows = [...attribution].reverse();
      return {
        tooltip: { trigger: "item", formatter: (x: any) => `${x.name}<br/><b>${signedMoney(x.value)}</b>` },
        grid: { left: 8, right: 60, top: 4, bottom: 4 },
        xAxis: { type: "value", ...axisY(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: number) => compact(v) } }) },
        yAxis: { type: "category", data: rows.map((r) => labelOf(r.ticker)), ...axisX(p, { axisLabel: { color: p.muted, fontSize: 11 } }) },
        series: [
          {
            type: "bar", barMaxWidth: 14, data: rows.map((r) => ({ value: Math.round(r.pnl), itemStyle: { color: r.pnl >= 0 ? p.gain : p.loss, borderRadius: r.pnl >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4] } })),
            label: { show: true, position: "right", color: p.muted, fontSize: 10, formatter: (x: any) => compact(x.value) },
          },
        ],
      };
    },
    [attribution],
  );

  const dailyOpt = useCallback(
    (p: Palette) => {
      const d = s.dates.slice(i0 + 1);
      const v = s.pnl.slice(i0 + 1) as number[];
      return {
        tooltip: { formatter: (ps: any[]) => `${shortDate(ps[0].axisValue)}<br/><b>${signedMoney(ps[0].value)}</b>` },
        xAxis: { type: "category", data: d, ...axisX(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (x: string) => shortDate(x) } }) },
        yAxis: { type: "value", ...axisY(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (x: number) => compact(x) } }) },
        dataZoom: d.length > 130 ? [{ type: "inside" }] : [],
        series: [{ type: "bar", barCategoryGap: "20%", data: v.map((x) => ({ value: Math.round(x), itemStyle: { color: x >= 0 ? p.gain : p.loss } })) }],
      };
    },
    [s, i0],
  );

  const years = Array.from(new Set(pf.monthly.map((m) => m.year)));
  const bm = new Map(pf.bench_monthly.map((m) => [`${m.year}-${m.month}`, m.ret]));
  const heatOpt = useCallback(
    (p: Palette) => {
      const data = pf.monthly.map((m) => {
        const v = heat === "abs" ? m.ret : m.ret - (bm.get(`${m.year}-${m.month}`) ?? 0);
        return [m.month - 1, years.indexOf(m.year), +(v * 100).toFixed(2)];
      });
      const lim = Math.max(2, ...data.map((d) => Math.abs(d[2] as number)));
      return {
        tooltip: { trigger: "item", formatter: (x: any) => `${monthName(x.value[0] + 1)} ${years[x.value[1]]}<br/><b>${signedPct(x.value[2] / 100)}</b>${heat === "excess" ? " versus benchmark" : ""}` },
        grid: { left: 8, right: 8, top: 4, bottom: 4, containLabel: true },
        xAxis: { type: "category", data: Array.from({ length: 12 }, (_, i) => monthName(i + 1)), ...axisX(p, { axisLine: { show: false } }) },
        yAxis: { type: "category", data: years.map(String), inverse: true, ...axisX(p, { axisLine: { show: false } }) },
        visualMap: { show: false, min: -lim, max: lim, inRange: { color: [p.loss, p.mode === "dark" ? "#2a3446" : "#eef1f5", p.gain] } },
        series: [{ type: "heatmap", data, itemStyle: { borderColor: p.surface, borderWidth: 2, borderRadius: 4 },
          label: { show: true, fontSize: 10, color: p.ink, formatter: (x: any) => (x.value[2] > 0 ? "+" : "") + x.value[2].toFixed(1) } }],
      };
    },
    [pf, heat, years],
  );

  const incomeOpt = useCallback(
    (p: Palette) => {
      const rows = pf.income_monthly.slice(-36);
      const ser = [["Dividends", "dividend", p.series[0]], ["Coupons", "coupon", p.series[2]], ["Cash interest", "interest", p.series[3]]] as const;
      return {
        legend: { top: 0, right: 0, textStyle: { color: p.muted, fontSize: 11 }, icon: "roundRect", itemWidth: 10, itemHeight: 8 },
        grid: { top: 30 },
        tooltip: { formatter: (ps: any[]) => `${ps[0].axisValue}<br/>` + ps.filter((x) => x.value).map((x) => `${x.marker} ${x.seriesName} <b>${money(x.value)}</b>`).join("<br/>") },
        xAxis: { type: "category", data: rows.map((r) => r.month), ...axisX(p) },
        yAxis: { type: "value", ...axisY(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: number) => compact(v) } }) },
        series: ser
          .filter(([, k]) => rows.some((r) => (r as any)[k] > 0))
          .map(([name, k, c]) => ({ name, type: "bar", stack: "inc", data: rows.map((r) => +(r as any)[k].toFixed(2)), itemStyle: { color: c, borderColor: p.surface, borderWidth: 1 }, barMaxWidth: 18 })),
      };
    },
    [pf],
  );

  const top = attribution.filter((r) => r.ticker !== "Cash interest")[0];
  const bottom = [...attribution].filter((r) => r.ticker !== "Cash interest").pop();
  const incTotal12 = pf.income_monthly.slice(-12).reduce((a, m) => a + m.dividend + m.coupon + m.interest, 0);
  const realized = Object.entries(pf.realized_by_year).sort();

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[70ch] text-sm text-muted">
          Profit over {rangeWords[range]} was <span className={tone(total)}>{signedMoney(total)}</span>. Price changes made up{" "}
          {signedMoney(priceChange)} and income added {money(incSum.d + incSum.c + incSum.i)}.
        </p>
        <Segmented options={RANGES} value={range} onChange={setRange} label="Date range" />
      </div>

      <div className="panel grid grid-cols-2 gap-5 p-5 md:grid-cols-4">
        {[["Price change", priceChange], ["Dividends", incSum.d], ["Coupons", incSum.c], ["Cash interest", incSum.i]].map(([l, v]) => (
          <div key={l as string}>
            <div className="text-xs text-muted">{l}</div>
            <div className={`display mt-1 text-2xl num ${tone(v as number)}`}><Roll text={signedMoney(v as number)} /></div>
            <div className="mt-1 text-xs text-faint num">{pct(total ? (v as number) / total : 0, 0)} of profit</div>
          </div>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel
          title="Where the profit came from"
          takeaway={top && bottom ? <>{labelOf(top.ticker)} added the most at {signedMoney(top.pnl)} while {labelOf(bottom.ticker)} {bottom.pnl < 0 ? `cost ${money(Math.abs(bottom.pnl))}` : `added the least at ${signedMoney(bottom.pnl)}`}. Sold positions are included for the part of the period they were held.</> : null}
          table={<table className="w-full text-sm num"><tbody>{attribution.map((r) => <tr key={r.ticker} className="border-t hairline"><td className="p-2">{r.ticker}</td><td className={`p-2 text-right ${tone(r.pnl)}`}>{signedMoney(r.pnl)}</td></tr>)}</tbody></table>}
        >
          <Chart option={attrOpt} height={Math.max(220, attribution.length * 22)} ariaLabel="Profit contribution by holding" />
        </Panel>
        <Panel title="Daily profit and loss" takeaway={`The best day in this window made ${signedMoney(Math.max(...(s.pnl.slice(i0 + 1) as number[])))} and the worst lost ${money(Math.abs(Math.min(...(s.pnl.slice(i0 + 1) as number[]))))}. Scroll on the chart to zoom.`}>
          <Chart option={dailyOpt} height={Math.max(220, attribution.length * 22)} ariaLabel="Daily profit and loss bars" />
        </Panel>
      </div>

      <Panel
        title="Monthly returns"
        takeaway={heat === "abs" ? `Time weighted return for each calendar month. ${pf.monthly.filter((m) => m.ret > 0).length} of ${pf.monthly.length} months were positive.` : `Each month's return minus ${pf.benchmark}. Positive cells beat the benchmark.`}
        actions={<Segmented options={[{ value: "abs", label: "Return" }, { value: "excess", label: "Versus benchmark" }]} value={heat} onChange={setHeat} label="Heatmap measure" />}
      >
        <Chart option={heatOpt} height={60 + years.length * 38} ariaLabel="Monthly return heatmap" />
      </Panel>

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel className="lg:col-span-2" title="Income received" takeaway={`The last twelve months brought in ${money(incTotal12)} of cash income.`}>
          <Chart option={incomeOpt} height={240} ariaLabel="Monthly income by type" />
        </Panel>
        <Panel title="Realized gains by year" takeaway="Gains locked in by sales and maturities, measured against first in first out cost.">
          <ul className="grid gap-2 text-sm">
            {realized.length === 0 && <li className="text-muted">Nothing has been sold yet.</li>}
            {realized.map(([y, v]) => (
              <li key={y} className="flex items-center justify-between border-b hairline pb-2"><span className="text-ink">{y}</span><span className={`num ${tone(v)}`}>{signedMoney(v)}</span></li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel title="Performance by period" takeaway="All returns are time weighted, so contributions do not distort them. Risk numbers use daily returns.">
        <div className="overflow-x-auto scroll-thin">
          <table className="w-full min-w-[720px] text-sm num">
            <thead><tr className="text-xs text-muted">{["Period", "Return", pf.benchmark, "Difference", "Profit", "Volatility", "Sharpe", "Worst drawdown"].map((h, i) => <th key={h} className={`px-3 py-2 font-normal ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
            <tbody>
              {["1M", "3M", "YTD", "1Y", "3Y", "ALL"].filter((k) => pf.metrics[k]?.days).map((k) => {
                const m = pf.metrics[k];
                return (
                  <tr key={k} className="border-t hairline">
                    <td className="px-3 py-2 text-ink">{k === "ALL" ? "Since start" : k}</td>
                    <td className={`px-3 text-right ${tone(m.total_return)}`}>{signedPct(m.total_return, 1)}</td>
                    <td className="px-3 text-right text-muted">{signedPct(m.bench_total, 1)}</td>
                    <td className={`px-3 text-right ${tone(m.excess)}`}>{signedPct(m.excess, 1)}</td>
                    <td className={`px-3 text-right ${tone(m.pnl)}`}>{signedMoney(m.pnl)}</td>
                    <td className="px-3 text-right">{pct(m.volatility, 1)}</td>
                    <td className="px-3 text-right">{m.sharpe.toFixed(2)}</td>
                    <td className="px-3 text-right text-loss">{pct(m.max_drawdown, 1)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

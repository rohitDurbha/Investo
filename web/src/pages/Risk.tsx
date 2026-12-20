import { Roll } from "../components/motion";
import { useCallback, useEffect, useMemo, useState } from "react";
import Chart, { axisX, axisY } from "../components/Chart";
import { Panel, Segmented } from "../components/ui";
import type { Portfolio } from "../lib/data";
import { compact, money, niceDate, pct, shortDate, signedMoney, signedPct, tone } from "../lib/format";
import { compute } from "../lib/worker";
import type { Palette } from "../lib/theme";

const EPISODES = [
  { name: "2022 bear market", from: "2022-01-03", to: "2022-10-12", note: "Inflation and the fastest rate hikes in forty years hit stocks and bonds together" },
  { name: "Regional bank stress", from: "2023-03-08", to: "2023-03-13", note: "Silicon Valley Bank failed and Treasury yields fell sharply" },
  { name: "Yen carry unwind", from: "2024-07-16", to: "2024-08-05", note: "A sudden yen rally forced leveraged traders to sell" },
  { name: "Tariff sell off", from: "2025-02-19", to: "2025-04-08", note: "New tariff announcements drove a fast drop in equities" },
];

export default function Risk({ pf }: { pf: Portfolio }) {
  const m = pf.metrics["1Y"];
  const nav = pf.summary.nav;
  const s = pf.series;
  const daily = useMemo(() => s.twr.map((v, i) => (i ? (v as number) / (s.twr[i - 1] as number) - 1 : 0)), [s]);
  const bdaily = useMemo(() => s.bench.map((v, i) => (i ? (v as number) / (s.bench[i - 1] as number) - 1 : 0)), [s]);

  const cards = [
    { l: "Volatility", v: pct(m.volatility, 1), d: "How much the value swings in a typical year." },
    { l: "Sharpe ratio", v: m.sharpe.toFixed(2), d: "Return earned for each unit of risk, above cash." },
    { l: "Sortino ratio", v: m.sortino.toFixed(2), d: "Like Sharpe, but only counts the down days." },
    { l: `Beta to ${pf.benchmark}`, v: m.beta.toFixed(2), d: "A beta of 1.2 means about 1.2% for every 1% the benchmark moves." },
    { l: "Worst drawdown", v: pct(m.max_drawdown, 1), d: m.dd_peak ? `From ${shortDate(m.dd_peak)} to ${shortDate(m.dd_trough!)}.` : "" },
    { l: "One day VaR at 95%", v: money(m.var95 * nav), d: "On 19 days out of 20 the loss was smaller than this." },
    { l: "Expected shortfall", v: money(m.cvar95 * nav), d: "The average loss on the worst 1 in 20 days." },
    { l: "Tracking error", v: pct(m.tracking_error, 1), d: "How far returns wander from the benchmark in a year." },
  ];

  const ddOpt = useCallback(
    (p: Palette) => ({
      tooltip: { formatter: (ps: any[]) => `${shortDate(ps[0].axisValue)}<br/><b>${pct(ps[0].value, 1)}</b> below the high` },
      xAxis: { type: "category", data: s.dates, boundaryGap: false, ...axisX(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: string) => v.slice(0, 7) } }) },
      yAxis: { type: "value", max: 0, ...axisY(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: number) => pct(v, 0) } }) },
      series: [{ type: "line", data: s.drawdown, showSymbol: false, lineStyle: { width: 1.5, color: p.loss }, itemStyle: { color: p.loss }, areaStyle: { color: p.loss, opacity: 0.18 } }],
    }),
    [s],
  );

  const histOpt = useCallback(
    (p: Palette) => {
      const r = daily.slice(-252);
      const bins = 40;
      const lo = Math.min(...r);
      const hi = Math.max(...r);
      const w = (hi - lo) / bins || 1;
      const counts = new Array(bins).fill(0);
      r.forEach((x) => counts[Math.min(bins - 1, Math.floor((x - lo) / w))]++);
      const centers = counts.map((_, i) => lo + w * (i + 0.5));
      return {
        tooltip: { formatter: (ps: any[]) => `${signedPct(centers[ps[0].dataIndex])}<br/><b>${ps[0].value}</b> days` },
        xAxis: { type: "category", data: centers.map((c) => signedPct(c, 1)), ...axisX(p) },
        yAxis: { type: "value", ...axisY(p) },
        series: [
          {
            type: "bar", barCategoryGap: "8%",
            data: counts.map((c, i) => ({ value: c, itemStyle: { color: centers[i] < -m.var95 ? p.loss : p.series[0], borderRadius: [3, 3, 0, 0] } })),
          },
        ],
      };
    },
    [daily, m.var95],
  );

  const rcOpt = useCallback(
    (p: Palette) => {
      const rows = [...(pf.risk.contrib || [])].sort((a, b) => b.risk_share - a.risk_share).slice(0, 14);
      return {
        legend: { top: 0, right: 0, textStyle: { color: p.muted, fontSize: 11 }, icon: "roundRect", itemWidth: 10, itemHeight: 8 },
        grid: { top: 30 },
        tooltip: { formatter: (ps: any[]) => `${ps[0].axisValue}<br/>` + ps.map((x) => `${x.marker} ${x.seriesName} <b>${pct(x.value, 1)}</b>`).join("<br/>") },
        xAxis: { type: "category", data: rows.map((r) => r.ticker), ...axisX(p, { axisLabel: { color: p.muted, fontSize: 11, interval: 0, rotate: rows.length > 10 ? 40 : 0 } }) },
        yAxis: { type: "value", ...axisY(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: number) => pct(v, 0) } }) },
        series: [
          { name: "Share of value", type: "bar", data: rows.map((r) => r.weight), itemStyle: { color: p.series[0], borderRadius: [4, 4, 0, 0] }, barGap: "12%", barMaxWidth: 16 },
          { name: "Share of risk", type: "bar", data: rows.map((r) => r.risk_share), itemStyle: { color: p.series[1], borderRadius: [4, 4, 0, 0] }, barMaxWidth: 16 },
        ],
      };
    },
    [pf],
  );

  const corrOpt = useCallback(
    (p: Palette) => {
      const t = pf.risk.tickers || [];
      const data: number[][] = [];
      (pf.risk.corr || []).forEach((row, i) => row.forEach((v, j) => data.push([j, i, v])));
      return {
        tooltip: { trigger: "item", formatter: (x: any) => `${t[x.value[1]]} and ${t[x.value[0]]}<br/>correlation <b>${x.value[2].toFixed(2)}</b>` },
        grid: { left: 8, right: 8, top: 4, bottom: 4, containLabel: true },
        xAxis: { type: "category", data: t, ...axisX(p, { axisLine: { show: false }, axisLabel: { color: p.faint, fontSize: 10, interval: 0, rotate: 50 } }) },
        yAxis: { type: "category", data: t, inverse: true, ...axisX(p, { axisLine: { show: false }, axisLabel: { color: p.faint, fontSize: 10, interval: 0 } }) },
        visualMap: { show: false, min: -1, max: 1, inRange: { color: [p.series[0], p.mode === "dark" ? "#2a3446" : "#eef1f5", p.loss] } },
        series: [{ type: "heatmap", data, itemStyle: { borderColor: p.surface, borderWidth: 1 } }],
      };
    },
    [pf],
  );

  const episodes = EPISODES.map((e) => {
    const a = s.dates.findIndex((d) => d >= e.from);
    let b = s.dates.findIndex((d) => d >= e.to);
    if (b < 0) b = s.dates.length - 1;
    if (a <= 0 || b <= a) return { ...e, ok: false, port: 0, bench: 0 };
    return { ...e, ok: true, port: (s.twr[b] as number) / (s.twr[a] as number) - 1, bench: (s.bench[b] as number) / (s.bench[a] as number) - 1 };
  });

  const worstPair = useMemo(() => {
    const t = pf.risk.tickers || [];
    let best = { a: "", b: "", v: -2 };
    (pf.risk.corr || []).forEach((row, i) => row.forEach((v, j) => { if (j > i && v > best.v) best = { a: t[i], b: t[j], v }; }));
    return best;
  }, [pf]);
  const topRisk = [...(pf.risk.contrib || [])].sort((a, b) => b.risk_share - a.risk_share)[0];

  return (
    <div className="grid gap-5">
      <div className="panel grid grid-cols-2 gap-x-6 gap-y-5 p-5 md:grid-cols-4">
        {cards.map((c) => (
          <div key={c.l}>
            <div className="text-xs text-muted">{c.l}</div>
            <div className="display mt-1 text-xl num text-ink sm:text-2xl"><Roll text={c.v} /></div>
            <div className="mt-1 text-xs leading-snug text-faint">{c.d}</div>
          </div>
        ))}
      </div>
      <p className="-mt-2 text-xs text-faint">Figures use the last year of daily returns. VaR and shortfall are historical, scaled to today's value of {money(nav)}.</p>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Drawdown from the previous high" takeaway={`The deepest fall since the start was ${pct(pf.metrics.ALL.max_drawdown, 1)}, reached on ${pf.metrics.ALL.dd_trough ? niceDate(pf.metrics.ALL.dd_trough) : "n/a"}. Today the portfolio sits ${pct(Math.abs((s.drawdown[s.drawdown.length - 1] as number) || 0), 1)} below its high.`}>
          <Chart option={ddOpt} height={240} ariaLabel="Drawdown chart" />
        </Panel>
        <Panel title="How daily returns are spread" takeaway={`Over the last year ${pct(m.win_rate, 0)} of days were positive. Red bars mark days worse than the 95% VaR of ${signedPct(-m.var95)}.`}>
          <Chart option={histOpt} height={240} ariaLabel="Histogram of daily returns" />
        </Panel>
      </div>

      <Panel title="Replaying past market shocks" takeaway="How this exact portfolio behaved through recent stress episodes, measured from its own daily history.">
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          {episodes.map((e) => (
            <div key={e.name} className="rounded-xl border hairline bg-raised/50 p-4">
              <div className="text-sm text-ink">{e.name}</div>
              <div className="mt-0.5 text-xs text-faint">{shortDate(e.from)} to {shortDate(e.to)}, {e.from.slice(0, 4)}</div>
              {e.ok ? (
                <div className="mt-3 flex items-end justify-between">
                  <div><div className={`display text-2xl num ${tone(e.port)}`}>{signedPct(e.port, 1)}</div><div className="text-xs text-muted">portfolio</div></div>
                  <div className="text-right"><div className="num text-sm text-muted">{signedPct(e.bench, 1)}</div><div className="text-xs text-faint">{pf.benchmark}</div></div>
                </div>
              ) : (
                <div className="mt-3 text-xs text-muted">The portfolio did not exist yet.</div>
              )}
              <div className="mt-3 text-xs leading-snug text-faint">{e.note}</div>
            </div>
          ))}
        </div>
      </Panel>

      {pf.risk.contrib?.length > 1 && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel title="Share of value against share of risk" takeaway={topRisk ? `${topRisk.ticker} is ${pct(topRisk.weight, 0)} of the market priced holdings but drives ${pct(topRisk.risk_share, 0)} of the volatility. Bonds priced off the curve are left out.` : ""}>
            <Chart option={rcOpt} height={280} ariaLabel="Weight versus risk contribution" />
          </Panel>
          <Panel title="How holdings move together" takeaway={`Blue pairs move in opposite directions and red pairs move together. The closest pair is ${worstPair.a} and ${worstPair.b} at ${worstPair.v.toFixed(2)}.`}>
            <Chart option={corrOpt} height={280} ariaLabel="Correlation matrix" />
          </Panel>
        </div>
      )}

      <MonteCarlo pf={pf} daily={daily} />
    </div>
  );
}

function MonteCarlo({ pf, daily }: { pf: Portfolio; daily: number[] }) {
  const [years, setYears] = useState(10);
  const [monthly, setMonthly] = useState(pf.monthly_deposit || 0);
  const [res, setRes] = useState<any>(null);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      compute<any>("mc", { ret: daily, opts: { years, paths: 2000, start: pf.summary.nav, monthly, seed: pf.id.length * 97 } }).then((r) => live && setRes(r));
    }, 120);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [years, monthly, daily, pf]);

  const opt = useCallback(
    (p: Palette) => {
      if (!res) return { series: [] };
      const b = res.bands as { p5: number; p25: number; p50: number; p75: number; p95: number }[];
      const x = b.map((_, i) => (i % 12 === 0 ? `Year ${i / 12}` : `${Math.floor(i / 12)}y ${i % 12}m`));
      const band = (lo: keyof (typeof b)[0], hi: keyof (typeof b)[0], name: string, op: number) => [
        { name: name + "lo", type: "line", data: b.map((r) => r[lo]), stack: name, lineStyle: { opacity: 0 }, showSymbol: false, silent: true, tooltip: { show: false } },
        { name, type: "line", data: b.map((r) => r[hi] - r[lo]), stack: name, lineStyle: { opacity: 0 }, showSymbol: false, areaStyle: { color: p.accent, opacity: op }, silent: true },
      ];
      return {
        tooltip: {
          formatter: (ps: any[]) => {
            const i = ps[0].dataIndex;
            const r = b[i];
            return `${x[i]}<br/>Good case <b>${money(r.p95)}</b><br/>Middle <b>${money(r.p50)}</b><br/>Bad case <b>${money(r.p5)}</b>`;
          },
        },
        xAxis: { type: "category", data: x, boundaryGap: false, ...axisX(p, { axisLabel: { color: p.faint, fontSize: 11, interval: 11 } }) },
        yAxis: { type: "value", scale: true, ...axisY(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: number) => compact(v) } }) },
        series: [
          ...band("p5", "p95", "90% range", 0.12),
          ...band("p25", "p75", "Middle half", 0.22),
          { name: "Median", type: "line", data: b.map((r) => r.p50), showSymbol: false, lineStyle: { color: p.accent, width: 2 } },
          { name: "Money put in", type: "line", data: b.map((_, i) => pf.summary.nav + monthly * i), showSymbol: false, lineStyle: { color: p.faint, type: "dashed", width: 1 } },
        ],
      };
    },
    [res, monthly, pf],
  );

  const last = res?.bands?.[res.bands.length - 1];
  return (
    <Panel
      title="Where this portfolio could be heading"
      takeaway={
        last ? (
          <>
            2,000 simulated futures, built by resampling this portfolio's own monthly stretches of history. After {years} years the middle outcome is {money(last.p50)}, with a bad case near {money(last.p5)}.
            The chance of ending below the money put in is {pct(res.lossProb, 0)}. This is a statistical sketch, not a forecast.
          </>
        ) : (
          "Running the simulation in a background thread."
        )
      }
      actions={<Segmented options={[{ value: "5", label: "5y" }, { value: "10", label: "10y" }, { value: "20", label: "20y" }]} value={String(years)} onChange={(v) => setYears(Number(v))} label="Horizon" />}
    >
      <label className="mb-3 flex max-w-md items-center gap-3 text-xs text-muted">
        Monthly contribution
        <input type="range" min={0} max={10000} step={250} value={monthly} onChange={(e) => setMonthly(Number(e.target.value))} className="flex-1" />
        <span className="w-16 text-right num text-ink">{money(monthly)}</span>
      </label>
      <Chart option={opt} height={300} ariaLabel="Monte Carlo projection fan chart" />
    </Panel>
  );
}

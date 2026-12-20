import { Roll } from "../components/motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import Chart, { axisX, axisY } from "../components/Chart";
import { Panel, Segmented, Skeleton } from "../components/ui";
import { useData, type Curve, type Portfolio } from "../lib/data";
import { bp, compact, money, niceDate, num, pct, shortDate, signedMoney, signedPct, tone } from "../lib/format";
import { repriceBond } from "../lib/quant";
import type { Palette } from "../lib/theme";

export default function Bonds({ pf }: { pf: Portfolio }) {
  const { data: curve } = useData<Curve>("curve.json");
  const fi = pf.fixed_income;
  const has = fi.bonds.length + fi.funds.length > 0;
  return (
    <div className="grid gap-5">
      {has ? (
        <div className="panel grid grid-cols-2 gap-6 p-5 md:grid-cols-5">
          {[
            ["Bond sleeve", money(fi.sleeve_mv), `${pct(fi.sleeve_mv / pf.summary.nav, 0)} of the portfolio`],
            ["Sleeve duration", `${num(fi.sleeve_duration, 2)} yrs`, "price sensitivity of the bonds"],
            ["Portfolio duration", `${num(fi.portfolio_duration, 2)} yrs`, "the same, spread over everything"],
            ["DV01", money(fi.dv01), "lost for each 0.01% rise in yields"],
            ["Yield on bonds held", fi.sleeve_yield != null ? pct(fi.sleeve_yield / 100, 2) : "Funds only", fi.sleeve_yield != null ? "model yield to maturity" : "no individual bonds in this mix"],
          ].map(([l, v, d]) => (
            <div key={l}>
              <div className="text-xs text-muted">{l}</div>
              <div className="display mt-1 text-xl num text-ink sm:text-2xl"><Roll text={v} /></div>
              <div className="mt-1 text-xs text-faint">{d}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="panel p-5 text-sm text-muted">
          {pf.name} holds no bonds. The yield curve below still drives its cash interest, and the Income & Bonds portfolio shows the full bond toolkit.
        </div>
      )}

      {curve ? <CurveExplorer curve={curve} /> : <Skeleton h={380} />}

      {has && <RateShock pf={pf} />}

      {fi.bonds.length > 0 && (
        <Panel pad={false} title="Individual bonds" takeaway="Each bond is priced every day at the Treasury curve yield for its remaining maturity, plus a credit spread for corporates. Accrued interest uses Actual/Actual.">
          <div className="overflow-x-auto scroll-thin">
            <table className="w-full min-w-[960px] text-sm num">
              <thead>
                <tr className="text-xs text-muted">
                  {["Bond", "Rating", "Face", "Clean", "Accrued", "Yield", "Duration", "Convexity", "DV01", "Value"].map((h, i) => (
                    <th key={h} className={`px-3 py-2 font-normal ${i > 1 ? "text-right" : "text-left"}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {fi.bonds.map((b) => (
                  <tr key={b.id} className="border-t hairline">
                    <td className="px-3 py-2.5"><div className="text-ink">{b.name}</div><div className="text-xs text-faint">{b.kind}{b.spread_bp ? `, curve plus ${b.spread_bp} bp` : ""}, {num(b.years, 1)} years left</div></td>
                    <td className="px-3">{b.rating}</td>
                    <td className="px-3 text-right">{money(b.face)}</td>
                    <td className="px-3 text-right">{num(b.clean, 3)}</td>
                    <td className="px-3 text-right">{num(b.accrued, 3)}</td>
                    <td className="px-3 text-right">{pct(b.ytm / 100, 2)}</td>
                    <td className="px-3 text-right">{num(b.mod_duration, 2)}</td>
                    <td className="px-3 text-right">{num(b.convexity, 1)}</td>
                    <td className="px-3 text-right">{money(b.dv01, 2)}</td>
                    <td className="px-3 text-right text-ink">{money(b.mv)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {fi.ladder.length > 0 && <Ladder pf={pf} />}
    </div>
  );
}

function CurveExplorer({ curve }: { curve: Curve }) {
  const n = curve.dates.length;
  const [idx, setIdx] = useState(n - 1);
  const [playing, setPlaying] = useState(false);
  const [cmp, setCmp] = useState<"1M" | "1Y" | "3Y">("1Y");
  const raf = useRef<number | null>(null);
  const last = useRef(0);

  useEffect(() => {
    if (!playing) return;
    const step = (t: number) => {
      if (t - last.current > 28) {
        last.current = t;
        setIdx((i) => {
          if (i >= n - 1) {
            setPlaying(false);
            return n - 1;
          }
          return Math.min(n - 1, i + 3);
        });
      }
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, [playing, n]);

  const back = cmp === "1M" ? 21 : cmp === "1Y" ? 252 : 756;
  const ci = Math.max(0, idx - back);
  const cur = curve.values[idx];
  const old = curve.values[ci];
  const t = (k: string) => curve.tenors.indexOf(k);
  const ten = cur[t("10Y")] as number;
  const two = cur[t("2Y")] as number;
  const spread = (ten - two) * 100;
  const tenChg = (ten - (old[t("10Y")] as number)) * 100;

  const opt = useCallback(
    (p: Palette) => ({
      animationDurationUpdate: playing ? 0 : 450,
      legend: { top: 0, right: 0, textStyle: { color: p.muted, fontSize: 11 }, icon: "roundRect", itemWidth: 10, itemHeight: 3 },
      grid: { top: 30, right: 16 },
      tooltip: { formatter: (ps: any[]) => `${ps[0].axisValue}<br/>` + ps.map((x) => `${x.marker} ${x.seriesName} <b>${num(x.value, 2)}%</b>`).join("<br/>") },
      xAxis: { type: "category", data: curve.tenors, boundaryGap: false, ...axisX(p, { axisLabel: { color: p.muted, fontSize: 11 } }) },
      yAxis: { type: "value", min: 0, max: 6, ...axisY(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: number) => `${v}%` } }) },
      series: [
        { name: niceDate(curve.dates[idx]), type: "line", data: cur, smooth: 0.3, symbolSize: 7, lineStyle: { width: 2.5, color: p.accent }, itemStyle: { color: p.accent, borderColor: p.surface, borderWidth: 2 } },
        { name: niceDate(curve.dates[ci]), type: "line", data: old, smooth: 0.3, symbolSize: 5, lineStyle: { width: 1.5, color: p.series[0], type: "dashed" }, itemStyle: { color: p.series[0] } },
      ],
    }),
    [curve, idx, ci, cur, old, playing],
  );

  const spreadOpt = useCallback(
    (p: Palette) => {
      const s = curve.values.map((r) => +(((r[t("10Y")] as number) - (r[t("2Y")] as number)) * 100).toFixed(1));
      return {
        tooltip: { formatter: (ps: any[]) => `${shortDate(ps[0].axisValue)}<br/>10 year minus 2 year <b>${bp(ps[0].value)}</b>` },
        xAxis: { type: "category", data: curve.dates, boundaryGap: false, ...axisX(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: string) => v.slice(0, 4) } }) },
        yAxis: { type: "value", ...axisY(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: number) => `${v}` } }) },
        series: [
          { name: "Inverted", type: "line", data: s.map((v) => Math.min(v, 0)), showSymbol: false, silent: true, lineStyle: { opacity: 0 }, areaStyle: { color: p.loss, opacity: 0.35 }, tooltip: { show: false } },
          {
            type: "line", data: s, showSymbol: false, lineStyle: { width: 1.5, color: p.series[0] }, itemStyle: { color: p.series[0] },
            markLine: { symbol: "none", silent: true, data: [{ xAxis: curve.dates[idx] }], lineStyle: { color: p.accent, width: 1 }, label: { show: false } },
          },
        ],
      };
    },
    [curve, idx],
  );

  return (
    <Panel
      title="The Treasury yield curve, day by day"
      takeaway={
        <>
          On {niceDate(curve.dates[idx])} the 10 year yielded {num(ten, 2)}%, {tenChg >= 0 ? "up" : "down"} {Math.abs(tenChg).toFixed(0)} bp from the dashed curve.
          The curve was {spread < 0 ? <span className="text-loss">inverted by {Math.abs(spread).toFixed(0)} bp</span> : <>upward sloping by {spread.toFixed(0)} bp</>} between 2 and 10 years. Press play to watch it move through every trading day since {curve.dates[0].slice(0, 4)}.
        </>
      }
      actions={<Segmented options={[{ value: "1M", label: "vs 1M" }, { value: "1Y", label: "vs 1Y" }, { value: "3Y", label: "vs 3Y" }]} value={cmp} onChange={setCmp} label="Compare against" />}
    >
      <div className="grid gap-5 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <Chart option={opt} height={300} ariaLabel="Yield curve" />
          <div className="mt-3 flex items-center gap-3">
            <button
              onClick={() => {
                if (!playing && idx >= n - 1) setIdx(0);
                setPlaying((x) => !x);
              }}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-accent text-accent-ink"
              aria-label={playing ? "Pause" : "Play through history"}
            >
              {playing ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />}
            </button>
            <input type="range" min={0} max={n - 1} value={idx} onChange={(e) => { setPlaying(false); setIdx(Number(e.target.value)); }} className="flex-1" aria-label="Curve date" />
            <span className="w-24 text-right text-xs num text-muted">{curve.dates[idx]}</span>
          </div>
        </div>
        <div className="lg:col-span-2">
          <div className="mb-1 text-sm text-ink">Slope between 2 and 10 years</div>
          <div className="mb-2 text-xs text-muted">Red stretches mark an inverted curve, a classic recession signal.</div>
          <Chart option={spreadOpt} height={250} ariaLabel="2s10s spread history" />
        </div>
      </div>
      <p className="mt-3 text-xs text-faint">Source {curve.source} daily par yield curve.</p>
    </Panel>
  );
}

function RateShock({ pf }: { pf: Portfolio }) {
  const [shock, setShock] = useState(100);
  const fi = pf.fixed_income;
  const rows = useMemo(() => {
    const out: { name: string; mv: number; impact: number; how: string }[] = [];
    for (const b of fi.bonds) {
      const units = b.face / 100;
      const flows = b.cashflows.map(([d, cf]) => [d, cf / units] as [string, number]);
      const r = repriceBond(flows, pf.as_of, b.ytm, shock, b.freq);
      out.push({ name: b.name, mv: b.mv, impact: (r.shocked - r.base) * units, how: "full reprice" });
    }
    for (const f of fi.funds) {
      const dy = shock / 10000;
      out.push({ name: f.ticker, mv: f.mv, impact: f.mv * (-f.mod_duration * dy + 0.5 * f.convexity * dy * dy), how: "duration and convexity" });
    }
    return out.sort((a, b) => a.impact - b.impact);
  }, [fi, shock, pf.as_of]);
  const total = rows.reduce((s, r) => s + r.impact, 0);

  const opt = useCallback(
    (p: Palette) => {
      const r = [...rows].reverse();
      return {
        animationDurationUpdate: 250,
        tooltip: { trigger: "item", formatter: (x: any) => `${x.name}<br/><b>${signedMoney(x.value)}</b>` },
        grid: { left: 8, right: 64, top: 4, bottom: 4 },
        xAxis: { type: "value", ...axisY(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: number) => compact(v) } }) },
        yAxis: { type: "category", data: r.map((x) => x.name), ...axisX(p, { axisLabel: { color: p.muted, fontSize: 11 } }) },
        series: [{ type: "bar", barMaxWidth: 14, data: r.map((x) => ({ value: Math.round(x.impact), itemStyle: { color: x.impact >= 0 ? p.gain : p.loss, borderRadius: x.impact >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4] } })),
          label: { show: true, position: "right", color: p.muted, fontSize: 10, formatter: (x: any) => compact(x.value) } }],
      };
    },
    [rows],
  );

  return (
    <Panel
      title="What a move in rates would do"
      takeaway={<>If every yield {shock >= 0 ? "rose" : "fell"} by {Math.abs(shock)} bp tomorrow, the bond holdings would {total >= 0 ? "gain" : "lose"} <span className={tone(total)}>{money(Math.abs(total))}</span>, or {signedPct(total / pf.summary.nav)} of the whole portfolio. Individual bonds are fully repriced and funds use their duration and convexity.</>}
    >
      <label className="mb-4 flex max-w-xl items-center gap-3 text-xs text-muted">
        Parallel shift
        <input type="range" min={-300} max={300} step={25} value={shock} onChange={(e) => setShock(Number(e.target.value))} className="flex-1" aria-label="Rate shock in basis points" />
        <span className={`w-16 text-right num text-sm ${tone(-shock)}`}>{bp(shock)}</span>
      </label>
      <Chart option={opt} height={Math.max(200, rows.length * 26)} ariaLabel="Rate shock impact by holding" />
    </Panel>
  );
}

function Ladder({ pf }: { pf: Portfolio }) {
  const l = pf.fixed_income.ladder;
  const opt = useCallback(
    (p: Palette) => ({
      tooltip: { formatter: (ps: any[]) => `${ps[0].axisValue}<br/><b>${money(ps[0].value)}</b> of coupons and principal` },
      xAxis: { type: "category", data: l.map((x) => x.year), ...axisX(p) },
      yAxis: { type: "value", ...axisY(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: number) => compact(v) } }) },
      series: [{ type: "bar", data: l.map((x) => Math.round(x.amount)), itemStyle: { color: p.series[2], borderRadius: [4, 4, 0, 0] }, barMaxWidth: 22 }],
    }),
    [l],
  );
  const big = [...l].sort((a, b) => b.amount - a.amount)[0];
  return (
    <Panel title="Cash the bonds will pay" takeaway={`Scheduled coupons and principal by year. The largest year is ${big.year} with ${money(big.amount)}, when a bond matures and returns its face value.`}>
      <Chart option={opt} height={220} ariaLabel="Bond cash flow ladder" />
    </Panel>
  );
}

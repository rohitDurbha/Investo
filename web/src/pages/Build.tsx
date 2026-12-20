import { Roll } from "../components/motion";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link2, Plus, Sparkles, Trash2, Upload, Wand2 } from "lucide-react";
import Chart, { axisX, axisY } from "../components/Chart";
import { Panel, Segmented, Skeleton } from "../components/ui";
import { useData, type Market } from "../lib/data";
import { compact, money, pct, shortDate, signedMoney, signedPct, tone } from "../lib/format";
import { returns, simulate, stats, totalReturn, type SimInput } from "../lib/quant";
import { compute } from "../lib/worker";
import type { Palette } from "../lib/theme";

const PRESETS: Record<string, Record<string, number>> = {
  "Classic 60/40": { VTI: 45, VXUS: 15, BND: 40 },
  "All weather": { VTI: 30, TLT: 40, IEF: 15, GLD: 7.5, SHY: 7.5 },
  "Big tech": { AAPL: 20, MSFT: 20, NVDA: 20, GOOGL: 15, AMZN: 15, META: 10 },
  Dividends: { SCHD: 30, VYM: 20, JNJ: 10, PG: 10, KO: 10, O: 10, VZ: 10 },
};
const DEFAULT: SimInput = { weights: PRESETS["Classic 60/40"], start: "2021-01-04", initial: 100000, monthly: 500, rebalance: "quarterly" };

function readInitial(): SimInput {
  try {
    const c = new URLSearchParams(location.hash.split("?")[1] || "").get("c");
    if (c) return { ...DEFAULT, ...JSON.parse(atob(c)) };
    const s = localStorage.getItem("investo-build");
    if (s) return { ...DEFAULT, ...JSON.parse(s) };
  } catch {}
  return DEFAULT;
}

export default function Build() {
  const { data: m } = useData<Market>("market.json");
  const [cfg, setCfg] = useState<SimInput>(readInitial);
  const [adding, setAdding] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [copied, setCopied] = useState(false);
  const [front, setFront] = useState<any>(null);

  useEffect(() => {
    try {
      localStorage.setItem("investo-build", JSON.stringify(cfg));
    } catch {}
  }, [cfg]);

  const tr = useMemo(() => {
    if (!m) return null;
    const out: Record<string, number[]> = {};
    for (const t of Object.keys(m.securities)) if (t !== "^VIX") out[t] = totalReturn(m, t);
    return out;
  }, [m]);

  const sim = useMemo(() => (m && tr ? simulate(m, tr, cfg) : null), [m, tr, cfg]);
  const bench = useMemo(() => (m && tr ? simulate(m, tr, { ...cfg, weights: { SPY: 1 }, rebalance: "none" }) : null), [m, tr, cfg]);
  const st = useMemo(() => (sim && bench ? stats(sim.ret, bench.ret) : null), [sim, bench]);
  const bst = useMemo(() => (bench ? stats(bench.ret) : null), [bench]);

  const tickers = Object.keys(cfg.weights);
  useEffect(() => {
    if (!m || !tr || tickers.length < 2) {
      setFront(null);
      return;
    }
    const i0 = Math.max(0, m.dates.length - 756);
    const rets = tickers.map((t) => returns(tr[t]).slice(i0 + 1));
    let live = true;
    const t = setTimeout(() => compute<any>("frontier", { rets, tickers, n: 3000 }).then((r) => live && setFront(r)), 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [m, tr, tickers.join(",")]);

  const tot = tickers.reduce((s, t) => s + cfg.weights[t], 0) || 1;
  const setW = (t: string, v: number) => setCfg((c) => ({ ...c, weights: { ...c.weights, [t]: v } }));
  const remove = (t: string) => setCfg((c) => { const w = { ...c.weights }; delete w[t]; return { ...c, weights: w }; });
  const add = (t: string) => {
    const k = t.toUpperCase().trim();
    if (m?.securities[k] && !(k in cfg.weights)) setW(k, 10);
    setAdding("");
  };
  const share = () => {
    const url = `${location.origin}${location.pathname}#/build?c=${btoa(JSON.stringify(cfg))}`;
    navigator.clipboard?.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  const doImport = () => {
    const w: Record<string, number> = {};
    importText.split(/\n|;/).forEach((line) => {
      const [t, v] = line.split(/[,\t ]+/).filter(Boolean);
      if (t && m?.securities[t.toUpperCase()] && Number(v) > 0) w[t.toUpperCase()] = Number(v);
    });
    if (Object.keys(w).length) setCfg((c) => ({ ...c, weights: w }));
    setImportOpen(false);
  };
  const useWeights = (w: number[]) => setCfg((c) => ({ ...c, weights: Object.fromEntries(tickers.map((t, i) => [t, Math.round(w[i] * 1000) / 10])) }));

  const valueOpt = useCallback(
    (p: Palette) => {
      if (!sim || !bench) return { series: [] };
      return {
        legend: { top: 0, right: 0, textStyle: { color: p.muted, fontSize: 11 }, icon: "roundRect", itemWidth: 10, itemHeight: 3 },
        grid: { top: 30 },
        tooltip: { formatter: (ps: any[]) => `${shortDate(ps[0].axisValue)}<br/>` + ps.map((x) => `${x.marker} ${x.seriesName} <b>${money(x.value)}</b>`).join("<br/>") },
        xAxis: { type: "category", data: sim.dates, boundaryGap: false, ...axisX(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: string) => v.slice(0, 7) } }) },
        yAxis: { type: "value", scale: true, ...axisY(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: number) => compact(v) } }) },
        series: [
          { name: "Your mix", type: "line", data: sim.nav.map((v) => Math.round(v)), showSymbol: false, lineStyle: { width: 2, color: p.accent }, itemStyle: { color: p.accent }, areaStyle: { color: p.accent, opacity: 0.08 } },
          { name: "Same money in SPY", type: "line", data: bench.nav.map((v) => Math.round(v)), showSymbol: false, lineStyle: { width: 1.5, color: p.series[0] }, itemStyle: { color: p.series[0] } },
          { name: "Money put in", type: "line", step: "end", data: sim.deposits, showSymbol: false, lineStyle: { width: 1, color: p.faint, type: "dashed" }, itemStyle: { color: p.faint } },
        ],
      };
    },
    [sim, bench],
  );

  const frontOpt = useCallback(
    (p: Palette) => {
      if (!front) return { series: [] };
      const cur = tickers.map((t) => cfg.weights[t] / tot);
      // evaluate current mix with the same moments
      let r = 0;
      cur.forEach((w, i) => (r += w * front.mu[i]));
      const curVol = (() => {
        if (!sim) return 0;
        const s = stats(sim.ret.slice(-756));
        return s ? s.vol : 0;
      })();
      const sh = front.pts.map((x: any) => x[2]);
      return {
        tooltip: { trigger: "item", formatter: (x: any) => `${x.seriesName}<br/>Return ${pct(x.value[1], 1)} a year<br/>Volatility ${pct(x.value[0], 1)}` },
        grid: { left: 8, right: 16, top: 16, bottom: 28, containLabel: true },
        xAxis: { type: "value", name: "Volatility", nameLocation: "middle", nameGap: 24, nameTextStyle: { color: p.faint, fontSize: 11 }, ...axisY(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: number) => pct(v, 0) } }) },
        yAxis: { type: "value", ...axisY(p, { axisLabel: { color: p.faint, fontSize: 11, formatter: (v: number) => pct(v, 0) } }) },
        visualMap: { show: false, dimension: 2, min: Math.min(...sh), max: Math.max(...sh), seriesIndex: 0, inRange: { color: [p.mode === "dark" ? "#24324a" : "#cce3fd", p.series[0]] } },
        series: [
          { name: "Random mix", type: "scatter", symbolSize: 4, data: front.pts.map((x: any) => [x[0], x[1], x[2]]), large: true },
          { name: "Best return for the risk", type: "scatter", symbolSize: 14, itemStyle: { color: p.gain, borderColor: p.surface, borderWidth: 2 }, data: [[front.best.vol, front.best.ret]] },
          { name: "Lowest volatility", type: "scatter", symbolSize: 14, itemStyle: { color: p.series[1], borderColor: p.surface, borderWidth: 2 }, data: [[front.minVol.vol, front.minVol.ret]] },
          { name: "Your mix", type: "scatter", symbol: "diamond", symbolSize: 18, itemStyle: { color: p.accent, borderColor: p.surface, borderWidth: 2 }, data: [[curVol, r]] },
        ],
      };
    },
    [front, cfg, tickers.join(","), tot, sim],
  );

  if (!m || !tr) return <Skeleton h={520} />;
  const options = Object.entries(m.securities).filter(([t]) => t !== "^VIX" && !(t in cfg.weights));
  const final = sim?.nav[sim.nav.length - 1] ?? 0;
  const dep = sim?.deposits[sim.deposits.length - 1] ?? 0;
  const years = Array.from(new Set(m.dates.map((d) => d.slice(0, 4)))).slice(0, -1);
  const contrib = sim ? Object.entries(sim.contributions).sort((a, b) => b[1] - a[1]) : [];

  return (
    <div className="grid gap-5">
      <div>
        <h1 className="display text-[40px] leading-tight text-ink">Build your own portfolio</h1>
        <p className="mt-2 max-w-[70ch] text-[15px] leading-relaxed text-muted">
          Pick any mix from the {Object.keys(m.securities).length - 1} stocks and funds Investo tracks and replay it on real daily prices with dividends reinvested.
          Everything runs in your browser and your mix is saved on this device.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
        <section className="panel h-fit p-5">
          <div className="mb-3 flex flex-wrap gap-1.5">
            {Object.keys(PRESETS).map((k) => (
              <button key={k} onClick={() => setCfg((c) => ({ ...c, weights: PRESETS[k] }))} className="rounded-full border hairline px-2.5 py-1 text-xs text-muted hover:text-ink">{k}</button>
            ))}
          </div>
          <ul className="grid gap-3">
            {tickers.map((t) => (
              <li key={t}>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-ink">{t}<span className="ml-2 text-xs text-faint">{m.securities[t]?.name}</span></span>
                  <span className="flex items-center gap-2">
                    <span className="w-12 text-right num text-muted">{pct(cfg.weights[t] / tot, 0)}</span>
                    <button onClick={() => remove(t)} className="text-faint hover:text-loss" aria-label={`Remove ${t}`}><Trash2 size={13} /></button>
                  </span>
                </div>
                <input type="range" min={0} max={100} step={0.5} value={cfg.weights[t]} onChange={(e) => setW(t, Number(e.target.value))} className="mt-1 w-full" aria-label={`Weight for ${t}`} />
              </li>
            ))}
          </ul>
          <div className="mt-3 flex gap-2">
            <input list="universe" value={adding} onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add(adding)} placeholder="Add a ticker, like NVDA"
              className="flex-1 rounded-lg border hairline bg-raised px-3 py-1.5 text-sm text-ink placeholder:text-faint" aria-label="Add ticker" />
            <datalist id="universe">{options.map(([t, s]) => <option key={t} value={t}>{s.name}</option>)}</datalist>
            <button onClick={() => add(adding)} className="rounded-lg bg-raised px-2.5 text-ink" aria-label="Add"><Plus size={15} /></button>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3 text-xs text-muted">
            <label className="grid gap-1">Starting amount
              <input type="number" min={1000} step={1000} value={cfg.initial} onChange={(e) => setCfg((c) => ({ ...c, initial: Math.max(0, Number(e.target.value)) }))} className="w-full min-w-0 rounded-lg border hairline bg-raised px-2 py-1.5 text-sm text-ink num" />
            </label>
            <label className="grid gap-1">Added each month
              <input type="number" min={0} step={100} value={cfg.monthly} onChange={(e) => setCfg((c) => ({ ...c, monthly: Math.max(0, Number(e.target.value)) }))} className="w-full min-w-0 rounded-lg border hairline bg-raised px-2 py-1.5 text-sm text-ink num" />
            </label>
            <label className="grid gap-1">Start in
              <select value={cfg.start.slice(0, 4)} onChange={(e) => setCfg((c) => ({ ...c, start: `${e.target.value}-01-01` }))} className="rounded-lg border hairline bg-raised px-2 py-1.5 text-sm text-ink">
                {years.map((y) => <option key={y}>{y}</option>)}
              </select>
            </label>
            <label className="grid gap-1">Rebalance
              <select value={cfg.rebalance} onChange={(e) => setCfg((c) => ({ ...c, rebalance: e.target.value as SimInput["rebalance"] }))} className="rounded-lg border hairline bg-raised px-2 py-1.5 text-sm text-ink">
                <option value="none">Never</option><option value="quarterly">Every quarter</option><option value="annual">Every January</option>
              </select>
            </label>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <button onClick={share} className="inline-flex items-center gap-1.5 rounded-lg border hairline px-2.5 py-1.5 text-xs text-muted hover:text-ink"><Link2 size={12} /> {copied ? "Link copied" : "Copy share link"}</button>
            <button onClick={() => setImportOpen((o) => !o)} className="inline-flex items-center gap-1.5 rounded-lg border hairline px-2.5 py-1.5 text-xs text-muted hover:text-ink"><Upload size={12} /> Paste holdings</button>
          </div>
          {importOpen && (
            <div className="mt-3">
              <textarea value={importText} onChange={(e) => setImportText(e.target.value)} rows={5} placeholder={"One per line, ticker then weight\nAAPL, 25\nBND, 40"} className="w-full rounded-lg border hairline bg-raised p-2 text-xs text-ink num" />
              <button onClick={doImport} className="mt-2 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink">Use these weights</button>
            </div>
          )}
        </section>

        <div className="grid gap-5">
          <div className="panel grid grid-cols-2 gap-5 p-5 md:grid-cols-5">
            {[
              ["Ending value", money(final), `${signedMoney(final - dep)} on ${money(dep)} put in`],
              ["Yearly return", st ? signedPct(st.ann, 1) : "n/a", bst ? `SPY did ${signedPct(bst.ann, 1)}` : ""],
              ["Volatility", st ? pct(st.vol, 1) : "n/a", bst ? `SPY ${pct(bst.vol, 1)}` : ""],
              ["Worst drawdown", st ? pct(st.mdd, 1) : "n/a", bst ? `SPY ${pct(bst.mdd, 1)}` : ""],
              ["Sharpe and beta", st ? `${st.sharpe.toFixed(2)} / ${(st.beta ?? 0).toFixed(2)}` : "n/a", "risk adjusted return and market sensitivity"],
            ].map(([l, v, d]) => (
              <div key={l}><div className="text-xs text-muted">{l}</div><div className="display mt-1 text-xl num text-ink sm:text-2xl"><Roll text={v} /></div><div className="mt-1 text-xs text-faint">{d}</div></div>
            ))}
          </div>
          <Panel title="How your mix would have grown" takeaway={st && bst ? <>Starting in {cfg.start.slice(0, 4)}, this mix would be worth {money(final)}, {final >= (bench?.nav.at(-1) ?? 0) ? "ahead of" : "behind"} the {money(bench?.nav.at(-1) ?? 0)} the same deposits would have reached in SPY.</> : null}>
            <Chart option={valueOpt} height={300} ariaLabel="Simulated portfolio value" />
          </Panel>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-5">
        <Panel
          className="lg:col-span-3"
          title="Efficient frontier for these holdings"
          takeaway={front ? <>Each dot is a random mix of your holdings, scored on the last three years. The green dot earns the most per unit of risk and the orange dot swings the least. Your mix is the diamond.</> : tickers.length < 2 ? "Add at least two holdings to map the frontier." : "Sampling 3,000 mixes in a background thread."}
          actions={front && (
            <div className="flex gap-2">
              <button onClick={() => useWeights(front.best.w)} className="inline-flex items-center gap-1 rounded-lg border hairline px-2.5 py-1 text-xs text-muted hover:text-ink"><Wand2 size={12} /> Use best</button>
              <button onClick={() => useWeights(front.minVol.w)} className="inline-flex items-center gap-1 rounded-lg border hairline px-2.5 py-1 text-xs text-muted hover:text-ink">Use calmest</button>
            </div>
          )}
        >
          <Chart option={frontOpt} height={320} ariaLabel="Efficient frontier scatter" />
        </Panel>
        <Panel className="lg:col-span-2" title="What drove the result" takeaway="Dollar gain from each holding over the whole replay.">
          <ul className="grid gap-2 text-sm">
            {contrib.map(([t, v]) => (
              <li key={t} className="flex items-center justify-between border-b hairline pb-2 last:border-0">
                <span className="text-ink">{t}</span><span className={`num ${tone(v)}`}>{signedMoney(v)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 flex gap-1.5 text-xs text-faint"><Sparkles size={12} className="mt-0.5 shrink-0 text-accent" /> Ask Investo can explain this mix. Open it from the top bar.</p>
        </Panel>
      </div>
      <p className="text-xs text-faint">Past returns on a replay are not a promise of future returns. Fees and taxes are left out.</p>
    </div>
  );
}

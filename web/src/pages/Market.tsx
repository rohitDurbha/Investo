import { useCallback, useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import Chart from "../components/Chart";
import { Delta, Panel, Segmented, Skeleton, Sparkline } from "../components/ui";
import { useData, type AI, type Curve, type Market as M } from "../lib/data";
import { bp, niceDate, num, signedPct, tone } from "../lib/format";
import type { Palette } from "../lib/theme";

const KEYS = [
  ["SPY", "S&P 500"],
  ["QQQ", "Nasdaq 100"],
  ["IWM", "Small caps"],
  ["EFA", "Developed ex US"],
  ["AGG", "US bonds"],
  ["TLT", "Long Treasuries"],
  ["GLD", "Gold"],
  ["^VIX", "VIX"],
];
type Win = "1D" | "1W" | "1M" | "YTD";
const BACK: Record<Win, number> = { "1D": 1, "1W": 5, "1M": 21, YTD: 0 };

export default function Market() {
  const { data: m } = useData<M>("market.json");
  const { data: ai } = useData<AI>("ai.json");
  const { data: curve } = useData<Curve>("curve.json");
  const { data: news } = useData<{ source: string; items: { title: string; url: string; source: string; published: string; sentiment: string; tickers: string[] }[] }>("news.json");
  const [win, setWin] = useState<Win>("1D");

  const moves = useMemo(() => {
    if (!m) return [];
    const n = m.dates.length - 1;
    let back = BACK[win];
    if (win === "YTD") {
      const y = m.dates[n].slice(0, 4);
      back = n - m.dates.findLastIndex((d) => d.slice(0, 4) < y);
    }
    return Object.entries(m.securities)
      .filter(([t, s]) => s.kind === "Stock" || (s.kind === "ETF" && t !== "^VIX"))
      .map(([t, s]) => {
        const c = m.close[t];
        const a = c[n - back];
        const b = c[n];
        return { ticker: t, name: s.name, sector: s.asset_class === "Fixed Income" ? "Bond funds" : s.kind === "ETF" ? "Funds" : s.sector, ret: a && b ? b / a - 1 : 0 };
      });
  }, [m, win]);

  const treeOpt = useCallback(
    (p: Palette) => {
      const groups = new Map<string, typeof moves>();
      moves.forEach((x) => groups.set(x.sector, [...(groups.get(x.sector) || []), x]));
      const lim = win === "1D" ? 0.03 : win === "1W" ? 0.06 : 0.12;
      const mid = p.mode === "dark" ? "#2a3446" : "#e8ecf2";
      return {
        tooltip: { trigger: "item", formatter: (x: any) => (x.data?.ret != null ? `${x.data.full}<br/><b>${signedPct(x.data.ret)}</b>` : x.name) },
        visualMap: { show: false, min: -lim, max: lim, dimension: 1, inRange: { color: [p.loss, mid, p.gain] } },
        series: [
          {
            type: "treemap", roam: false, nodeClick: false, breadcrumb: { show: false }, width: "100%", height: "100%", top: 0, left: 0,
            visualDimension: 1,
            upperLabel: { show: true, height: 20, color: p.muted, fontSize: 11 },
            itemStyle: { borderColor: p.surface, borderWidth: 2, gapWidth: 2 },
            levels: [{ itemStyle: { borderColor: p.surface, borderWidth: 3, gapWidth: 3 } }, { itemStyle: { borderColor: p.surface, borderWidth: 1, gapWidth: 1, borderRadius: 4 } }],
            label: { show: true, color: p.ink, fontSize: 11, formatter: (x: any) => `${x.name}\n${signedPct(x.data.ret, 1)}` },
            data: [...groups.entries()].map(([g, xs]) => ({
              name: g,
              children: xs.map((x) => ({ name: x.ticker, full: x.name, ret: x.ret, value: [1, Math.max(-lim, Math.min(lim, x.ret))] })),
            })),
          },
        ],
      };
    },
    [moves, win],
  );

  if (!m || !ai) return <Skeleton h={500} />;
  const n = m.dates.length - 1;
  const b = ai.brief;
  const sorted = [...moves].filter((x) => m.securities[x.ticker].kind === "Stock").sort((a, b) => b.ret - a.ret);
  const ci = curve ? curve.values.length - 1 : 0;
  const ten = curve ? (curve.values[ci][curve.tenors.indexOf("10Y")] as number) : 0;
  const two = curve ? (curve.values[ci][curve.tenors.indexOf("2Y")] as number) : 0;
  const tenPrev = curve ? (curve.values[ci - 1][curve.tenors.indexOf("10Y")] as number) : 0;

  return (
    <div className="grid gap-5">
      <section className="py-2">
        <div className="mb-3 flex items-center gap-2 text-xs text-muted">
          <Sparkles size={13} className="text-accent" /> Market brief for the {niceDate(m.as_of)} close, written by {b.model === "rules" ? "the rule based fallback" : b.model}
        </div>
        <h1 className="display max-w-[24ch] text-[34px] leading-[1.08] text-ink sm:text-[52px]">{b.headline}</h1>
        <p className="mt-4 max-w-[70ch] text-[16px] leading-relaxed text-muted">{b.summary}</p>
        <div className="mt-6 grid gap-6 md:grid-cols-3">
          <ul className="grid gap-2 text-sm leading-relaxed text-ink/90 md:col-span-2">
            {b.bullets?.map((x, i) => <li key={i} className="border-l-2 border-line pl-3">{x}</li>)}
          </ul>
          {b.watch?.length > 0 && (
            <div>
              <div className="mb-2 text-xs text-muted">Worth watching</div>
              <ul className="grid gap-2 text-sm text-ink/90">{b.watch.map((x, i) => <li key={i}>{x}</li>)}</ul>
            </div>
          )}
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-5">
        {KEYS.filter(([t]) => m.close[t]).map(([t, label]) => {
          const c = m.close[t];
          const r = (c[n] as number) / (c[n - 1] as number) - 1;
          return (
            <div key={t} className="panel p-4">
              <div className="flex items-baseline justify-between gap-2"><span className="text-sm text-ink">{label}</span><span className="text-xs text-faint">{t.replace("^", "")}</span></div>
              <div className="mt-2 flex items-end justify-between gap-2">
                <div><div className="display text-xl num">{num(c[n] as number)}</div><Delta pctV={r} className="text-xs" /></div>
                <Sparkline data={c.slice(-60)} width={72} color={t === "^VIX" ? "var(--s2)" : undefined} />
              </div>
            </div>
          );
        })}
        {curve && (
          <a href="#/p/income/bonds" className="panel p-4 hover:bg-raised/50">
            <div className="flex items-baseline justify-between"><span className="text-sm text-ink">10 year Treasury</span><span className="text-xs text-faint">yield</span></div>
            <div className="mt-2 display text-xl num">{num(ten, 2)}%</div>
            <div className={`text-xs num ${tone(-(ten - tenPrev))}`}>{bp((ten - tenPrev) * 100)} today, 2s10s {bp((ten - two) * 100)}</div>
          </a>
        )}
      </div>

      <Panel
        title="The whole universe at a glance"
        takeaway={`${moves.filter((x) => x.ret > 0).length} of ${moves.length} tracked stocks and funds rose over this window. Tiles are grouped by sector and colored by return.`}
        actions={<Segmented options={(["1D", "1W", "1M", "YTD"] as Win[]).map((v) => ({ value: v, label: v }))} value={win} onChange={setWin} label="Window" />}
      >
        <Chart option={treeOpt} height={440} ariaLabel="Treemap of returns across the universe" />
      </Panel>

      <div className="grid gap-5 md:grid-cols-2">
        {[["Leaders", sorted.slice(0, 6)], ["Laggards", sorted.slice(-6).reverse()]].map(([t, xs]) => (
          <Panel key={t as string} title={t as string}>
            <ul className="grid gap-2 text-sm">
              {(xs as typeof sorted).map((x) => (
                <li key={x.ticker} className="flex items-center justify-between border-b hairline pb-2 last:border-0">
                  <span className="text-ink">{x.ticker}<span className="ml-2 text-xs text-faint">{x.name}</span></span>
                  <Delta pctV={x.ret} />
                </li>
              ))}
            </ul>
          </Panel>
        ))}
      </div>
      {news && news.items.length > 0 && (
        <Panel title="Headlines behind the moves" takeaway={`The latest market and economy stories from Alpha Vantage, with the sentiment it scored for each. The AI brief reads these before it writes.`}>
          <ul className="grid gap-x-8 gap-y-3 md:grid-cols-2">
            {news.items.slice(0, 12).map((n) => (
              <li key={n.url} className="min-w-0 border-b hairline pb-3">
                <a href={n.url} target="_blank" rel="noreferrer" className="line-clamp-2 text-sm text-ink hover:underline">{n.title}</a>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-faint">
                  <span>{n.source}</span>
                  {n.published && <span className="num">{n.published.slice(4, 6)}/{n.published.slice(6, 8)} {n.published.slice(9, 11)}:{n.published.slice(11, 13)} UTC</span>}
                  {n.sentiment && <span className={/Bullish/.test(n.sentiment) ? "text-gain" : /Bearish/.test(n.sentiment) ? "text-loss" : ""}>{n.sentiment}</span>}
                  {n.tickers?.filter(Boolean).slice(0, 3).map((t) => <span key={t} className="rounded bg-raised px-1.5 text-muted">{t}</span>)}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <p className="text-xs text-faint">
        Every brief is also saved in the repository as a dated Markdown file, so there is a running archive at{" "}
        <a className="underline hover:text-ink" href="https://github.com/rohitDurbha/Investo/tree/main/briefs">github.com/rohitDurbha/Investo/briefs</a>.
      </p>
    </div>
  );
}

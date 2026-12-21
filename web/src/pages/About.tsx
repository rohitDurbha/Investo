import { Download, ExternalLink } from "lucide-react";
import { Panel, Skeleton } from "../components/ui";
import { dataUrl, useData, type AI, type Meta } from "../lib/data";
import { niceDate } from "../lib/format";

const STEPS = [
  ["Ingest", "Daily closes, dividends and splits for 52 stocks, ETFs and bond funds come from Yahoo Finance. The US Treasury par yield curve comes from home.treasury.gov, with FRED as a fallback. Alpha Vantage supplies a second set of closes and the day's market news, inside a budget of 20 requests a day."],
  ["Rebuild the book", "Each demo portfolio is a plan of deposits, target weights and dated trades. The pipeline replays it on real prices, fills trades at the close, books dividends on the ex date, pays coupons and maturities, and keeps first in first out tax lots."],
  ["Price the bonds", "Individual bonds are priced every day at the curve yield for their remaining maturity plus a credit spread, with Actual/Actual accrued interest, duration, convexity and DV01."],
  ["Measure", "Daily NAV, profit split into price, dividends, coupons and interest, time and money weighted returns, volatility, Sharpe, beta, VaR, drawdowns, correlation and risk contribution."],
  ["Reconcile", "Positions are matched line by line against a custodian statement, and Yahoo closes are matched against a second vendor. Breaks are classified and carried into history."],
  ["Explain", "Free OpenRouter models write the market brief, the portfolio reviews and the break explanations. Only models marked free are called, with the price capped at zero."],
  ["Publish", "Everything lands in a fresh SQLite database and a set of JSON files, and GitHub Actions deploys the site to GitHub Pages after every US market close."],
];

export default function About() {
  const { data: meta } = useData<Meta>("meta.json");
  const { data: ai } = useData<AI>("ai.json");
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="display max-w-[24ch] text-[40px] leading-tight text-ink">A Python and SQLite pipeline that rebuilds every portfolio after each market close</h1>
        <p className="mt-3 max-w-[70ch] text-[15px] leading-relaxed text-muted">
          Investo runs entirely on free services. A scheduled GitHub Action pulls the day's market data, recomputes every holding from the first trade, reconciles it,
          asks free AI models for commentary and republishes this site.
        </p>
      </div>
      <ol className="grid gap-3 md:grid-cols-2">
        {STEPS.map(([t, d], i) => (
          <li key={t} className="panel flex gap-4 p-5">
            <span className="display text-3xl leading-none text-accent num">{i + 1}</span>
            <div><div className="text-[15px] text-ink">{t}</div><p className="mt-1 text-sm leading-relaxed text-muted">{d}</p></div>
          </li>
        ))}
      </ol>
      {!meta ? (
        <Skeleton h={200} />
      ) : (
        <Panel title="The latest run" takeaway={`Built ${new Date(meta.generated_at).toLocaleString()} from data through the ${niceDate(meta.as_of)} close, in ${meta.seconds} seconds.`}>
          <div className="grid gap-6 md:grid-cols-2">
            <dl className="grid grid-cols-[150px_1fr] gap-y-2 text-sm">
              <dt className="text-muted">Prices</dt><dd className="text-ink">{meta.sources.prices}</dd>
              <dt className="text-muted">Yield curve</dt><dd className="text-ink">{meta.sources.curve}</dd>
              <dt className="text-muted">Second vendor</dt><dd className="text-ink">{meta.sources.second_vendor}</dd>
              <dt className="text-muted">AI</dt><dd className="text-ink">{meta.sources.ai}</dd>
              {meta.alpha_vantage?.configured && (<><dt className="text-muted">Alpha Vantage</dt><dd className="text-ink num">{meta.alpha_vantage.calls_this_run} requests this run, {meta.alpha_vantage.used_last_24h} of a self imposed {meta.alpha_vantage.daily_budget} in the last 24 hours (the free plan allows {meta.alpha_vantage.daily_limit}), {meta.alpha_vantage.cached_tickers} tickers cached for the price check</dd></>)}
              <dt className="text-muted">Coverage</dt><dd className="text-ink num">{meta.tickers} series over {meta.days.toLocaleString()} trading days since {meta.start}</dd>
              {ai && Object.keys(ai.models_used).length > 0 && (<><dt className="text-muted">Models used</dt><dd className="text-ink">{Object.entries(ai.models_used).map(([k, v]) => `${k} (${v})`).join(", ")}</dd></>)}
              {meta.notes.length > 0 && (<><dt className="text-muted">Notes</dt><dd className="text-ink">{meta.notes.join(". ")}</dd></>)}
            </dl>
            <div>
              <div className="mb-2 text-xs text-muted">Rows written to investo.db</div>
              <ul className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm num">
                {Object.entries(meta.rows).filter(([, v]) => v > 0).map(([k, v]) => (
                  <li key={k} className="flex justify-between border-b hairline py-1"><span className="text-muted">{k}</span><span className="text-ink">{v.toLocaleString()}</span></li>
                ))}
              </ul>
              <div className="mt-4 flex flex-wrap gap-3 text-xs">
                <a href={dataUrl("investo.db")} download className="inline-flex items-center gap-1.5 text-muted hover:text-ink"><Download size={12} /> investo.db</a>
                <a href={dataUrl("market.json")} className="inline-flex items-center gap-1.5 text-muted hover:text-ink"><Download size={12} /> market.json</a>
                {meta.run_url && <a href={meta.run_url} className="inline-flex items-center gap-1.5 text-muted hover:text-ink"><ExternalLink size={12} /> Workflow run</a>}
              </div>
            </div>
          </div>
        </Panel>
      )}
      <Panel title="What is real and what is modelled">
        <ul className="grid max-w-[80ch] gap-2 text-sm leading-relaxed text-muted">
          <li>Prices, dividends, splits and Treasury yields are real and refresh every trading day.</li>
          <li>The three portfolios are demo plans replayed on those real prices, so their trades, lots and income are what that plan would actually have produced.</li>
          <li>Individual bond prices are modelled from the official curve plus a fixed spread, because free bond quotes do not exist. Bond fund durations are approximate published figures.</li>
          <li>The custodian statement is simulated from the same data with realistic break types, since no custodian offers a free public feed. The second vendor price check is real when a vendor answers.</li>
          <li>AI text is generated from the computed numbers and can be wrong. Nothing on this site is financial advice.</li>
        </ul>
      </Panel>
    </div>
  );
}

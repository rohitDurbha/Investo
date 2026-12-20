import type { AI, Portfolio, Recon } from "./data";
import { money, pct, signedMoney, signedPct } from "./format";

/**
 * Instant answers computed from the portfolio data on the page. No model is
 * involved, so they are always available and always match the numbers shown.
 */
export function localAnswer(q: string, pf: Portfolio, ai: AI | null, rc: Recon | null): string | null {
  const s = q.toLowerCase();
  const m1 = pf.metrics["1Y"];
  const has = (...w: string[]) => w.some((x) => s.includes(x));
  const top = pf.contributors[0];
  const bottom = pf.contributors[pf.contributors.length - 1];

  const glossary: [string[], string][] = [
    [["sharpe"], `The Sharpe ratio divides return above cash by volatility. ${pf.name} has a one year Sharpe of ${m1.sharpe.toFixed(2)}. Above 1 is usually considered strong for a diversified portfolio.`],
    [["sortino"], `Sortino works like Sharpe but only penalizes downside swings. Here it is ${m1.sortino.toFixed(2)} over the last year.`],
    [["dv01"], `DV01 is the dollar change for a 0.01% move in yields. The bond holdings here have a DV01 of ${money(pf.fixed_income.dv01)}, so a 1% rise would cost roughly ${money(pf.fixed_income.dv01 * 100)} before convexity.`],
    [["convexity"], "Convexity measures how duration itself changes as yields move. Positive convexity means losses from rising rates are a little smaller, and gains from falling rates a little larger, than duration alone predicts."],
    [["duration"], `Duration estimates how much a bond's price moves when yields change. The bond sleeve has a duration of ${pf.fixed_income.sleeve_duration.toFixed(2)} years, so a 1% rise in yields would cut its value by about ${pct(pf.fixed_income.sleeve_duration / 100, 1)}.`],
    [["var", "value at risk"], `One day 95% VaR is ${money(m1.var95 * pf.summary.nav)}. On 19 days out of 20 over the last year the daily loss was smaller than that. Expected shortfall, the average of the worst 1 in 20 days, is ${money(m1.cvar95 * pf.summary.nav)}.`],
    [["twr", "time weighted", "mwr", "money weighted", "irr"], `Time weighted return removes the effect of deposits and measures the investments themselves, ${signedPct(pf.summary.twr, 1)} since ${pf.start.slice(0, 4)}. Money weighted return (an IRR) reflects when your cash went in, ${pf.summary.mwr == null ? "n/a" : signedPct(pf.summary.mwr, 1)} a year here.`],
    [["beta"], `Beta measures sensitivity to the benchmark. A one year beta of ${m1.beta.toFixed(2)} against ${pf.benchmark} means the portfolio tends to move about ${m1.beta.toFixed(2)}% for each 1% the benchmark moves.`],
    [["drawdown"], `The worst drawdown over the last year was ${pct(m1.max_drawdown, 1)}${m1.dd_peak ? `, from ${m1.dd_peak} to ${m1.dd_trough}` : ""}. Since inception it was ${pct(pf.metrics.ALL.max_drawdown, 1)}.`],
  ];
  if (has("what is", "what's", "explain", "define", "meaning", "mean")) {
    for (const [keys, text] of glossary) if (keys.some((k) => s.includes(k))) return text;
  }
  if (has("best", "top performer", "winner", "contribut", "helped")) return `${top.ticker} contributed the most over the last year, ${signedMoney(top.pnl)}. Next came ${pf.contributors.slice(1, 3).map((c) => `${c.ticker} (${signedMoney(c.pnl)})`).join(" and ")}.`;
  if (has("worst", "loser", "laggard", "hurt", "drag")) return `${bottom.ticker} was the biggest drag over the last year at ${signedMoney(bottom.pnl)}.`;
  if (has("largest", "biggest position", "concentrat", "top holding")) {
    const h = pf.holdings.slice(0, 5);
    return `The largest positions are ${h.map((x) => `${x.ticker} ${pct(x.weight, 1)}`).join(", ")}. Together the top five are ${pct(h.reduce((a, x) => a + x.weight, 0), 0)} of value.`;
  }
  if (has("income", "dividend", "coupon", "yield")) return `The portfolio collected ${money(pf.summary.income_ttm)} of income in the last twelve months, a ${pct(pf.summary.yield_ttm, 2)} yield on today's value. Lifetime income is ${money(pf.summary.income)}.`;
  if (has("rate", "fed", "bond", "treasury")) {
    const fi = pf.fixed_income;
    if (!fi.bonds.length && !fi.funds.length) return `${pf.name} has no bond exposure, so rate moves affect it mainly through equity valuations and the interest on its ${money(pf.summary.cash)} of cash.`;
    return `The bond sleeve is ${money(fi.sleeve_mv)} with a duration of ${fi.sleeve_duration.toFixed(2)} years. A 1% parallel rise in yields would cost about ${money(fi.dv01 * 100)}, and a 1% fall would add about the same. The rate shock slider on the Fixed income tab shows it holding by holding.`;
  }
  if (has("risk", "volatil", "safe", "risky")) return `Over the last year volatility was ${pct(m1.volatility, 1)}, beta to ${pf.benchmark} was ${m1.beta.toFixed(2)} and the worst drawdown was ${pct(m1.max_drawdown, 1)}. The Sharpe ratio was ${m1.sharpe.toFixed(2)}.`;
  if (has("benchmark", "beat", "outperform", "vs", "versus", "spy")) return `Over the last year the portfolio returned ${signedPct(m1.total_return, 1)} against ${signedPct(m1.bench_total, 1)} for ${pf.benchmark}, a difference of ${signedPct(m1.excess, 1)}. Since inception the time weighted return is ${signedPct(pf.summary.twr, 1)}.`;
  if (has("break", "recon", "custodian", "mismatch")) {
    const r = rc?.portfolios[pf.id]?.latest;
    if (!r) return null;
    if (!r.breaks.length) return "Every position matches the custodian today.";
    return `There are ${r.breaks.length} reconciliation breaks worth ${money(r.gross_break_value)} in total. ${r.breaks.slice(0, 3).map((b) => `${b.ticker}: ${b.kind.toLowerCase()}`).join(". ")}.`;
  }
  if (has("worth", "value", "how much", "balance")) return `${pf.name} is worth ${money(pf.summary.nav)}, including ${money(pf.summary.cash)} of cash. It is up ${signedMoney(pf.summary.total_pnl)} on ${money(pf.summary.deposits)} contributed.`;
  if (has("today", "yesterday", "day")) return `On the last close the portfolio moved ${signedMoney(pf.summary.day_pnl)} (${signedPct(pf.summary.day_ret)}).`;
  if (has("summary", "overview", "how is", "how's", "doing")) return ai?.reviews[pf.id]?.summary || null;
  return null;
}

export function contextFor(pf: Portfolio, ai: AI | null): string {
  const m = pf.metrics["1Y"];
  return JSON.stringify({
    portfolio: pf.name,
    as_of: pf.as_of,
    value: Math.round(pf.summary.nav),
    contributed: Math.round(pf.summary.deposits),
    total_profit: Math.round(pf.summary.total_pnl),
    twr_since_start: +pf.summary.twr.toFixed(4),
    mwr: pf.summary.mwr,
    one_year: { ret: m.total_return, bench: m.bench_total, vol: m.volatility, sharpe: m.sharpe, beta: m.beta, max_dd: m.max_drawdown },
    holdings: pf.holdings.slice(0, 15).map((h) => ({ t: h.ticker, w: +h.weight.toFixed(3), pnl: Math.round(h.total_pnl), day: +h.day_ret.toFixed(4) })),
    allocation: pf.allocation.asset_class.map((a) => [a.name, +a.weight.toFixed(3)]),
    bonds: { duration: pf.fixed_income.sleeve_duration, dv01: pf.fixed_income.dv01, sleeve: Math.round(pf.fixed_income.sleeve_mv) },
    income_12m: Math.round(pf.summary.income_ttm),
    market_brief: ai?.brief.summary,
  });
}

const DEFAULT_MODEL = "meta-llama/llama-3.3-70b-instruct:free";

/** Stream a reply from a free OpenRouter model, through a proxy if one is configured, or with the visitor's own key. */
export async function* streamAI(question: string, history: { role: string; content: string }[], context: string, models: string[], key: string) {
  const proxy = (import.meta.env.VITE_AI_PROXY as string | undefined) || "";
  const url = proxy || "https://openrouter.ai/api/v1/chat/completions";
  const model = models.find((m) => m.endsWith(":free") && !m.startsWith("~")) || DEFAULT_MODEL;
  const body = {
    model,
    stream: true,
    max_tokens: 600,
    temperature: 0.3,
    provider: { max_price: { prompt: 0, completion: 0 } },
    messages: [
      { role: "system", content: "You are Investo's analyst assistant. Answer in plain, warm English in under 150 words. Use only the numbers in the context. Explain finance terms simply. This is a demo portfolio, so never give personal investment advice.\nContext: " + context },
      ...history.slice(-6),
      { role: "user", content: question },
    ],
  };
  const headers: Record<string, string> = { "Content-Type": "application/json", "X-Title": "Investo" };
  if (!proxy) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  if (!res.ok || !res.body) throw new Error(`The model service answered ${res.status}. ${res.status === 401 ? "Check the key." : res.status === 429 ? "The free tier is busy, try again in a minute." : ""}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() || "";
    for (const line of lines) {
      const t = line.trim();
      if (!t.startsWith("data:")) continue;
      const data = t.slice(5).trim();
      if (data === "[DONE]") return;
      try {
        const js = JSON.parse(data);
        const piece = js.choices?.[0]?.delta?.content;
        if (piece) yield { piece, model: js.model || model };
      } catch {}
    }
  }
}

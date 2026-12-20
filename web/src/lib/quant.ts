import type { Market } from "./data";

export const TD = 252;

/** Total return index from split adjusted closes and cash dividends (reinvested on the ex date). */
export function totalReturn(m: Market, ticker: string): number[] {
  const close = m.close[ticker] || [];
  const divs = new Map<string, number>();
  for (const [d, a] of m.dividends[ticker] || []) divs.set(d, (divs.get(d) || 0) + a);
  const out: number[] = new Array(m.dates.length);
  let idx = 1;
  let prev: number | null = null;
  // dividends dated on a non trading day roll to the next session
  const pending = [...divs.entries()].sort();
  let pi = 0;
  for (let i = 0; i < m.dates.length; i++) {
    const d = m.dates[i];
    let div = 0;
    while (pi < pending.length && pending[pi][0] <= d) {
      div += pending[pi][1];
      pi++;
    }
    const c = close[i];
    if (c != null && prev != null) idx *= (c + div) / prev;
    if (c != null) prev = c;
    out[i] = idx;
  }
  return out;
}

export function returns(series: number[]): number[] {
  const r = new Array(series.length).fill(0);
  for (let i = 1; i < series.length; i++) r[i] = series[i - 1] ? series[i] / series[i - 1] - 1 : 0;
  return r;
}

export interface SimInput {
  weights: Record<string, number>;
  start: string;
  initial: number;
  monthly: number;
  rebalance: "none" | "quarterly" | "annual";
}

export interface SimResult {
  dates: string[];
  nav: number[];
  deposits: number[];
  ret: number[];
  finalWeights: Record<string, number>;
  contributions: Record<string, number>;
}

export function simulate(m: Market, tr: Record<string, number[]>, inp: SimInput): SimResult {
  const tickers = Object.keys(inp.weights).filter((t) => tr[t] && inp.weights[t] > 0);
  const tot = tickers.reduce((s, t) => s + inp.weights[t], 0) || 1;
  const w = Object.fromEntries(tickers.map((t) => [t, inp.weights[t] / tot]));
  let i0 = m.dates.findIndex((d) => d >= inp.start);
  if (i0 < 0) i0 = 0;
  const units: Record<string, number> = {};
  const pnl: Record<string, number> = Object.fromEntries(tickers.map((t) => [t, 0]));
  const dates: string[] = [];
  const nav: number[] = [];
  const deposits: number[] = [];
  const ret: number[] = [];
  let dep = 0;
  const buy = (i: number, amount: number) => {
    for (const t of tickers) units[t] = (units[t] || 0) + (amount * w[t]) / tr[t][i];
  };
  for (let i = i0; i < m.dates.length; i++) {
    const d = m.dates[i];
    let value = tickers.reduce((s, t) => s + (units[t] || 0) * tr[t][i], 0);
    if (i > i0) {
      for (const t of tickers) pnl[t] += (units[t] || 0) * (tr[t][i] - tr[t][i - 1]);
    }
    const prevValue = nav.length ? nav[nav.length - 1] : 0;
    ret.push(prevValue ? value / prevValue - 1 : 0);
    if (i === i0) {
      buy(i, inp.initial);
      dep += inp.initial;
    } else {
      const newMonth = d.slice(5, 7) !== m.dates[i - 1].slice(5, 7);
      if (newMonth) {
        const mo = Number(d.slice(5, 7));
        const reb = (inp.rebalance === "quarterly" && [1, 4, 7, 10].includes(mo)) || (inp.rebalance === "annual" && mo === 1);
        if (reb) {
          const v = tickers.reduce((s, t) => s + (units[t] || 0) * tr[t][i], 0);
          for (const t of tickers) units[t] = (v * w[t]) / tr[t][i];
        }
        if (inp.monthly > 0) {
          buy(i, inp.monthly);
          dep += inp.monthly;
        }
      }
    }
    value = tickers.reduce((s, t) => s + (units[t] || 0) * tr[t][i], 0);
    dates.push(d);
    nav.push(value);
    deposits.push(dep);
  }
  const last = m.dates.length - 1;
  const v = nav[nav.length - 1] || 1;
  return {
    dates,
    nav,
    deposits,
    ret,
    finalWeights: Object.fromEntries(tickers.map((t) => [t, ((units[t] || 0) * tr[t][last]) / v])),
    contributions: pnl,
  };
}

export function stats(ret: number[], bench?: number[]) {
  const r = ret.slice(1);
  const n = r.length;
  if (n < 5) return null;
  const mean = r.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(r.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  let idx = 1;
  let peak = 1;
  let mdd = 0;
  for (const x of r) {
    idx *= 1 + x;
    peak = Math.max(peak, idx);
    mdd = Math.min(mdd, idx / peak - 1);
  }
  const years = n / TD;
  const total = idx - 1;
  const ann = years >= 1 ? Math.pow(1 + total, 1 / years) - 1 : total;
  const out: Record<string, number> = { total, ann, vol: sd * Math.sqrt(TD), sharpe: sd ? (mean / sd) * Math.sqrt(TD) : 0, mdd };
  if (bench) {
    const b = bench.slice(bench.length - n);
    const mb = b.reduce((a, c) => a + c, 0) / n;
    let cov = 0;
    let vb = 0;
    for (let i = 0; i < n; i++) {
      cov += (r[i] - mean) * (b[i] - mb);
      vb += (b[i] - mb) ** 2;
    }
    out.beta = vb ? cov / vb : 0;
  }
  return out;
}

/** Seeded generator so a given portfolio always shows the same simulation. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}

/**
 * Block bootstrap Monte Carlo on historical daily returns, stepped monthly.
 * Returns percentile bands of portfolio value for each month.
 */
export function monteCarlo(ret: number[], opts: { years: number; paths: number; start: number; monthly: number; seed?: number }) {
  const r = ret.filter((x) => Number.isFinite(x)).slice(1);
  const months = Math.round(opts.years * 12);
  const rand = rng(opts.seed ?? 42);
  const block = 21;
  const finals: number[] = [];
  const grid: Float64Array[] = Array.from({ length: months + 1 }, () => new Float64Array(opts.paths));
  for (let p = 0; p < opts.paths; p++) {
    let v = opts.start;
    grid[0][p] = v;
    for (let m = 1; m <= months; m++) {
      const s = Math.floor(rand() * (r.length - block));
      let g = 1;
      for (let k = 0; k < block; k++) g *= 1 + r[s + k];
      v = v * g + opts.monthly;
      grid[m][p] = v;
    }
    finals.push(v);
  }
  const q = (arr: Float64Array, x: number) => {
    const s = Array.from(arr).sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(x * s.length))];
  };
  const bands = grid.map((col) => ({ p5: q(col, 0.05), p25: q(col, 0.25), p50: q(col, 0.5), p75: q(col, 0.75), p95: q(col, 0.95) }));
  const invested = opts.start + opts.monthly * months;
  const lossProb = finals.filter((f) => f < invested).length / finals.length;
  return { bands, invested, lossProb, months };
}

/** Random long only portfolios over the chosen assets, plus the max Sharpe and min volatility picks. */
export function frontier(rets: number[][], tickers: string[], n = 2500, seed = 7) {
  const k = tickers.length;
  const T = rets[0]?.length || 0;
  const mu = rets.map((r) => (r.reduce((a, b) => a + b, 0) / T) * TD);
  const cov: number[][] = Array.from({ length: k }, () => new Array(k).fill(0));
  for (let i = 0; i < k; i++) {
    const mi = mu[i] / TD;
    for (let j = i; j < k; j++) {
      const mj = mu[j] / TD;
      let s = 0;
      for (let t = 0; t < T; t++) s += (rets[i][t] - mi) * (rets[j][t] - mj);
      cov[i][j] = cov[j][i] = (s / (T - 1)) * TD;
    }
  }
  const rand = rng(seed);
  const pts: { vol: number; ret: number; sharpe: number; w: number[] }[] = [];
  const evalW = (w: number[]) => {
    let r = 0;
    let v = 0;
    for (let i = 0; i < k; i++) {
      r += w[i] * mu[i];
      for (let j = 0; j < k; j++) v += w[i] * w[j] * cov[i][j];
    }
    const vol = Math.sqrt(Math.max(v, 0));
    return { vol, ret: r, sharpe: vol ? r / vol : 0, w };
  };
  for (let p = 0; p < n; p++) {
    const raw = tickers.map(() => -Math.log(1 - rand() * 0.999999));
    const s = raw.reduce((a, b) => a + b, 0);
    pts.push(evalW(raw.map((x) => x / s)));
  }
  for (let i = 0; i < k; i++) pts.push(evalW(tickers.map((_, j) => (j === i ? 1 : 0))));
  const best = pts.reduce((a, b) => (b.sharpe > a.sharpe ? b : a));
  const minVol = pts.reduce((a, b) => (b.vol < a.vol ? b : a));
  return { pts, best, minVol, mu, evalW };
}

/** Price change of a fixed rate bond for a parallel yield move, by full repricing. */
export function repriceBond(cashflows: [string, number][], asOf: string, ytmPct: number, shockBp: number, freq = 2) {
  const t0 = new Date(asOf).getTime();
  const pv = (y: number) =>
    cashflows.reduce((s, [d, cf]) => {
      const t = (new Date(d).getTime() - t0) / (365.25 * 864e5);
      return s + cf / Math.pow(1 + y / 100 / freq, t * freq);
    }, 0);
  const base = pv(ytmPct);
  return { base, shocked: pv(ytmPct + shockBp / 100) };
}

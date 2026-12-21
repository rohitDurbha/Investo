import { useEffect, useState } from "react";

export type Num = number | null;

export interface Security {
  name: string;
  asset_class: string;
  sector: string;
  region: string;
  kind: string;
  duration: number | null;
}
export interface Market {
  as_of: string;
  dates: string[];
  securities: Record<string, Security>;
  close: Record<string, Num[]>;
  dividends: Record<string, [string, number][]>;
  splits: Record<string, [string, number][]>;
}
export interface Curve {
  tenors: string[];
  years: number[];
  source: string;
  dates: string[];
  values: Num[][];
}
export interface Metrics {
  total_return: number;
  ann_return: number;
  volatility: number;
  sharpe: number;
  sortino: number;
  max_drawdown: number;
  dd_peak: string | null;
  dd_trough: string | null;
  calmar: number;
  var95: number;
  cvar95: number;
  best_day: number;
  worst_day: number;
  win_rate: number;
  days: number;
  beta: number;
  alpha: number;
  bench_total: number;
  bench_ann: number;
  excess: number;
  tracking_error: number;
  info_ratio: number;
  correlation: number;
  up_capture: number;
  down_capture: number;
  pnl: number;
  start: string;
}
export interface Holding {
  ticker: string;
  name: string;
  asset_class: string;
  sector: string;
  region: string;
  kind: string;
  qty: number;
  price: number;
  prev_price: number;
  mv: number;
  weight: number;
  cost: number;
  avg_cost: number;
  unrealized: number;
  unrealized_pct: number;
  realized: number;
  income: number;
  total_pnl: number;
  day_pnl: number;
  day_ret: number;
  pnl_1y: number;
  spark: Num[];
  lots: [string, number, number][];
  first_bought: string | null;
  duration?: number;
}
export interface Bond {
  id: string;
  name: string;
  issuer: string;
  kind: string;
  rating: string;
  coupon: number;
  maturity: string;
  freq: number;
  spread_bp: number;
  face: number;
  mv: number;
  weight: number;
  clean: number;
  accrued: number;
  dirty: number;
  ytm: number;
  mod_duration: number;
  convexity: number;
  dv01: number;
  years: number;
  cashflows: [string, number][];
}
export interface Fund {
  ticker: string;
  name: string;
  sector: string;
  mv: number;
  weight: number;
  mod_duration: number;
  convexity: number;
  dv01: number;
}
export interface Portfolio {
  id: string;
  name: string;
  tagline: string;
  benchmark: string;
  start: string;
  as_of: string;
  rebalance: string;
  monthly_deposit: number;
  summary: {
    nav: number;
    cash: number;
    invested: number;
    deposits: number;
    total_pnl: number;
    day_pnl: number;
    day_ret: number;
    unrealized: number;
    realized: number;
    income: number;
    income_ttm: number;
    yield_ttm: number;
    mwr: number | null;
    twr: number;
    positions: number;
  };
  series: { dates: string[]; nav: Num[]; deposits: Num[]; pnl: Num[]; twr: Num[]; bench: Num[]; drawdown: Num[]; cash: Num[] };
  class_mv: Record<string, Num[]>;
  holding_pnl: Record<string, Num[]>;
  metrics: Record<string, Metrics>;
  monthly: { year: number; month: number; ret: number }[];
  bench_monthly: { year: number; month: number; ret: number }[];
  holdings: Holding[];
  closed: Holding[];
  allocation: Record<string, { name: string; value: number; weight: number }[]>;
  risk: {
    tickers: string[];
    corr: number[][];
    contrib: { ticker: string; weight: number; vol: number; risk_share: number }[];
    vol: number;
  };
  income_monthly: { month: string; dividend: number; coupon: number; interest: number }[];
  realized_by_year: Record<string, number>;
  fixed_income: {
    bonds: Bond[];
    funds: Fund[];
    sleeve_mv: number;
    sleeve_duration: number;
    portfolio_duration: number;
    dv01: number;
    sleeve_yield: number | null;
    ladder: { year: string; amount: number }[];
  };
  contributors: { ticker: string; pnl: number }[];
  transactions: { cols: string[]; rows: (string | number)[][] };
  closed_lots: { ticker: string; qty: number; opened: string; closed: string; cost: number; proceeds: number; gain: number; holding_days: number }[];
  targets: Record<string, number>;
}
export interface Break {
  id: string;
  ticker: string;
  kind: string;
  detail: string;
  diff_qty: number;
  diff_mv: number;
  expected_to_clear: boolean;
}
export interface ReconRow {
  ticker: string;
  qty_book: number;
  qty_cust: number;
  price_book: number;
  price_cust: number;
  mv_book: number;
  mv_cust: number;
  diff_qty: number;
  diff_mv: number;
  status: "Matched" | "Within tolerance" | "Break";
}
export interface Recon {
  portfolios: Record<
    string,
    {
      latest: {
        as_of: string;
        rows: ReconRow[];
        breaks: Break[];
        cash_book: number;
        cash_cust: number;
        cash_diff: number;
        match_rate: number;
        gross_break_value: number;
      };
      history: { date: string; breaks: number; value: number; match_rate: number }[];
    }
  >;
  prices: {
    source: string;
    checked: number;
    breaks: number;
    rows: { ticker: string; date: string; yahoo: number; other: number; diff_pct: number; days: number; status: string }[];
  };
}
export interface AI {
  generated_at: string;
  brief: { headline: string; summary: string; bullets: string[]; watch: string[]; model: string };
  reviews: Record<
    string,
    { summary: string; strengths: string[]; risks: string[]; ideas: string[]; holding_notes: Record<string, string>; model: string }
  >;
  breaks: { model: string; notes: Record<string, { explanation: string; next_step: string }> };
  models_available: string[];
  models_used: Record<string, number>;
  status: string;
}
export interface Meta {
  generated_at: string;
  as_of: string;
  synthetic: boolean;
  seconds: number;
  sources: { prices: string; curve: string; second_vendor: string; ai: string };
  tickers: number;
  days: number;
  start: string;
  notes: string[];
  rows: Record<string, number>;
  sizes: Record<string, number>;
  run_url: string | null;
  alpha_vantage?: { configured: boolean; calls_this_run: number; used_last_24h: number; daily_limit: number; daily_budget: number; cached_tickers: number; stopped: string | null };
  portfolios: { id: string; name: string; tagline: string; benchmark: string; nav: number; day_pnl: number; day_ret: number; twr: number }[];
}

export const dataUrl = (name: string) => `${import.meta.env.BASE_URL}data/${name}`;

const cache = new Map<string, Promise<unknown>>();
export function load<T>(name: string): Promise<T> {
  if (!cache.has(name)) {
    cache.set(
      name,
      fetch(dataUrl(name), { cache: "no-cache" }).then((r) => {
        if (!r.ok) throw new Error(`${name} returned ${r.status}`);
        return r.json();
      }),
    );
  }
  return cache.get(name) as Promise<T>;
}

export function useData<T>(name: string | null): { data: T | null; error: string | null } {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null });
  useEffect(() => {
    if (!name) return;
    let live = true;
    setState((s) => ({ data: s.data && name === (s as any)._n ? s.data : null, error: null }));
    load<T>(name)
      .then((d) => live && setState({ data: d, error: null }))
      .catch((e) => live && setState({ data: null, error: String(e.message || e) }));
    return () => {
      live = false;
    };
  }, [name]);
  return state;
}

export const PORTFOLIO_IDS = ["growth", "income", "balanced"] as const;

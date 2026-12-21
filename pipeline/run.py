"""Investo daily pipeline.

    python -m pipeline.run --out web/public/data            # real data
    python -m pipeline.run --out /tmp/data --offline        # synthetic, for tests

Ingest prices, dividends and the Treasury curve, rebuild the book of record for
each demo portfolio, compute P&L, performance, risk and fixed income analytics,
reconcile against the custodian and a second price vendor, ask free AI models
for commentary, then write investo.db plus the JSON files the web app reads.
"""

from __future__ import annotations

import argparse
import json
import logging
import math
import os
import sys
import time
from datetime import date, datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

from . import ai, analytics, db, ledger, recon, universe
from .bonds import Bond, model_yield
from .sources import secondary, synthetic, treasury, yahoo
from .sources.alphavantage import AlphaVantage
from .sources.market import MarketData
from .sources.treasury import TENOR_YEARS, TENORS

log = logging.getLogger("investo")
ROOT = Path(__file__).resolve().parent.parent
START = "2021-01-04"
WINDOWS = ["1M", "3M", "YTD", "1Y", "3Y", "ALL"]


def rnd(values, k=2):
    out = []
    for v in values:
        if v is None or (isinstance(v, float) and (math.isnan(v) or math.isinf(v))):
            out.append(None)
        else:
            out.append(round(float(v), k))
    return out


def clean(obj):
    """Make an object JSON safe (no NaN, numpy scalars become Python)."""
    if isinstance(obj, dict):
        return {str(k): clean(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [clean(v) for v in obj]
    if isinstance(obj, (np.floating, float)):
        f = float(obj)
        return None if math.isnan(f) or math.isinf(f) else round(f, 6)
    if isinstance(obj, np.integer):
        return int(obj)
    if isinstance(obj, (pd.Timestamp, datetime, date)):
        return obj.isoformat()[:10]
    return obj


def dump(path: Path, obj) -> int:
    text = json.dumps(clean(obj), separators=(",", ":"))
    path.write_text(text)
    return len(text)


# --------------------------------------------------------------------------
def load_market(offline: bool) -> MarketData:
    if offline:
        return synthetic.build(START)
    tickers = universe.all_tickers()
    y = yahoo.fetch(tickers, START)
    close = y["close"].sort_index()
    close = close[close.index >= pd.Timestamp(START)]
    # drop a trailing row that only a few tickers have (intraday partial print)
    while len(close) > 2 and close.iloc[-1].notna().mean() < 0.8:
        close = close.iloc[:-1]
    md = MarketData(close=close.ffill(limit=5), volume=y["volume"].reindex(close.index),
                    dividends=y["dividends"], splits=y["splits"],
                    source={t: "Yahoo Finance" for t in close.columns})
    if y["missing"]:
        md.notes.append("Missing from Yahoo: " + ", ".join(y["missing"]))
    curve, src = treasury.fetch(START)
    md.curve, md.curve_source = curve, src
    return md


def check_market(md: MarketData) -> None:
    need = {"SPY", "AGG", "TLT"}
    have = set(md.close.columns)
    missing = need - have
    coverage = len(have & set(universe.all_tickers())) / len(universe.all_tickers())
    if missing or coverage < 0.85:
        raise RuntimeError(f"Market data incomplete: coverage {coverage:.0%}, missing {sorted(missing)}")
    if md.curve is None or md.curve.isna().all().all():
        raise RuntimeError("Yield curve missing")


def meta_for(ticker: str, bonds: dict[str, Bond]) -> dict:
    if ticker in bonds:
        b = bonds[ticker]
        return dict(name=b.name, asset_class="Fixed Income", sector=b.kind, region="US", kind="Bond")
    for row in universe.security_rows():
        if row["ticker"] == ticker:
            return {k: row[k] for k in ("name", "asset_class", "sector", "region", "kind")}
    return dict(name=ticker, asset_class="Other", sector="Other", region="Other", kind="Other")


# --------------------------------------------------------------------------
def build_portfolio(spec, res, md, bonds, tr, bench_ret, rf_daily):
    daily = res["daily"]
    pos = res["positions"]
    dates = daily.index
    d_last, d_prev = dates[-1], dates[-2]
    nav = float(daily["nav"].iloc[-1])
    ret = daily["ret"].iloc[1:]
    bret = bench_ret.reindex(dates).fillna(0.0)

    # --- holdings -------------------------------------------------------
    last = pos[pos["date"] == d_last].set_index("ticker")
    prev = pos[pos["date"] == d_prev].set_index("ticker")
    pnl_wide = pos.pivot(index="date", columns="ticker", values="total_pnl").reindex(dates).ffill().fillna(0.0)
    px_wide = pos.pivot(index="date", columns="ticker", values="price").reindex(dates).ffill()
    holdings, closed = [], []
    lots_by = {}
    for l in res["lots"]:
        lots_by.setdefault(l["ticker"], []).append(l)
    for t, r in last.iterrows():
        m = meta_for(t, bonds)
        row = dict(ticker=t, **m, qty=r.qty, price=r.price, mv=r.mv, cost=r.cost,
                   unrealized=r.unrealized, realized=r.realized, income=r.income, total_pnl=r.total_pnl)
        if r.qty > 1e-9:
            p_prev = float(prev.at[t, "price"]) if t in prev.index else r.price
            day = float(pnl_wide[t].iloc[-1] - pnl_wide[t].iloc[-2]) if t in pnl_wide else 0.0
            start_idx = pnl_wide.index.searchsorted(analytics.window_start(dates, "1Y"))
            row.update(weight=r.mv / nav, avg_cost=r.cost / r.qty, prev_price=p_prev,
                       day_pnl=day, day_ret=(r.price / p_prev - 1) if p_prev else 0.0,
                       unrealized_pct=(r.unrealized / r.cost) if r.cost else 0.0,
                       pnl_1y=float(pnl_wide[t].iloc[-1] - pnl_wide[t].iloc[start_idx]),
                       spark=rnd(px_wide[t].iloc[-90:].tolist(), 2),
                       lots=[[l["opened"], l["qty"], round(l["cost"], 4)] for l in lots_by.get(t, [])],
                       first_bought=next((x["date"] for x in res["transactions"]
                                          if x["ticker"] == t and x["type"] == "BUY"), None))
            if t in universe.BOND_FUNDS:
                row["duration"] = universe.BOND_FUNDS[t][3]
            holdings.append(row)
        else:
            closed.append(row)
    holdings.sort(key=lambda h: -h["mv"])

    # --- allocation -----------------------------------------------------
    def alloc(key):
        agg = {}
        for h in holdings:
            agg[h[key]] = agg.get(h[key], 0.0) + h["mv"]
        if key == "asset_class":
            agg["Cash"] = res["cash"]
        return sorted([dict(name=k, value=v, weight=v / nav) for k, v in agg.items() if v > 0.5],
                      key=lambda x: -x["value"])

    allocation = {k: alloc(k) for k in ("asset_class", "sector", "region", "kind")}

    # --- class mv history -------------------------------------------------
    pos2 = pos.copy()
    pos2["cls"] = pos2["ticker"].map(lambda t: meta_for(t, bonds)["asset_class"])
    cls = pos2.pivot_table(index="date", columns="cls", values="mv", aggfunc="sum").reindex(dates).fillna(0.0)
    cls["Cash"] = daily["cash"]

    # --- performance ----------------------------------------------------
    twr = (1 + daily["ret"]).cumprod()
    bidx = (1 + bret).cumprod()
    dd = twr / twr.cummax() - 1
    metrics = {}
    for w in WINDOWS:
        s = analytics.window_start(dates, w)
        mask = dates > s
        metrics[w] = analytics.metrics(daily["ret"][mask], bret[mask], rf_daily)
        pnl_w = float(daily["pnl"][mask].sum())
        metrics[w]["pnl"] = pnl_w
        metrics[w]["start"] = s.date().isoformat()
    flows = [(d.date(), -float(f)) for d, f in daily["flow"].items() if f > 0]
    flows.append((d_last.date(), nav))
    mwr = analytics.xirr(flows)
    deposits = float(daily["flow"].sum())
    income_ttm = float(daily["income"][dates > analytics.window_start(dates, "1Y")].sum())

    # --- income ----------------------------------------------------------
    tx = pd.DataFrame(res["transactions"])
    inc = tx[tx["type"].isin(["DIVIDEND", "COUPON", "INTEREST"])].copy()
    inc["month"] = inc["date"].str[:7]
    inc_m = inc.pivot_table(index="month", columns="type", values="amount", aggfunc="sum").fillna(0.0)
    income_monthly = [dict(month=m, dividend=float(r.get("DIVIDEND", 0)), coupon=float(r.get("COUPON", 0)),
                           interest=float(r.get("INTEREST", 0))) for m, r in inc_m.iterrows()]
    realized_by_year = {}
    for cl in res["closed_lots"]:
        y = cl["closed"][:4]
        realized_by_year[y] = realized_by_year.get(y, 0.0) + cl["gain"]

    # --- risk -------------------------------------------------------------
    eq_hold = [h for h in holdings if h["ticker"] in tr.columns]
    w = pd.Series({h["ticker"]: h["mv"] for h in eq_hold})
    risk = analytics.risk_decomposition(tr, w) if len(w) > 1 else {}

    # --- fixed income ----------------------------------------------------
    curve_row = md.curve.loc[d_last]
    fi_bonds, fi_funds, ladder = [], [], {}
    for h in holdings:
        if h["ticker"] in bonds:
            b = bonds[h["ticker"]]
            y = model_yield(b, d_last.date(), curve_row)
            rk = b.risk(d_last.date(), y)
            face = h["qty"] * 100
            fi_bonds.append(dict(id=b.id, name=b.name, issuer=b.issuer, kind=b.kind, rating=b.rating,
                                 coupon=b.coupon, maturity=b.maturity.isoformat(), freq=b.freq,
                                 spread_bp=b.spread_bp, face=face, mv=h["mv"], weight=h["weight"],
                                 clean=rk["clean"], accrued=rk["accrued"], dirty=rk["dirty"], ytm=rk["ytm"],
                                 mod_duration=rk["mod_duration"], convexity=rk["convexity"],
                                 dv01=rk["dv01_per_100"] * h["qty"],
                                 years=b.years_to_maturity(d_last.date()),
                                 cashflows=[[d, cf * h["qty"]] for d, cf in b.cashflows(d_last.date())]))
            for d, cf in b.cashflows(d_last.date()):
                ladder[d[:4]] = ladder.get(d[:4], 0.0) + cf * h["qty"]
        elif h["ticker"] in universe.BOND_FUNDS:
            _, sector, _, dur, cvx = universe.BOND_FUNDS[h["ticker"]]
            fi_funds.append(dict(ticker=h["ticker"], name=h["name"], sector=sector, mv=h["mv"],
                                 weight=h["weight"], mod_duration=dur, convexity=cvx,
                                 dv01=h["mv"] * dur * 0.0001))
    fi_items = fi_bonds + fi_funds
    fi_mv = sum(x["mv"] for x in fi_items)
    fixed_income = dict(
        bonds=fi_bonds, funds=fi_funds, sleeve_mv=fi_mv,
        sleeve_duration=sum(x["mv"] * x["mod_duration"] for x in fi_items) / fi_mv if fi_mv else 0.0,
        portfolio_duration=sum(x["mv"] * x["mod_duration"] for x in fi_items) / nav,
        dv01=sum(x["dv01"] for x in fi_items),
        sleeve_yield=(sum(x["mv"] * x["ytm"] for x in fi_bonds) / sum(x["mv"] for x in fi_bonds)) if fi_bonds else None,
        ladder=[dict(year=y, amount=v) for y, v in sorted(ladder.items())])

    # --- contributors -----------------------------------------------------
    s1y = pnl_wide.index.searchsorted(analytics.window_start(dates, "1Y"))
    contrib = sorted([dict(ticker=t, pnl=float(pnl_wide[t].iloc[-1] - pnl_wide[t].iloc[s1y]))
                      for t in pnl_wide.columns], key=lambda x: -x["pnl"])

    out = dict(
        id=spec["id"], name=spec["name"], tagline=spec.get("tagline", ""), benchmark=spec["benchmark"],
        start=spec["start"], as_of=d_last.date().isoformat(),
        rebalance=spec.get("rebalance"), monthly_deposit=spec.get("monthly_deposit", 0),
        summary=dict(nav=nav, cash=res["cash"], invested=nav - res["cash"], deposits=deposits,
                     total_pnl=nav - deposits, day_pnl=float(daily["pnl"].iloc[-1]),
                     day_ret=float(daily["ret"].iloc[-1]),
                     unrealized=sum(h["unrealized"] for h in holdings),
                     realized=float(sum(r["realized"] for r in last.to_dict("records"))),
                     income=float(sum(r["income"] for r in last.to_dict("records"))) + float(
                         tx.loc[tx["type"] == "INTEREST", "amount"].sum()),
                     income_ttm=income_ttm, yield_ttm=income_ttm / nav, mwr=mwr,
                     twr=float(twr.iloc[-1] - 1), positions=len(holdings)),
        series=dict(dates=[d.date().isoformat() for d in dates], nav=rnd(daily["nav"], 2),
                    deposits=rnd(daily["flow"].cumsum(), 2), pnl=rnd(daily["pnl"], 2),
                    twr=rnd(twr, 6), bench=rnd(bidx, 6), drawdown=rnd(dd, 6),
                    cash=rnd(daily["cash"], 2)),
        class_mv={c: rnd(cls[c], 0) for c in cls.columns},
        holding_pnl={t: rnd(pnl_wide[t], 0) for t in pnl_wide.columns},
        metrics=metrics,
        monthly=analytics.monthly_returns(ret),
        bench_monthly=analytics.monthly_returns(bret.iloc[1:]),
        holdings=holdings, closed=closed, allocation=allocation, risk=risk,
        income_monthly=income_monthly, realized_by_year=realized_by_year,
        fixed_income=fixed_income, contributors=contrib,
        transactions=dict(cols=["date", "type", "ticker", "qty", "price", "amount", "realized", "note"],
                          rows=[[x["date"], x["type"], x["ticker"], round(x["qty"], 4), round(x["price"], 4),
                                 x["amount"], x["realized"], x["note"]] for x in reversed(res["transactions"])]),
        closed_lots=list(reversed(res["closed_lots"]))[:400],
        targets=res["targets"],
    )
    return out


def brief_context(md: MarketData, portfolios: dict, news: list | None = None) -> dict:
    c = md.close
    d, p = c.index[-1], c.index[-2]
    moves = {t: float(c.at[d, t] / c.at[p, t] - 1) for t in ["SPY", "QQQ", "IWM", "AGG", "TLT", "GLD", "EFA"]
             if t in c and not np.isnan(c.at[p, t])}
    stocks = [t for t, v in universe.EQUITIES.items() if v[4] == "Stock" and t in c]
    rets = sorted([dict(ticker=t, ret=float(c.at[d, t] / c.at[p, t] - 1)) for t in stocks
                   if not np.isnan(c.at[p, t])], key=lambda x: -x["ret"])
    cv = md.curve
    return dict(date=d.date().isoformat(), moves=moves, top_gainers=rets[:5], top_losers=rets[-5:][::-1],
                ust10=float(cv.at[d, "10Y"]), ust2=float(cv.at[d, "2Y"]),
                ust10_change_bp=float((cv.at[d, "10Y"] - cv.at[p, "10Y"]) * 100),
                spread_2s10s_bp=float((cv.at[d, "10Y"] - cv.at[d, "2Y"]) * 100),
                vix=float(c.at[d, "^VIX"]) if "^VIX" in c else float("nan"),
                portfolios={k: dict(day_pnl=v["summary"]["day_pnl"], day_ret=v["summary"]["day_ret"])
                            for k, v in portfolios.items()},
                headlines=[dict(title=n["title"], sentiment=n["sentiment"]) for n in (news or [])[:12]])


def review_context(pf: dict) -> dict:
    h = pf["holdings"]
    return dict(name=pf["name"], benchmark=pf["benchmark"], nav=pf["summary"]["nav"],
                metrics_1y={k: v for k, v in pf["metrics"]["1Y"].items() if isinstance(v, (int, float))},
                since_inception=dict(twr=pf["summary"]["twr"], mwr=pf["summary"]["mwr"]),
                largest=dict(ticker=h[0]["ticker"], weight=h[0]["weight"]) if h else {},
                top5_weight=sum(x["weight"] for x in h[:5]),
                allocation=[(a["name"], round(a["weight"], 3)) for a in pf["allocation"]["asset_class"]],
                sectors=[(a["name"], round(a["weight"], 3)) for a in pf["allocation"]["sector"][:6]],
                top_contributors=pf["contributors"][:4], bottom_contributors=pf["contributors"][-3:][::-1],
                duration=pf["fixed_income"]["portfolio_duration"], income_yield=pf["summary"]["yield_ttm"])


# --------------------------------------------------------------------------
def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(ROOT / "web" / "public" / "data"))
    ap.add_argument("--offline", action="store_true")
    ap.add_argument("--brief-dir", default="")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    t0 = time.time()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    md = load_market(args.offline)
    md.align_curve()
    check_market(md)
    dates = md.dates
    log.info("market: %s tickers x %s days, curve from %s", md.close.shape[1], len(dates), md.curve_source)

    spec_all = json.loads((ROOT / "portfolios" / "portfolios.json").read_text())
    bonds = {b["id"]: Bond.from_dict(b) for b in spec_all["bonds"]}

    tr = pd.DataFrame({t: analytics.total_return_index(md.close[t], md.dividends.get(t))
                       for t in md.close.columns if t != "^VIX"})
    tr_ret = tr.pct_change().fillna(0.0)
    rf_daily = md.curve["3M"] / 100 / analytics.TRADING_DAYS
    bench_ret = {k: sum(tr_ret[t] * w for t, w in blend.items()) for k, blend in universe.BENCHMARK_BLENDS.items()}

    # secondary vendor for price reconciliation
    if args.offline:
        rng = np.random.default_rng(3)
        alt = {t: md.close[t].iloc[-10:] * (1 + rng.normal(0, 0.0004, 10)) for t in list(md.close.columns)[:20]}
        alt[list(alt)[3]] = alt[list(alt)[3]] * 1.012
        alt_label = "Synthetic second vendor"
        av = AlphaVantage(key="")
        news = []
    else:
        names = [t for t in universe.all_tickers() if not t.startswith("^")]
        av = AlphaVantage()
        alt, alt_label = secondary.fetch(names, av)
        news = av.news() if av.key else []

    results, pfs = {}, {}
    for spec in spec_all["portfolios"]:
        res = ledger.run(spec, md, bonds)
        results[spec["id"]] = res
        pfs[spec["id"]] = build_portfolio(spec, res, md, bonds, tr, bench_ret[spec["benchmark"]], rf_daily)
        log.info("%s nav %.0f", spec["id"], pfs[spec["id"]]["summary"]["nav"])

    # --- reconciliation ----------------------------------------------------
    recon_out = {}
    for pid, res in results.items():
        pos, daily = res["positions"], res["daily"]
        hist = []
        latest = None
        for d in daily.index[-30:]:
            h = pos[(pos["date"] == d) & (pos["qty"] > 1e-9)]
            rc = recon.reconcile(pid, d, h, float(daily.at[d, "cash"]), res["transactions"], md.close, bonds, alt)
            hist.append(dict(date=d.date().isoformat(), breaks=len(rc["breaks"]),
                             value=rc["gross_break_value"], match_rate=rc["match_rate"]))
            latest = rc
        recon_out[pid] = dict(latest=latest, history=hist)
    price_chk = recon.price_check(md.close, alt, alt_label)

    # --- AI ------------------------------------------------------------------
    client = ai.Client() if not args.offline else None
    if client is None:
        class _Off:  # offline stub that always falls back to rules
            available, used, models, error, calls = False, {}, [], "offline", 0

            def chat_json(self, *a, **k):
                return None
        client = _Off()
    all_breaks = [b for r in recon_out.values() for b in r["latest"]["breaks"]]
    # the five AI jobs run side by side, which keeps slow free models inside the time budget
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=5) as pool:
        f_brief = pool.submit(ai.market_brief, client, brief_context(md, pfs, news))
        f_reviews = {pid: pool.submit(ai.portfolio_review, client, review_context(pf)) for pid, pf in pfs.items()}
        f_breaks = pool.submit(ai.explain_breaks, client, all_breaks)
        brief = f_brief.result()
        reviews = {pid: f.result() for pid, f in f_reviews.items()}
        break_notes, break_model = f_breaks.result()
    if not args.offline:
        ai.remember(client)
    generated = datetime.now(timezone.utc).isoformat(timespec="seconds")
    ai_out = dict(generated_at=generated, brief=brief, reviews=reviews,
                  breaks=dict(model=break_model, notes=break_notes),
                  models_available=[m["id"] for m in getattr(client, "models", []) if m["id"] not in getattr(client, "dead", set())][:8],
                  models_used=getattr(client, "used", {}), calls=getattr(client, "calls", 0),
                  status=("live" if getattr(client, "used", {}) else "rules (no free model answered)") if getattr(client, "available", False) else f"rules ({client.error})")

    # --- exports -------------------------------------------------------------
    sizes = {}
    univ = {r["ticker"]: {k: r[k] for k in ("name", "asset_class", "sector", "region", "kind", "duration")}
            for r in universe.security_rows() if r["ticker"] in md.close.columns}
    market = dict(as_of=dates[-1].date().isoformat(), dates=[d.date().isoformat() for d in dates],
                  securities=univ,
                  close={t: rnd(md.close[t].tolist(), 2 if t != "^VIX" else 2) for t in md.close.columns},
                  dividends={t: [[d.date().isoformat(), round(float(a), 4)] for d, a in s.items()
                                 if d >= dates[0]] for t, s in md.dividends.items() if len(s)},
                  splits={t: [[d.date().isoformat(), float(a)] for d, a in s.items() if d >= dates[0]]
                          for t, s in md.splits.items() if len(s)})
    sizes["market.json"] = dump(out / "market.json", market)
    sizes["curve.json"] = dump(out / "curve.json", dict(
        tenors=TENORS, years=[TENOR_YEARS[t] for t in TENORS], source=md.curve_source,
        dates=market["dates"], values=[rnd(row, 3) for row in md.curve[TENORS].to_numpy().tolist()]))
    for pid, pf in pfs.items():
        sizes[f"portfolio_{pid}.json"] = dump(out / f"portfolio_{pid}.json", pf)
    sizes["recon.json"] = dump(out / "recon.json", dict(portfolios=recon_out, prices=price_chk))
    sizes["ai.json"] = dump(out / "ai.json", ai_out)
    sizes["news.json"] = dump(out / "news.json", dict(source="Alpha Vantage NEWS_SENTIMENT", items=news[:30]))

    # --- SQLite ----------------------------------------------------------------
    prices = md.close.stack().rename("close").reset_index()
    prices.columns = ["date", "ticker", "close"]
    vol = md.volume.reindex(md.close.index).stack().rename("volume").reset_index()
    vol.columns = ["date", "ticker", "volume"]
    prices = prices.merge(vol, on=["date", "ticker"], how="left")
    prices["date"] = prices["date"].dt.strftime("%Y-%m-%d")
    sec = pd.DataFrame(universe.security_rows())
    sec["source"] = sec["ticker"].map(md.source)
    curve_long = md.curve[TENORS].stack().rename("yield_pct").reset_index()
    curve_long.columns = ["date", "tenor", "yield_pct"]
    curve_long["date"] = curve_long["date"].dt.strftime("%Y-%m-%d")
    curve_long["years"] = curve_long["tenor"].map(TENOR_YEARS)

    def with_pid(rows, pid):
        df = pd.DataFrame(rows)
        if not df.empty:
            df.insert(0, "portfolio_id", pid)
        return df

    tx_all, pos_all, daily_all, lots_all, rl_all, met_all, rp_all, rb_all = [], [], [], [], [], [], [], []
    for pid, res in results.items():
        tx_all.append(with_pid(res["transactions"], pid))
        p = res["positions"]
        p = p[p["date"] >= p["date"].unique()[-252]].copy()  # trailing year keeps the shipped file small
        p["date"] = p["date"].dt.strftime("%Y-%m-%d")
        p = p.rename(columns={"mv": "market_value", "cost": "cost_basis"})
        p.insert(0, "portfolio_id", pid)
        pos_all.append(p)
        dd = res["daily"].reset_index()
        dd["date"] = dd["date"].dt.strftime("%Y-%m-%d")
        dd.insert(0, "portfolio_id", pid)
        daily_all.append(dd)
        lots_all.append(with_pid(res["lots"], pid))
        rl_all.append(with_pid(res["closed_lots"], pid))
        for wnd, mm in pfs[pid]["metrics"].items():
            for k, v in mm.items():
                if isinstance(v, (int, float)) and not (isinstance(v, float) and math.isnan(v)):
                    met_all.append(dict(portfolio_id=pid, window=wnd, metric=k, value=float(v)))
        lt = recon_out[pid]["latest"]
        rp = pd.DataFrame(lt["rows"])
        rp.insert(0, "as_of", lt["as_of"])
        rp.insert(0, "portfolio_id", pid)
        rp_all.append(rp)
        rb = pd.DataFrame(lt["breaks"])
        if not rb.empty:
            rb.insert(1, "portfolio_id", pid)
            rb.insert(2, "as_of", lt["as_of"])
            rb["expected_to_clear"] = rb["expected_to_clear"].astype(int)
        rb_all.append(rb)
    divs = pd.DataFrame([dict(ex_date=d.date().isoformat(), ticker=t, amount=float(a))
                         for t, s in md.dividends.items() for d, a in s.items()])
    spl = pd.DataFrame([dict(date=d.date().isoformat(), ticker=t, ratio=float(a))
                        for t, s in md.splits.items() for d, a in s.items()])
    pc = pd.DataFrame(price_chk["rows"])
    if not pc.empty:
        pc["source"] = alt_label
    ai_rows = [dict(scope="market_brief", model=brief.get("model"), generated_at=generated,
                    content=json.dumps(brief))]
    ai_rows += [dict(scope=f"review:{k}", model=v.get("model"), generated_at=generated, content=json.dumps(v))
                for k, v in reviews.items()]
    pf_rows = pd.DataFrame([dict(id=s["id"], name=s["name"], benchmark=s["benchmark"], start=s["start"],
                                 spec=json.dumps(s)) for s in spec_all["portfolios"]])
    bond_rows = pd.DataFrame([dict(b) for b in spec_all["bonds"]])
    counts = db.write(out / "investo.db", dict(
        securities=sec, prices=prices, dividends=divs, splits=spl, yield_curve=curve_long, bonds=bond_rows,
        portfolios=pf_rows, transactions=pd.concat(tx_all), positions_daily=pd.concat(pos_all),
        portfolio_daily=pd.concat(daily_all), tax_lots=pd.concat(lots_all),
        realized_lots=pd.concat(rl_all), metrics=pd.DataFrame(met_all),
        recon_positions=pd.concat(rp_all), recon_breaks=pd.concat(rb_all), price_checks=pc,
        ai_insights=pd.DataFrame(ai_rows),
        runs=pd.DataFrame([dict(generated_at=generated, as_of=market["as_of"], detail=json.dumps(md.notes))])))
    sizes["investo.db"] = (out / "investo.db").stat().st_size

    meta = dict(generated_at=generated, as_of=market["as_of"], synthetic=bool(args.offline),
                seconds=round(time.time() - t0, 1),
                sources=dict(prices="Yahoo Finance (yfinance)" if not args.offline else "Synthetic",
                             curve=md.curve_source, second_vendor=alt_label,
                             ai=ai_out["status"]),
                tickers=int(md.close.shape[1]), days=len(dates), start=market["dates"][0],
                notes=md.notes, rows=counts, sizes=sizes, alpha_vantage=av.summary(),
                run_url=(f"{os.environ.get('GITHUB_SERVER_URL')}/{os.environ.get('GITHUB_REPOSITORY')}/actions/runs/"
                         f"{os.environ.get('GITHUB_RUN_ID')}") if os.environ.get("GITHUB_RUN_ID") else None,
                portfolios=[dict(id=p["id"], name=p["name"], tagline=p["tagline"], benchmark=p["benchmark"],
                                 nav=p["summary"]["nav"], day_pnl=p["summary"]["day_pnl"],
                                 day_ret=p["summary"]["day_ret"], twr=p["summary"]["twr"]) for p in pfs.values()])
    dump(out / "meta.json", meta)

    if args.brief_dir and not args.offline:
        bdir = Path(args.brief_dir)
        bdir.mkdir(parents=True, exist_ok=True)
        lines = [f"# {brief['headline']}", "", f"Market close {market['as_of']}. Written by {brief.get('model')}.", "",
                 brief["summary"], ""] + [f"- {b}" for b in brief.get("bullets", [])]
        if brief.get("watch"):
            lines += ["", "Worth watching", ""] + [f"- {w}" for w in brief["watch"]]
        (bdir / f"{market['as_of']}.md").write_text("\n".join(lines) + "\n")
    log.info("done in %.1fs, sizes %s", time.time() - t0, sizes)
    return 0


if __name__ == "__main__":
    sys.exit(main())

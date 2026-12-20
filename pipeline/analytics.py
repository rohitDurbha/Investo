"""Performance and risk analytics on daily return series."""

from __future__ import annotations

import math
from datetime import date

import numpy as np
import pandas as pd

TRADING_DAYS = 252


def total_return_index(close: pd.Series, divs: pd.Series | None) -> pd.Series:
    c = close.ffill()
    d = pd.Series(0.0, index=c.index)
    if divs is not None and len(divs):
        # map each ex date to the first trading day on or after it
        for ex, amt in divs.items():
            idx = c.index.searchsorted(ex)
            if idx < len(c):
                d.iloc[idx] += amt
    r = ((c + d) / c.shift(1) - 1).fillna(0.0)
    return (1 + r).cumprod()


def window_start(dates: pd.DatetimeIndex, key: str) -> pd.Timestamp:
    end = dates[-1]
    if key == "ALL":
        return dates[0]
    if key == "YTD":
        prior = dates[dates < pd.Timestamp(end.year, 1, 1)]
        return prior[-1] if len(prior) else dates[0]
    offs = {"1M": pd.DateOffset(months=1), "3M": pd.DateOffset(months=3), "6M": pd.DateOffset(months=6),
            "1Y": pd.DateOffset(years=1), "3Y": pd.DateOffset(years=3), "5Y": pd.DateOffset(years=5)}[key]
    target = end - offs
    prior = dates[dates <= target]
    return prior[-1] if len(prior) else dates[0]


def max_drawdown(idx: pd.Series) -> tuple[float, pd.Timestamp | None, pd.Timestamp | None]:
    peak = idx.cummax()
    dd = idx / peak - 1
    trough = dd.idxmin() if len(dd) else None
    if trough is None:
        return 0.0, None, None
    pk = idx.loc[:trough].idxmax()
    return float(dd.min()), pk, trough


def metrics(ret: pd.Series, bench: pd.Series | None, rf_daily: pd.Series | None) -> dict:
    ret = ret.dropna()
    n = len(ret)
    if n < 2:
        return {}
    idx = (1 + ret).cumprod()
    total = float(idx.iloc[-1] - 1)
    years = n / TRADING_DAYS
    ann = (1 + total) ** (1 / years) - 1 if years >= 1 else total
    vol = float(ret.std(ddof=1) * math.sqrt(TRADING_DAYS))
    rf = rf_daily.reindex(ret.index).fillna(0.0) if rf_daily is not None else pd.Series(0.0, index=ret.index)
    ex = ret - rf
    sharpe = float(ex.mean() / ret.std(ddof=1) * math.sqrt(TRADING_DAYS)) if ret.std() > 0 else 0.0
    downside = ret[ret < 0].std(ddof=1) * math.sqrt(TRADING_DAYS) if (ret < 0).sum() > 2 else float("nan")
    sortino = float(ex.mean() * TRADING_DAYS / downside) if downside and downside > 0 else 0.0
    mdd, pk, tr = max_drawdown(idx)
    q05 = float(np.quantile(ret, 0.05))
    cvar = float(ret[ret <= q05].mean())
    out = dict(total_return=total, ann_return=ann, volatility=vol, sharpe=sharpe, sortino=sortino,
               max_drawdown=mdd, dd_peak=pk.date().isoformat() if pk is not None else None,
               dd_trough=tr.date().isoformat() if tr is not None else None,
               calmar=float(ann / abs(mdd)) if mdd < 0 else 0.0,
               var95=-q05, cvar95=-cvar, best_day=float(ret.max()), worst_day=float(ret.min()),
               win_rate=float((ret > 0).mean()), days=n)
    if bench is not None:
        b = bench.reindex(ret.index).fillna(0.0)
        cov = np.cov(ret, b, ddof=1)
        beta = float(cov[0, 1] / cov[1, 1]) if cov[1, 1] > 0 else 0.0
        btot = float((1 + b).prod() - 1)
        bann = (1 + btot) ** (1 / years) - 1 if years >= 1 else btot
        rfa = float(rf.mean() * TRADING_DAYS)
        alpha = ann - (rfa + beta * (bann - rfa))
        active = ret - b
        te = float(active.std(ddof=1) * math.sqrt(TRADING_DAYS))
        up, dn = b > 0, b < 0
        out.update(beta=beta, alpha=float(alpha), bench_total=btot, bench_ann=bann,
                   excess=total - btot, tracking_error=te,
                   info_ratio=float((ann - bann) / te) if te > 0 else 0.0,
                   correlation=float(np.corrcoef(ret, b)[0, 1]) if b.std() > 0 else 0.0,
                   up_capture=float(ret[up].mean() / b[up].mean()) if up.sum() and b[up].mean() else 0.0,
                   down_capture=float(ret[dn].mean() / b[dn].mean()) if dn.sum() and b[dn].mean() else 0.0)
    return out


def xirr(flows: list[tuple[date, float]]) -> float | None:
    """Money weighted return. Flows are investor perspective (deposits negative)."""
    if len(flows) < 2:
        return None
    t0 = flows[0][0]
    ts = np.array([(d - t0).days / 365.25 for d, _ in flows])
    cf = np.array([a for _, a in flows])

    def npv(r):
        return float(np.sum(cf / (1 + r) ** ts))

    lo, hi = -0.95, 5.0
    flo, fhi = npv(lo), npv(hi)
    if flo * fhi > 0:
        return None
    for _ in range(200):
        mid = (lo + hi) / 2
        fm = npv(mid)
        if abs(fm) < 1e-6:
            break
        if flo * fm < 0:
            hi, fhi = mid, fm
        else:
            lo, flo = mid, fm
    return (lo + hi) / 2


def monthly_returns(ret: pd.Series) -> list[dict]:
    m = (1 + ret).groupby([ret.index.year, ret.index.month]).prod() - 1
    return [dict(year=int(y), month=int(mo), ret=round(float(v), 6)) for (y, mo), v in m.items()]


def risk_decomposition(tr: pd.DataFrame, weights: pd.Series) -> dict:
    """Correlation matrix and contribution to volatility using the last year of returns."""
    rets = tr.pct_change().iloc[-TRADING_DAYS:].dropna(how="all").fillna(0.0)
    cols = [c for c in weights.index if c in rets.columns]
    if len(cols) < 2:
        return dict(tickers=cols, corr=[], contrib=[], vol=0.0)
    r = rets[cols]
    w = weights.reindex(cols).fillna(0.0)
    w = w / w.sum() if w.sum() else w
    cov = r.cov().to_numpy() * TRADING_DAYS
    wv = w.to_numpy()
    port_var = float(wv @ cov @ wv)
    port_vol = math.sqrt(port_var) if port_var > 0 else 0.0
    mrc = cov @ wv
    rc = wv * mrc / port_var if port_var > 0 else np.zeros_like(wv)
    corr = r.corr().fillna(0.0).to_numpy()
    asset_vol = np.sqrt(np.diag(cov))
    return dict(tickers=cols, corr=np.round(corr, 3).tolist(),
                contrib=[dict(ticker=c, weight=round(float(wv[i]), 4), vol=round(float(asset_vol[i]), 4),
                              risk_share=round(float(rc[i]), 4)) for i, c in enumerate(cols)],
                vol=round(port_vol, 4))

"""Deterministic synthetic market used only by tests and offline development.

The published site never uses this. run.py refuses to deploy synthetic data.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from ..universe import BOND_FUNDS, EQUITIES
from .treasury import TENORS, TENOR_YEARS
from .market import MarketData


def build(start: str = "2021-01-04", end: str | None = None, seed: int = 7) -> MarketData:
    rng = np.random.default_rng(seed)
    end = end or pd.Timestamp.today().normalize().strftime("%Y-%m-%d")
    dates = pd.bdate_range(start, end)
    n = len(dates)
    t = np.arange(n) / 252

    # Rate path: low in 2021, sharp rise through 2022, plateau, gentle easing.
    short = np.interp(t, [0, 1, 2, 2.8, 4, 6], [0.05, 0.3, 4.3, 5.4, 4.3, 3.6])
    long_ = np.interp(t, [0, 1, 2, 2.8, 4, 6], [1.6, 1.9, 3.9, 4.6, 4.5, 4.4])
    curve = {}
    for tenor in TENORS:
        w = min(TENOR_YEARS[tenor] / 10, 1.0) ** 0.5
        base = short * (1 - w) + long_ * w
        noise = np.cumsum(rng.normal(0, 0.02, n))
        curve[tenor] = np.clip(base + noise - noise.mean() * 0.3, 0.01, None)
    curve_df = pd.DataFrame(curve, index=dates)

    market = rng.normal(0.0004, 0.011, n)
    rate_chg = np.diff(np.r_[long_[0], curve_df["10Y"].to_numpy()]) / 100
    close, vol, divs = {}, {}, {}
    for i, (tk, meta) in enumerate(EQUITIES.items()):
        beta = 0.6 + (i % 7) * 0.12
        idio = rng.normal(0.0002, 0.012 + (i % 5) * 0.002, n)
        r = beta * market + idio
        p0 = 30 + (i * 37) % 400
        close[tk] = p0 * np.exp(np.cumsum(r))
        vol[tk] = rng.integers(1_000_000, 40_000_000, n)
        if i % 3 != 2:
            qd = dates[dates.month.isin([3, 6, 9, 12]) & (dates.day > 10)]
            ex = qd.to_series().groupby([qd.year, qd.month]).first().values
            divs[tk] = pd.Series(close[tk][0] * 0.004, index=pd.DatetimeIndex(ex))
    for tk, (_, _, _, dur, cvx) in BOND_FUNDS.items():
        r = -dur * rate_chg + rng.normal(0.00012, 0.0015, n)
        close[tk] = 100 * np.exp(np.cumsum(r))
        vol[tk] = rng.integers(500_000, 10_000_000, n)
        me = dates[dates.is_month_start | (dates.day <= 3)]
        ex = me.to_series().groupby([me.year, me.month]).first().values
        divs[tk] = pd.Series(0.25, index=pd.DatetimeIndex(ex))
    close["^VIX"] = np.clip(18 + np.cumsum(rng.normal(0, 0.6, n)) * 0.3, 11, 40)
    vol["^VIX"] = np.zeros(n)

    md = MarketData(close=pd.DataFrame(close, index=dates), volume=pd.DataFrame(vol, index=dates),
                    dividends=divs, splits={}, source={k: "synthetic" for k in close},
                    curve=curve_df, curve_source="synthetic")
    md.notes.append("Synthetic market data for offline development")
    return md

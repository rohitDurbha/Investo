"""Fixed rate bond math: schedules, accrued interest, pricing off the Treasury curve,
yield, duration, convexity and DV01.

Bonds are priced at the par curve yield for their remaining maturity plus a
spread (zero for Treasuries). Prices are per 100 face.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

import numpy as np
import pandas as pd
from dateutil.relativedelta import relativedelta

from .sources.treasury import TENOR_YEARS, TENORS


@dataclass(frozen=True)
class Bond:
    id: str
    name: str
    issuer: str
    kind: str  # Treasury or Corporate
    coupon: float  # percent
    maturity: date
    issue: date
    freq: int = 2
    spread_bp: float = 0.0
    rating: str = "AA+"

    @staticmethod
    def from_dict(d: dict) -> "Bond":
        return Bond(id=d["id"], name=d["name"], issuer=d["issuer"], kind=d["kind"],
                    coupon=float(d["coupon"]), maturity=date.fromisoformat(d["maturity"]),
                    issue=date.fromisoformat(d["issue"]), freq=int(d.get("freq", 2)),
                    spread_bp=float(d.get("spread_bp", 0)), rating=d.get("rating", "AA+"))

    def schedule(self) -> list[date]:
        """All coupon dates from first after issue through maturity."""
        months = 12 // self.freq
        dates, d, k = [], self.maturity, 0
        while d > self.issue:
            dates.append(d)
            k += 1
            d = self.maturity - relativedelta(months=months * k)
        return sorted(dates)

    def prev_next(self, settle: date) -> tuple[date, date]:
        sched = self.schedule()
        months = 12 // self.freq
        nxt = next((c for c in sched if c > settle), self.maturity)
        prev = nxt - relativedelta(months=months)
        return prev, nxt

    def accrued(self, settle: date, basis: str = "act/act") -> float:
        if settle >= self.maturity or settle < self.issue:
            return 0.0
        prev, nxt = self.prev_next(settle)
        prev = max(prev, self.issue)
        cpn = self.coupon / self.freq
        if basis == "30/360":
            d1, d2 = prev, settle
            days = 360 * (d2.year - d1.year) + 30 * (d2.month - d1.month) + (min(d2.day, 30) - min(d1.day, 30))
            return cpn * days / (360 / self.freq)
        full_prev = nxt - relativedelta(months=12 // self.freq)
        return cpn * (settle - prev).days / max((nxt - full_prev).days, 1)

    def years_to_maturity(self, settle: date) -> float:
        return max((self.maturity - settle).days / 365.25, 0.0)

    def dirty_price(self, settle: date, ytm_pct: float) -> float:
        if settle >= self.maturity:
            return 100.0
        y = ytm_pct / 100 / self.freq
        prev, nxt = self.prev_next(settle)
        period = max((nxt - prev).days, 1)
        w = (nxt - settle).days / period
        flows = [c for c in self.schedule() if c > settle]
        cpn = self.coupon / self.freq
        pv = 0.0
        for k, c in enumerate(flows):
            cf = cpn + (100.0 if c == self.maturity else 0.0)
            pv += cf / (1 + y) ** (k + w)
        return pv

    def clean_price(self, settle: date, ytm_pct: float) -> float:
        return self.dirty_price(settle, ytm_pct) - self.accrued(settle)

    def risk(self, settle: date, ytm_pct: float) -> dict:
        p = self.dirty_price(settle, ytm_pct)
        up = self.dirty_price(settle, ytm_pct + 0.01)
        dn = self.dirty_price(settle, ytm_pct - 0.01)
        dy = 0.0001
        mod_dur = (dn - up) / (2 * p * dy) if p else 0.0
        convexity = (up + dn - 2 * p) / (p * dy * dy) if p else 0.0
        return dict(dirty=p, clean=p - self.accrued(settle), accrued=self.accrued(settle),
                    ytm=ytm_pct, mod_duration=mod_dur, convexity=convexity,
                    dv01_per_100=(dn - up) / 2)

    def cashflows(self, settle: date) -> list[tuple[str, float]]:
        cpn = self.coupon / self.freq
        return [(c.isoformat(), cpn + (100.0 if c == self.maturity else 0.0))
                for c in self.schedule() if c > settle]


def curve_yield(curve_row: pd.Series, years: float) -> float:
    xs = np.array([TENOR_YEARS[t] for t in TENORS])
    ys = curve_row.reindex(TENORS).to_numpy(dtype=float)
    ok = ~np.isnan(ys)
    if ok.sum() == 0:
        return float("nan")
    return float(np.interp(years, xs[ok], ys[ok]))


def model_yield(bond: Bond, settle: date, curve_row: pd.Series) -> float:
    return curve_yield(curve_row, max(bond.years_to_maturity(settle), 1 / 12)) + bond.spread_bp / 100

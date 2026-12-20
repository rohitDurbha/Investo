"""Book of record. Turns a portfolio plan into an executed ledger, FIFO tax lots,
daily positions and daily NAV.

Trades fill at the official close of their trade date. Dividends are booked on
the ex date to whoever held the shares the day before. Coupons and maturities
follow each bond's schedule. Idle cash earns the 3 month T-bill rate.
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field
from datetime import date

import numpy as np
import pandas as pd

from .bonds import Bond, model_yield
from .sources.market import MarketData


@dataclass
class Lot:
    qty: float
    cost: float  # per unit
    opened: date


@dataclass
class Position:
    ticker: str
    lots: deque = field(default_factory=deque)
    realized: float = 0.0
    income: float = 0.0

    @property
    def qty(self) -> float:
        return sum(l.qty for l in self.lots)

    @property
    def cost_basis(self) -> float:
        return sum(l.qty * l.cost for l in self.lots)


class Book:
    def __init__(self, spec: dict, md: MarketData, bonds: dict[str, Bond]):
        self.spec = spec
        self.md = md
        self.bonds = bonds
        self.cash = 0.0
        self.pos: dict[str, Position] = {}
        self.txns: list[dict] = []
        self.targets = dict(spec["targets"])
        self.reserve = float(spec.get("cash_reserve", 0.0))
        self._bond_px: dict[tuple[str, date], float] = {}
        self.interest_accrued = 0.0
        self.closed_lots: list[dict] = []

    # ----- prices -------------------------------------------------------
    def price(self, ticker: str, d: pd.Timestamp) -> float:
        if ticker in self.bonds:
            key = (ticker, d.date())
            if key not in self._bond_px:
                b = self.bonds[ticker]
                if d.date() >= b.maturity:
                    px = 100.0
                else:
                    y = model_yield(b, d.date(), self.md.curve.loc[d])
                    px = b.dirty_price(d.date(), y)
                self._bond_px[key] = px
            return self._bond_px[key]
        return float(self.md.close.at[d, ticker])

    def tradable(self, ticker: str, d: pd.Timestamp) -> bool:
        if ticker in self.bonds:
            b = self.bonds[ticker]
            return b.issue <= d.date() < b.maturity
        return ticker in self.md.close.columns and not np.isnan(self.md.close.at[d, ticker])

    # ----- bookkeeping --------------------------------------------------
    def _p(self, t: str) -> Position:
        if t not in self.pos:
            self.pos[t] = Position(t)
        return self.pos[t]

    def log(self, d, kind, ticker="", qty=0.0, price=0.0, amount=0.0, realized=0.0, note=""):
        self.txns.append(dict(date=d.date().isoformat(), type=kind, ticker=ticker,
                              qty=round(qty, 6), price=round(price, 6), amount=round(amount, 2),
                              realized=round(realized, 2), note=note))

    def deposit(self, d, amount, note="Contribution"):
        self.cash += amount
        self.log(d, "DEPOSIT", amount=amount, note=note)
        return amount

    def buy(self, d, ticker, amount, note=""):
        if amount <= 1 or not self.tradable(ticker, d):
            return 0.0
        px = self.price(ticker, d)
        qty = round(amount / px, 4)
        if qty <= 0:
            return 0.0
        cost = qty * px
        self.cash -= cost
        self._p(ticker).lots.append(Lot(qty, px, d.date()))
        self.log(d, "BUY", ticker, qty, px, -cost, note=note)
        return cost

    def sell(self, d, ticker, qty, note="", price=None, kind="SELL"):
        p = self.pos.get(ticker)
        if not p or qty <= 0:
            return 0.0
        qty = min(qty, p.qty)
        px = self.price(ticker, d) if price is None else price
        left, realized = qty, 0.0
        while left > 1e-9 and p.lots:
            lot = p.lots[0]
            take = min(lot.qty, left)
            gain = take * (px - lot.cost)
            realized += gain
            self.closed_lots.append(dict(ticker=ticker, qty=round(take, 6), opened=lot.opened.isoformat(),
                                         closed=d.date().isoformat(), cost=round(lot.cost, 6),
                                         proceeds=round(px, 6), gain=round(gain, 2),
                                         holding_days=(d.date() - lot.opened).days))
            lot.qty -= take
            left -= take
            if lot.qty <= 1e-9:
                p.lots.popleft()
        p.realized += realized
        self.cash += qty * px
        self.log(d, kind, ticker, qty, px, qty * px, realized, note)
        return qty * px

    # ----- policies -----------------------------------------------------
    def nav(self, d) -> float:
        return self.cash + sum(p.qty * self.price(t, d) for t, p in self.pos.items() if p.qty > 0)

    def invest_cash(self, d, include_bonds: bool, note: str):
        nav = self.nav(d)
        investable = self.cash - self.reserve * nav
        if investable < 250:
            return
        w = {t: v for t, v in self.targets.items()
             if (include_bonds or t not in self.bonds) and self.tradable(t, d)}
        tot = sum(w.values())
        for t, v in w.items():
            self.buy(d, t, investable * v / tot, note)

    def rebalance(self, d):
        nav = self.nav(d)
        w = {t: v for t, v in self.targets.items() if t not in self.bonds and self.tradable(t, d)}
        tot = sum(w.values())
        goal = {t: nav * (1 - self.reserve) * v / tot for t, v in w.items()}
        cur = {t: (self.pos[t].qty * self.price(t, d) if t in self.pos else 0.0) for t in goal}
        for t in goal:
            diff = cur[t] - goal[t]
            if diff > max(250, 0.0025 * nav):
                self.sell(d, t, diff / self.price(t, d), "Quarterly rebalance")
        for t in goal:
            diff = goal[t] - cur[t]
            if diff > max(250, 0.0025 * nav):
                self.buy(d, t, min(diff, max(self.cash - self.reserve * nav, 0)), "Quarterly rebalance")


def run(spec: dict, md: MarketData, bonds: dict[str, Bond]) -> dict:
    book = Book(spec, md, bonds)
    dates = md.dates[md.dates >= pd.Timestamp(spec["start"])]
    events: dict[pd.Timestamp, list[dict]] = {}
    for ev in spec.get("events", []):
        when = dates[dates >= pd.Timestamp(ev["date"])]
        if len(when):
            events.setdefault(when[0], []).append(ev)

    divs = {t: s for t, s in md.dividends.items()}
    pos_rows, nav_rows = [], []
    prev = None
    for i, d in enumerate(dates):
        flow = 0.0
        income_today = 0.0
        if i == 0:
            flow += book.deposit(d, spec["initial_deposit"], "Initial funding")
            book.invest_cash(d, include_bonds=True, note="Initial allocation")
        else:
            gap = (d - prev).days
            # interest on idle cash at the 3 month bill
            y3m = float(md.curve.at[d, "3M"]) if md.curve is not None else 0.0
            book.interest_accrued += max(book.cash, 0) * y3m / 100 * gap / 360
            # dividends on the ex date
            for t, p in book.pos.items():
                q = p.qty
                if q <= 0 or t in bonds or t not in divs:
                    continue
                s = divs[t]
                hit = s[(s.index > prev) & (s.index <= d)]
                if len(hit):
                    amt = float(hit.sum()) * q
                    p.income += amt
                    book.cash += amt
                    income_today += amt
                    book.log(d, "DIVIDEND", t, q, float(hit.sum()), amt, note="Cash dividend")
            # coupons and maturities
            for t, p in list(book.pos.items()):
                if t not in bonds or p.qty <= 0:
                    continue
                b = bonds[t]
                for c in b.schedule():
                    if prev.date() < c <= d.date():
                        amt = p.qty * b.coupon / b.freq
                        p.income += amt
                        book.cash += amt
                        income_today += amt
                        book.log(d, "COUPON", t, p.qty, b.coupon / b.freq, amt, note="Semiannual coupon")
                if prev.date() < b.maturity <= d.date():
                    book.sell(d, t, p.qty, "Matured at par", price=100.0, kind="MATURITY")
            new_month = d.month != prev.month
            if new_month:
                if book.interest_accrued > 0.005:
                    amt = book.interest_accrued
                    book.cash += amt
                    income_today += amt
                    book.log(d, "INTEREST", "CASH", 0, 0, amt, note="Cash sweep at the 3 month bill")
                    book.interest_accrued = 0.0
                if spec.get("monthly_deposit"):
                    flow += book.deposit(d, spec["monthly_deposit"])
                if spec.get("rebalance") == "quarterly" and d.month in (1, 4, 7, 10):
                    book.rebalance(d)
                book.invest_cash(d, include_bonds=False, note="Monthly investment")
        for ev in events.get(d, []):
            t = ev["ticker"]
            if ev["type"] == "sell" and t in book.pos:
                book.sell(d, t, book.pos[t].qty * float(ev.get("pct", 1.0)), ev.get("note", ""))
                if ev.get("drop"):
                    book.targets.pop(t, None)
            elif ev["type"] == "buy":
                amt = ev.get("amount")
                if amt == "all_cash":
                    amt = max(book.cash - book.reserve * book.nav(d), 0)
                elif ev.get("fund") == "deposit":
                    flow += book.deposit(d, float(amt), "Contribution for " + t)
                book.buy(d, t, float(amt), ev.get("note", ""))

        mv_total = 0.0
        for t, p in book.pos.items():
            q = p.qty
            px = book.price(t, d)
            mv = q * px
            mv_total += mv
            cost = p.cost_basis
            pos_rows.append((d, t, q, px, mv, cost, mv - cost, p.realized, p.income))
        nav = book.cash + mv_total
        nav_rows.append((d, book.cash, mv_total, nav, flow, income_today))
        prev = d

    pos = pd.DataFrame(pos_rows, columns=["date", "ticker", "qty", "price", "mv", "cost",
                                          "unrealized", "realized", "income"])
    pos["total_pnl"] = pos["unrealized"] + pos["realized"] + pos["income"]
    daily = pd.DataFrame(nav_rows, columns=["date", "cash", "invested", "nav", "flow", "income"]).set_index("date")
    nav_prev = daily["nav"].shift(1)
    daily["pnl"] = daily["nav"] - nav_prev - daily["flow"]
    daily.loc[daily.index[0], "pnl"] = 0.0
    daily["ret"] = (daily["pnl"] / nav_prev).fillna(0.0)
    lots = []
    for t, p in book.pos.items():
        for l in p.lots:
            if l.qty > 1e-9:
                lots.append(dict(ticker=t, qty=round(l.qty, 6), cost=round(l.cost, 6), opened=l.opened.isoformat()))
    return dict(transactions=book.txns, positions=pos, daily=daily, lots=lots,
                closed_lots=book.closed_lots, cash=book.cash, targets=book.targets,
                interest_accrued=book.interest_accrued)

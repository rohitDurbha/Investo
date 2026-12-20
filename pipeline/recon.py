"""Reconciliation.

1. Position reconciliation compares the book of record with a custodian
   statement. The custodian feed is simulated (no free custodian API exists),
   but it is built from the same real prices and real corporate cash events,
   and it carries the same kinds of breaks operations teams chase every day:
   settlement timing, unposted dividends, price source differences,
   accrued interest day count conventions and fractional share residue.
2. Price reconciliation is real. Yahoo closes are checked against a second
   independent source (Alpha Vantage when a key is configured, else Stooq).
"""

from __future__ import annotations

import hashlib
import random
from datetime import date

import pandas as pd

from .bonds import Bond

QTY_TOL = 0.001
MV_TOL_ABS = 1.00
MV_TOL_REL = 0.0001
PRICE_TOL = 0.005  # 0.5 percent between vendors


def _rng(pid: str, d: date) -> random.Random:
    h = hashlib.sha256(f"{pid}|{d.isoformat()}".encode()).hexdigest()
    return random.Random(int(h[:12], 16))


def custodian_statement(pid: str, d: pd.Timestamp, holdings: pd.DataFrame, cash: float,
                        txns: list[dict], close: pd.DataFrame, bonds: dict[str, Bond],
                        alt_prices: dict[str, pd.Series]) -> tuple[pd.DataFrame, float, list[dict]]:
    """Return (custodian holdings, custodian cash, planted cause notes)."""
    rng = _rng(pid, d.date())
    cust = holdings[["ticker", "qty", "price"]].copy()
    cust["accrued"] = 0.0
    causes: list[dict] = []
    ccash = cash

    # Bonds: custodian prices clean and adds 30/360 accrued, the book uses Act/Act.
    for i, row in cust.iterrows():
        if row.ticker in bonds:
            b = bonds[row.ticker]
            book_acc = b.accrued(d.date())
            cust_acc = b.accrued(d.date(), basis="30/360")
            cust.at[i, "price"] = row.price - book_acc + cust_acc
            if abs((cust_acc - book_acc) * row.qty) > MV_TOL_ABS:
                causes.append(dict(ticker=row.ticker, kind="Accrued interest",
                                   detail="Custodian accrues 30/360, the book accrues Actual/Actual"))

    recent = [t for t in txns if t["type"] in ("BUY", "SELL") and
              (d.date() - date.fromisoformat(t["date"])).days <= 4 and t["date"] <= d.date().isoformat()]
    if recent:
        t = recent[-1]
        sign = 1 if t["type"] == "BUY" else -1
        m = cust["ticker"] == t["ticker"]
        if m.any():
            cust.loc[m, "qty"] = cust.loc[m, "qty"] - sign * t["qty"]
            ccash += sign * abs(t["amount"])
            causes.append(dict(ticker=t["ticker"], kind="Settlement timing",
                               detail=f"{t['type'].title()} on {t['date']} has not settled at the custodian yet"))
    elif rng.random() < 0.55 and len(cust):
        i = rng.choice(list(cust.index))
        tk = cust.at[i, "ticker"]
        if tk not in bonds:
            delta = round(max(1, cust.at[i, "qty"] * rng.uniform(0.01, 0.04)), 0)
            cust.at[i, "qty"] = cust.at[i, "qty"] + delta
            causes.append(dict(ticker=tk, kind="Unbooked trade",
                               detail=f"Custodian shows {delta:g} more shares than the book"))

    divs = [t for t in txns if t["type"] == "DIVIDEND" and
            0 <= (d.date() - date.fromisoformat(t["date"])).days <= 3]
    if divs:
        t = rng.choice(divs)
        ccash -= t["amount"]
        causes.append(dict(ticker=t["ticker"], kind="Unposted dividend",
                           detail=f"Dividend of ${t['amount']:,.2f} with ex date {t['date']} is not paid yet"))

    eq = [i for i in cust.index if cust.at[i, "ticker"] not in bonds]
    for i in rng.sample(eq, k=min(len(eq), 1 + int(rng.random() < 0.4))):
        tk = cust.at[i, "ticker"]
        alt = alt_prices.get(tk)
        if alt is not None and d in alt.index and abs(alt[d] / cust.at[i, "price"] - 1) > 1e-6:
            cust.at[i, "price"] = float(alt[d])
            src = "second vendor close"
        else:
            hist = close[tk].loc[:d].dropna()
            if len(hist) < 2:
                continue
            cust.at[i, "price"] = float(hist.iloc[-2])
            src = "prior day close (stale price)"
        causes.append(dict(ticker=tk, kind="Price source", detail=f"Custodian valued with the {src}"))

    for i in cust.index:
        if cust.at[i, "ticker"] not in bonds and rng.random() < 0.15:
            q = cust.at[i, "qty"]
            cust.at[i, "qty"] = int(q * 1000) / 1000  # custodian truncates fractional shares
    return cust, ccash, causes


def reconcile(pid: str, d: pd.Timestamp, holdings: pd.DataFrame, cash: float, txns: list[dict],
              close: pd.DataFrame, bonds: dict[str, Bond], alt_prices: dict[str, pd.Series]) -> dict:
    cust, ccash, causes = custodian_statement(pid, d, holdings, cash, txns, close, bonds, alt_prices)
    cause_by = {}
    for c in causes:
        cause_by.setdefault(c["ticker"], []).append(c)
    rows, breaks = [], []
    merged = holdings[["ticker", "qty", "price"]].merge(cust[["ticker", "qty", "price"]], on="ticker",
                                                        how="outer", suffixes=("_book", "_cust")).fillna(0.0)
    for _, r in merged.iterrows():
        mv_b = r.qty_book * r.price_book
        mv_c = r.qty_cust * r.price_cust
        dq = r.qty_cust - r.qty_book
        dmv = mv_c - mv_b
        tol = max(MV_TOL_ABS, MV_TOL_REL * abs(mv_b))
        if abs(dq) <= QTY_TOL and abs(dmv) <= tol:
            status = "Matched"
        elif abs(dq) < 1 and abs(dmv) <= max(tol * 25, 25) and not cause_by.get(r.ticker):
            status = "Within tolerance"
        else:
            status = "Break"
        row = dict(ticker=r.ticker, qty_book=round(r.qty_book, 4), qty_cust=round(r.qty_cust, 4),
                   price_book=round(r.price_book, 4), price_cust=round(r.price_cust, 4),
                   mv_book=round(mv_b, 2), mv_cust=round(mv_c, 2), diff_qty=round(dq, 4),
                   diff_mv=round(dmv, 2), status=status)
        rows.append(row)
        if status == "Break":
            for c in cause_by.get(r.ticker, [dict(kind="Unexplained", detail="No matching cause found")]):
                breaks.append(dict(id=f"{pid}-{d.date().isoformat()}-{len(breaks) + 1}", ticker=r.ticker,
                                   kind=c["kind"], detail=c["detail"], diff_qty=row["diff_qty"],
                                   diff_mv=row["diff_mv"],
                                   expected_to_clear=c["kind"] in ("Settlement timing", "Unposted dividend")))
    cash_diff = round(ccash - cash, 2)
    if abs(cash_diff) > MV_TOL_ABS:
        kinds = [c for c in causes if c["kind"] in ("Settlement timing", "Unposted dividend")]
        breaks.append(dict(id=f"{pid}-{d.date().isoformat()}-{len(breaks) + 1}", ticker="CASH",
                           kind="Cash", detail="Cash differs because of " + (", ".join(
                               k["kind"].lower() for k in kinds) or "an unexplained movement"),
                           diff_qty=0.0, diff_mv=cash_diff, expected_to_clear=bool(kinds)))
    matched = sum(1 for r in rows if r["status"] != "Break")
    return dict(as_of=d.date().isoformat(), rows=rows, breaks=breaks,
                cash_book=round(cash, 2), cash_cust=round(ccash, 2), cash_diff=cash_diff,
                match_rate=round(matched / max(len(rows), 1), 4),
                gross_break_value=round(sum(abs(b["diff_mv"]) for b in breaks), 2))


def price_check(close: pd.DataFrame, alt: dict[str, pd.Series], label: str) -> dict:
    rows = []
    for t, s in alt.items():
        if t not in close:
            continue
        y = close[t].dropna()
        common = y.index.intersection(s.index)[-5:]
        if not len(common):
            continue
        diffs = (s.loc[common] / y.loc[common] - 1).abs()
        worst = diffs.idxmax()
        rows.append(dict(ticker=t, date=worst.date().isoformat(), yahoo=round(float(y[worst]), 4),
                         other=round(float(s[worst]), 4), diff_pct=round(float(diffs.max()), 6),
                         days=len(common), status="Match" if diffs.max() <= PRICE_TOL else "Break"))
    return dict(source=label, checked=len(rows), breaks=sum(r["status"] == "Break" for r in rows),
                rows=sorted(rows, key=lambda r: -r["diff_pct"]))

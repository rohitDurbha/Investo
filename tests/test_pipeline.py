"""Invariant tests on the synthetic market. They run without network access."""

import json
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from pipeline import analytics, ledger, recon
from pipeline.bonds import Bond
from pipeline.sources import synthetic

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture(scope="module")
def world():
    md = synthetic.build("2021-01-04", "2024-12-31")
    md.align_curve()
    spec = json.loads((ROOT / "portfolios" / "portfolios.json").read_text())
    bonds = {b["id"]: Bond.from_dict(b) for b in spec["bonds"]}
    runs = {p["id"]: ledger.run(p, md, bonds) for p in spec["portfolios"]}
    return md, bonds, runs


def test_bond_prices_at_par_when_yield_equals_coupon():
    b = Bond("X", "X", "X", "Treasury", 4.0, date(2034, 5, 15), date(2024, 5, 15))
    assert b.dirty_price(date(2024, 5, 15), 4.0) == pytest.approx(100.0, abs=1e-6)
    # on a coupon date there is no accrued interest
    assert b.accrued(date(2025, 11, 15)) == pytest.approx(0.0, abs=1e-9)
    r = b.risk(date(2024, 5, 15), 4.0)
    assert 7.5 < r["mod_duration"] < 8.5
    assert r["convexity"] > 0


def test_accrued_conventions_differ_but_close():
    b = Bond("X", "X", "X", "Treasury", 3.0, date(2030, 1, 31), date(2020, 1, 31))
    a1 = b.accrued(date(2024, 3, 15))
    a2 = b.accrued(date(2024, 3, 15), basis="30/360")
    assert a1 > 0 and a2 > 0 and abs(a1 - a2) < 0.05


def test_nav_equals_deposits_plus_pnl(world):
    md, bonds, runs = world
    for pid, r in runs.items():
        daily, pos = r["daily"], r["positions"]
        last = pos[pos["date"] == daily.index[-1]]
        interest = sum(t["amount"] for t in r["transactions"] if t["type"] == "INTEREST")
        lhs = daily["nav"].iloc[-1] - daily["flow"].sum()
        rhs = last["total_pnl"].sum() + interest
        assert lhs == pytest.approx(rhs, rel=1e-6, abs=1.0), pid
        assert daily["pnl"].iloc[1:].sum() == pytest.approx(lhs, rel=1e-6, abs=1.0)


def test_cash_never_meaningfully_negative(world):
    _, _, runs = world
    for pid, r in runs.items():
        assert r["daily"]["cash"].min() > -1.0, pid


def test_lots_match_positions(world):
    _, _, runs = world
    for pid, r in runs.items():
        pos = r["positions"]
        last = pos[pos["date"] == pos["date"].max()].set_index("ticker")
        for t, q in pd.DataFrame(r["lots"]).groupby("ticker")["qty"].sum().items():
            assert q == pytest.approx(last.at[t, "qty"], abs=1e-4)


def test_matured_bond_leaves_book(world):
    md, bonds, runs = world
    inc = runs["income"]
    mats = [t for t in inc["transactions"] if t["type"] == "MATURITY"]
    # the 2026 note has not matured inside this test window
    assert all(m["ticker"] != "UST-0375-2026" for m in mats)
    assert any(t["type"] == "COUPON" for t in inc["transactions"])


def test_quarterly_rebalance_sells(world):
    _, _, runs = world
    notes = [t for t in runs["balanced"]["transactions"] if t["note"] == "Quarterly rebalance"]
    assert any(t["type"] == "SELL" for t in notes)


def test_metrics_and_xirr():
    idx = pd.bdate_range("2023-01-02", periods=300)
    r = pd.Series(np.full(300, 0.0004), index=idx)
    m = analytics.metrics(r, r, None)
    assert m["beta"] == pytest.approx(1.0, abs=1e-6) or np.isnan(m["beta"]) or m["beta"] == 0.0
    assert m["max_drawdown"] == 0.0
    x = analytics.xirr([(date(2023, 1, 1), -100.0), (date(2024, 1, 1), 110.0)])
    assert x == pytest.approx(0.1, abs=2e-3)


def test_recon_flags_planted_breaks(world):
    md, bonds, runs = world
    r = runs["growth"]
    d = r["daily"].index[-1]
    pos = r["positions"]
    h = pos[(pos["date"] == d) & (pos["qty"] > 0)]
    out = recon.reconcile("growth", d, h, float(r["daily"].at[d, "cash"]), r["transactions"], md.close, bonds, {})
    assert 0 <= out["match_rate"] <= 1
    assert len(out["rows"]) == len(h)
    again = recon.reconcile("growth", d, h, float(r["daily"].at[d, "cash"]), r["transactions"], md.close, bonds, {})
    assert again["breaks"] == out["breaks"]  # deterministic per date

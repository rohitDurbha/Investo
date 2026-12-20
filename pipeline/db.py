"""SQLite store. Every run rebuilds investo.db from scratch so the file is
reproducible from the raw sources, then ships it with the site for the SQL Lab."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

import pandas as pd

SCHEMA = """
CREATE TABLE securities (ticker TEXT PRIMARY KEY, name TEXT, asset_class TEXT, sector TEXT,
  region TEXT, kind TEXT, duration REAL, convexity REAL, source TEXT);
CREATE TABLE prices (ticker TEXT, date TEXT, close REAL, volume REAL, PRIMARY KEY (ticker, date)) WITHOUT ROWID;
CREATE TABLE dividends (ex_date TEXT, ticker TEXT, amount REAL);
CREATE TABLE splits (date TEXT, ticker TEXT, ratio REAL);
CREATE TABLE yield_curve (date TEXT, tenor TEXT, years REAL, yield_pct REAL, PRIMARY KEY (date, tenor)) WITHOUT ROWID;
CREATE TABLE bonds (id TEXT PRIMARY KEY, name TEXT, issuer TEXT, kind TEXT, coupon REAL,
  maturity TEXT, issue TEXT, freq INTEGER, spread_bp REAL, rating TEXT);
CREATE TABLE portfolios (id TEXT PRIMARY KEY, name TEXT, benchmark TEXT, start TEXT, spec TEXT);
CREATE TABLE transactions (portfolio_id TEXT, date TEXT, type TEXT, ticker TEXT, qty REAL,
  price REAL, amount REAL, realized REAL, note TEXT);
CREATE TABLE positions_daily (portfolio_id TEXT, date TEXT, ticker TEXT, qty REAL, price REAL,
  market_value REAL, cost_basis REAL, unrealized REAL, realized REAL, income REAL, total_pnl REAL);
CREATE TABLE portfolio_daily (portfolio_id TEXT, date TEXT, cash REAL, invested REAL, nav REAL,
  flow REAL, income REAL, pnl REAL, ret REAL, PRIMARY KEY (portfolio_id, date));
CREATE TABLE tax_lots (portfolio_id TEXT, ticker TEXT, qty REAL, cost REAL, opened TEXT);
CREATE TABLE realized_lots (portfolio_id TEXT, ticker TEXT, qty REAL, opened TEXT, closed TEXT,
  cost REAL, proceeds REAL, gain REAL, holding_days INTEGER);
CREATE TABLE metrics (portfolio_id TEXT, window TEXT, metric TEXT, value REAL);
CREATE TABLE recon_positions (portfolio_id TEXT, as_of TEXT, ticker TEXT, qty_book REAL, qty_cust REAL,
  price_book REAL, price_cust REAL, mv_book REAL, mv_cust REAL, diff_qty REAL, diff_mv REAL, status TEXT);
CREATE TABLE recon_breaks (id TEXT, portfolio_id TEXT, as_of TEXT, ticker TEXT, kind TEXT, detail TEXT,
  diff_qty REAL, diff_mv REAL, expected_to_clear INTEGER);
CREATE TABLE price_checks (ticker TEXT, date TEXT, yahoo REAL, other REAL, diff_pct REAL, status TEXT, source TEXT);
CREATE TABLE ai_insights (scope TEXT, model TEXT, generated_at TEXT, content TEXT);
CREATE TABLE runs (generated_at TEXT, as_of TEXT, detail TEXT);
CREATE INDEX ix_txn ON transactions (portfolio_id, date);
"""


def write(path: Path, tables: dict[str, pd.DataFrame]) -> dict[str, int]:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        path.unlink()
    con = sqlite3.connect(path)
    con.executescript(SCHEMA)
    counts = {}
    for name, df in tables.items():
        if df is None or df.empty:
            counts[name] = 0
            continue
        cols = [r[1] for r in con.execute(f"PRAGMA table_info({name})")]
        df = df.reindex(columns=cols)
        con.executemany(f"INSERT INTO {name} VALUES ({','.join('?' * len(cols))})",
                        [tuple(None if (isinstance(v, float) and v != v) else v for v in row)
                         for row in df.itertuples(index=False, name=None)])
        counts[name] = len(df)
    con.commit()
    con.execute("VACUUM")
    con.close()
    return counts


def to_json_text(obj) -> str:
    return json.dumps(obj, default=str, separators=(",", ":"))

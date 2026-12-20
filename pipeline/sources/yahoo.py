"""Daily prices, dividends and splits from Yahoo Finance (free, no key) via yfinance."""

from __future__ import annotations

import logging
import time

import pandas as pd

log = logging.getLogger(__name__)


def _frame(raw: pd.DataFrame, field: str, tickers: list[str]) -> pd.DataFrame:
    if isinstance(raw.columns, pd.MultiIndex):
        lvl0 = raw.columns.get_level_values(0)
        if field in lvl0:
            df = raw[field]
        else:  # group_by="ticker" layout
            df = raw.xs(field, axis=1, level=1)
    else:
        df = raw[[field]].rename(columns={field: tickers[0]})
    return df.reindex(columns=tickers)


def fetch(tickers: list[str], start: str) -> dict:
    import yfinance as yf  # imported lazily so offline tests never need it

    out_close, out_vol, divs, splits = {}, {}, {}, {}
    pending = list(tickers)
    for attempt in range(3):
        if not pending:
            break
        try:
            raw = yf.download(pending, start=start, auto_adjust=False, actions=True,
                              group_by="column", threads=True, progress=False)
        except Exception as exc:  # network hiccups, rate limits
            log.warning("yfinance batch failed (attempt %s): %s", attempt + 1, exc)
            time.sleep(5 * (attempt + 1))
            continue
        if raw is None or raw.empty:
            time.sleep(5 * (attempt + 1))
            continue
        close = _frame(raw, "Close", pending)
        vol = _frame(raw, "Volume", pending)
        dv = _frame(raw, "Dividends", pending) if "Dividends" in raw.columns.get_level_values(0) else None
        sp = _frame(raw, "Stock Splits", pending) if "Stock Splits" in raw.columns.get_level_values(0) else None
        still = []
        for t in pending:
            s = close[t].dropna() if t in close else pd.Series(dtype=float)
            if len(s) < 20:
                still.append(t)
                continue
            out_close[t] = close[t]
            out_vol[t] = vol[t]
            if dv is not None:
                d = dv[t].fillna(0)
                divs[t] = d[d > 0]
            if sp is not None:
                x = sp[t].fillna(0)
                splits[t] = x[x > 0]
        pending = still
        if pending:
            time.sleep(4)

    # Single ticker retry through Ticker.history for anything the batch missed.
    for t in list(pending):
        try:
            h = yf.Ticker(t).history(start=start, auto_adjust=False, actions=True)
            if h is not None and len(h) >= 20:
                h.index = h.index.tz_localize(None) if h.index.tz is not None else h.index
                out_close[t] = h["Close"]
                out_vol[t] = h["Volume"]
                if "Dividends" in h:
                    divs[t] = h["Dividends"][h["Dividends"] > 0]
                if "Stock Splits" in h:
                    splits[t] = h["Stock Splits"][h["Stock Splits"] > 0]
                pending.remove(t)
        except Exception as exc:
            log.warning("history() failed for %s: %s", t, exc)

    def _clean(df: pd.DataFrame) -> pd.DataFrame:
        idx = pd.to_datetime(df.index)
        idx = idx.tz_localize(None) if idx.tz is not None else idx
        df.index = idx.normalize()
        return df[~df.index.duplicated(keep="last")].sort_index()

    close = _clean(pd.DataFrame(out_close))
    vol = _clean(pd.DataFrame(out_vol)).reindex(close.index)
    for d in (divs, splits):
        for t, s in list(d.items()):
            idx = pd.to_datetime(s.index)
            idx = idx.tz_localize(None) if idx.tz is not None else idx
            d[t] = pd.Series(s.values, index=idx.normalize())
    return dict(close=close, volume=vol, dividends=divs, splits=splits, missing=pending)

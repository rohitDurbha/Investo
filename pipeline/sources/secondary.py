"""Second price sources used to reconcile Yahoo closes.

Alpha Vantage is used when ALPHA_VANTAGE_API_KEY is set, through the budgeted
client in alphavantage.py. Stooq is a keyless fallback.
Both are best effort. A source that does not answer is reported, never faked.
"""

from __future__ import annotations

import io
import logging
import os
import time
from datetime import date

import pandas as pd
import requests

log = logging.getLogger(__name__)
UA = {"User-Agent": "Mozilla/5.0 (Investo data pipeline)"}


def stooq(tickers: list[str], limit: int = 25) -> tuple[dict[str, pd.Series], str]:
    out = {}
    for t in tickers[:limit]:
        sym = t.lower().replace("-", ".") + ".us"
        try:
            r = requests.get(f"https://stooq.com/q/d/l/?s={sym}&i=d", headers=UA, timeout=20)
            if r.status_code != 200 or not r.text.startswith("Date"):
                if not out:  # first failure means the source is blocked, stop early
                    return {}, "Stooq unavailable"
                continue
            df = pd.read_csv(io.StringIO(r.text))
            df["Date"] = pd.to_datetime(df["Date"])
            out[t] = df.set_index("Date")["Close"].tail(30)
        except Exception as exc:
            log.warning("Stooq %s failed: %s", t, exc)
            if not out:
                return {}, "Stooq unavailable"
    return out, f"Stooq ({len(out)} tickers)" if out else "Stooq unavailable"


def fetch(tickers: list[str], av) -> tuple[dict[str, pd.Series], str]:
    """Alpha Vantage first, inside its free budget. Stooq only when no key is set."""
    if av.key:
        data = av.daily_closes(tickers)
        fresh = av.calls_this_run
        label = f"Alpha Vantage ({len(data)} tickers cached, {fresh} requests this run)"
        if av.stopped:
            label += ", daily limit reached"
        return data, label
    data2, label2 = stooq(tickers)
    return data2, (label2 if data2 else f"Alpha Vantage key not configured; {label2}")

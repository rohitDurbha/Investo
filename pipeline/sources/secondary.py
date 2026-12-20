"""Second price sources used to reconcile Yahoo closes.

Alpha Vantage is used when ALPHA_VANTAGE_API_KEY is set (free key, 25 calls a
day, so the pipeline rotates through the universe). Stooq is a keyless fallback.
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


def alpha_vantage(tickers: list[str], budget: int = 20) -> tuple[dict[str, pd.Series], str]:
    key = os.environ.get("ALPHA_VANTAGE_API_KEY", "").strip()
    if not key:
        return {}, "Alpha Vantage key not configured"
    # Rotate so every ticker gets checked across a week of runs.
    offset = (date.today().toordinal() * budget) % max(len(tickers), 1)
    chosen = (tickers[offset:] + tickers[:offset])[:budget]
    out = {}
    for t in chosen:
        sym = t.replace("-", ".")
        try:
            r = requests.get("https://www.alphavantage.co/query", timeout=30, params={
                "function": "TIME_SERIES_DAILY", "symbol": sym, "outputsize": "compact",
                "apikey": key})
            js = r.json()
            ts = js.get("Time Series (Daily)")
            if not ts:
                msg = js.get("Note") or js.get("Information") or js.get("Error Message") or "empty"
                log.info("Alpha Vantage %s: %s", t, str(msg)[:120])
                if "rate limit" in str(msg).lower() or "per day" in str(msg).lower():
                    break
                continue
            s = pd.Series({pd.Timestamp(d): float(v["4. close"]) for d, v in ts.items()}).sort_index()
            out[t] = s
            time.sleep(1.2)  # free tier allows a few calls per second at most
        except Exception as exc:
            log.warning("Alpha Vantage %s failed: %s", t, exc)
    return out, f"Alpha Vantage ({len(out)} tickers)"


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


def fetch(tickers: list[str]) -> tuple[dict[str, pd.Series], str]:
    data, label = alpha_vantage(tickers)
    if data:
        return data, label
    data2, label2 = stooq(tickers)
    if data2:
        return data2, label2
    return {}, f"{label}; {label2}"

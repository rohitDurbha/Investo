"""Alpha Vantage client that stays inside the free plan.

The free key allows 25 requests a day and 5 a minute. Several pipeline runs
can happen on one day (two scheduled runs plus any pushes), so every request is
written to a ledger in status/alpha-vantage.json, which the workflow commits.
Each run checks the ledger and only spends what is left of a rolling 24 hour
budget of 20 requests, which keeps 5 spare for manual testing. Requests are
spaced 13 seconds apart to stay under 5 a minute, and a rate limit message ends
the run's Alpha Vantage work immediately.

Closes are cached in the same folder, so the price check keeps covering the
whole universe across days even though only a dozen tickers are fetched per run.
"""

from __future__ import annotations

import json
import logging
import os
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd
import requests

log = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parent.parent.parent
LEDGER = ROOT / "status" / "alpha-vantage.json"
URL = "https://www.alphavantage.co/query"

DAILY_LIMIT = 25        # the free plan
DAILY_BUDGET = 20       # what the pipeline lets itself use in any rolling 24 hours
PER_RUN = 14            # so a second run on the same day still gets something
SPACING_SECONDS = 13.0  # five a minute is the ceiling, this stays under it
CACHE_DAYS = 7


def _now() -> datetime:
    return datetime.now(timezone.utc)


class AlphaVantage:
    def __init__(self, key: str | None = None):
        self.key = (key if key is not None else os.environ.get("ALPHA_VANTAGE_API_KEY", "")).strip()
        self.state = self._load()
        self.last_call = 0.0
        self.stopped = ""
        self.calls_this_run = 0

    # ----- ledger --------------------------------------------------------
    def _load(self) -> dict:
        try:
            st = json.loads(LEDGER.read_text())
        except (OSError, ValueError):
            st = {}
        st.setdefault("calls", [])
        st.setdefault("offset", 0)
        st.setdefault("closes", {})
        st.setdefault("news", {})
        return st

    def _save(self) -> None:
        cutoff = _now() - timedelta(days=2)
        self.state["calls"] = [c for c in self.state["calls"] if datetime.fromisoformat(c["at"]) > cutoff]
        keep = (_now() - timedelta(days=CACHE_DAYS)).date().isoformat()
        self.state["closes"] = {t: v for t, v in self.state["closes"].items() if v.get("fetched", "") >= keep}
        self.state["limits"] = dict(daily_limit=DAILY_LIMIT, daily_budget=DAILY_BUDGET, per_run=PER_RUN,
                                    per_minute=5, spacing_seconds=SPACING_SECONDS)
        self.state["used_last_24h"] = self.used_24h()
        LEDGER.parent.mkdir(parents=True, exist_ok=True)
        LEDGER.write_text(json.dumps(self.state, indent=1) + "\n")

    def used_24h(self) -> int:
        cutoff = _now() - timedelta(hours=24)
        return sum(1 for c in self.state["calls"] if datetime.fromisoformat(c["at"]) > cutoff)

    def remaining(self) -> int:
        return max(0, min(DAILY_BUDGET - self.used_24h(), PER_RUN - self.calls_this_run))

    # ----- requests ------------------------------------------------------
    def _get(self, params: dict, label: str) -> dict | None:
        if not self.key or self.stopped or self.remaining() <= 0:
            return None
        wait = SPACING_SECONDS - (time.time() - self.last_call)
        if wait > 0:
            time.sleep(wait)
        self.last_call = time.time()
        self.calls_this_run += 1
        entry = {"at": _now().isoformat(timespec="seconds"), "what": label, "ok": False}
        self.state["calls"].append(entry)
        try:
            r = requests.get(URL, params={**params, "apikey": self.key}, timeout=30)
            js = r.json()
        except Exception as exc:
            log.warning("Alpha Vantage %s failed: %s", label, exc)
            self._save()
            return None
        msg = js.get("Note") or js.get("Information") or js.get("Error Message")
        if msg and len(js) <= 2:
            low = str(msg).lower()
            if "rate limit" in low or "per day" in low or "frequency" in low or "premium" in low:
                self.stopped = str(msg)[:160]
                log.warning("Alpha Vantage stopped for this run: %s", self.stopped)
            else:
                log.info("Alpha Vantage %s: %s", label, str(msg)[:160])
            self._save()
            return None
        entry["ok"] = True
        self._save()
        return js

    def daily_closes(self, tickers: list[str]) -> dict[str, pd.Series]:
        """Fetch compact daily closes for as many tickers as the budget allows, rotating through the list."""
        if self.key and tickers:
            n = len(tickers)
            start = self.state["offset"] % n
            order = tickers[start:] + tickers[:start]
            done = 0
            for t in order:
                if self.remaining() <= 0:
                    break
                js = self._get({"function": "TIME_SERIES_DAILY", "symbol": t.replace("-", "."),
                                "outputsize": "compact"}, f"TIME_SERIES_DAILY {t}")
                if self.stopped:
                    break
                done += 1
                ts = (js or {}).get("Time Series (Daily)")
                if ts:
                    recent = sorted(ts.items())[-10:]
                    self.state["closes"][t] = {"fetched": _now().date().isoformat(),
                                               "closes": {d: float(v["4. close"]) for d, v in recent}}
            self.state["offset"] = (start + done) % n
            self._save()
        out = {}
        for t, v in self.state["closes"].items():
            s = pd.Series({pd.Timestamp(d): c for d, c in v["closes"].items()}).sort_index()
            if len(s):
                out[t] = s
        return out

    def news(self) -> list[dict]:
        """Market news. NEWS_SENTIMENT turned out to be a premium endpoint (Dec 2026), so once the
        key is refused it is never asked again and no request is wasted on it."""
        if self.state.get("news_premium"):
            return []
        today = _now().date().isoformat()
        cached = self.state["news"]
        if cached.get("date") == today and cached.get("items"):
            return cached["items"]
        was_stopped = self.stopped
        js = self._get({"function": "NEWS_SENTIMENT", "topics": "financial_markets,economy_macro",
                        "sort": "LATEST", "limit": "50"}, "NEWS_SENTIMENT")
        if self.stopped and not was_stopped and "premium" in self.stopped.lower():
            self.state["news_premium"] = True
            self.stopped = ""  # premium refusal is not a rate limit
            self._save()
            return []
        items = []
        for a in (js or {}).get("feed", [])[:40]:
            items.append(dict(title=a.get("title", "")[:220], url=a.get("url", ""), source=a.get("source", ""),
                              published=a.get("time_published", ""),
                              sentiment=a.get("overall_sentiment_label", ""),
                              score=a.get("overall_sentiment_score"),
                              tickers=[x.get("ticker") for x in a.get("ticker_sentiment", [])[:6]]))
        if items:
            self.state["news"] = {"date": today, "items": items}
            self._save()
            return items
        return cached.get("items", [])

    def summary(self) -> dict:
        return dict(configured=bool(self.key), calls_this_run=self.calls_this_run,
                    used_last_24h=self.used_24h(), daily_limit=DAILY_LIMIT, daily_budget=DAILY_BUDGET,
                    cached_tickers=len(self.state["closes"]), stopped=self.stopped or None)

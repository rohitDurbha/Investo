"""US Treasury par yield curve, published every business day by the Treasury.

Primary source is home.treasury.gov (no key). FRED's public CSV endpoint is the
fallback, also keyless.
"""

from __future__ import annotations

import io
import logging
import re
from datetime import date

import pandas as pd
import requests

log = logging.getLogger(__name__)

TENORS = ["1M", "3M", "6M", "1Y", "2Y", "3Y", "5Y", "7Y", "10Y", "20Y", "30Y"]
TENOR_YEARS = {"1M": 1 / 12, "3M": 0.25, "6M": 0.5, "1Y": 1, "2Y": 2, "3Y": 3, "5Y": 5,
               "7Y": 7, "10Y": 10, "20Y": 20, "30Y": 30}
FRED_IDS = {"1M": "DGS1MO", "3M": "DGS3MO", "6M": "DGS6MO", "1Y": "DGS1", "2Y": "DGS2",
            "3Y": "DGS3", "5Y": "DGS5", "7Y": "DGS7", "10Y": "DGS10", "20Y": "DGS20", "30Y": "DGS30"}
UA = {"User-Agent": "Mozilla/5.0 (Investo data pipeline; github.com/rohitDurbha/Investo)"}

TREASURY_URL = ("https://home.treasury.gov/resource-center/data-chart-center/interest-rates/"
                "daily-treasury-rates.csv/{y}/all?type=daily_treasury_yield_curve"
                "&field_tdr_date_value={y}&page&_format=csv")


def _label(col: str) -> str | None:
    c = col.strip().lower()
    m = re.match(r"^(\d+(?:\.\d+)?)\s*(mo|month|months|yr|year|years)$", c)
    if not m:
        return None
    n, unit = m.group(1), m.group(2)
    lab = f"{n}{'M' if unit.startswith('mo') else 'Y'}"
    return lab if lab in TENORS else None


def from_treasury(start_year: int) -> pd.DataFrame:
    frames = []
    for y in range(start_year, date.today().year + 1):
        r = requests.get(TREASURY_URL.format(y=y), headers=UA, timeout=40)
        r.raise_for_status()
        df = pd.read_csv(io.StringIO(r.text))
        df["Date"] = pd.to_datetime(df["Date"])
        keep = {c: _label(c) for c in df.columns if _label(c)}
        df = df.set_index("Date")[list(keep)].rename(columns=keep)
        frames.append(df)
    out = pd.concat(frames).sort_index()
    out = out[~out.index.duplicated(keep="last")]
    return out.reindex(columns=TENORS).astype(float)


def from_fred(start: str) -> pd.DataFrame:
    ids = ",".join(FRED_IDS[t] for t in TENORS)
    url = f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={ids}&cosd={start}"
    r = requests.get(url, headers=UA, timeout=60)
    r.raise_for_status()
    df = pd.read_csv(io.StringIO(r.text), na_values=["."])
    date_col = df.columns[0]
    df[date_col] = pd.to_datetime(df[date_col])
    inv = {v: k for k, v in FRED_IDS.items()}
    df = df.set_index(date_col).rename(columns=inv)
    return df.reindex(columns=TENORS).astype(float).dropna(how="all")


def fetch(start: str) -> tuple[pd.DataFrame, str]:
    errors = []
    for name, fn in (("US Treasury", lambda: from_treasury(int(start[:4]))),
                     ("FRED", lambda: from_fred(start))):
        try:
            df = fn()
            df = df[df.index >= pd.Timestamp(start)]
            if len(df) > 100:
                return df.interpolate(axis=1, limit_direction="both"), name
            errors.append(f"{name}: only {len(df)} rows")
        except Exception as exc:
            log.warning("curve source %s failed: %s", name, exc)
            errors.append(f"{name}: {exc}")
    raise RuntimeError("No yield curve source worked: " + "; ".join(errors))

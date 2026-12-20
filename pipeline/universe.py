"""Security master for Investo.

Every ticker the pipeline downloads lives here with the reference data the
analytics need (asset class, sector, region, and for bond funds an approximate
effective duration used by the rate shock tool).
"""

from __future__ import annotations

# ticker: (name, asset_class, sector, region, kind)
EQUITIES: dict[str, tuple[str, str, str, str, str]] = {
    "AAPL": ("Apple", "Equity", "Technology", "US", "Stock"),
    "MSFT": ("Microsoft", "Equity", "Technology", "US", "Stock"),
    "NVDA": ("NVIDIA", "Equity", "Technology", "US", "Stock"),
    "AVGO": ("Broadcom", "Equity", "Technology", "US", "Stock"),
    "AMD": ("Advanced Micro Devices", "Equity", "Technology", "US", "Stock"),
    "ORCL": ("Oracle", "Equity", "Technology", "US", "Stock"),
    "CRM": ("Salesforce", "Equity", "Technology", "US", "Stock"),
    "GOOGL": ("Alphabet", "Equity", "Communication", "US", "Stock"),
    "META": ("Meta Platforms", "Equity", "Communication", "US", "Stock"),
    "NFLX": ("Netflix", "Equity", "Communication", "US", "Stock"),
    "VZ": ("Verizon", "Equity", "Communication", "US", "Stock"),
    "AMZN": ("Amazon", "Equity", "Consumer Discretionary", "US", "Stock"),
    "TSLA": ("Tesla", "Equity", "Consumer Discretionary", "US", "Stock"),
    "HD": ("Home Depot", "Equity", "Consumer Discretionary", "US", "Stock"),
    "COST": ("Costco", "Equity", "Consumer Staples", "US", "Stock"),
    "WMT": ("Walmart", "Equity", "Consumer Staples", "US", "Stock"),
    "PG": ("Procter & Gamble", "Equity", "Consumer Staples", "US", "Stock"),
    "KO": ("Coca-Cola", "Equity", "Consumer Staples", "US", "Stock"),
    "PEP": ("PepsiCo", "Equity", "Consumer Staples", "US", "Stock"),
    "LLY": ("Eli Lilly", "Equity", "Health Care", "US", "Stock"),
    "UNH": ("UnitedHealth", "Equity", "Health Care", "US", "Stock"),
    "JNJ": ("Johnson & Johnson", "Equity", "Health Care", "US", "Stock"),
    "ABBV": ("AbbVie", "Equity", "Health Care", "US", "Stock"),
    "MRK": ("Merck", "Equity", "Health Care", "US", "Stock"),
    "JPM": ("JPMorgan Chase", "Equity", "Financials", "US", "Stock"),
    "V": ("Visa", "Equity", "Financials", "US", "Stock"),
    "MA": ("Mastercard", "Equity", "Financials", "US", "Stock"),
    "BRK-B": ("Berkshire Hathaway", "Equity", "Financials", "US", "Stock"),
    "XOM": ("Exxon Mobil", "Equity", "Energy", "US", "Stock"),
    "CVX": ("Chevron", "Equity", "Energy", "US", "Stock"),
    "O": ("Realty Income", "Equity", "Real Estate", "US", "Stock"),
    "SPY": ("SPDR S&P 500 ETF", "Equity", "Broad Market", "US", "ETF"),
    "QQQ": ("Invesco QQQ", "Equity", "Broad Market", "US", "ETF"),
    "IWM": ("iShares Russell 2000", "Equity", "Broad Market", "US", "ETF"),
    "VTI": ("Vanguard Total Stock Market", "Equity", "Broad Market", "US", "ETF"),
    "SCHD": ("Schwab US Dividend Equity", "Equity", "Broad Market", "US", "ETF"),
    "VYM": ("Vanguard High Dividend Yield", "Equity", "Broad Market", "US", "ETF"),
    "VXUS": ("Vanguard Total International", "Equity", "Broad Market", "International", "ETF"),
    "EFA": ("iShares MSCI EAFE", "Equity", "Broad Market", "International", "ETF"),
    "EEM": ("iShares MSCI Emerging Markets", "Equity", "Broad Market", "Emerging", "ETF"),
    "GLD": ("SPDR Gold Shares", "Commodity", "Gold", "Global", "ETF"),
}

# ticker: (name, sector, region, effective duration in years, convexity)
BOND_FUNDS: dict[str, tuple[str, str, str, float, float]] = {
    "AGG": ("iShares Core US Aggregate Bond", "Aggregate", "US", 6.0, 0.6),
    "BND": ("Vanguard Total Bond Market", "Aggregate", "US", 5.9, 0.6),
    "TLT": ("iShares 20+ Year Treasury", "Treasury", "US", 16.2, 3.6),
    "IEF": ("iShares 7-10 Year Treasury", "Treasury", "US", 7.0, 0.6),
    "SHY": ("iShares 1-3 Year Treasury", "Treasury", "US", 1.9, 0.05),
    "SGOV": ("iShares 0-3 Month Treasury", "Treasury", "US", 0.1, 0.0),
    "LQD": ("iShares Investment Grade Corporate", "Corporate", "US", 8.2, 1.1),
    "HYG": ("iShares High Yield Corporate", "High Yield", "US", 3.0, 0.15),
    "TIP": ("iShares TIPS Bond", "Inflation Linked", "US", 6.5, 0.6),
    "MUB": ("iShares National Muni Bond", "Municipal", "US", 6.1, 0.6),
    "BNDX": ("Vanguard Total International Bond", "Aggregate", "International", 7.0, 0.7),
}

MARKET_INDICATORS = ["^VIX"]

BENCHMARK_BLENDS = {
    "SPY": {"SPY": 1.0},
    "AGG": {"AGG": 1.0},
    "60/40": {"SPY": 0.6, "AGG": 0.4},
}


def all_tickers() -> list[str]:
    return list(EQUITIES) + list(BOND_FUNDS) + MARKET_INDICATORS


def security_rows() -> list[dict]:
    rows = []
    for t, (name, ac, sector, region, kind) in EQUITIES.items():
        rows.append(dict(ticker=t, name=name, asset_class=ac, sector=sector, region=region,
                         kind=kind, duration=None, convexity=None))
    for t, (name, sector, region, dur, cvx) in BOND_FUNDS.items():
        rows.append(dict(ticker=t, name=name, asset_class="Fixed Income", sector=sector,
                         region=region, kind="ETF", duration=dur, convexity=cvx))
    rows.append(dict(ticker="^VIX", name="CBOE Volatility Index", asset_class="Indicator",
                     sector="Volatility", region="US", kind="Index", duration=None, convexity=None))
    return rows

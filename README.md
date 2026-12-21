# Investo

Investo is a portfolio analytics app that reconciles holdings and tracks profit and loss across equity and fixed income portfolios. A Python and SQLite pipeline rebuilds everything from free market data after each US market close, and the results are published as a live site on GitHub Pages.

The live site runs at https://rohitdurbha.github.io/Investo/ and refreshes after every market day.

## What you can do on the site

You can switch between three demo portfolios and see their value, their return against a benchmark and an AI review written that day from the computed numbers. Every holding opens into a panel with its price history, first in first out tax lots and lifetime profit, and closed positions stay visible so sold trades still count.

The performance view splits profit into price change, dividends, coupons and cash interest for any window. It also ranks each holding by how much it added or cost, and it shows a monthly return heatmap that can switch to returns relative to the benchmark.

The risk view covers volatility, Sharpe, Sortino, beta, historical VaR and expected shortfall, along with drawdowns and a correlation matrix. It replays the 2022 bear market and other recent shocks on the exact portfolio, and it runs a Monte Carlo projection in a background thread so the page never stutters.

The fixed income view prices individual Treasuries and corporates off the official yield curve every day. You can press play to watch the Treasury curve move through every trading day since 2021, and a rate shock slider fully reprices each bond as you drag it.

The reconciliation view matches the book of record against a custodian statement line by line, explains every break with AI, and lets you mark breaks as resolved. Yahoo closes are also checked against a second price vendor.

Beyond the portfolios there is a market page with the daily AI brief and a sector heat map of the whole universe. There is also a builder that replays any mix of the tracked stocks and funds with dividends reinvested and draws its efficient frontier. Finally there is a SQL Lab that loads the nightly SQLite database straight into the browser so anyone can query prices, the ledger and the reconciliation tables with plain SQL.

## How the pipeline works

The scheduled GitHub Action in `.github/workflows/daily.yml` runs `python -m pipeline.run` after every US close. The run goes through these steps in order.

1. It downloads daily closes, dividends and splits for 52 stocks, ETFs and bond funds from Yahoo Finance, the daily par yield curve from the US Treasury with FRED as a fallback, and a budgeted batch of closes and market news from Alpha Vantage.
2. It replays each portfolio plan in `portfolios/portfolios.json` on those real prices, filling trades at the close, booking dividends on the ex date, paying coupons and maturities, and sweeping idle cash at the 3 month bill rate.
3. It prices every bond at the curve yield for its remaining maturity plus a credit spread, with Actual/Actual accrued interest, duration, convexity and DV01.
4. It computes daily NAV and P&L, time weighted and money weighted returns, risk statistics, attribution and income.
5. It reconciles positions against the custodian feed and closes against a second vendor.
6. It asks free OpenRouter models for the market brief, the portfolio reviews and the break explanations.
7. It writes `investo.db` and a set of JSON files, builds the React site and deploys it to GitHub Pages.

Each run also commits that day's brief to `briefs/` and a short status file to `status/`, so the repository keeps a readable history of what the pipeline saw.

## What is real and what is modelled

Prices, dividends, splits and Treasury yields are real and refresh every trading day. The three portfolios are demo plans, so their trades, lots and income are exactly what those plans would have produced on real prices.

Free quotes for individual bonds do not exist, which is why bond prices are modelled from the official curve plus a fixed spread. No custodian offers a free public feed either, so the custodian statement is simulated from the same real data with the kinds of breaks operations teams chase every day. The second vendor price check is real whenever a vendor answers.

## AI on a free budget

The pipeline only calls OpenRouter models whose id ends in `:free` and whose listed price is zero, and every request also caps the price at zero. It makes fewer than ten calls a day and falls back to rule based text if no model answers, so paid credits are never touched.

The Ask Investo panel answers common questions instantly from the numbers on the page. Open questions go to a free model through an optional Cloudflare Worker in `worker/`, or through a visitor's own OpenRouter key that stays in their browser.

## Running it locally

```bash
pip install -r requirements.txt
python -m pytest -q tests                          # invariant tests on synthetic data
python -m pipeline.run --out web/public/data        # live data, needs internet access
python -m pipeline.run --out web/public/data --offline   # synthetic data for UI work

cd web
npm install
npm run dev
```

## Optional settings

An `ALPHA_VANTAGE_API_KEY` repository secret turns on Alpha Vantage as the second price vendor and the source of the daily market headlines. The free plan allows 25 requests a day and 5 a minute, so the pipeline keeps a ledger in `status/alpha-vantage.json` and spends at most 20 requests in any rolling 24 hours, spaced 13 seconds apart. Each run rotates through the next dozen tickers and caches their closes, which lets the price check cover the whole universe over a few days.

To make the Ask Investo panel work for visitors without their own key, add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets and run the "Deploy the optional AI proxy" workflow. After that, save the worker address as a repository variable named `AI_PROXY_URL` and the next daily build will pick it up.

## Project layout

```
pipeline/     ingestion, ledger, bond math, analytics, reconciliation, AI and exports
portfolios/   the demo portfolio plans and bond terms
tests/        invariant tests that run without network access
web/          the React, TypeScript and ECharts site
worker/       the optional AI proxy for Cloudflare Workers
briefs/       one Markdown market brief per trading day
```

Nothing in Investo should be read as investment advice of any kind.

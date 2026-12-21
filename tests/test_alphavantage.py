"""The Alpha Vantage client must never spend more than its free budget."""

from pipeline.sources import alphavantage as av_mod


class FakeResp:
    def __init__(self, js):
        self._js = js

    def json(self):
        return self._js


def _series(*_, **kw):
    sym = kw["params"].get("symbol", "X")
    if kw["params"]["function"] == "NEWS_SENTIMENT":
        return FakeResp({"feed": [{"title": "Stocks rise on rate hopes", "url": "https://x/1", "source": "Wire",
                                   "time_published": "20261218T210000", "overall_sentiment_label": "Bullish"}]})
    return FakeResp({"Meta Data": {"2. Symbol": sym},
                     "Time Series (Daily)": {"2026-12-17": {"4. close": "10.0"}, "2026-12-18": {"4. close": "10.5"}}})


def setup(monkeypatch, tmp_path, handler=_series):
    monkeypatch.setattr(av_mod, "LEDGER", tmp_path / "av.json")
    monkeypatch.setattr(av_mod, "SPACING_SECONDS", 0.0)
    monkeypatch.setattr(av_mod.requests, "get", handler)


def test_runs_share_one_daily_budget(monkeypatch, tmp_path):
    setup(monkeypatch, tmp_path)
    tickers = [f"T{i}" for i in range(60)]
    first = av_mod.AlphaVantage(key="k")
    first.daily_closes(tickers)
    first.news()
    assert first.calls_this_run == av_mod.PER_RUN
    second = av_mod.AlphaVantage(key="k")
    second.daily_closes(tickers)
    second.news()  # cached for the day, costs nothing
    third = av_mod.AlphaVantage(key="k")
    third.daily_closes(tickers)
    assert third.calls_this_run == 0
    assert third.used_24h() <= av_mod.DAILY_BUDGET < av_mod.DAILY_LIMIT


def test_rotation_moves_through_the_universe(monkeypatch, tmp_path):
    setup(monkeypatch, tmp_path)
    tickers = [f"T{i}" for i in range(60)]
    a = av_mod.AlphaVantage(key="k")
    got = a.daily_closes(tickers)
    assert set(got) == {f"T{i}" for i in range(av_mod.PER_RUN)}
    assert a.state["offset"] == av_mod.PER_RUN


def test_rate_limit_message_stops_the_run(monkeypatch, tmp_path):
    calls = []

    def limited(*a, **kw):
        calls.append(1)
        return FakeResp({"Information": "Our standard API rate limit is 25 requests per day."})

    setup(monkeypatch, tmp_path, limited)
    a = av_mod.AlphaVantage(key="k")
    a.daily_closes([f"T{i}" for i in range(30)])
    assert len(calls) == 1 and a.stopped


def test_no_key_means_no_requests(monkeypatch, tmp_path):
    def boom(*a, **kw):
        raise AssertionError("should not call")

    setup(monkeypatch, tmp_path, boom)
    a = av_mod.AlphaVantage(key="")
    assert a.daily_closes(["AAPL"]) == {}
    assert a.news() == []


def test_premium_news_is_asked_once(monkeypatch, tmp_path):
    calls = []

    def premium(*a, **kw):
        calls.append(kw["params"]["function"])
        return FakeResp({"Information": "Thank you for using Alpha Vantage! This is a premium endpoint."})

    setup(monkeypatch, tmp_path, premium)
    a = av_mod.AlphaVantage(key="k")
    assert a.news() == [] and not a.stopped
    b = av_mod.AlphaVantage(key="k")
    assert b.news() == []
    assert calls == ["NEWS_SENTIMENT"]

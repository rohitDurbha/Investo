"""AI commentary through OpenRouter, restricted to free models.

Only model ids ending in ":free" whose listed prompt and completion prices are
zero are ever called, and every request also sets a zero max price, so paid
credits can never be spent. The pipeline makes fewer than ten calls a day,
well inside the free daily request allowance. Every output has a rule based
fallback so the site never shows an empty panel.
"""

from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
from pathlib import Path

import requests

log = logging.getLogger(__name__)

API = "https://openrouter.ai/api/v1"
# Families are matched as substrings against the live free model list, best first.
# The free catalogue changes often, so ranking also looks at size hints and context length.
FAMILIES = ["deepseek", "qwen3", "kimi", "glm", "nemotron", "gpt-oss", "llama-4", "qwen", "llama-3.3",
            "gemini", "gemma", "mistral", "hermes", "intellect"]
SKIP = ["toolcall", "guard", "embed", "rerank", "tts", "whisper", "image", "audio", "moderation", "omni"]
MEMORY = Path(__file__).resolve().parent.parent / "status" / "ai-models.json"
SIZE_WORDS = {"ultra": 400, "large": 200, "super": 120, "pro": 100, "medium": 50, "flash": 30,
              "lightning": 10, "mini": 8, "small": 8, "nano": 4, "tiny": 2}


def size_hint(mid: str) -> float:
    nums = [float(x) for x in re.findall(r"(\d+(?:\.\d+)?)b(?![a-z])", mid.lower())]
    if nums:
        return max(nums)
    for w, v in SIZE_WORDS.items():
        if w in mid.lower():
            return v
    return 30.0


def api_key() -> str:
    for name in ("OPEN_ROUTER_API_KEY", "OPENROUTER_API_KEY", "OPENROUTER_KEY"):
        v = os.environ.get(name, "").strip()
        if v:
            return v
    return ""


def free_models(key: str) -> list[dict]:
    r = requests.get(f"{API}/models", timeout=30, headers={"Authorization": f"Bearer {key}"})
    r.raise_for_status()
    out = []
    for m in r.json().get("data", []):
        mid = m.get("id", "")
        pr = m.get("pricing", {}) or {}
        try:
            zero = float(pr.get("prompt", 1)) == 0 and float(pr.get("completion", 1)) == 0
        except (TypeError, ValueError):
            zero = False
        if not (mid.endswith(":free") and zero) or any(b in mid.lower() for b in SKIP):
            continue
        if "text" not in str((m.get("architecture") or {}).get("output_modalities", ["text"])):
            continue
        out.append(dict(id=mid, name=m.get("name", mid), context=m.get("context_length") or 0))

    def rank(m):
        mid = m["id"].lower()
        fam = next((i for i, f in enumerate(FAMILIES) if f in mid), len(FAMILIES))
        alias = 1 if mid.startswith("~") else 0
        slow = 1 if "reasoning" in mid or "thinking" in mid else 0
        worked = 0 if m["id"] in remembered else 1
        return (worked, alias, slow, fam, -size_hint(mid), -m["context"])

    try:
        remembered = json.loads(MEMORY.read_text()).get("worked", [])
    except (OSError, ValueError):
        remembered = []
    return sorted(out, key=rank)


class Client:
    def __init__(self):
        self.key = api_key()
        self.models: list[dict] = []
        self.used: dict[str, int] = {}
        self.calls = 0
        self.max_calls = 30  # far below the free daily allowance
        self.dead: set[str] = set()
        self.deadline = time.time() + 360  # the whole AI step gets six minutes at most
        self.lock = threading.Lock()
        self.error = ""
        if self.key:
            try:
                self.models = free_models(self.key)
            except Exception as exc:
                self.error = f"model list failed: {exc}"
                log.warning(self.error)
        else:
            self.error = "OpenRouter key not configured"

    @property
    def available(self) -> bool:
        return bool(self.key and self.models)

    def chat(self, system: str, user: str, max_tokens: int = 900) -> tuple[str, str] | None:
        if not self.available:
            return None
        tried = 0
        with self.lock:
            order = list(self.models)
        for m in order:
            if m["id"] in self.dead:
                continue
            with self.lock:
                if self.calls >= self.max_calls or tried >= 8 or time.time() > self.deadline:
                    return None
                self.calls += 1
            tried += 1
            body = {"model": m["id"], "max_tokens": max(max_tokens, 3000), "temperature": 0.4,
                    "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
                    "provider": {"max_price": {"prompt": 0, "completion": 0}}}
            try:
                r = requests.post(f"{API}/chat/completions", timeout=(10, 45), json=body, headers={
                    "Authorization": f"Bearer {self.key}",
                    "HTTP-Referer": "https://rohitdurbha.github.io/Investo/",
                    "X-Title": "Investo"})
                if r.status_code != 200:
                    log.warning("model %s returned %s: %s", m["id"], r.status_code, r.text[:160])
                    if r.status_code in (400, 401, 403, 404):
                        self.dead.add(m["id"])  # this model cannot serve the request at all
                    time.sleep(3 if r.status_code == 429 else 1)
                    continue
                js = r.json()
                msg = js["choices"][0]["message"]
                text = re.sub(r"<think>.*?</think>", "", msg.get("content") or "", flags=re.S).strip()
                if text:
                    with self.lock:
                        self.used[m["id"]] = self.used.get(m["id"], 0) + 1
                        # keep using the model that just worked
                        if m in self.models:
                            self.models.remove(m)
                            self.models.insert(0, m)
                    return text, m["id"]
                log.warning("model %s returned no text", m["id"])
            except Exception as exc:
                log.warning("model %s failed: %s", m["id"], exc)
        return None

    def chat_json(self, system: str, user: str, max_tokens: int = 1200) -> tuple[dict, str] | None:
        res = self.chat(system + "\nReply with one JSON object only, no markdown fences.", user, max_tokens)
        if not res:
            return None
        text, model = res
        m = re.search(r"\{.*\}", text, flags=re.S)
        if not m:
            return None
        try:
            return json.loads(m.group(0)), model
        except json.JSONDecodeError:
            return None


PLACEHOLDER = re.compile(r"\b(item|sentence|question|check|bullet|point|ticker)\s*/?\s*\d\b|lorem|placeholder|\.\.\.|<[^>]+>", re.I)


def _real(text, min_len: int = 25) -> bool:
    """True when a field holds real prose and not an echoed template."""
    t = str(text or "").strip()
    return len(t) >= min_len and not PLACEHOLDER.search(t) and len(set(t.split())) >= 5


def _real_list(items, min_items: int = 2) -> bool:
    return isinstance(items, list) and len(items) >= min_items and all(_real(x, 15) for x in items)


STYLE = ("You write for Investo, a portfolio analytics demo. Write in warm, plain, specific English. "
         "Use only numbers given to you. Never invent prices or events. Do not use em dashes or semicolons. "
         "This is analysis of a demo portfolio, not personal financial advice.")


def remember(client: "Client") -> None:
    """Keep the models that answered so the next run tries them first."""
    if not getattr(client, "used", None):
        return
    try:
        MEMORY.parent.mkdir(exist_ok=True)
        MEMORY.write_text(json.dumps({"worked": list(client.used)}, indent=2) + "\n")
    except OSError:
        pass


def pct(x: float, d: int = 1) -> str:
    return f"{x * 100:+.{d}f}%"


def market_brief(client: Client, ctx: dict) -> dict:
    user = ("Write today's market brief from these facts. Headlines are context from Alpha Vantage news, "
            "mention one only if it clearly relates to the moves.\n" + json.dumps(ctx, default=str) +
            '\nJSON keys: "headline" (under 14 words), "summary" (2 to 3 sentences), '
            '"bullets" (3 or 4 short factual sentences), "watch" (2 short items to watch).')
    for _ in range(2):  # one retry if a model echoes the template
        res = client.chat_json(STYLE, user)
        if not res:
            break
        data, model = res
        if _real(data.get("headline"), 15) and _real(data.get("summary"), 60) and _real_list(data.get("bullets")):
            data["watch"] = [w for w in data.get("watch", []) if _real(w, 10)]
            data["model"] = model
            return data
        log.warning("brief from %s looked like a template, discarded", model)
    # rule based fallback
    spy = ctx["moves"].get("SPY", 0)
    tlt = ctx["moves"].get("TLT", 0)
    leaders = ", ".join(f"{m['ticker']} {pct(m['ret'])}" for m in ctx["top_gainers"][:3])
    laggards = ", ".join(f"{m['ticker']} {pct(m['ret'])}" for m in ctx["top_losers"][:3])
    return dict(
        headline=f"Stocks {'rose' if spy >= 0 else 'fell'} {abs(spy) * 100:.1f}% as the 10 year sat at {ctx['ust10']:.2f}%",
        summary=(f"The S&P 500 ETF moved {pct(spy)} on {ctx['date']} while long Treasuries moved {pct(tlt)}. "
                 f"The ten year yield changed by {ctx['ust10_change_bp']:+.0f} basis points."),
        bullets=[f"Leaders in the Investo universe were {leaders}.",
                 f"The weakest names were {laggards}.",
                 f"The 2s10s spread finished at {ctx['spread_2s10s_bp']:+.0f} basis points.",
                 f"The VIX closed at {ctx['vix']:.1f}."],
        watch=["How the curve reacts to the next Treasury auctions", "Whether leadership broadens beyond the top movers"],
        model="rules")


def portfolio_review(client: Client, ctx: dict) -> dict:
    user = ("Review this demo portfolio for a reader who wants to understand it. Facts:\n" +
            json.dumps(ctx, default=str) +
            '\nReturn JSON with keys summary, strengths, risks, ideas and holding_notes. summary is three full '
            'sentences that quote the actual figures above. strengths and risks are arrays of three full sentences '
            'each, every one naming a specific holding or figure. ideas is an array of three concrete questions an '
            'analyst would examine next. holding_notes maps up to six of the tickers above to one sentence each. '
            'Write real content, never template words.')
    for _ in range(2):
        res = client.chat_json(STYLE, user, max_tokens=1500)
        if not res:
            break
        data, model = res
        if (_real(data.get("summary"), 80) and re.search(r"\d", str(data.get("summary")))
                and _real_list(data.get("strengths")) and _real_list(data.get("risks")) and _real_list(data.get("ideas"))):
            notes = data.get("holding_notes") if isinstance(data.get("holding_notes"), dict) else {}
            data["holding_notes"] = {k: v for k, v in notes.items() if _real(v, 20)}
            data["model"] = model
            return data
        log.warning("review from %s looked like a template, discarded", model)
    m = ctx["metrics_1y"]
    top = ctx["top_contributors"][:2]
    worst = ctx["bottom_contributors"][:1]
    return dict(
        summary=(f"{ctx['name']} is worth ${ctx['nav']:,.0f} and returned {pct(m.get('total_return', 0))} over the last year "
                 f"against {pct(m.get('bench_total', 0))} for its benchmark. Volatility ran at {m.get('volatility', 0) * 100:.1f}% "
                 f"with a worst drawdown of {m.get('max_drawdown', 0) * 100:.1f}%. "
                 f"The largest position is {ctx['largest']['ticker']} at {ctx['largest']['weight'] * 100:.1f}% of the portfolio."),
        strengths=[f"{t['ticker']} added ${t['pnl']:,.0f} over the year" for t in top] +
                  [f"Sharpe ratio of {m.get('sharpe', 0):.2f} on a one year view"],
        risks=[f"{w['ticker']} cost ${abs(w['pnl']):,.0f} over the year" for w in worst] +
              [f"Beta of {m.get('beta', 0):.2f} to the benchmark", f"Top five holdings make up {ctx['top5_weight'] * 100:.0f}% of value"],
        ideas=["Check whether the largest position still fits the plan",
               "Compare income yield with the benchmark", "Stress the portfolio for a one point rise in rates"],
        holding_notes={}, model="rules")


def explain_breaks(client: Client, breaks: list[dict]) -> tuple[dict, str]:
    if not breaks:
        return {}, "rules"
    slim = [{k: b[k] for k in ("id", "ticker", "kind", "detail", "diff_qty", "diff_mv")} for b in breaks[:14]]
    user = ("These are reconciliation breaks between a portfolio book of record and the custodian. "
            "For each id give a plain explanation and the next operational step.\n" + json.dumps(slim) +
            '\nJSON object mapping each id to {"explanation": one or two sentences, "next_step": one sentence}.')
    res = client.chat_json(STYLE, user, max_tokens=1600)
    if res:
        data, model = res
        good = {k: v for k, v in data.items() if isinstance(v, dict) and _real(v.get("explanation"), 30) and _real(v.get("next_step"), 15)}
        if good and len(good) >= max(1, len(breaks) // 2):
            return good, model
        log.warning("break notes from %s looked like a template, discarded", model)
    canned = {
        "Settlement timing": ("The trade is booked but has not settled, so the custodian still shows the old position.",
                              "Confirm settlement tomorrow and close the break if it clears."),
        "Unposted dividend": ("The dividend was earned on the ex date but the custodian credits cash on the pay date.",
                              "Keep it as a receivable and match it when the payment lands."),
        "Price source": ("Both sides hold the same quantity but value it with different closing prices.",
                         "Agree the pricing vendor hierarchy and re-price the position."),
        "Accrued interest": ("The custodian accrues interest on a 30/360 basis while the book uses Actual/Actual.",
                             "Document the convention difference as a known tolerance."),
        "Unbooked trade": ("The custodian holds shares the book does not know about, usually a missed trade ticket.",
                           "Pull the broker confirmation and book the missing trade."),
        "Cash": ("Cash moves with the open breaks above until they settle.", "Re-run the cash match after the breaks clear."),
    }
    out = {}
    for b in breaks:
        e, n = canned.get(b["kind"], ("The difference has no known cause yet.", "Escalate to operations."))
        out[b["id"]] = dict(explanation=e, next_step=n)
    return out, "rules"

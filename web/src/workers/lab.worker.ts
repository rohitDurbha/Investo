import { frontier, monteCarlo } from "../lib/quant";

self.onmessage = (e: MessageEvent) => {
  const { id, kind, payload } = e.data;
  try {
    if (kind === "mc") {
      postMessage({ id, result: monteCarlo(payload.ret, payload.opts) });
    } else if (kind === "frontier") {
      const f = frontier(payload.rets, payload.tickers, payload.n);
      postMessage({ id, result: { pts: f.pts.map((p) => [p.vol, p.ret, p.sharpe, p.w]), best: f.best, minVol: f.minVol, mu: f.mu } });
    }
  } catch (err) {
    postMessage({ id, error: String(err) });
  }
};

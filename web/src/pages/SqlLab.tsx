import { useEffect, useRef, useState } from "react";
import initSqlJs, { type Database } from "sql.js";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import { Database as DbIcon, Download, Play } from "lucide-react";
import { Panel, Skeleton } from "../components/ui";
import { dataUrl } from "../lib/data";

const SAMPLES: { name: string; sql: string }[] = [
  {
    name: "Largest positions today",
    sql: `SELECT portfolio_id, ticker, ROUND(market_value, 0) AS value,
       ROUND(unrealized, 0) AS unrealized, ROUND(total_pnl, 0) AS lifetime_pnl
FROM positions_daily
WHERE date = (SELECT MAX(date) FROM positions_daily) AND qty > 0
ORDER BY market_value DESC
LIMIT 15;`,
  },
  {
    name: "Income by year and type",
    sql: `SELECT portfolio_id, substr(date, 1, 4) AS year, type, ROUND(SUM(amount), 2) AS income
FROM transactions
WHERE type IN ('DIVIDEND', 'COUPON', 'INTEREST')
GROUP BY 1, 2, 3
ORDER BY 1, 2, 3;`,
  },
  {
    name: "Worst days for each portfolio",
    sql: `SELECT portfolio_id, date, ROUND(pnl, 0) AS pnl, ROUND(ret * 100, 2) AS ret_pct
FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY portfolio_id ORDER BY ret) AS rk FROM portfolio_daily)
WHERE rk <= 3
ORDER BY portfolio_id, ret;`,
  },
  {
    name: "Realized gains, short versus long term",
    sql: `SELECT portfolio_id,
       CASE WHEN holding_days > 365 THEN 'long term' ELSE 'short term' END AS term,
       COUNT(*) AS lots, ROUND(SUM(gain), 0) AS gain
FROM realized_lots
GROUP BY 1, 2
ORDER BY 1, 2;`,
  },
  {
    name: "Days the curve was inverted",
    sql: `SELECT substr(t10.date, 1, 4) AS year,
       SUM(CASE WHEN t10.yield_pct < t2.yield_pct THEN 1 ELSE 0 END) AS inverted_days,
       COUNT(*) AS trading_days,
       ROUND(MIN(t10.yield_pct - t2.yield_pct) * 100, 0) AS deepest_bp
FROM yield_curve t10 JOIN yield_curve t2 ON t2.date = t10.date AND t2.tenor = '2Y'
WHERE t10.tenor = '10Y'
GROUP BY 1 ORDER BY 1;`,
  },
  {
    name: "Monthly return of each holding",
    sql: `WITH m AS (
  SELECT ticker, substr(date, 1, 7) AS month, MIN(date) AS first, MAX(date) AS last
  FROM prices WHERE ticker IN ('AAPL', 'MSFT', 'NVDA', 'SPY') GROUP BY 1, 2)
SELECT m.ticker, m.month, ROUND((pl.close / pf.close - 1) * 100, 2) AS ret_pct
FROM m JOIN prices pf ON pf.ticker = m.ticker AND pf.date = m.first
       JOIN prices pl ON pl.ticker = m.ticker AND pl.date = m.last
ORDER BY m.month DESC, m.ticker LIMIT 24;`,
  },
  {
    name: "Open reconciliation breaks",
    sql: `SELECT portfolio_id, ticker, kind, ROUND(diff_mv, 2) AS difference, detail
FROM recon_breaks ORDER BY ABS(diff_mv) DESC;`,
  },
];

export default function SqlLab() {
  const [db, setDb] = useState<Database | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sql, setSql] = useState(SAMPLES[0].sql);
  const [res, setRes] = useState<{ columns: string[]; values: any[][]; ms: number } | null>(null);
  const [tables, setTables] = useState<{ name: string; rows: number; cols: string[] }[]>([]);
  const ta = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const SQL = await initSqlJs({ locateFile: () => wasmUrl });
        const buf = await fetch(dataUrl("investo.db"), { cache: "no-cache" }).then((r) => {
          if (!r.ok) throw new Error(`investo.db returned ${r.status}`);
          return r.arrayBuffer();
        });
        if (!live) return;
        const d = new SQL.Database(new Uint8Array(buf));
        const names = d.exec("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")[0]?.values.map((v) => String(v[0])) || [];
        setTables(names.map((n) => ({
          name: n,
          rows: Number(d.exec(`SELECT COUNT(*) FROM ${n}`)[0].values[0][0]),
          cols: d.exec(`PRAGMA table_info(${n})`)[0]?.values.map((v) => String(v[1])) || [],
        })));
        setDb(d);
      } catch (e: any) {
        setErr(String(e.message || e));
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  const run = (q = sql) => {
    if (!db) return;
    const t0 = performance.now();
    try {
      const out = db.exec(q);
      const last = out[out.length - 1];
      setRes({ columns: last?.columns || [], values: last?.values || [], ms: performance.now() - t0 });
      setErr(null);
    } catch (e: any) {
      setErr(String(e.message || e));
      setRes(null);
    }
  };
  useEffect(() => {
    if (db) run();
  }, [db]);

  const csv = () => {
    if (!res) return;
    const text = [res.columns.join(","), ...res.values.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","))].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    a.download = "investo-query.csv";
    a.click();
  };

  return (
    <div className="grid gap-5">
      <div>
        <h1 className="display text-[40px] leading-tight text-ink">SQL Lab</h1>
        <p className="mt-2 max-w-[70ch] text-[15px] leading-relaxed text-muted">
          The same SQLite database the pipeline builds every night, loaded straight into your browser. Query prices, the yield curve, the ledger, tax lots and
          reconciliation results with plain SQL. Nothing leaves this page.
        </p>
      </div>
      <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside className="panel h-fit min-w-0 overflow-hidden p-4">
          <div className="mb-2 flex items-center gap-2 text-sm text-ink"><DbIcon size={14} className="text-accent" /> investo.db</div>
          {!db && !err && <Skeleton h={200} />}
          <ul className="grid gap-2 text-xs">
            {tables.map((t) => (
              <li key={t.name} className="min-w-0">
                <button onClick={() => { const q = `SELECT * FROM ${t.name} LIMIT 50;`; setSql(q); run(q); }} className="block w-full min-w-0 text-left">
                  <div className="flex justify-between"><span className="text-ink hover:text-accent">{t.name}</span><span className="num text-faint">{t.rows.toLocaleString()}</span></div>
                  <div className="truncate text-faint">{t.cols.join(", ")}</div>
                </button>
              </li>
            ))}
          </ul>
          <a href={dataUrl("investo.db")} download className="mt-4 inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink"><Download size={12} /> Download the database</a>
        </aside>
        <div className="grid gap-4">
          <div className="flex flex-wrap gap-1.5">
            {SAMPLES.map((s) => (
              <button key={s.name} onClick={() => { setSql(s.sql); run(s.sql); }} className="rounded-full border hairline px-2.5 py-1 text-xs text-muted hover:text-ink">{s.name}</button>
            ))}
          </div>
          <div className="panel overflow-hidden">
            <textarea
              ref={ta}
              value={sql}
              onChange={(e) => setSql(e.target.value)}
              onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); run(); } }}
              spellCheck={false}
              rows={9}
              aria-label="SQL query"
              className="w-full resize-y bg-transparent p-4 text-[13px] leading-relaxed text-ink outline-none"
              style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}
            />
            <div className="flex items-center justify-between border-t hairline px-4 py-2">
              <span className="text-xs text-faint">Ctrl or Cmd and Enter runs the query</span>
              <button onClick={() => run()} disabled={!db} className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink disabled:opacity-50"><Play size={12} /> Run</button>
            </div>
          </div>
          {err && <div className="rounded-xl border border-loss/40 bg-loss/10 p-3 text-sm text-loss">{err}</div>}
          {res && (
            <Panel pad={false} title={`${res.values.length} rows`} takeaway={`Finished in ${res.ms.toFixed(1)} ms.`} actions={<button onClick={csv} className="inline-flex items-center gap-1.5 rounded-lg border hairline px-2.5 py-1 text-xs text-muted hover:text-ink"><Download size={12} /> CSV</button>}>
              <div className="max-h-[460px] overflow-auto scroll-thin">
                <table className="w-full text-xs num">
                  <thead><tr>{res.columns.map((c) => <th key={c} className="sticky top-0 bg-surface px-3 py-2 text-left font-normal text-muted">{c}</th>)}</tr></thead>
                  <tbody>
                    {res.values.slice(0, 1000).map((r, i) => (
                      <tr key={i} className="border-t hairline">{r.map((v, j) => <td key={j} className="whitespace-nowrap px-3 py-1.5 text-ink/90">{v == null ? "" : String(v)}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}

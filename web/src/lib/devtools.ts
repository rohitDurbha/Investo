import { load } from "./data";

/**
 * A small gift for anyone who opens the console. window.investo exposes the
 * same data the page uses, plus a sql() helper that queries the nightly SQLite
 * database in the browser.
 */
export function installDevtools() {
  if ((window as any).investo) return;
  let dbp: Promise<any> | null = null;
  const db = () => {
    if (!dbp) {
      dbp = (async () => {
        const [{ default: initSqlJs }, { default: wasmUrl }] = await Promise.all([
          import("sql.js"),
          import("sql.js/dist/sql-wasm.wasm?url"),
        ]);
        const SQL = await initSqlJs({ locateFile: () => wasmUrl });
        const buf = await fetch(`${import.meta.env.BASE_URL}data/investo.db`).then((r) => r.arrayBuffer());
        return new SQL.Database(new Uint8Array(buf));
      })();
    }
    return dbp;
  };
  (window as any).investo = {
    portfolio: (id = "growth") => load(`portfolio_${id}.json`),
    market: () => load("market.json"),
    curve: () => load("curve.json"),
    recon: () => load("recon.json"),
    ai: () => load("ai.json"),
    async sql(query: string) {
      const d = await db();
      const res = d.exec(query);
      const last = res[res.length - 1];
      const rows = last ? last.values.map((v: any[]) => Object.fromEntries(last.columns.map((c: string, i: number) => [c, v[i]]))) : [];
      console.table(rows);
      return rows;
    },
  };
  const big = "font: 300 28px Georgia, serif; color: #e7b35a";
  const small = "font: 12px ui-monospace, monospace; color: #a3a3a3";
  console.log("%cInvesto%c\nThe data behind this page is yours to poke at.\n\n  await investo.sql(\"SELECT ticker, ROUND(total_pnl) pnl FROM positions_daily WHERE date = (SELECT MAX(date) FROM positions_daily) ORDER BY pnl DESC LIMIT 5\")\n  await investo.portfolio(\"income\")\n\nSource at github.com/rohitDurbha/Investo", big, small);
}

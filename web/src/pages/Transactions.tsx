import { useMemo, useState } from "react";
import { Download, Search } from "lucide-react";
import { Panel, Segmented } from "../components/ui";
import type { Portfolio } from "../lib/data";
import { money, num, signedMoney, tone } from "../lib/format";

const TYPES = ["All", "BUY", "SELL", "DIVIDEND", "COUPON", "INTEREST", "DEPOSIT", "MATURITY"];
const LABEL: Record<string, string> = { All: "All", BUY: "Buys", SELL: "Sells", DIVIDEND: "Dividends", COUPON: "Coupons", INTEREST: "Interest", DEPOSIT: "Deposits", MATURITY: "Maturities" };

export default function Transactions({ pf }: { pf: Portfolio }) {
  const [type, setType] = useState("All");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const per = 40;
  const { cols, rows } = pf.transactions;
  const ix = Object.fromEntries(cols.map((c, i) => [c, i]));
  const present = TYPES.filter((t) => t === "All" || rows.some((r) => r[ix.type] === t));
  const filtered = useMemo(
    () => rows.filter((r) => (type === "All" || r[ix.type] === type) && (!q || String(r[ix.ticker]).toLowerCase().includes(q.toLowerCase()) || String(r[ix.note]).toLowerCase().includes(q.toLowerCase()))),
    [rows, type, q, ix],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / per));
  const view = filtered.slice(page * per, page * per + per);
  const counts = Object.fromEntries(present.map((t) => [t, t === "All" ? rows.length : rows.filter((r) => r[ix.type] === t).length]));

  const exportCsv = () => {
    const esc = (v: unknown) => `"${String(v).replace(/"/g, '""')}"`;
    const text = [cols.join(","), ...filtered.map((r) => r.map(esc).join(","))].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    a.download = `investo-${pf.id}-ledger.csv`;
    a.click();
  };

  return (
    <Panel
      pad={false}
      title="Book of record"
      takeaway={`Every cash movement since ${pf.start}: ${counts.BUY || 0} buys, ${counts.SELL || 0} sells, ${counts.DIVIDEND || 0} dividends and ${counts.COUPON || 0} coupons. Trades fill at the official close. Dividends are booked on the ex date to whoever held the shares the night before.`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
            <input value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} placeholder="Ticker or note" aria-label="Search the ledger"
              className="w-36 rounded-lg border hairline bg-raised py-1.5 pl-7 pr-2 text-xs text-ink placeholder:text-faint" />
          </label>
          <button onClick={exportCsv} className="inline-flex items-center gap-1.5 rounded-lg border hairline px-2.5 py-1.5 text-xs text-muted hover:text-ink"><Download size={12} /> CSV</button>
        </div>
      }
    >
      <div className="overflow-x-auto px-5 pb-3 scroll-thin">
        <Segmented options={present.map((t) => ({ value: t, label: `${LABEL[t]} ${counts[t]}` }))} value={type} onChange={(v) => { setType(v); setPage(0); }} label="Transaction type" />
      </div>
      <div className="overflow-x-auto scroll-thin">
        <table className="w-full min-w-[820px] text-sm num">
          <thead><tr className="text-xs text-muted">{["Date", "Type", "Security", "Quantity", "Price", "Cash", "Realized", "Note"].map((h, i) => <th key={h} className={`px-3 py-2 font-normal ${i >= 3 && i <= 6 ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
          <tbody>
            {view.map((r, i) => (
              <tr key={i} className="border-t hairline">
                <td className="px-3 py-2 text-muted">{r[ix.date]}</td>
                <td className="px-3 text-xs text-ink">{LABEL[r[ix.type] as string]?.replace(/s$/, "") || r[ix.type]}</td>
                <td className="px-3 text-ink">{r[ix.ticker] || "Cash"}</td>
                <td className="px-3 text-right">{r[ix.qty] ? num(r[ix.qty] as number, 4) : ""}</td>
                <td className="px-3 text-right">{r[ix.price] ? num(r[ix.price] as number, 2) : ""}</td>
                <td className={`px-3 text-right ${tone(r[ix.amount] as number)}`}>{signedMoney(r[ix.amount] as number, 2)}</td>
                <td className={`px-3 text-right ${tone(r[ix.realized] as number)}`}>{r[ix.realized] ? signedMoney(r[ix.realized] as number, 2) : ""}</td>
                <td className="max-w-[260px] truncate px-3 text-xs text-faint">{r[ix.note]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between px-5 py-3 text-xs text-muted">
        <span>{filtered.length} entries, net cash {money(filtered.reduce((s, r) => s + (r[ix.amount] as number), 0))}</span>
        <div className="flex items-center gap-2">
          <button disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="rounded-md border hairline px-2 py-1 disabled:opacity-40">Previous</button>
          <span className="num">{page + 1} of {pages}</span>
          <button disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)} className="rounded-md border hairline px-2 py-1 disabled:opacity-40">Next</button>
        </div>
      </div>
    </Panel>
  );
}

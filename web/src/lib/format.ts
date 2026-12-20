const usd0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const usd2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const money = (v: number | null | undefined, digits = 0) =>
  v == null || Number.isNaN(v) ? "n/a" : digits ? usd2.format(v) : usd0.format(v);

export const signedMoney = (v: number | null | undefined, digits = 0) =>
  v == null || Number.isNaN(v) ? "n/a" : (v > 0 ? "+" : v < 0 ? "\u2212" : "") + money(Math.abs(v), digits);

export const compact = (v: number) => {
  const a = Math.abs(v);
  const s = a >= 1e9 ? `${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(1)}K` : a.toFixed(0);
  return (v < 0 ? "\u2212$" : "$") + s;
};

export const pct = (v: number | null | undefined, digits = 1) =>
  v == null || Number.isNaN(v) ? "n/a" : `${(v * 100).toFixed(digits)}%`;

export const signedPct = (v: number | null | undefined, digits = 2) =>
  v == null || Number.isNaN(v) ? "n/a" : (v > 0 ? "+" : v < 0 ? "\u2212" : "") + `${Math.abs(v * 100).toFixed(digits)}%`;

export const num = (v: number | null | undefined, digits = 2) =>
  v == null || Number.isNaN(v) ? "n/a" : v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const bp = (v: number) => `${v > 0 ? "+" : v < 0 ? "\u2212" : ""}${Math.abs(v).toFixed(0)} bp`;

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthName = (m: number) => months[m - 1];
export const niceDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${months[m - 1]} ${d}, ${y}`;
};
export const shortDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${months[m - 1]} ${d}`;
};

export const tone = (v: number) => (v > 0 ? "text-gain" : v < 0 ? "text-loss" : "text-muted");
export const arrow = (v: number) => (v > 0 ? "\u25B2" : v < 0 ? "\u25BC" : "\u25CF");

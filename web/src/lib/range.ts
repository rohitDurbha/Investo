export type RangeKey = "1M" | "3M" | "YTD" | "1Y" | "3Y" | "ALL";
export const RANGES: { value: RangeKey; label: string }[] = [
  { value: "1M", label: "1M" },
  { value: "3M", label: "3M" },
  { value: "YTD", label: "YTD" },
  { value: "1Y", label: "1Y" },
  { value: "3Y", label: "3Y" },
  { value: "ALL", label: "All" },
];

/** Index of the last date on or before the window start, matching the pipeline's windows. */
export function rangeStart(dates: string[], key: RangeKey): number {
  if (key === "ALL" || !dates.length) return 0;
  const end = new Date(dates[dates.length - 1] + "T00:00:00");
  let target: Date;
  if (key === "YTD") target = new Date(end.getFullYear() - 1, 11, 31);
  else {
    target = new Date(end);
    if (key === "1M") target.setMonth(end.getMonth() - 1);
    if (key === "3M") target.setMonth(end.getMonth() - 3);
    if (key === "1Y") target.setFullYear(end.getFullYear() - 1);
    if (key === "3Y") target.setFullYear(end.getFullYear() - 3);
  }
  const iso = target.toISOString().slice(0, 10);
  let i = dates.length - 1;
  while (i > 0 && dates[i] > iso) i--;
  return i;
}

export const rangeWords: Record<RangeKey, string> = {
  "1M": "the last month",
  "3M": "the last three months",
  YTD: "this year so far",
  "1Y": "the last year",
  "3Y": "the last three years",
  ALL: "since the portfolio started",
};

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export interface Palette {
  mode: "dark" | "light";
  bg: string;
  surface: string;
  raised: string;
  line: string;
  ink: string;
  muted: string;
  faint: string;
  accent: string;
  gain: string;
  loss: string;
  grid: string;
  series: string[];
}

function read(mode: "dark" | "light"): Palette {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  return {
    mode,
    bg: v("--bg"),
    surface: v("--surface"),
    raised: v("--raised"),
    line: v("--line"),
    ink: v("--ink"),
    muted: v("--muted"),
    faint: v("--faint"),
    accent: v("--accent"),
    gain: v("--gain"),
    loss: v("--loss"),
    grid: v("--grid"),
    series: [v("--s1"), v("--s2"), v("--s3"), v("--s4"), v("--s5"), v("--s6")],
  };
}

const Ctx = createContext<{ p: Palette; toggle: () => void } | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<"dark" | "light">(
    () => (document.documentElement.dataset.theme as "dark" | "light") || "dark",
  );
  const [p, setP] = useState<Palette>(() => read(mode));
  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    try {
      localStorage.setItem("investo-theme", mode);
    } catch {}
    setP(read(mode));
  }, [mode]);
  const toggle = useCallback(() => setMode((m) => (m === "dark" ? "light" : "dark")), []);
  const value = useMemo(() => ({ p, toggle }), [p, toggle]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme() {
  const c = useContext(Ctx);
  if (!c) throw new Error("ThemeProvider missing");
  return c;
}

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Github, Moon, Search, Sparkles, Sun } from "lucide-react";
import { useRoute, go } from "./lib/router";
import { useTheme } from "./lib/theme";
import { useData, type Market as MarketData, type Meta, type Portfolio } from "./lib/data";
import { niceDate, money } from "./lib/format";
import { Delta, Segmented, Skeleton } from "./components/ui";
import { HeroTrace, Roll, TickerTape, useSpotlight } from "./components/motion";
import { installDevtools } from "./lib/devtools";
import CommandPalette from "./components/CommandPalette";
import AskPanel from "./components/AskPanel";
import Overview from "./pages/Overview";
import Holdings from "./pages/Holdings";
import Performance from "./pages/Performance";
import Risk from "./pages/Risk";
import Bonds from "./pages/Bonds";
import Recon from "./pages/Recon";
import Transactions from "./pages/Transactions";
import Market from "./pages/Market";
import About from "./pages/About";

const Build = lazy(() => import("./pages/Build"));
const SqlLab = lazy(() => import("./pages/SqlLab"));

const TABS = [
  { value: "overview", label: "Overview" },
  { value: "holdings", label: "Holdings" },
  { value: "performance", label: "Performance" },
  { value: "risk", label: "Risk" },
  { value: "bonds", label: "Fixed income" },
  { value: "reconciliation", label: "Reconciliation" },
  { value: "transactions", label: "Ledger" },
];

const NAV = [
  { page: "portfolio", label: "Portfolios", href: "p/growth/overview" },
  { page: "market", label: "Market", href: "market" },
  { page: "build", label: "Build your own", href: "build" },
  { page: "sql", label: "SQL Lab", href: "sql" },
  { page: "data", label: "How it works", href: "data" },
];

export default function App() {
  const route = useRoute();
  const { p, toggle } = useTheme();
  const { data: meta } = useData<Meta>("meta.json");
  const { data: market } = useData<MarketData>("market.json");
  useSpotlight();
  useEffect(() => installDevtools(), []);
  const [askOpen, setAskOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const pid = route.pid || "growth";

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
      if (e.key === "/" && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        setAskOpen(true);
      }
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [route.page, route.pid]);

  return (
    <div className="min-h-screen overflow-x-clip">
      <header className="sticky top-0 z-40 border-b hairline bg-bg/80 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full items-center gap-4 px-4 sm:px-6 lg:gap-6 lg:px-10">
          <a href="#/p/growth/overview" className="flex items-center gap-2 text-ink" aria-label="Investo home">
            <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden>
              <rect width="32" height="32" rx="8" fill="var(--raised)" />
              <path d="M7 22 L13 15 L18 19 L25 9" stroke="var(--accent)" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="display text-[21px] leading-none">Investo</span>
          </a>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {NAV.map((n) => (
              <a
                key={n.page}
                href={`#/${n.href}`}
                className={`rounded-lg px-3 py-1.5 text-sm transition-colors ${
                  route.page === n.page ? "bg-raised text-ink" : "text-muted hover:text-ink"
                }`}
              >
                {n.label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1 sm:gap-1.5">
            <button
              onClick={() => setPaletteOpen(true)}
              className="hidden items-center gap-2 rounded-lg border hairline px-2.5 py-1.5 text-xs text-muted hover:text-ink sm:inline-flex"
            >
              <Search size={13} /> Jump to <kbd className="rounded bg-raised px-1 text-[10px]">Ctrl K</kbd>
            </button>
            <button
              onClick={() => setAskOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-accent-ink hover:brightness-110"
            >
              <Sparkles size={14} /> <span className="hidden sm:inline">Ask Investo</span>
            </button>
            <button onClick={toggle} className="rounded-lg p-2 text-muted hover:text-ink" aria-label="Toggle light or dark theme">
              {p.mode === "dark" ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <a href="https://github.com/rohitDurbha/Investo" className="rounded-lg p-2 text-muted hover:text-ink" aria-label="Source code on GitHub">
              <Github size={16} />
            </a>
          </div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-4 pb-2 md:hidden scroll-thin" aria-label="Main mobile">
          {NAV.map((n) => (
            <a key={n.page} href={`#/${n.href}`} className={`whitespace-nowrap rounded-lg px-3 py-1 text-sm ${route.page === n.page ? "bg-raised text-ink" : "text-muted"}`}>
              {n.label}
            </a>
          ))}
        </nav>
        <TickerTape m={market} />
      </header>

      {meta?.synthetic && (
        <div className="border-b hairline bg-raised px-5 py-2 text-center text-xs text-muted">
          This build is running on synthetic development data. The published site rebuilds from live market data every trading day.
        </div>
      )}

      <main className="w-full px-4 pb-24 pt-6 sm:px-6 lg:px-10">
        {route.page === "portfolio" && <PortfolioPage pid={pid} tab={route.tab || "overview"} meta={meta} />}
        {route.page === "market" && <Market />}
        {route.page === "build" && (
          <Suspense fallback={<Skeleton h={480} />}>
            <Build />
          </Suspense>
        )}
        {route.page === "sql" && (
          <Suspense fallback={<Skeleton h={480} />}>
            <SqlLab />
          </Suspense>
        )}
        {route.page === "data" && <About />}
      </main>

      <footer className="border-t hairline">
        <div className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-6 text-xs text-faint sm:px-6 lg:px-10">
          <span>
            Investo rebuilds every market day from Yahoo Finance prices and the US Treasury yield curve. Nothing here is investment advice.
          </span>
          {meta && (
            <span className="num inline-flex items-center gap-2">
              <span className={`pulse-dot inline-block h-1.5 w-1.5 rounded-full ${meta.synthetic ? "bg-faint text-faint" : "bg-gain text-gain"}`} />
              Data as of the {niceDate(meta.as_of)} close, built {new Date(meta.generated_at).toLocaleString()}
            </span>
          )}
        </div>
      </footer>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onAsk={() => setAskOpen(true)} />
      <AskPanel open={askOpen} onClose={() => setAskOpen(false)} pid={pid} />
    </div>
  );
}

function PortfolioPage({ pid, tab, meta }: { pid: string; tab: string; meta: Meta | null }) {
  const { data: pf, error } = useData<Portfolio>(`portfolio_${pid}.json`);
  const idx = TABS.findIndex((t) => t.value === tab);
  const prevIdx = useRef(idx);
  const dir = idx >= prevIdx.current ? 1 : -1;
  useEffect(() => {
    prevIdx.current = idx;
  }, [idx]);
  if (error) return <p className="text-loss">Could not load this portfolio. {error}</p>;
  return (
    <div>
      <div className="relative isolate flex flex-wrap items-end justify-between gap-6">
        {pf && <HeroTrace values={pf.series.nav} id={pf.id} />}
        <div className="relative min-w-0">
          <div className="mb-3 flex flex-wrap gap-2" role="tablist" aria-label="Portfolio">
            {(meta?.portfolios || []).map((m) => (
              <a
                key={m.id}
                href={`#/p/${m.id}/${tab}`}
                role="tab"
                aria-selected={m.id === pid}
                className={`rounded-full border px-3 py-1 text-sm transition-colors ${
                  m.id === pid ? "border-ink bg-ink text-bg" : "hairline text-muted hover:border-faint hover:text-ink"
                }`}
              >
                {m.name}
              </a>
            ))}
          </div>
          {pf ? (
            <>
              <h1 className="sr-only">{pf.name}</h1>
              <div className="display text-[44px] leading-[1.05] text-ink sm:text-[64px] lg:text-[76px]">
                <Roll text={money(pf.summary.nav)} />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <Delta v={pf.summary.day_pnl} pctV={pf.summary.day_ret} />
                <span className="text-muted">on the {niceDate(pf.as_of)} close</span>
                <span className="text-faint">{pf.tagline}</span>
              </div>
            </>
          ) : (
            <Skeleton h={90} className="w-[380px]" />
          )}
        </div>
      </div>
      <div className="-mx-4 mt-6 overflow-x-auto px-4 scroll-thin sm:mx-0 sm:px-0">
        <Segmented size="md" label="Portfolio sections" options={TABS as any} value={tab as any} onChange={(v) => go(`p/${pid}/${v}`)} />
      </div>
      <AnimatePresence mode="wait">
        <motion.div
          key={pid + tab}
          initial={{ opacity: 0, x: 24 * dir, filter: "blur(4px)" }}
          animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
          exit={{ opacity: 0, x: -16 * dir, filter: "blur(2px)" }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="mt-6"
        >
          {!pf ? (
            <Skeleton h={420} />
          ) : tab === "holdings" ? (
            <Holdings pf={pf} />
          ) : tab === "performance" ? (
            <Performance pf={pf} />
          ) : tab === "risk" ? (
            <Risk pf={pf} />
          ) : tab === "bonds" ? (
            <Bonds pf={pf} />
          ) : tab === "reconciliation" ? (
            <Recon pf={pf} />
          ) : tab === "transactions" ? (
            <Transactions pf={pf} />
          ) : (
            <Overview pf={pf} />
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

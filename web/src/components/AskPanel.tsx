import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { KeyRound, Send, Sparkles, X } from "lucide-react";
import { useData, type AI, type Portfolio, type Recon } from "../lib/data";
import { contextFor, localAnswer, streamAI } from "../lib/copilot";
import { Typewriter } from "./motion";

interface Msg {
  role: "user" | "assistant";
  content: string;
  via?: string;
  typed?: boolean;
}

const SUGGEST = [
  "How is this portfolio doing?",
  "What helped the most this year?",
  "What would a 1% rate rise do?",
  "Explain the Sharpe ratio",
  "Any reconciliation breaks?",
  "What is TWR versus MWR?",
];

export default function AskPanel({ open, onClose, pid }: { open: boolean; onClose: () => void; pid: string }) {
  const { data: pf } = useData<Portfolio>(`portfolio_${pid}.json`);
  const { data: ai } = useData<AI>("ai.json");
  const { data: rc } = useData<Recon>("recon.json");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(() => {
    try {
      return localStorage.getItem("investo-or-key") || "";
    } catch {
      return "";
    }
  });
  const [showKey, setShowKey] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const proxy = Boolean(import.meta.env.VITE_AI_PROXY);

  useEffect(() => end.current?.scrollIntoView({ behavior: "smooth" }), [msgs]);
  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 200);
    const on = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    if (open) addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, [open, onClose]);

  const ask = async (q: string) => {
    if (!q.trim() || !pf || busy) return;
    setInput("");
    const history = msgs.map(({ role, content }) => ({ role, content }));
    setMsgs((m) => [...m, { role: "user", content: q }]);
    const canModel = proxy || key;
    const local = localAnswer(q, pf, ai, rc);
    if (local && !canModel) {
      setMsgs((m) => [...m, { role: "assistant", content: local, via: "Instant answer from this page's numbers", typed: true }]);
      return;
    }
    if (!canModel) {
      setMsgs((m) => [
        ...m,
        {
          role: "assistant",
          content:
            "I can answer questions about performance, holdings, income, risk, rates and reconciliation instantly. For open ended questions, add a free OpenRouter key with the key button above and I will use a free model. The key stays in your browser.",
          via: "Investo",
        },
      ]);
      return;
    }
    setBusy(true);
    setMsgs((m) => [...m, { role: "assistant", content: "", via: "connecting" }]);
    try {
      let text = "";
      for await (const { piece, model } of streamAI(q, history, contextFor(pf, ai), [...Object.keys(ai?.models_used || {}), ...(ai?.models_available || [])], key)) {
        text += piece;
        setMsgs((m) => [...m.slice(0, -1), { role: "assistant", content: text, via: model }]);
      }
      if (!text) throw new Error("The model returned an empty answer.");
    } catch (e: any) {
      setMsgs((m) => [...m.slice(0, -1), { role: "assistant", content: local || String(e.message || e), via: local ? "Instant answer (model unavailable)" : "error" }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="fixed inset-0 z-50 bg-black/30" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.aside
            role="dialog"
            aria-label="Ask Investo"
            className="fixed bottom-0 right-0 top-0 z-50 flex w-full max-w-[440px] flex-col border-l hairline bg-bg shadow-2xl"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 380, damping: 40 }}
          >
            <div className="flex items-center justify-between border-b hairline px-5 py-4">
              <div>
                <div className="flex items-center gap-2 text-ink"><Sparkles size={16} className="text-accent" /><span className="display text-xl">Ask Investo</span></div>
                <div className="text-xs text-muted">About {pf?.name || "this portfolio"}{proxy ? ", with free AI models" : key ? ", using your key with free models" : ""}</div>
              </div>
              <div className="flex items-center gap-1">
                {!proxy && (
                  <button onClick={() => setShowKey((s) => !s)} className={`rounded-lg p-2 ${key ? "text-accent" : "text-muted"} hover:text-ink`} aria-label="Model key settings"><KeyRound size={16} /></button>
                )}
                <button onClick={onClose} className="rounded-lg p-2 text-muted hover:text-ink" aria-label="Close"><X size={18} /></button>
              </div>
            </div>
            {showKey && (
              <div className="border-b hairline bg-raised/50 px-5 py-4 text-xs text-muted">
                <p className="mb-2 leading-relaxed">Paste an OpenRouter key to unlock open questions. Investo only calls models marked free and caps the price at zero, and the key is kept in this browser only.</p>
                <div className="flex gap-2">
                  <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-or-..." className="flex-1 rounded-lg border hairline bg-surface px-2 py-1.5 text-ink" aria-label="OpenRouter key" />
                  <button onClick={() => { try { key ? localStorage.setItem("investo-or-key", key) : localStorage.removeItem("investo-or-key"); } catch {} setShowKey(false); }} className="rounded-lg bg-accent px-3 font-medium text-accent-ink">Save</button>
                </div>
              </div>
            )}
            <div className="flex-1 overflow-y-auto px-5 py-5 scroll-thin">
              {msgs.length === 0 && (
                <div>
                  <p className="text-sm leading-relaxed text-muted">Ask anything about this portfolio. Answers use the same numbers as the dashboard.</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {SUGGEST.map((s) => (
                      <button key={s} onClick={() => ask(s)} className="rounded-full border hairline px-3 py-1.5 text-left text-xs text-ink hover:bg-raised">{s}</button>
                    ))}
                  </div>
                </div>
              )}
              <div className="grid gap-4">
                {msgs.map((m, i) => (
                  <motion.div key={i} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className={m.role === "user" ? "ml-10 justify-self-end rounded-2xl rounded-br-md bg-raised px-3.5 py-2 text-sm text-ink" : "mr-4"}>
                    {m.role === "assistant" ? (
                      <>
                        <div className="whitespace-pre-wrap text-sm leading-relaxed text-ink/90">{m.typed ? <Typewriter text={m.content} /> : m.content || <span className="inline-block h-4 w-24 rounded skeleton" />}</div>
                        {m.via && m.via !== "connecting" && <div className="mt-1 text-[11px] text-faint">{m.via}</div>}
                      </>
                    ) : (
                      m.content
                    )}
                  </motion.div>
                ))}
              </div>
              <div ref={end} />
            </div>
            <form onSubmit={(e) => { e.preventDefault(); ask(input); }} className="border-t hairline p-3">
              <div className="flex items-center gap-2 rounded-xl border hairline bg-surface px-3 py-1.5">
                <input ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about returns, risk, bonds or breaks" className="flex-1 bg-transparent py-1.5 text-sm text-ink outline-none placeholder:text-faint" aria-label="Your question" />
                <button disabled={busy || !input.trim()} className="rounded-lg bg-accent p-1.5 text-accent-ink disabled:opacity-40" aria-label="Send"><Send size={14} /></button>
              </div>
            </form>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

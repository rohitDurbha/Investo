let w: Worker | null = null;
let seq = 0;
const waiting = new Map<number, { res: (v: any) => void; rej: (e: any) => void }>();

function get(): Worker {
  if (!w) {
    w = new Worker(new URL("../workers/lab.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e) => {
      const p = waiting.get(e.data.id);
      if (!p) return;
      waiting.delete(e.data.id);
      e.data.error ? p.rej(e.data.error) : p.res(e.data.result);
    };
  }
  return w;
}

/** Run heavy math off the main thread so sliders and charts stay smooth. */
export function compute<T>(kind: "mc" | "frontier", payload: unknown): Promise<T> {
  const id = ++seq;
  return new Promise<T>((res, rej) => {
    waiting.set(id, { res, rej });
    get().postMessage({ id, kind, payload });
  });
}

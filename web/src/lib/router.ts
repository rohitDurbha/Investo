import { useEffect, useState } from "react";

export interface Route {
  page: string;
  pid?: string;
  tab?: string;
  query: URLSearchParams;
}

export function parse(hash: string): Route {
  const raw = hash.replace(/^#\/?/, "");
  const [path, qs = ""] = raw.split("?");
  const parts = path.split("/").filter(Boolean);
  const query = new URLSearchParams(qs);
  if (parts[0] === "p") return { page: "portfolio", pid: parts[1] || "growth", tab: parts[2] || "overview", query };
  if (!parts.length) return { page: "portfolio", pid: "growth", tab: "overview", query };
  return { page: parts[0], tab: parts[1], query };
}

export function useRoute(): Route {
  const [r, setR] = useState(() => parse(location.hash));
  useEffect(() => {
    const on = () => setR(parse(location.hash));
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return r;
}

export const go = (path: string) => {
  location.hash = path.startsWith("#") ? path : `#/${path.replace(/^\//, "")}`;
};

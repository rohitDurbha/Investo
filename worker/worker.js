// Optional keyless AI proxy for the Ask Investo panel, deployable on the free Cloudflare Workers plan.
// It forwards chat requests to OpenRouter with the server side key, only allows models whose id
// ends in ":free", caps the price at zero, and limits how often one visitor can ask.

const ALLOWED_ORIGINS = ["https://rohitdurbha.github.io", "http://localhost:5173", "http://localhost:4173"];
const PER_IP_PER_HOUR = 20;
const GLOBAL_PER_DAY = 400; // stays inside the OpenRouter free daily request allowance
const hits = new Map();
let day = "";
let dayCount = 0;

function cors(origin) {
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Title",
    "Access-Control-Max-Age": "86400",
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const headers = cors(origin);
    if (request.method === "OPTIONS") return new Response(null, { headers });
    if (request.method !== "POST") return new Response("Use POST", { status: 405, headers });
    if (!ALLOWED_ORIGINS.includes(origin)) return new Response("Origin not allowed", { status: 403, headers });

    const today = new Date().toISOString().slice(0, 10);
    if (today !== day) {
      day = today;
      dayCount = 0;
      hits.clear();
    }
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const hour = Math.floor(Date.now() / 3.6e6);
    const key = `${ip}:${hour}`;
    const n = (hits.get(key) || 0) + 1;
    if (n > PER_IP_PER_HOUR || dayCount >= GLOBAL_PER_DAY) {
      return new Response(JSON.stringify({ error: "Free AI quota reached, try again later" }), { status: 429, headers });
    }
    hits.set(key, n);
    dayCount += 1;

    let body;
    try {
      body = await request.json();
    } catch {
      return new Response("Bad JSON", { status: 400, headers });
    }
    const model = String(body.model || "");
    if (!model.endsWith(":free")) return new Response("Only free models are allowed", { status: 400, headers });
    const payload = {
      model,
      stream: Boolean(body.stream),
      max_tokens: Math.min(Number(body.max_tokens) || 600, 800),
      temperature: 0.3,
      messages: (body.messages || []).slice(-8),
      provider: { max_price: { prompt: 0, completion: 0 } },
    };
    const upstream = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.OPEN_ROUTER_API_KEY}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://rohitdurbha.github.io/Investo/",
        "X-Title": "Investo",
      },
      body: JSON.stringify(payload),
    });
    const out = new Headers(headers);
    out.set("Content-Type", upstream.headers.get("Content-Type") || "application/json");
    return new Response(upstream.body, { status: upstream.status, headers: out });
  },
};

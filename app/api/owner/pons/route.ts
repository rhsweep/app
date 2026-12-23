// Server side of the unlisted /launch page: talks to the Pons Launch API (launchapi.ponsfamily.com) for exactly one
// launch, $RHSWEEP. The body is built here, so this route cannot be used to launch anything else. The Pons key comes
// from the page in each request (typed there by the owner) and is never stored or logged.
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const API = "https://launchapi.ponsfamily.com/v1";
const UA = "rhsweep.com launch page";
const LOGO_URL = "https://rhsweep.com/token/rhsweep.png";

async function call(path: string, init: RequestInit & { key?: string; idem?: string } = {}) {
  const headers: Record<string, string> = { "user-agent": UA, accept: "application/json" };
  if (init.body) headers["content-type"] = "application/json";
  if (init.key) headers.authorization = `Bearer ${init.key}`;
  if (init.idem) headers["idempotency-key"] = init.idem;
  const r = await fetch(`${API}${path}`, { method: init.method ?? "GET", headers, body: init.body, signal: AbortSignal.timeout(45_000), cache: "no-store" });
  const text = await r.text();
  let json: any; try { json = JSON.parse(text); } catch { json = { error: { code: "bad_response", message: text.slice(0, 200) } }; }
  return NextResponse.json({ http: r.status, ...json }, { status: 200, headers: { "cache-control": "no-store" } });
}

let logo: string | null = null;
async function body(taxBps: number, buyback: boolean) {
  if (!logo) {
    const r = await fetch(LOGO_URL, { signal: AbortSignal.timeout(15_000) });
    logo = Buffer.from(await r.arrayBuffer()).toString("base64");
  }
  return JSON.stringify({
    name: "RH Sweep", symbol: "RHSWEEP", image_base64: logo, pair_token: "ETH",
    creator_tax_bps: Math.max(0, Math.min(1000, Math.round(taxBps))), buyback_enabled: !!buyback,
    socials: { twitter: "https://x.com/rhsweep", website: "https://rhsweep.com" },
  });
}

export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const key = typeof b.key === "string" && /^pons_[A-Za-z0-9_-]{8,200}$/.test(b.key.trim()) ? b.key.trim() : undefined;
  switch (b.action) {
    case "status": return call("/status");
    case "limits": return key ? call("/account/limits", { key }) : NextResponse.json({ http: 401, error: { code: "no_key", message: "Paste your Pons API key first." } });
    case "preview": return key ? call("/launches/preview", { method: "POST", key, body: await body(Number(b.taxBps), b.buyback) }) : NextResponse.json({ http: 401, error: { code: "no_key", message: "Paste your Pons API key first." } });
    case "launch": {
      if (!key) return NextResponse.json({ http: 401, error: { code: "no_key", message: "Paste your Pons API key first." } });
      const idem = typeof b.idem === "string" && /^[A-Za-z0-9-]{8,80}$/.test(b.idem) ? b.idem : crypto.randomUUID();
      return call("/launches", { method: "POST", key, idem, body: await body(Number(b.taxBps), b.buyback) });
    }
    case "poll": {
      if (!key || typeof b.id !== "string" || !/^[A-Za-z0-9_-]{4,80}$/.test(b.id)) return NextResponse.json({ http: 400, error: { code: "bad_request", message: "Missing key or launch id." } });
      return call(`/launches/${b.id}`, { key });
    }
    default: return NextResponse.json({ http: 400, error: { code: "bad_request", message: "Unknown action." } });
  }
}

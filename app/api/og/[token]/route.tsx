import { readFile } from "fs/promises";
import path from "path";
import { ImageResponse } from "next/og";
import { verify } from "@/lib/share";
import { LAUNCHPADS, LOGO, LP_LOGO } from "@/lib/logos";

export const runtime = "nodejs";

const fmt = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n < 100 ? 2 : 0 });

let assets: Promise<{ light: Buffer; medium: Buffer; bg: string }> | null = null;
function load() {
  if (!assets) assets = (async () => {
    const dir = path.join(process.cwd(), "lib/og");
    const [light, medium, bg] = await Promise.all([
      readFile(path.join(dir, "hanken-grotesk-latin-300-normal.woff")),
      readFile(path.join(dir, "hanken-grotesk-latin-500-normal.woff")),
      readFile(path.join(dir, "bg.jpg")),
    ]);
    return { light, medium, bg: `data:image/jpeg;base64,${bg.toString("base64")}` };
  })();
  return assets;
}

/** Logo for a source name on a "found" card, as a data URI or a remote https URL. */
async function sourceLogo(name: string): Promise<string | undefined> {
  const rel = name === "Uniswap" ? LOGO.uni : name === "WETH" ? undefined : LP_LOGO[LAUNCHPADS.find(([n]) => n === name)?.[1] ?? ""];
  if (name === "WETH") return LOGO.eth;
  if (!rel) return undefined;
  try { return `data:image/png;base64,${(await readFile(path.join(process.cwd(), "public", rel))).toString("base64")}`; } catch { return undefined; }
}

/** 1200×630 share image in the site's look: the misty valley, a navy wash for legibility, the amount large and light. */
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const c = verify((await params).token);
  if (!c) return new Response("Not found", { status: 404 });
  const { light, medium, bg } = await load();
  const addr = `${c.a.slice(0, 6)}…${c.a.slice(-4)}`;
  const found = c.k === "f";
  const chips = found ? await Promise.all((c.s ?? []).map(async (n) => ({ n, logo: await sourceLogo(n) }))) : [];
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", fontFamily: "Hanken Grotesk", color: "#fff" }}>
        <img src={bg} width={1200} height={630} style={{ position: "absolute", top: 0, left: 0 }} />
        <div style={{ position: "absolute", top: 0, left: 0, width: 1200, height: 630, display: "flex", backgroundImage: "linear-gradient(to right, rgba(23,24,38,0.9) 0%, rgba(23,24,38,0.72) 42%, rgba(23,24,38,0.18) 72%, rgba(23,24,38,0) 100%)" }} />
        <div style={{ position: "relative", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "62px 72px", width: "100%" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 24, fontWeight: 500, letterSpacing: 6 }}>
            <svg width="40" height="40" viewBox="0 0 28 28" fill="none"><circle cx="14" cy="14" r="13" stroke="#fff" strokeWidth="1.5" /><circle cx="17" cy="14" r="4.6" fill="#fff" /><circle cx="10.3" cy="14" r="1.6" fill="#fff" /><circle cx="6.9" cy="14" r="1" fill="#fff" opacity=".7" /></svg>
            RH SWEEP
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", fontSize: 28, fontWeight: 500, color: "rgba(255,255,255,0.78)" }}>{found ? `Waiting in ${addr}` : `Found and collected from ${addr}`}</div>
            <div style={{ display: "flex", fontSize: 156, lineHeight: 0.95, letterSpacing: -5, fontWeight: 300 }}>{fmt(c.usd)}</div>
            <div style={{ display: "flex", fontSize: 28, fontWeight: 300, color: "rgba(255,255,255,0.82)" }}>{found ? "Unclaimed fees and dust, found by RH Sweep on Robinhood Chain." : "Creator fees and dust it had forgotten, on Robinhood Chain."}</div>
            {chips.length ? (
              <div style={{ display: "flex", gap: 12, marginTop: 14 }}>
                {chips.map((x) => (
                  <div key={x.n} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 18px 9px 10px", borderRadius: 999, background: "rgba(255,255,255,0.12)", border: "1px solid rgba(255,255,255,0.22)", fontSize: 22, fontWeight: 500 }}>
                    {x.logo ? <img src={x.logo} width={30} height={30} style={{ borderRadius: 999 }} /> : <div style={{ display: "flex", width: 30, height: 30, borderRadius: 999, background: "rgba(255,255,255,0.25)", alignItems: "center", justifyContent: "center", fontSize: 16 }}>{x.n.slice(0, 1)}</div>}
                    {x.n}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    ),
    {
      width: 1200, height: 630,
      fonts: [
        { name: "Hanken Grotesk", data: light, weight: 300, style: "normal" },
        { name: "Hanken Grotesk", data: medium, weight: 500, style: "normal" },
      ],
      headers: { "cache-control": "public, max-age=31536000, immutable" },
    },
  );
}

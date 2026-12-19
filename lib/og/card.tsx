// Shared 1200×630 link-preview image in the site's look: the misty valley, a navy wash on the left, light type.
import { readFile } from "fs/promises";
import path from "path";
import { ImageResponse } from "next/og";

export const OG_SIZE = { width: 1200, height: 630 };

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

/** A logo from /public as a data URI (the renderer cannot fetch relative paths). */
export async function publicImage(rel?: string): Promise<string | undefined> {
  if (!rel) return undefined;
  try { return `data:image/png;base64,${(await readFile(path.join(process.cwd(), "public", rel))).toString("base64")}`; } catch { return undefined; }
}

export async function ogCard({ eyebrow, big, line, logo, bigSize = 132 }: { eyebrow: string; big: string; line: string; logo?: string; bigSize?: number }) {
  const { light, medium, bg } = await load();
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", fontFamily: "Hanken Grotesk", color: "#fff" }}>
        <img src={bg} width={1200} height={630} style={{ position: "absolute", top: 0, left: 0 }} />
        <div style={{ position: "absolute", top: 0, left: 0, width: 1200, height: 630, display: "flex", backgroundImage: "linear-gradient(to right, rgba(23,24,38,0.9) 0%, rgba(23,24,38,0.72) 45%, rgba(23,24,38,0.15) 75%, rgba(23,24,38,0) 100%)" }} />
        <div style={{ position: "relative", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "62px 72px", width: "100%" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 24, fontWeight: 500, letterSpacing: 6 }}>
            <svg width="40" height="40" viewBox="0 0 28 28" fill="none"><circle cx="14" cy="14" r="13" stroke="#fff" strokeWidth="1.5" /><circle cx="17" cy="14" r="4.6" fill="#fff" /><circle cx="10.3" cy="14" r="1.6" fill="#fff" /><circle cx="6.9" cy="14" r="1" fill="#fff" opacity=".7" /></svg>
            RH SWEEP
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 820 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 28, fontWeight: 500, color: "rgba(255,255,255,0.8)" }}>
              {logo ? <img src={logo} width={44} height={44} style={{ borderRadius: 12 }} /> : null}
              {eyebrow}
            </div>
            <div style={{ display: "flex", fontSize: bigSize, lineHeight: 1, letterSpacing: bigSize > 100 ? -4 : -2, fontWeight: 300 }}>{big}</div>
            <div style={{ display: "flex", fontSize: 28, fontWeight: 300, color: "rgba(255,255,255,0.85)" }}>{line}</div>
          </div>
        </div>
      </div>
    ),
    { ...OG_SIZE, fonts: [{ name: "Hanken Grotesk", data: light, weight: 300, style: "normal" }, { name: "Hanken Grotesk", data: medium, weight: 500, style: "normal" }] },
  );
}

export const compactUsd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${Math.round(n)}`);

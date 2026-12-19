"use client";
import { useState } from "react";

type Point = { d: string; usd: number };
const money = (n: number) => n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K` : `$${Math.round(n)}`;
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Unclaimed total, one point per day, with a hover readout. */
export function UnclaimedTrend({ points }: { points: Point[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) {
    return <p className="note" style={{ textAlign: "center" }}>Daily tracking started {points[0] ? day(points[0].d) : "today"}. The trend shows here from tomorrow.</p>;
  }
  const W = 640, H = 180, P = { l: 8, r: 8, t: 16, b: 26 };
  const lo = Math.min(...points.map((p) => p.usd)) * 0.96, hi = Math.max(...points.map((p) => p.usd)) * 1.02;
  const x = (i: number) => P.l + (i / (points.length - 1)) * (W - P.l - P.r);
  const y = (v: number) => P.t + (1 - (v - lo) / (hi - lo || 1)) * (H - P.t - P.b);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.usd).toFixed(1)}`).join("");
  const area = `${line}L${x(points.length - 1)},${H - P.b}L${x(0)},${H - P.b}Z`;
  const first = points[0], last = points[points.length - 1], change = last.usd - first.usd;
  const h = hover == null ? null : points[hover];
  return (
    <div className="uc-trend">
      <div className="uc-trend-head">
        <span>{h ? day(h.d) : `Since ${day(first.d)}`}</span>
        <b className="mono">{h ? money(h.usd) : `${change >= 0 ? "+" : "−"}${money(Math.abs(change))}`}</b>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Unclaimed total from ${money(first.usd)} on ${day(first.d)} to ${money(last.usd)} on ${day(last.d)}`}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); const fx = ((e.clientX - r.left) / r.width) * W; setHover(Math.max(0, Math.min(points.length - 1, Math.round(((fx - P.l) / (W - P.l - P.r)) * (points.length - 1))))); }}>
        <defs><linearGradient id="ucg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--acc)" stopOpacity=".28" /><stop offset="1" stopColor="var(--acc)" stopOpacity="0" /></linearGradient></defs>
        <line x1={P.l} x2={W - P.r} y1={H - P.b} y2={H - P.b} stroke="rgba(255,255,255,.12)" />
        <path d={area} fill="url(#ucg)" />
        <path d={line} fill="none" stroke="var(--acc)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {hover != null && <>
          <line x1={x(hover)} x2={x(hover)} y1={P.t} y2={H - P.b} stroke="rgba(255,255,255,.25)" />
          <circle cx={x(hover)} cy={y(points[hover].usd)} r="5" fill="var(--acc)" stroke="var(--navy)" strokeWidth="2" />
        </>}
        <text x={P.l} y={H - 8} fill="var(--soft)" fontSize="12">{day(first.d)}</text>
        <text x={W - P.r} y={H - 8} fill="var(--soft)" fontSize="12" textAnchor="end">{day(last.d)}</text>
      </svg>
    </div>
  );
}

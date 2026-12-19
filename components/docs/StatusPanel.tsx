// Live status for the docs: how fresh the numbers are and which sources answered.
import { SWEEP_ROUTER } from "@/lib/chain";
import { cachedNetwork } from "@/lib/networkCached";
import { head } from "@/lib/scanner/chain";

const ago = (iso: string) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };

function Row({ ok, label, value }: { ok: boolean | null; label: string; value: React.ReactNode }) {
  return (
    <div className="gb-status-row">
      <i className={ok == null ? "warn" : ok ? "ok" : "bad"} aria-hidden="true" />
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

export async function StatusPanel() {
  const [net, block] = await Promise.all([cachedNetwork(), head().catch(() => null)]);
  const fresh = net ? Date.now() - Date.parse(net.at) < 60 * 60_000 : false;
  const lp = net?.sources.filter((s) => /snapshot/.test(s.note)) ?? [];
  return (
    <div className="gb-status">
      <Row ok={block != null} label="Robinhood Chain" value={block != null ? `block ${Number(block).toLocaleString("en-US")}` : "not answering"} />
      <Row ok={net ? fresh : false} label="Unclaimed totals" value={net ? `updated ${ago(net.at)}` : "being computed"} />
      <Row ok={net ? net.missed.length === 0 : null} label="Fee sources" value={net ? (net.missed.length ? `${net.sources.length} reporting, ${net.missed.length} slow: ${net.missed.join(", ")}` : `${net.sources.length} reporting`) : "—"} />
      <Row ok={net ? net.inPositions.length === 0 : null} label="LP snapshots" value={lp.length ? `${lp.length} in${net?.inPositions.length ? `, pending: ${net.inPositions.join(", ")}` : ""}` : "—"} />
      <Row ok={SWEEP_ROUTER ? true : null} label="SweepRouter" value={SWEEP_ROUTER ? "live" : "not deployed yet (sweeping off)"} />
      <p className="gb-status-note">Checked when this page was built, at most 5 minutes ago.</p>
    </div>
  );
}

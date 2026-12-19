"use client";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useBlockNumber } from "wagmi";
import { robinhood } from "@/lib/chain";
import { LOGO } from "@/lib/logos";
import { Connect } from "./Connect";
import { I } from "./Icons";
import { Brand } from "./Logo";

const LINKS: [string, string][] = [["/tools", "Tools"], ["/claim", "Launchpads"], ["/leaderboard", "Leaderboard"], ["/docs", "Docs"]];

function ChainPill() {
  const { data } = useBlockNumber({ chainId: robinhood.id, query: { refetchInterval: 12_000 } });
  return (
    <span className="chain" title="Robinhood Chain, latest block">
      <i /><img src={LOGO.rhc} alt="" />
      <span className="mono">{data ? `#${Number(data).toLocaleString("en-US")}` : "Robinhood Chain"}</span>
    </span>
  );
}

/** Fixed header. On the home page it sits on the hero and turns solid once you scroll past it. */
export function Nav() {
  const path = usePathname() || "/";
  const home = path === "/";
  const [solid, setSolid] = useState(!home);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!home) return;
    const f = () => setSolid(window.scrollY > window.innerHeight * 0.6);
    f(); window.addEventListener("scroll", f, { passive: true });
    return () => window.removeEventListener("scroll", f);
  }, [home]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", esc);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", esc); document.body.style.overflow = ""; };
  }, [open]);
  return (
    <>
      <header className={`nav${solid ? " solid" : ""}`}>
        <div className="in">
          <Brand />
          <nav className="navlinks">
            {LINKS.map(([h, l]) => <a key={h} href={h} aria-current={path.startsWith(h) ? "page" : undefined}>{l}</a>)}
          </nav>
          <div className="nav-r">
            {!home && <ChainPill />}
            <a className="pill ghost profile-link" href="/profile">Profile</a>
            <Connect label="Connect" className="pill" />
            <button className="icon-btn" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}><I.menu size={18} /></button>
          </div>
        </div>
      </header>
      {open && <MenuSheet onClose={() => setOpen(false)} />}
    </>
  );
}

const MENU: [string, string, string][] = [
  ["/", "Sweep", "Scan any wallet"], ["/tools", "Tools", "Everything in one place"], ["/claim", "Launchpads", "15 claim guides"],
  ["/leaderboard", "Leaderboard", "Top recoveries"], ["/profile", "Profile", "Your history"], ["/stats", "Stats", "Live numbers"], ["/unclaimed", "Unclaimed", "Fees waiting on every launchpad"], ["/docs", "Docs", "API for bots"],
];

/** Full-screen menu for phones. Closes on Esc, the close button, or a click anywhere that isn't a link. */
function MenuSheet({ onClose }: { onClose: () => void }) {
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label="Menu" onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button")) onClose(); }}>
      <div className="sheet-in">
        <div className="sheet-top"><Brand /><button className="icon-btn" aria-label="Close menu" onClick={onClose}><I.close size={18} /></button></div>
        <div className="sheet-list">
          {MENU.map(([h, n, d]) => <a key={h} href={h}>{n}<small>{d}</small></a>)}
        </div>
      </div>
    </div>
  );
}

export function PageTitle({ title, back, backLabel }: { title: string; back?: string; backLabel?: string }) {
  return (
    <div className="ptitle-row">
      {back ? <a className="back" href={back}><I.back size={16} /><span>{backLabel ?? (back === "/" ? "Home" : back === "/tools" ? "Tools" : back === "/claim" ? "Launchpads" : "Back")}</span></a> : null}
      <h1 className="ptitle">{title}</h1>
    </div>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <div className="cols">
        <div><b>Product</b><a href="/">Sweep</a><a href="/tools">Tools</a><a href="/leaderboard">Leaderboard</a><a href="/stats">Stats</a><a href="/unclaimed">Unclaimed</a></div>
        <div><b>Launchpads</b><a href="/claim/pons">Pons</a><a href="/claim/bags">Bags</a><a href="/claim/bankr">Bankr</a><a href="/claim">All guides</a></div>
        <div><b>Tools</b><a href="/tools/creator-fees">Creator fees</a><a href="/tools/dust">Dust to ETH</a><a href="/tools/revoke">Revoke</a><a href="/send">Bulk send</a></div>
        <div><b>Developers</b><a href="/docs/scan">API</a><a href="/docs">Docs</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a></div>
      </div>
      <p className="legal"><span>© {new Date().getFullYear()} RH Sweep</span></p>
    </footer>
  );
}

export function Dock() { return null; }

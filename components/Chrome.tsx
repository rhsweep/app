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
  ["/", "Sweep", "Scan any wallet"], ["/tools", "Tools", "Everything in one place"], ["/claim", "Launchpads", "Every claim guide"],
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
        <Socials className="socials sheet-socials" />
      </div>
    </div>
  );
}

export const X_URL = "https://x.com/rhsweep";
export const GITHUB_URL = "https://github.com/rhsweep/app";

/** X and GitHub links, used in the footer, the phone menu and the docs. */
export function Socials({ className = "socials" }: { className?: string }) {
  return (
    <span className={className}>
      <a href={X_URL} target="_blank" rel="noopener noreferrer" aria-label="RH Sweep on X" title="X">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
      </a>
      <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" aria-label="RH Sweep on GitHub" title="GitHub">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z"/></svg>
      </a>
    </span>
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
      <p className="legal"><span>© {new Date().getFullYear()} RH Sweep</span><Socials /></p>
    </footer>
  );
}

export function Dock() { return null; }

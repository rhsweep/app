"use client";
import { usePathname } from "next/navigation";
import { Socials } from "../Chrome";
import { useEffect, useMemo, useRef, useState } from "react";
import { DOC_GROUPS, docHref } from "@/lib/docsNav";
import { Mark } from "../Logo";

function Sidebar({ query, onNavigate }: { query: string; onNavigate?: () => void }) {
  const path = usePathname() || "/docs";
  const q = query.trim().toLowerCase();
  const groups = useMemo(() => DOC_GROUPS.map((g) => ({ ...g, pages: g.pages.filter((p) => !q || p.title.toLowerCase().includes(q) || g.title.toLowerCase().includes(q)) })).filter((g) => g.pages.length), [q]);
  return (
    <nav className="gb-nav" aria-label="Docs">
      {groups.map((g) => (
        <div key={g.title} className="gb-group">
          <span className="gb-group-title">{g.title}</span>
          {g.pages.map((p) => {
            const href = docHref(p.slug);
            return (
              <a key={href} href={href} className={path === href ? "on" : ""} onClick={onNavigate}>
                <span>{p.title}</span>
                {p.method && <em className={`gb-method ${p.method.toLowerCase()}`}>{p.method}</em>}
              </a>
            );
          })}
        </div>
      ))}
      {!groups.length && <p className="gb-empty">No page matches “{query}”.</p>}
    </nav>
  );
}

/** Docs layout: a top bar, a searchable sidebar (a drawer on phones) and the page. */
export function DocsShell({ children }: { children: React.ReactNode }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); search.current?.focus(); }
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  useEffect(() => { document.body.style.overflow = open ? "hidden" : ""; return () => { document.body.style.overflow = ""; }; }, [open]);
  return (
    <div className="gb">
      <header className="gb-top">
        <div className="gb-top-in">
          <button className="gb-burger" aria-label="Open the docs menu" onClick={() => setOpen(true)}><span /><span /></button>
          <a href="/docs" className="gb-brand"><Mark size={24} /><span>RH Sweep</span><i>Docs</i></a>
          <label className="gb-search">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input ref={search} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search docs" aria-label="Search docs" />
            <kbd>⌘K</kbd>
          </label>
          <Socials className="socials gb-socials" />
          <a className="gb-app" href="/">Open app</a>
        </div>
      </header>
      <div className="gb-body">
        <aside className="gb-side"><Sidebar query={query} /></aside>
        <main className="gb-main">{children}</main>
      </div>
      {open && (
        <div className="gb-drawer" onClick={() => setOpen(false)}>
          <div className="gb-drawer-in" onClick={(e) => e.stopPropagation()}>
            <div className="gb-drawer-head">
              <a href="/docs" className="gb-brand"><Mark size={22} /><span>RH Sweep</span><i>Docs</i></a>
              <button aria-label="Close" onClick={() => setOpen(false)}>×</button>
            </div>
            <label className="gb-search in-drawer">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search docs" aria-label="Search docs" />
            </label>
            <Sidebar query={query} onNavigate={() => setOpen(false)} />
            <Socials className="socials sheet-socials" />
          </div>
        </div>
      )}
    </div>
  );
}

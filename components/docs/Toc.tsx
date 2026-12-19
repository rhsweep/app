"use client";
import { useEffect, useState } from "react";

/** "On this page": the page's sections, the one in view highlighted. */
export function Toc({ items }: { items: { id: string; title: string }[] }) {
  const [active, setActive] = useState(items[0]?.id);
  useEffect(() => {
    const els = items.map((t) => document.getElementById(t.id)).filter(Boolean) as HTMLElement[];
    if (!els.length) return;
    const io = new IntersectionObserver((es) => {
      const vis = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (vis[0]) setActive(vis[0].target.id);
    }, { rootMargin: "-80px 0px -65% 0px" });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [items]);
  if (!items.length) return null;
  return (
    <nav className="gb-toc" aria-label="On this page">
      <b>On this page</b>
      {items.map((t) => <a key={t.id} href={`#${t.id}`} className={t.id === active ? "on" : ""}>{t.title}</a>)}
    </nav>
  );
}

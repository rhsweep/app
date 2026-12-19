// Small building blocks for docs pages (server components).
import type { ReactNode } from "react";

export function H2({ id, children }: { id: string; children: ReactNode }) {
  return <h2 id={id} className="gb-h2"><a href={`#${id}`} aria-hidden="true" className="gb-anchor">#</a>{children}</h2>;
}

export function Hint({ kind = "info", title, children }: { kind?: "info" | "success" | "warning"; title?: string; children: ReactNode }) {
  const icon = kind === "warning" ? "!" : kind === "success" ? "✓" : "i";
  return (
    <div className={`gb-hint ${kind}`}>
      <span className="gb-hint-ic" aria-hidden="true">{icon}</span>
      <div>{title && <b>{title}</b>}{children}</div>
    </div>
  );
}

export function Endpoint({ method, path, note }: { method: "GET" | "POST"; path: string; note?: string }) {
  return (
    <div className="gb-endpoint">
      <em className={`gb-method ${method.toLowerCase()}`}>{method}</em>
      <code>{path}</code>
      {note && <span>{note}</span>}
    </div>
  );
}

export function Params({ rows }: { rows: [name: string, type: string, desc: ReactNode, required?: boolean][] }) {
  return (
    <div className="gb-params">
      {rows.map(([n, t, d, r]) => (
        <div key={n} className="gb-param">
          <div><code>{n}</code><span className="t">{t}</span>{r && <span className="req">required</span>}</div>
          <p>{d}</p>
        </div>
      ))}
    </div>
  );
}

export function Cards({ items }: { items: { href: string; title: string; text: string }[] }) {
  return (
    <div className="gb-cards">
      {items.map((c) => (
        <a key={c.href} href={c.href} className="gb-card">
          <b>{c.title}</b>
          <span>{c.text}</span>
          <i aria-hidden="true">→</i>
        </a>
      ))}
    </div>
  );
}

export function Steps({ items }: { items: { title: string; body: ReactNode }[] }) {
  return (
    <ol className="gb-steps">
      {items.map((s, i) => (
        <li key={s.title}><span className="n">{i + 1}</span><div><b>{s.title}</b>{s.body}</div></li>
      ))}
    </ol>
  );
}

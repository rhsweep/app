"use client";
import { useState } from "react";

/** A code block with a title bar, optional tabs (e.g. cURL / JavaScript) and a copy button. */
export function Code({ tabs, title }: { tabs: { label: string; code: string }[]; title?: string }) {
  const [i, setI] = useState(0);
  const [copied, setCopied] = useState(false);
  const copy = () => { navigator.clipboard?.writeText(tabs[i].code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400); }).catch(() => {}); };
  return (
    <div className="gb-code">
      <div className="gb-code-bar">
        {tabs.length > 1
          ? <div className="gb-tabs" role="tablist">{tabs.map((t, k) => <button key={t.label} role="tab" aria-selected={k === i} className={k === i ? "on" : ""} onClick={() => setI(k)}>{t.label}</button>)}</div>
          : <span className="gb-code-title">{title ?? tabs[0].label}</span>}
        <button className="gb-copy" onClick={copy} aria-label="Copy code">{copied ? "Copied" : "Copy"}</button>
      </div>
      <pre><code>{tabs[i].code}</code></pre>
    </div>
  );
}

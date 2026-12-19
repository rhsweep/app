import { notFound } from "next/navigation";
import { DOC_ORDER, docHref } from "@/lib/docsNav";
import { PAGES } from "./pages";
import { Toc } from "./Toc";

const UPDATED = "Dec 19, 2026";

/** One docs page: breadcrumb, title, body, previous / next, and the page outline on the right. */
export function DocView({ slug }: { slug: string }) {
  const page = PAGES[slug];
  if (!page) notFound();
  const i = DOC_ORDER.findIndex((d) => d.slug === slug);
  const prev = DOC_ORDER[i - 1], next = DOC_ORDER[i + 1];
  return (
    <div className="gb-page">
      <article className="gb-article">
        <div className="gb-crumb">{DOC_ORDER[i]?.group}</div>
        <h1>{page.title}</h1>
        <p className="gb-desc">{page.description}</p>
        <div className="gb-content">{page.body}</div>
        <nav className="gb-pager">
          {prev ? <a href={docHref(prev.slug)} className="prev"><small>Previous</small><b>← {prev.title}</b></a> : <span />}
          {next ? <a href={docHref(next.slug)} className="next"><small>Next</small><b>{next.title} →</b></a> : <span />}
        </nav>
        <p className="gb-updated">Last updated {UPDATED}</p>
      </article>
      <aside className="gb-aside"><Toc items={page.toc} /></aside>
    </div>
  );
}

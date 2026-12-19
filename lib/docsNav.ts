// Docs sidebar: groups of pages, in reading order (prev/next follow this order).
export type DocLink = { slug: string; title: string; method?: "GET" | "POST" };
export const DOC_GROUPS: { title: string; pages: DocLink[] }[] = [
  { title: "Getting started", pages: [
    { slug: "", title: "Introduction" },
    { slug: "quickstart", title: "Quickstart" },
    { slug: "launchpads", title: "Supported launchpads" },
  ] },
  { title: "API reference", pages: [
    { slug: "scan", title: "Scan a wallet", method: "GET" },
    { slug: "calls", title: "Ready-to-sign calls", method: "GET" },
    { slug: "plan", title: "Plan a dust sweep", method: "POST" },
    { slug: "unclaimed", title: "Unclaimed fees", method: "GET" },
    { slug: "widgets", title: "Widgets and badges" },
    { slug: "limits", title: "Errors and limits" },
  ] },
  { title: "Product", pages: [
    { slug: "fees", title: "Fees and safety" },
  ] },
  { title: "Resources", pages: [
    { slug: "changelog", title: "Changelog" },
    { slug: "status", title: "Status" },
  ] },
  { title: "Legal", pages: [
    { slug: "terms", title: "Terms of use" },
    { slug: "privacy", title: "Privacy" },
  ] },
];
export const DOC_ORDER = DOC_GROUPS.flatMap((g) => g.pages.map((p) => ({ ...p, group: g.title })));
export const docHref = (slug: string) => (slug ? `/docs/${slug}` : "/docs");

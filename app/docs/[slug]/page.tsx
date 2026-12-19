import type { Metadata } from "next";
import { DocView } from "@/components/docs/DocView";
import { PAGES } from "@/components/docs/pages";

export const dynamicParams = false;
export const revalidate = 300; // the Status page reads live figures
export function generateStaticParams() { return Object.keys(PAGES).filter(Boolean).map((slug) => ({ slug })); }

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = PAGES[(await params).slug];
  return { title: `${p?.title ?? "Docs"} — RH Sweep Docs`, description: p?.description };
}

export default async function DocPage({ params }: { params: Promise<{ slug: string }> }) {
  return <DocView slug={(await params).slug} />;
}

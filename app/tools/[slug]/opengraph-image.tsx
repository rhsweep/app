import { SCAN_TOOLS, toolBySlug } from "@/lib/nav";
import { ogCard, OG_SIZE } from "@/lib/og/card";

export const runtime = "nodejs";
export const size = OG_SIZE;
export const contentType = "image/png";
export function generateStaticParams() { return SCAN_TOOLS.map((t) => ({ slug: t.slug })); }

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const t = toolBySlug((await params).slug)!;
  return ogCard({ eyebrow: "RH Sweep tools", big: t.name, bigSize: 104, line: t.short });
}

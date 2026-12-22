import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Footer, Nav, PageTitle } from "@/components/Chrome";
import { LaunchpadLive } from "@/components/LaunchpadLive";
import { ScanBox } from "@/components/ScanBox";
import { GUIDES, guide } from "@/lib/launchpadGuides";

export const dynamicParams = false;
export function generateStaticParams() { return GUIDES.map((g) => ({ slug: g.slug })); }

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const g = guide((await params).slug);
  if (!g) return {};
  const title = `Claim ${g.name} creator fees on Robinhood Chain | RH Sweep`;
  return { title, description: `${g.oneLine} Check any wallet for free and claim in one go.`, alternates: { canonical: `/claim/${g.slug}` }, openGraph: { title, description: g.oneLine } };
}

const EXPLORER = "https://robinhoodchain.blockscout.com/address/";
const p = { margin: 0, fontSize: 17, lineHeight: 1.65, color: "var(--muted)" } as const;
const h2 = { margin: "26px 0 4px", fontSize: 26, letterSpacing: "-0.02em" } as const;

export default async function ClaimGuide({ params }: { params: Promise<{ slug: string }> }) {
  const g = guide((await params).slug);
  if (!g) notFound();
  const faq = [
    { q: `How do I check my ${g.name} creator fees?`, a: "Paste your wallet address into RH Sweep. The scan is read-only and needs no connection; it simulates the claim from your wallet, so the amount shown is what you would receive." },
    { q: "What does RH Sweep charge?", a: "0.5% of what you collect, shown before you sign. Scanning is free." },
    { q: "Does RH Sweep hold my funds?", a: `No. The claim is a transaction from your own wallet to the ${g.name} contract, and the fees go straight to you.` },
  ];
  const ld = { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) };
  return (
    <div className="wrap app">
      <Nav />
      <PageTitle title={`${g.name}`} back="/claim" />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
      <article style={{ maxWidth: 820, padding: "36px 0 90px", display: "flex", flexDirection: "column", gap: 14 }}>
        <p style={{ ...p, fontSize: 19 }}>{g.oneLine}</p>
        <LaunchpadLive slug={g.slug} name={g.name} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, padding: "10px 0" }}><ScanBox /></div>

        <h2 style={h2}>How {g.name} creator fees work</h2>
        {g.how.map((t) => <p key={t} style={p}>{t}</p>)}

        <h2 style={h2}>Claim with RH Sweep</h2>
        <ol style={{ ...p, paddingLeft: 22, display: "flex", flexDirection: "column", gap: 6 }}>
          <li>Paste your wallet address above. The scan checks {g.name} together with every other launchpad, Uniswap LP fees and dust.</li>
          <li>Connect the same wallet and keep the {g.name} line selected.</li>
          <li>Confirm once in your wallet. The fees land in your wallet; our 0.5% fee is shown before you sign.</li>
        </ol>

        <h2 style={h2}>Claim it yourself</h2>
        <p style={p}>{g.manual}</p>
        <div style={{ border: "1px solid var(--line)", borderRadius: 10, overflow: "hidden", marginTop: 6 }}>
          {g.contracts.map((c, i) => (
            <div key={c.address} style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 8, padding: "12px 16px", borderTop: i ? "1px solid var(--line-2)" : 0 }}>
              <span style={{ fontWeight: 600 }}>{c.label}</span>
              <a className="mono" style={{ fontSize: 13, color: "var(--acc)", wordBreak: "break-all" }} href={EXPLORER + c.address} target="_blank" rel="noreferrer">{c.address}</a>
            </div>
          ))}
        </div>

        <h2 style={h2}>Questions</h2>
        {faq.map((f) => <div key={f.q} style={{ display: "flex", flexDirection: "column", gap: 4 }}><b style={{ fontSize: 17 }}>{f.q}</b><p style={p}>{f.a}</p></div>)}

        <p style={{ ...p, fontSize: 14, marginTop: 18 }}>RH Sweep is independent and not affiliated with {g.name} or Robinhood Markets, Inc. Official site: <a href={g.site} style={{ color: "var(--acc)" }} target="_blank" rel="noreferrer">{g.site.replace(/^https?:\/\//, "")}</a></p>
      </article>
      <Footer />
    </div>
  );
}

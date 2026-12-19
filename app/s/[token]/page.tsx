import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Footer, Nav, PageTitle } from "@/components/Chrome";
import { short } from "@/lib/format";
import { ScanBox } from "@/components/ScanBox";
import { verify } from "@/lib/share";

const fmt = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n < 100 ? 2 : 0 });

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const c = verify(token);
  if (!c) return {};
  const title = c.k === "f" ? `${fmt(c.usd)} waiting in a wallet on Robinhood Chain` : `${fmt(c.usd)} recovered with RH Sweep`;
  return {
    title, description: "Unclaimed creator fees, LP fees and dust, collected in one go on Robinhood Chain.",
    openGraph: { title, images: [`/api/og/${token}`] },
    twitter: { card: "summary_large_image", title, images: [`/api/og/${token}`] },
  };
}

export default async function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const c = verify(token);
  if (!c) notFound();
  const text = c.k === "f"
    ? `RH Sweep found ${fmt(c.usd)} sitting unclaimed in my wallet on Robinhood Chain${c.s?.length ? `: ${c.s.join(", ")}` : ""}. Check yours:`
    : `I just recovered ${fmt(c.usd)} that was sitting forgotten in my wallet on Robinhood Chain. Creator fees, LP fees and dust, collected in one go with RH Sweep.`;
  const site = process.env.NEXT_PUBLIC_SITE_URL || "https://rhsweep.com";
  const intent = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(`${site}/s/${token}`)}`;
  return (
    <div className="wrap app">
      <Nav />
      <PageTitle title={c.k === "f" ? "Scan result" : "Sweep result"} back="/" />
      <section className="sharecard">
        <img src={`/api/og/${token}`} alt={c.k === "f" ? `${fmt(c.usd)} waiting in ${short(c.a)}` : `${fmt(c.usd)} recovered from ${short(c.a)} with RH Sweep`} width={1200} height={630} />
        <div className="row">
          <a className="cta" href={intent} target="_blank" rel="noreferrer">Post on X</a>
          <a className="outline" href={`/scan/${c.a}`}>See this wallet</a>
        </div>
      </section>
      <section className="sharecta">
        <h2 className="h2">What did your wallet leave behind?</h2>
        <ScanBox note="" />
      </section>
      <Footer />
    </div>
  );
}

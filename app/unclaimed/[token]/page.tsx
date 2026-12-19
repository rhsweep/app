import type { Metadata } from "next";
import { Footer, Nav, PageTitle } from "@/components/Chrome";
import { ScanBox } from "@/components/ScanBox";
import { LP_LOGO } from "@/lib/logos";
import { cachedNetwork, launchRows } from "@/lib/networkCached";

export const revalidate = 1800;
const BASE = process.env.NEXT_PUBLIC_SITE_URL || "https://rhsweep.vercel.app";
const money = (n: number) => n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K` : `$${Math.round(n).toLocaleString("en-US")}`;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

async function row(token: string) {
  const net = await cachedNetwork();
  return net ? launchRows(net, 50).find((r) => r.token === token.toLowerCase()) ?? null : null;
}

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const r = await row((await params).token);
  const name = r?.symbol ?? "this launch";
  return {
    title: r ? `${money(r.usd)} waiting for the ${name} creator — RH Sweep` : "Unclaimed creator fees — RH Sweep",
    description: r ? `${money(r.usd)} in ${r.pad} creator fees for ${name} has not been collected yet. Launched it? Check your wallet.` : "Creator fees waiting on Robinhood Chain launchpads.",
  };
}

export default async function LaunchPage({ params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token.toLowerCase();
  const r = await row(token);
  const name = r?.symbol ?? short(token);
  const url = `${BASE}/unclaimed/${token}`;
  const text = r ? `${money(r.usd)} in creator fees is waiting for the $${name} creator on ${r.pad}. Not collected yet.` : "";
  return (
    <div className="wrap app">
      <Nav />
      <PageTitle title={name} back="/unclaimed" backLabel="Unclaimed" />
      {r ? (
        <div className="unclaimed">
          <div className="uc-hero">
            {LP_LOGO[r.slug] ? <img src={LP_LOGO[r.slug]} alt="" width={44} height={44} style={{ borderRadius: 12 }} /> : null}
            <b>{money(r.usd)}</b>
            <span>in {r.pad} creator fees waiting for the {name} creator, not yet collected</span>
            <small>#{r.rank} on Robinhood Chain right now · <a href={`https://robinhoodchain.blockscout.com/token/${token}`} target="_blank" rel="noreferrer">{short(token)}</a></small>
          </div>
          <div className="uc-actions">
            <a className="cta" href={`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`} target="_blank" rel="noreferrer">Share on X</a>
            <a className="cta ghost" href={`/claim/${r.slug}`}>How to claim on {r.pad}</a>
          </div>
        </div>
      ) : (
        <p className="lead" style={{ textAlign: "center", margin: "40px auto 0", color: "var(--ink-2)" }}>
          This launch is not among the ones with the most fees waiting right now. <a href="/unclaimed">See the full list</a>.
        </p>
      )}
      <section className="sec" style={{ paddingTop: 34 }}>
        <h2 className="sec-title">Launched {r ? name : "it"}? Check your wallet</h2>
        <ScanBox />
      </section>
      <Footer />
    </div>
  );
}

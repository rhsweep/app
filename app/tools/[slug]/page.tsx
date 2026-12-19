import { notFound } from "next/navigation";
import { Footer, Nav, PageTitle } from "@/components/Chrome";
import { ToolScan } from "@/components/ToolScan";
import { Pin } from "@/components/Icons";
import { LAUNCHPADS, LP_LOGO } from "@/lib/logos";
import { SCAN_TOOLS, toolBySlug } from "@/lib/nav";

export const dynamicParams = false;
export function generateStaticParams() { return SCAN_TOOLS.map((t) => ({ slug: t.slug })); }
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const t = toolBySlug((await params).slug);
  return t ? { title: `${t.name} — RH Sweep`, description: t.long ?? t.short } : {};
}

const VERB: Record<string, [string, string]> = {
  "creator-fees": ["Find my creator fees", "Unclaimed fees"], "lp-fees": ["Find my LP fees", "Uncollected fees"], bridge: ["Find my withdrawals", "Stuck on the bridge"],
  dust: ["Find my dust", "Dust worth"], burn: ["Find junk tokens", "Junk tokens"], nfts: ["Find spam NFTs", "Spam NFTs"], revoke: ["Check my approvals", "Open approvals"],
};
const SAFE: Record<string, string> = {
  revoke: "Yes. Revoking only removes a contract's permission to move a token. It does not move, burn or sell anything, and RH Sweep never gets custody of your assets.",
  burn: "Burning sends the tokens to a dead address from your own wallet. Only tokens you select are touched, and the list never includes tokens with a real price unless you add them.",
  nfts: "Burning sends the NFTs to a dead address from your own wallet. Only NFTs you select are touched.",
  bridge: "Finalizing only completes your own withdrawal on Ethereum. The funds go from the bridge's outbox straight to the address that started the withdrawal.",
};

export default async function ToolPage({ params }: { params: Promise<{ slug: string }> }) {
  const t = toolBySlug((await params).slug);
  if (!t || !t.kinds) notFound();
  const [verb, label] = VERB[t.slug] ?? ["Scan my wallet", "Unclaimed ETH"];
  const info = (
    <>
      <h3>{t.name}</h3>
      <p>{t.long}</p>
      {t.steps && <><b className="q">How it works</b>{t.steps.map((s, i) => <p key={s}>{i + 1}. {s}</p>)}</>}
    </>
  );
  return (
    <div className="wrap app">
      <Nav />
      <PageTitle title={t.name} back="/tools" />
      <p className="lead" style={{ marginTop: -8, marginBottom: 22 }}>{t.long}</p>
      <ToolScan only={t.slug} verb={verb} />
      {t.soon && <p className="modeline" style={{ marginTop: 12 }}><b>{t.soon}.</b> Burning is free today; ETH rewards arrive once volume allows it.</p>}

      {t.slug === "creator-fees" && (
        <section className="sec">
          <h2 className="sec-title">Launchpads</h2>
          <div className="lpstrip">
            {LAUNCHPADS.map(([n, slug]) => <a key={n} href={`/claim/${slug}`}>{LP_LOGO[slug] ? <img src={LP_LOGO[slug]} alt="" /> : <span className="ph">{n[0]}</span>}{n}</a>)}
          </div>
        </section>
      )}

      <section className="sec">
        <div className="panel-box"><h3>Is this safe?</h3><p>{SAFE[t.slug] ?? "Yes. The scan only reads your wallet. When you collect, every transaction comes from your own wallet and you sign it yourself. RH Sweep never holds your funds."}</p></div>
        {t.faq?.map(([q, a]) => <div key={q} className="panel-box"><h3>{q}</h3><p>{a}</p></div>)}
      </section>

      {t.steps && (
        <section className="sec">
          <h2 className="sec-title">How it works</h2>
          {t.steps.map((s, i) => <div key={s} className="stepcard"><span className="num">0{i + 1}</span><p style={{ color: "var(--ink-2)" }}>{s}</p></div>)}
        </section>
      )}

      <section className="sec">
        <h2 className="sec-title">More tools</h2>
        <div className="cat" style={{ paddingTop: 10 }}>
          {SCAN_TOOLS.filter((x) => x.slug !== t.slug).slice(0, 4).map((r) => (
            <a key={r.slug} className="trow" href={r.href}><Pin name={r.icon} color={r.color} /><span><b>{r.name}</b><small>{r.short}</small></span></a>
          ))}
        </div>
      </section>
      <Footer />
    </div>
  );
}

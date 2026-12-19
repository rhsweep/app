import { Footer, Nav } from "@/components/Chrome";
import { Accordion, HeroScan, LiveTotals } from "@/components/HomeParts";
import { LAUNCHPADS, LOGO, LP_LOGO } from "@/lib/logos";
import { escrowStats } from "@/lib/stats";

export const revalidate = 600;

const DEMO = [
  [LP_LOGO.pons, "Pons creator fees", "3 launches", "$1,402.90", "Claim"],
  [LP_LOGO.bags, "Bags creator fees", "1 launch", "$108.60", "Claim"],
  [LOGO.uni, "Uniswap v4 fees", "2 positions", "$100.90", "Collect"],
  ["/logos/usdc.png", "Dust balances", "2 tokens", "$96.30", "Sweep"],
  [LOGO.rhc, "Bridge withdrawal", "Ready in 3 days", "$174.00", "Waiting"],
];
const CARDS = [
  ["/art/obj-stack.jpg", "Creator fees, claimed at once", "Every launchpad checked and every claim simulated before you sign.", "/tools/creator-fees"],
  ["/art/obj-rings.jpg", "LP fees without touching liquidity", "Fees from every Uniswap v3 and v4 position, collected in the same batch.", "/tools/lp-fees"],
  ["/art/obj-broom.jpg", "Dust becomes ETH", "Small balances sold on the best route. Honeypots are skipped and returned.", "/tools/dust"],
  ["/art/obj-lock.jpg", "Your keys never leave your wallet", "Non-custodial. Every action is a transaction you review and sign yourself.", "/tools/revoke"],
];
const FAQ: [string, string][] = [
  ["What does RH Sweep find?", "Creator fees on 15 Robinhood Chain launchpads, uncollected Uniswap v3 and v4 fees, small token balances worth selling, WETH to unwrap, bridge withdrawals to Ethereum that were never finalized, and unlimited token approvals."],
  ["Do I need to connect my wallet to scan?", "No. The scan is read-only and works on any address. You only connect when you want to collect."],
  ["What does it cost?", "Scanning is free. When you collect, 0.5% of the value collected goes to RH Sweep, shown before you sign. Revokes and burns are free."],
  ["Can RH Sweep take my funds?", "No. Claims go from the source contract straight to your wallet. The sweep router only runs inside your own transaction and keeps nothing."],
  ["Why is an amount marked as an estimate?", "Fees still inside a Pons bonding curve must be swept before they can be claimed. RH Sweep does both in one batch; the final amount can move slightly with trading."],
  ["Is RH Sweep part of Robinhood?", "No. RH Sweep is an independent tool built on Robinhood Chain, not a Robinhood product."],
  ["Do burns pay ETH?", "Not yet. Burning junk tokens and spam NFTs is free today. ETH rewards for burns are planned."],
];

export default async function Home() {
  const live = await escrowStats().catch(() => null);
  const lp = [...LAUNCHPADS.filter(([n]) => n !== "Noxa"), ...LAUNCHPADS.filter(([n]) => n !== "Noxa")];
  return (
    <>
      <Nav />
      <section className="vhero" id="top">
        <picture>
          <source media="(max-width: 640px)" srcSet="/art/valley-m.webp" />
          <img src="/art/valley-d2.webp" alt="" fetchPriority="high" />
        </picture>
        <div className="copy wrap">
          <h1>Money you left behind,<br />found.</h1>
          <p>Scan any Robinhood Chain wallet for unclaimed creator fees, LP fees, dust and stuck withdrawals. Collect it all in one batch.</p>
          <HeroScan />
        </div>
        <div className="fineprint wrap">Read-only scan. RH Sweep never holds your funds.</div>
      </section>

      <section className="prod"><div className="wrap grid2">
        <div>
          <h2 className="h2">Everything your wallet forgot.<br />All in one sweep.</h2>
          <Accordion />
          <a className="link" href="/tools" style={{ marginTop: 22 }}>See all tools</a>
        </div>
        <div className="demo" aria-label="Example scan">
          <div className="ph"><div><small>Example · waiting in one wallet</small><b>$1,882.70</b></div><small>5 items</small></div>
          {DEMO.map(([img, t, d, v, tag]) => (
            <div className="drow" key={t}><img src={img} alt="" /><span>{t}<small>{d}</small></span><span className="v">{v}</span><span className="tg">{tag}</span></div>
          ))}
        </div>
      </div></section>

      <section className="loved"><div className="wrap">
        <h2 className="h2">Built for every launchpad<br />on Robinhood Chain</h2>
        <div className="marq"><div className="t">
          {lp.map(([n, slug], i) => (
            <a key={i} href={`/claim/${slug}`} tabIndex={i >= lp.length / 2 ? -1 : undefined}>
              {LP_LOGO[slug] ? <img src={LP_LOGO[slug]} alt="" /> : <span className="ph">{n[0]}</span>}{n}
            </a>
          ))}
        </div></div>
      </div></section>

      <section className="cream"><div className="wrap">
        <h2 className="h2">Claiming used to be a chore. Now it&apos;s one batch.</h2>
        <div className="cards">
          {CARDS.map(([img, t, d, href]) => (
            <a key={t} className="fcard" href={href}><div className="pic"><img src={img} alt="" loading="lazy" /></div><b>{t}</b><p>{d}</p></a>
          ))}
        </div>
      </div></section>

      <section className="bigstats"><div className="wrap">
        <h2 className="h2">Money is waiting.<br />It just needs someone to pick it up.</h2>
        <LiveTotals ponsUsd={live?.usd} />
      </div></section>

      <section className="faqsec faq"><div className="wrap">
        <h2 className="h2" style={{ marginBottom: 30 }}>Questions</h2>
        {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
      </div></section>

      <div className="wrap"><Footer /></div>
    </>
  );
}

import { Footer, Nav, PageTitle } from "@/components/Chrome";
import { GUIDES } from "@/lib/launchpadGuides";
import { LP_LOGO } from "@/lib/logos";

export const metadata = { title: "Claim creator fees on every Robinhood Chain launchpad | RH Sweep", description: "Guides for claiming creator fees on Pons, Bags, Bankr, o1 Exchange, Klik, hood.fun, LaunchHood and more." };

export default function ClaimIndex() {
  return (
    <div className="wrap app">
      <Nav />
      <PageTitle title="Launchpad guides" back="/tools" />
      <p className="lead" style={{ textAlign: "center", margin: "0 auto 16px" }}>How creator fees work on every Robinhood Chain launchpad, and how to claim them.</p>
      <section className="cat" style={{ paddingTop: 10 }}>
        {GUIDES.map((g) => (
          <a key={g.slug} href={`/claim/${g.slug}`} className="trow">
            {LP_LOGO[g.slug] ? <img src={LP_LOGO[g.slug]} alt="" style={{ width: 48, height: 48, borderRadius: 14, background: "#fff", flex: "none", objectFit: "cover" }} /> : <span className="pin" data-c="silver" style={{ fontWeight: 800 }}>{g.name[0]}</span>}
            <span><b>{g.name}</b><small>{g.oneLine}</small></span>
          </a>
        ))}
      </section>
      <Footer />
    </div>
  );
}

import { Footer, Nav, PageTitle } from "@/components/Chrome";
import { ScanBox } from "@/components/ScanBox";
import { UnclaimedBoard } from "@/components/UnclaimedBoard";

export const metadata = {
  title: "Unclaimed on Robinhood Chain — RH Sweep",
  description: "Live: creator fees waiting on every Robinhood Chain launchpad, by launchpad and by launch. Check if any of it is yours.",
};

export default function Unclaimed() {
  return (
    <div className="wrap app">
      <Nav />
      <PageTitle title="Unclaimed on Robinhood Chain" back="/" />
      <section style={{ padding: "30px 0 8px" }}>
        <p className="lead" style={{ textAlign: "center", margin: "0 auto", color: "var(--ink-2)", maxWidth: 620 }}>
          Creators on Robinhood Chain earn a cut of every trade. A lot of it is never collected.
        </p>
      </section>
      <UnclaimedBoard />
      <section className="sec" style={{ paddingTop: 34 }}>
        <h2 className="sec-title">Is any of it yours?</h2>
        <ScanBox />
      </section>
      <Footer />
    </div>
  );
}

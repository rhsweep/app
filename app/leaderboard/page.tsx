import { Footer, Nav, PageTitle } from "@/components/Chrome";
import { RankTable } from "@/components/RankTable";
import { compactUsd } from "@/lib/stats";
import { leaderboard } from "@/lib/sweepStats";

export const revalidate = 600;
export const metadata = { title: "Leaderboard — RH Sweep", description: "The Robinhood Chain wallets that recovered the most with RH Sweep." };

export default async function Leaderboard() {
  const b = await leaderboard().catch(() => null);
  const tiles: [string, string][] = b?.live
    ? [[`${b.totalEth.toLocaleString("en-US", { maximumFractionDigits: 1 })}`, "ETH recovered"], [b.wallets.toLocaleString("en-US"), "Wallets"], [compactUsd(b.totalUsd), "Value"]]
    : [["—", "ETH recovered"], ["—", "Wallets"], ["All", "Launchpads"]];
  return (
    <div className="wrap app">
      <Nav />
      <PageTitle title="Leaderboard" back="/" />
      <div className="statrow">{tiles.map(([v, l]) => <div key={l} className="statbox"><b>{v}</b><span>{l}</span></div>)}</div>
      <RankTable ranks={b?.ranks ?? []} />
      <p className="note" style={{ textAlign: "center", marginTop: 12 }}>Read from the sweep router&apos;s onchain events. Updated every 10 minutes.</p>
      <Footer />
    </div>
  );
}

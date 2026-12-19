import { isAddress } from "viem";
import { Footer, Nav, PageTitle } from "@/components/Chrome";
import { Results } from "@/components/Results";
import { ScanBox } from "@/components/ScanBox";

export default async function ScanPage({ params, searchParams }: { params: Promise<{ address: string }>; searchParams: Promise<{ only?: string }> }) {
  const { address } = await params;
  const { only } = await searchParams;
  const ok = isAddress(address);
  return (
    <div className="wrap app">
      <Nav />
      {ok ? <Results address={address} only={only} /> : (
        <section className="hero"><h1 className="h1" style={{ fontSize: 44 }}>That isn&apos;t a wallet address.</h1><ScanBox /></section>
      )}
      <Footer />
    </div>
  );
}

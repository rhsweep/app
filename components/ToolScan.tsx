"use client";
import { useConnection } from "wagmi";
import { Connect } from "./Connect";
import { ScanBox } from "./ScanBox";

export function ToolScan({ only, verb }: { only: string; verb: string }) {
  const { address, isConnected } = useConnection();
  return (
    <div className="surface toolscan">
      <ScanBox only={only} note="" />
      <div className="or"><span>or</span></div>
      {isConnected && address ? <a className="cta" href={`/scan/${address}?only=${only}`}>{verb} in my wallet</a> : <Connect label="Connect your wallet" className="outline" />}
      <p className="fine">Read-only. Nothing is signed until you choose to collect.</p>
    </div>
  );
}

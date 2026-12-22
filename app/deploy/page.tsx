"use client";
import { useState } from "react";
import { concat, encodeDeployData, getContractAddress, isAddress, keccak256, toHex, type Address, type Hex } from "viem";
import { useConnection, useDeployContract, useSendTransaction, useSwitchChain, useWaitForTransactionReceipt } from "wagmi";
import { Connect } from "@/components/Connect";
import { Brand } from "@/components/Logo";
import { robinhood } from "@/lib/chain";
import { sweepRouterAbi, sweepRouterBytecode } from "@/lib/sweepRouterArtifact";

const WETH = "0x0bd7d308f8e1639fab988df18a8011f41eacad73";
const UNIVERSAL_ROUTER = "0x8876789976decbfcbbbe364623c63652db8c0904";
const PONS_FACTORIES = [
  "0x7ed598bcef8bd9edd8c97a195c6d13f40801ec7e", "0xd3c2280f23d813be8f9a6b5452753efff7799fd7",
  "0x7e1eabd52ae29598e6483f72dcf1a70b14284db8", "0x050e5c224466e2d377a7e555e139d51268239b39",
  "0x22e9504714c7cdfb464863d3c7df61b27b05ef79",
] as Address[];

// The standard CREATE2 deployer (same address on most EVM chains). Going through it makes the deployment an
// ordinary call to a contract, which wallets that refuse "contract creation" transactions still accept.
const CREATE2_DEPLOYER = "0x4e59b44847b379578588920cA78FbF26c0B4956C" as Address;
const SALT = keccak256(toHex("rhsweep.sweeprouter.v2"));

/** Owner-only helper: deploys SweepRouter from the connected wallet. Not linked from the site. */
export default function Deploy() {
  const { address, chainId, isConnected } = useConnection();
  const { mutateAsync: switchChain } = useSwitchChain();
  const deploy = useDeployContract();
  const viaFactory = useSendTransaction();
  const receipt = useWaitForTransactionReceipt({ hash: deploy.data ?? viaFactory.data, chainId: robinhood.id });
  const [owner, setOwner] = useState("");
  const [treasury, setTreasury] = useState("");
  const [err, setErr] = useState("");

  const o = owner || address || "", t = treasury || address || "";
  const ready = isConnected && isAddress(o) && isAddress(t);

  const initCode = ready ? encodeDeployData({ abi: sweepRouterAbi, bytecode: sweepRouterBytecode as Hex, args: [o as Address, WETH, UNIVERSAL_ROUTER, t as Address, 50, PONS_FACTORIES] }) : null;
  const predicted = initCode ? getContractAddress({ opcode: "CREATE2", from: CREATE2_DEPLOYER, salt: SALT, bytecode: initCode }) : null;
  const deployed = receipt.data?.contractAddress ?? (viaFactory.data && receipt.data?.status === "success" ? predicted : null);

  async function goFactory() {
    setErr("");
    try {
      if (chainId !== robinhood.id) await switchChain({ chainId: robinhood.id });
      await viaFactory.mutateAsync({ to: CREATE2_DEPLOYER, data: concat([SALT, initCode!]), chainId: robinhood.id, gas: 2_600_000n });
    } catch (e: any) { setErr(String(e?.shortMessage || e?.message).slice(0, 200)); }
  }

  async function go() {
    setErr("");
    try {
      if (chainId !== robinhood.id) await switchChain({ chainId: robinhood.id });
      await deploy.mutateAsync({ abi: sweepRouterAbi, bytecode: sweepRouterBytecode, args: [o as Address, WETH, UNIVERSAL_ROUTER, t as Address, 50, PONS_FACTORIES], chainId: robinhood.id, gas: 2_600_000n });
    } catch (e: any) { setErr(String(e?.shortMessage || e?.message).slice(0, 200)); }
  }

  const field = { width: "100%", border: "1px solid var(--line)", borderRadius: 10, padding: "12px 14px", fontFamily: "var(--mono)", fontSize: 14 } as const;
  return (
    <div className="wrap" style={{ maxWidth: 720 }}>
      <nav className="nav"><Brand /><Connect /></nav>
      <section style={{ padding: "120px 0 80px", display: "flex", flexDirection: "column", gap: 18 }}>
        <span className="kicker">Owner tools</span>
        <h1 className="h2" style={{ fontSize: 40 }}>Deploy the SweepRouter</h1>
        <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.6 }}>
          Your wallet signs the deployment. Fee is fixed at 0.5% (owner can change it later, never above 1%). Leave a field empty to use the connected wallet.
        </p>
        <label>Owner<input style={field} placeholder={address || "0x…"} value={owner} onChange={(e) => setOwner(e.target.value.trim())} /></label>
        <label>Treasury (receives fees)<input style={field} placeholder={address || "0x…"} value={treasury} onChange={(e) => setTreasury(e.target.value.trim())} /></label>
        <div className="mono" style={{ fontSize: 12, color: "var(--soft)", lineHeight: 1.7 }}>
          WETH {WETH}<br />Universal Router {UNIVERSAL_ROUTER}<br />Pons factories: {PONS_FACTORIES.length}
        </div>
        {!isConnected ? <Connect /> : (
          <>
            <button className="pill green" style={{ padding: 16, fontSize: 16 }} disabled={!ready || deploy.isPending || viaFactory.isPending || receipt.isLoading} onClick={go}>
              {deploy.isPending ? "Confirm in your wallet…" : receipt.isLoading && deploy.data ? "Deploying…" : "Deploy on Robinhood Chain"}
            </button>
            <button className="pill" style={{ padding: 14, fontSize: 15 }} disabled={!ready || deploy.isPending || viaFactory.isPending || receipt.isLoading} onClick={goFactory}>
              {viaFactory.isPending ? "Confirm in your wallet…" : receipt.isLoading && viaFactory.data ? "Deploying…" : "Wallet refuses? Deploy through the CREATE2 deployer"}
            </button>
            {predicted && <small style={{ color: "var(--soft)", fontSize: 12.5, lineHeight: 1.6 }}>The second button sends a normal call to the standard deployer <span className="mono">{CREATE2_DEPLOYER}</span>. The router then lands at <b className="mono">{predicted}</b>.</small>}
          </>
        )}
        {err && <div className="banner">{err}</div>}
        {receipt.data?.status === "reverted" && <div className="banner">The transaction reverted. Nothing was deployed.</div>}
        {deployed && (
          <div className="banner ok">
            Deployed at <b className="mono">{deployed}</b>. Send this address to finish setup (it goes into the site settings as NEXT_PUBLIC_SWEEP_ROUTER).
          </div>
        )}
      </section>
    </div>
  );
}

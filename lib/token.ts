// The official $RHSWEEP token, found onchain from the team's deployer wallet: no address to hardcode or update.
// Once a Pons launch by this wallet with the RHSWEEP ticker exists, the site shows its contract address.
import { getAddress, type Address } from "viem";
import { erc20 } from "./scanner/abis";
import { reads } from "./scanner/chain";
import { discoverLaunches } from "./scanner/modules/pons";

export const DEPLOYER = "0xcb0D4f1a909D102747cdc8630De2f832c87147D7" as Address;
export const TICKER = "RHSWEEP";
export type OfficialToken = { address: Address; symbol: string; name: string };

let mem: { at: number; v: OfficialToken | null } | null = null;
let inflight: Promise<OfficialToken | null> | null = null;

async function lookup(): Promise<OfficialToken | null> {
  const { tokens } = await discoverLaunches(DEPLOYER);
  if (!tokens.length) return null;
  const [syms, names] = await Promise.all([
    reads<string>(tokens.map((t) => ({ address: t, abi: erc20, functionName: "symbol" }))),
    reads<string>(tokens.map((t) => ({ address: t, abi: erc20, functionName: "name" }))),
  ]);
  const i = tokens.findIndex((_, k) => String(syms[k] ?? "").replace(/^\$/, "").toUpperCase() === TICKER);
  return i < 0 ? null : { address: getAddress(tokens[i]), symbol: TICKER, name: String(names[i] ?? "RH Sweep") };
}

/** Cached per instance: a found token is kept for a day, a miss is retried after 45 seconds. */
export async function officialToken(): Promise<OfficialToken | null> {
  if (mem && Date.now() - mem.at < (mem.v ? 86_400_000 : 45_000)) return mem.v;
  inflight ??= lookup().then((v) => { mem = { at: Date.now(), v }; return v; }).catch(() => mem?.v ?? null).finally(() => { inflight = null; });
  return inflight;
}

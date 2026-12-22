import { NextResponse } from "next/server";
import { isAddress, type Address, type Hex } from "viem";
import { client } from "@/lib/scanner/chain";

export const dynamic = "force-dynamic";

/** Collect progress for the results page: the wallet's nonce and the status of the transactions it sent.
 *  Read through our own RPC so browsers never hit the public endpoint's rate limit while a collect lands. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const address = q.get("address") || "";
  if (!isAddress(address)) return NextResponse.json({ error: "bad address" }, { status: 400 });
  const hashes = (q.get("hashes") || "").split(",").filter((h) => /^0x[0-9a-fA-F]{64}$/.test(h)).slice(0, 24) as Hex[];
  const [latest, pending, receipts] = await Promise.all([
    client.getTransactionCount({ address: address as Address, blockTag: "latest" }),
    client.getTransactionCount({ address: address as Address, blockTag: "pending" }).catch(() => null),
    Promise.all(hashes.map((hash) => client.getTransactionReceipt({ hash }).then((r) => [hash, r.status === "success"] as const).catch(() => [hash, null] as const))),
  ]).catch(() => [null, null, []] as const);
  if (latest == null) return NextResponse.json({ error: "rpc" }, { status: 502, headers: { "cache-control": "no-store" } });
  return NextResponse.json({ latest, pending: pending ?? latest, receipts: Object.fromEntries(receipts) }, { headers: { "cache-control": "no-store" } });
}

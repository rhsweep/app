import { getAddress, isAddress } from "viem";
import { json, limited } from "@/lib/api";
import { recovered, shareReady, sign, validTxs } from "@/lib/share";

export const runtime = "nodejs";
export const maxDuration = 60;

/** POST { address, txs } → a signed share token for the value those transactions actually paid in. */
export async function POST(req: Request) {
  const block = limited(req, 10);
  if (block) return block;
  if (!shareReady) return json({ error: "Sharing is not set up yet." }, 503);
  const body = await req.json().catch(() => null);
  if (!body || !isAddress(body.address) || !validTxs(body.txs)) return json({ error: "Bad request" }, 400);
  const { usd, items } = await recovered(getAddress(body.address), body.txs);
  if (usd <= 0) return json({ error: "Nothing collected in these transactions" }, 422);
  const token = sign({ a: getAddress(body.address), usd, n: items, t: Math.floor(Date.now() / 1000) });
  return json({ token, usd, url: `/s/${token}` });
}

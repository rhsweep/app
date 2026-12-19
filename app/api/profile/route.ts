import { isAddress } from "viem";
import { json, limited } from "@/lib/api";
import { profile } from "@/lib/sweepStats";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const block = limited(req, 30);
  if (block) return block;
  const address = new URL(req.url).searchParams.get("address") || "";
  if (!isAddress(address)) return json({ error: "Not a valid address" }, 400);
  try { return json(await profile(address)); }
  catch { return json({ error: "Could not read history. Try again in a minute." }, 502); }
}

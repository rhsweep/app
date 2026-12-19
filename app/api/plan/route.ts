import { getAddress, isAddress, type Address } from "viem";
import { json, limited } from "@/lib/api";
import { SWEEP_ROUTER } from "@/lib/chain";
import { buildRoutes, minTotal } from "@/lib/scanner/routes";

export const runtime = "nodejs";
export const maxDuration = 120;

/** POST { owner, items: [{ token, amount }] } → SweepRouter steps with quotes. */
export async function POST(req: Request) {
  const block = limited(req, 30);
  if (block) return block;
  if (!SWEEP_ROUTER) return Response.json({ error: "Sweeping opens when the router is live." }, { status: 503 });
  const body = await req.json().catch(() => null);
  if (!body || !isAddress(body.owner) || !Array.isArray(body.items) || body.items.length > 40) return Response.json({ error: "Bad request" }, { status: 400 });
  const items = body.items.filter((x: any) => isAddress(x?.token) && /^\d+$/.test(String(x?.amount))).map((x: any) => ({ token: getAddress(x.token) as Address, amount: BigInt(x.amount) }));
  const routes = await buildRoutes(SWEEP_ROUTER as Address, getAddress(body.owner), items);
  const ok = routes.filter((r) => r.step);
  return json({
    router: SWEEP_ROUTER,
    routes: routes.map((r) => ({ token: r.token, via: r.via, quoteEth: r.quoteEth })),
    steps: ok.map((r) => r.step),
    minTotalOut: minTotal(ok),
  });
}

import { officialToken } from "@/lib/token";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** The official $RHSWEEP contract, or null until it is launched. */
export async function GET() {
  const token = await officialToken();
  return Response.json({ token }, { headers: { "cache-control": token ? "public, s-maxage=600, stale-while-revalidate=86400" : "public, s-maxage=30, stale-while-revalidate=60" } });
}

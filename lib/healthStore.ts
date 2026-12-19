// Where the daily health check keeps its results (Vercel Blob, private).
import { get, put } from "@vercel/blob";
import type { HealthRun } from "./health";

const PATH = "health/runs.json";
const opts = { addRandomSuffix: false, allowOverwrite: true, contentType: "application/json", cacheControlMaxAge: 60 } as const;

export async function readHealth(): Promise<HealthRun[]> {
  for (const access of ["private", "public"] as const) {
    const r = await get(PATH, { access, useCache: false }).catch(() => null);
    if (r && r.statusCode === 200 && r.stream) return JSON.parse(await new Response(r.stream).text());
  }
  return [];
}

export async function saveHealth(run: HealthRun) {
  const runs = [run, ...(await readHealth())].slice(0, 30);
  const body = JSON.stringify(runs);
  await put(PATH, body, { ...opts, access: "private" }).catch(() => put(PATH, body, { ...opts, access: "public" }));
}

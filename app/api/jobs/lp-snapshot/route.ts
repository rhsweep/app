// Daily refresh of the locker LP-fee snapshot. Private: only Vercel's scheduler can call it (schedule/v1beta trigger).
// One schedule per locker (see vercel.json); each run writes lp-locked/<key>.json to Vercel Blob, which the
// network totals read. Needs ALCHEMY_KEY: the public RPC is far too slow for tens of thousands of positions.
import { get, put } from "@vercel/blob";
import { handleSchedule } from "@vercel/schedules";
import { SNAPSHOTS, snapshotDoppler, snapshotUniVaults, type DopplerState, type LockerSnapshot, type UniState } from "@/lib/lpSnapshot";

export const runtime = "nodejs";
export const maxDuration = 800;

const BY_SCHEDULE = Object.fromEntries(Object.entries(SNAPSHOTS).map(([name, s]) => [`lp-${s.key}`, name]));

export const POST = handleSchedule(async (meta) => {
  const name = BY_SCHEDULE[meta.name];
  if (!name) { console.log(`unknown schedule ${meta.name}`); return; }
  if (!process.env.ALCHEMY_KEY) { console.log("ALCHEMY_KEY not set, snapshot skipped"); return; }
  const t0 = Date.now();
  const opts = { addRandomSuffix: false, allowOverwrite: true, contentType: "application/json", cacheControlMaxAge: 60 } as const;
  const save = (path: string, body: string) => put(path, body, { ...opts, access: "private" }).catch(() => put(path, body, { ...opts, access: "public" }));
  let snap: LockerSnapshot | null;
  if (name === "Bankr") {
    // over 100k Doppler pools: the pool search resumes across runs (state in Blob) and stops well before the time limit
    const statePath = "lp-state/bankr-airlock.json"; // pool list built from Airlock creates
    const state = ((await readBlob(statePath)) as DopplerState | null) ?? { to: 0, pools: [] };
    snap = await snapshotDoppler(console.log, state, t0 + 480_000);
    await save(statePath, JSON.stringify(state));
    if (!snap) return;
  } else if (name === "Uniswap Launchpad") {
    // a fresh pass each day: start over once the last pass has finished
    const statePath = "lp-state/uniswap-launchpad.json";
    const saved = (await readBlob(statePath)) as (UniState & { day?: string }) | null;
    const day = new Date().toISOString().slice(0, 10);
    const state: UniState & { day?: string } = saved && saved.vi < 2 ? saved : saved?.day === day ? saved : { vi: 0, pos: 0, n: 0, failed: 0, sums: {}, launches: {}, day };
    if (state.vi >= 2) return; // today's pass is done
    snap = await snapshotUniVaults(console.log, state, t0 + 600_000);
    if (snap) state.vi = 2;
    await save(statePath, JSON.stringify({ ...state, held: snap ? undefined : state.held }));
    if (!snap) return;
  } else snap = await SNAPSHOTS[name].run(console.log);
  const { raw: _raw, ...r } = snap;
  await save(`lp-locked/${SNAPSHOTS[name].key}.json`, JSON.stringify({ name, ...r }));
  console.log(`${name}: $${r.usd} from ${r.positions} positions in ${Math.round((Date.now() - t0) / 1000)}s (run ${meta.executionId})`);
});

async function readBlob(path: string): Promise<unknown> {
  for (const access of ["private", "public"] as const) {
    const r = await get(path, { access, useCache: false }).catch(() => null);
    if (r && r.statusCode === 200 && r.stream) return JSON.parse(await new Response(r.stream).text());
  }
  return null;
}

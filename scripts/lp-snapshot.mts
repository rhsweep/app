// Offline run of the locker LP-fee snapshot; writes lib/data/lp-locked.json (bundled fallback for the site).
//   NODE_USE_ENV_PROXY=1 npx tsx scripts/lp-snapshot.mts [lockerName ...]
import { existsSync, readFileSync, writeFileSync } from "fs";
import { SNAPSHOTS } from "../lib/lpSnapshot";

const OUT = "lib/data/lp-locked.json";
const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { lockers: {} };
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SNAPSHOTS);
for (const name of names) {
  const t0 = Date.now();
  const { raw: _raw, ...r } = await SNAPSHOTS[name].run(console.log);
  prev.lockers[name] = r;
  writeFileSync(OUT, JSON.stringify(prev, null, 1));
  console.log(`${name}: ${r.positions} positions, ${r.failed} failed, $${r.usd} in ${((Date.now() - t0) / 60000).toFixed(1)} min; top ${r.top.map((t) => `${t.symbol}=$${t.usd}`).join(" ")}`);
}

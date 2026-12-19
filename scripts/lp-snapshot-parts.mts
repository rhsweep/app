// A very large locker in parts (each part fits in one run), then merged:
//   npx tsx scripts/lp-snapshot-parts.mts "Pons V1" 0 90000      → /tmp/lp-part-<name>-0.json
//   npx tsx scripts/lp-snapshot-parts.mts "Pons V1" merge         → lib/data/lp-locked.json
import { existsSync, readdirSync, readFileSync, writeFileSync } from "fs";
import { finish, snapshotLocker } from "../lib/lpSnapshot";
const [name, a, b] = process.argv.slice(2);
const tag = name.replace(/\W+/g, "_");
if (a !== "merge") {
  const r = await snapshotLocker(name, console.log, [Number(a), Number(b)]);
  writeFileSync(`/tmp/lp-part-${tag}-${a}.json`, JSON.stringify(r));
  console.log(`${name} [${a}, ${b}): $${r.usd}, ${r.failed} failed`);
} else {
  const parts = readdirSync("/tmp").filter((f) => f.startsWith(`lp-part-${tag}-`)).map((f) => JSON.parse(readFileSync(`/tmp/${f}`, "utf8")));
  const sums = new Map<string, bigint>(), launches = new Map<string, { quote: string; raw: bigint }>();
  let withQuote = 0, failed = 0, n = 0;
  for (const p of parts) {
    withQuote += p.withQuote; failed += p.failed; n = p.positions;
    for (const [k, v] of Object.entries(p.raw.sums as Record<string, string>)) sums.set(k, (sums.get(k) ?? 0n) + BigInt(v));
    for (const [k, [q, v]] of Object.entries(p.raw.launches as Record<string, [string, string]>)) { const c = launches.get(k); if (!c || c.quote === q) launches.set(k, { quote: q, raw: (c?.raw ?? 0n) + BigInt(v) }); }
  }
  const { raw: _raw, ...r } = await finish(name, n, withQuote, failed, sums, launches);
  const OUT = "lib/data/lp-locked.json";
  const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { lockers: {} };
  prev.lockers[name] = r; writeFileSync(OUT, JSON.stringify(prev, null, 1));
  console.log(`${name}: merged ${parts.length} parts, ${withQuote} positions with a quote side, ${failed} failed, $${r.usd}; top ${r.top.map((t) => `${t.symbol}=$${t.usd}`).join(" ")}`);
}

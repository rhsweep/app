// Daily end-to-end check: scan a few real creator wallets, build the exact collect calls the site would offer,
// and simulate them on the current chain state. Nothing is sent. Wallet addresses are never stored.
import { parseAbiItem, toEventSelector, type Address, type Hex } from "viem";
import { buildCalls } from "./buildCalls";
import { client, logsAll } from "./scanner/chain";
import { scan } from "./scanner/scan";

const BAGS_FACTORY = "0xe8Cc4431adF8b5A847C113EF0c6af9043219Cb37" as Address;
const BAGS_CREATED = toEventSelector(parseAbiItem("event TokenCreated(address indexed token, address indexed curve, address indexed creator, address feeShare, address partner, bytes32 poolId, string name, string symbol, string metadataURI)"));
const APPROVE = "0x095ea7b3";

export type HealthRun = {
  at: string; ok: boolean; ms: number;
  wallets: number; calls: number; usd: number;
  scanMs: { max: number; avg: number };
  failures: { kind: string; selector: string; reason: string }[];
  note?: string;
};

type SimCall = { from: Address; to: Address; data: Hex; value: Hex };

/** Simulate calls in order. Independent claims go in groups; approvals and the sweep after them stay together. */
async function simulate(from: Address, calls: { to: Address; data: Hex; value?: bigint }[]) {
  const list: SimCall[] = calls.map((c) => ({ from, to: c.to, data: c.data, value: `0x${(c.value ?? 0n).toString(16)}` as Hex }));
  const firstApprove = list.findIndex((c) => c.data.startsWith(APPROVE));
  const head = firstApprove < 0 ? list : list.slice(0, firstApprove);
  const groups: SimCall[][] = [];
  for (let i = 0; i < head.length; i += 12) groups.push(head.slice(i, i + 12));
  if (firstApprove >= 0) groups.push(list.slice(firstApprove));
  const out: { status: string; error?: string }[] = [];
  for (const g of groups) {
    let res: any = null;
    for (let i = 0; i < 4 && !res; i++) {
      res = await client.request({
        method: "eth_simulateV1" as any,
        params: [{ blockStateCalls: [{ calls: g, stateOverrides: { [from]: { balance: "0x56BC75E2D63100000" } } }], validation: false }, "latest"] as any,
      }).catch(async (e: any) => { if (/429|rate/i.test(String(e?.message))) await new Promise((r) => setTimeout(r, 5000 * (i + 1))); else throw e; return null; });
    }
    if (!res) throw new Error("simulation rate-limited");
    for (const c of res[0].calls) out.push({ status: c.status, error: c.error?.message });
  }
  return out;
}

export async function runHealth(log: (s: string) => void = () => {}): Promise<HealthRun> {
  const t0 = Date.now();
  const logs = await logsAll([BAGS_CREATED], BAGS_FACTORY);
  const creators = [...new Set(logs.map((l) => `0x${l.topics[3]!.slice(26)}` as Address))];
  for (let i = creators.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [creators[i], creators[j]] = [creators[j], creators[i]]; }

  const run: HealthRun = { at: new Date().toISOString(), ok: true, ms: 0, wallets: 0, calls: 0, usd: 0, scanMs: { max: 0, avg: 0 }, failures: [] };
  const times: number[] = [];
  for (const w of creators.slice(0, 16)) {
    if (run.wallets >= 3 || Date.now() - t0 > 420_000) break;
    const s0 = Date.now();
    const report = await scan(w).catch(() => null);
    times.push(Date.now() - s0);
    if (!report) { run.failures.push({ kind: "scan", selector: "", reason: "scan failed" }); continue; }
    const { picked, calls } = await buildCalls(report, w);
    if (!calls.length) continue;
    run.wallets++; run.calls += calls.length; run.usd += picked.reduce((s, f) => s + (f.usd ?? 0), 0);
    const kindOf = (data: Hex) => picked.find((f) => JSON.stringify(f.data ?? "").includes(data.slice(2, 10)))?.kind ?? "call";
    const res = await simulate(w, calls.map((c: any) => ({ to: c.to, data: c.data, value: c.value ? BigInt(c.value) : 0n }))).catch((e) => { run.note = String(e?.message || e).slice(0, 120); return null; });
    if (!res) continue;
    res.forEach((r, i) => { if (r.status !== "0x1") run.failures.push({ kind: kindOf(calls[i].data), selector: calls[i].data.slice(0, 10), reason: (r.error || "reverted").slice(0, 120) }); });
    log(`wallet ${run.wallets}: ${calls.length} calls, ${res.filter((r) => r.status !== "0x1").length} failed, scan ${times.at(-1)}ms`);
  }
  run.scanMs = { max: Math.max(0, ...times), avg: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : 0 };
  run.usd = Math.round(run.usd * 100) / 100;
  run.ok = run.wallets > 0 && run.failures.length === 0 && !run.note;
  if (!run.wallets && !run.note) run.note = "no sample wallet with anything to collect";
  run.ms = Date.now() - t0;
  return run;
}

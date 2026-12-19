// Whole-history copies of a few busy factory event streams (launches), kept per server instance and in Vercel Blob.
// A scan then filters them by wallet in memory and only asks the RPC for blocks newer than the copy — one call
// instead of a slow filtered search over the factory's whole history.
import type { Address, Hex, Log } from "viem";
import { head, logsRpc } from "./chain";

type Row = [string, Hex[], Hex]; // block, topics, data
type Entry = { to: bigint; rows: Row[]; savedAt: number; savedTo: bigint };
const mem = new Map<string, Entry>();
const inflight = new Map<string, Promise<Entry>>();
const blobOn = () => !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
const path = (address: Address, topic0: Hex) => `logcache/${address.toLowerCase()}-${topic0.slice(2, 18)}.json`;

async function readBlob(p: string): Promise<{ to: string; rows: Row[] } | null> {
  if (!blobOn()) return null;
  try {
    const { get } = await import("@vercel/blob");
    for (const access of ["private", "public"] as const) {
      const r = await get(p, { access, useCache: false }).catch(() => null);
      if (r && r.statusCode === 200 && r.stream) return JSON.parse(await new Response(r.stream).text());
    }
  } catch { /* fall through */ }
  return null;
}
async function writeBlob(p: string, e: Entry) {
  if (!blobOn()) return;
  try {
    const { put } = await import("@vercel/blob");
    const body = JSON.stringify({ to: e.to.toString(), rows: e.rows });
    const opts = { addRandomSuffix: false, allowOverwrite: true, contentType: "application/json", cacheControlMaxAge: 60 } as const;
    await put(p, body, { ...opts, access: "private" }).catch(() => put(p, body, { ...opts, access: "public" }));
  } catch (err: any) { console.error(`logcache save failed ${p}: ${String(err?.message || err).slice(0, 120)}`); }
}
const toRows = (logs: Log[]): Row[] => logs.map((l) => [String(l.blockNumber), l.topics as Hex[], l.data]);

async function refresh(address: Address, topic0: Hex): Promise<Entry> {
  const k = path(address, topic0);
  let e = mem.get(k);
  if (!e) {
    const b = await readBlob(k);
    e = b ? { to: BigInt(b.to), rows: b.rows, savedAt: Date.now(), savedTo: BigInt(b.to) } : { to: -1n, rows: [], savedAt: 0, savedTo: -1n };
  }
  const tip = await head();
  if (tip > e.to) {
    const fresh = await logsRpc([topic0], address, e.to + 1n); // first fill: whole history in windows; later: one call
    const seen = new Set(e.rows.map((r) => `${r[0]}:${r[1].join()}:${r[2]}`));
    const add = toRows(fresh).filter((r) => !seen.has(`${r[0]}:${r[1].join()}:${r[2]}`));
    e = { ...e, to: tip, rows: e.rows.concat(add) };
  }
  mem.set(k, e);
  if (e.to - e.savedTo > 20_000n && Date.now() - e.savedAt > 5 * 60_000) { // save every few minutes at most
    e.savedAt = Date.now(); e.savedTo = e.to;
    void writeBlob(k, e);
  }
  return e;
}

/** Logs of `topic0` from `address` whose topic at `pos` is `wallet`, over the contract's whole history. */
export async function factoryLogs(address: Address, topic0: Hex, pos: number, wallet: Address): Promise<Log[]> {
  const k = path(address, topic0);
  const cur = mem.get(k);
  // within a few seconds of the last refresh, reuse it; otherwise one refresh at a time per stream
  let e: Entry;
  if (cur && inflight.has(k)) e = await inflight.get(k)!;
  else if (cur && Date.now() - (cur as any).at < 5_000) e = cur;
  else {
    if (!inflight.has(k)) inflight.set(k, refresh(address, topic0).then((x) => { (x as any).at = Date.now(); return x; }).finally(() => inflight.delete(k)));
    e = await inflight.get(k)!;
  }
  const want = `0x${wallet.slice(2).toLowerCase().padStart(64, "0")}`;
  return e.rows.filter((r) => r[1][pos]?.toLowerCase() === want)
    .map((r) => ({ address, blockNumber: BigInt(r[0]), topics: r[1], data: r[2], transactionHash: null, logIndex: null }) as any);
}

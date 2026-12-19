// Withdrawals from Robinhood Chain to Ethereum through the canonical (Arbitrum Nitro, BoLD) bridge that
// were never executed on Ethereum.
//   ETH:    ArbSys L2ToL1Tx with destination = wallet
//   Tokens: gateway WithdrawalInitiated with _to = wallet; the matching L2ToL1Tx is in the same tx
// Status: spent (L1 Outbox isSpent) → hidden; position < confirmed sendCount → ready (with proof);
// otherwise waiting for the ~6.4-day challenge period.
import { decodeAbiParameters, decodeEventLog, parseAbi, parseAbiItem, toEventSelector, type Address, type Hex, type Log } from "viem";
import { outbox } from "../abis";
import { client, l1, logsAll, ownTxLogs, topicAddr, withRetry } from "../chain";
import { BRIDGE } from "../config";
import { amounts, sumUsd } from "../tokens";
import type { Ctx, Finding, ModuleResult } from "../types";

const L2_TO_L1_ITEM = parseAbiItem("event L2ToL1Tx(address caller, address indexed destination, uint256 indexed hash, uint256 indexed position, uint256 arbBlockNum, uint256 ethBlockNum, uint256 timestamp, uint256 callvalue, bytes data)");
const L2_TO_L1 = toEventSelector(L2_TO_L1_ITEM);
const WITHDRAWAL = toEventSelector(parseAbiItem("event WithdrawalInitiated(address l1Token, address indexed _from, address indexed _to, uint256 indexed _l2ToL1Id, uint256 _exitNum, uint256 _amount)"));
const ROLLUP = "0x23A19d23e89166adedbDcB432518AB01e4272D94" as Address;
const NODE_INTERFACE = "0x00000000000000000000000000000000000000C8" as Address;
const rollupAbi = parseAbi(["function latestConfirmed() view returns (bytes32)"]);
const confirmedEv = parseAbiItem("event AssertionConfirmed(bytes32 indexed assertionHash, bytes32 blockHash, bytes32 sendRoot)");
const nodeAbi = parseAbi(["function constructOutboxProof(uint64 size, uint64 leaf) view returns (bytes32 send, bytes32 root, bytes32[] proof)"]);

/** Number of L2→L1 messages covered by the latest confirmed assertion. */
export async function confirmedSendCount(): Promise<bigint> {
  const hash = await withRetry(() => l1.readContract({ address: ROLLUP, abi: rollupAbi, functionName: "latestConfirmed" }));
  const head = await withRetry(() => l1.getBlockNumber());
  for (let i = 0n; i < 40n; i++) { // assertions confirm every few hours; look back up to ~200k L1 blocks
    const to = head - i * 5000n;
    const logs = await withRetry(() => l1.getLogs({ address: ROLLUP, event: confirmedEv, args: { assertionHash: hash }, fromBlock: to - 4999n, toBlock: to }));
    if (logs.length) {
      const blk: any = await withRetry(() => client.request({ method: "eth_getBlockByHash", params: [logs[0].args.blockHash!, false] } as any));
      return BigInt(blk.sendCount);
    }
  }
  throw new Error("latest confirmed assertion not found");
}

type Exit = {
  position: bigint; caller: Address; destination: Address; arbBlockNum: bigint; ethBlockNum: bigint;
  timestamp: bigint; callvalue: bigint; data: Hex; l1Token: Address | null; amount: bigint;
};

const decodeExit = (l: Log) => {
  const e = decodeEventLog({ abi: [L2_TO_L1_ITEM], data: l.data, topics: l.topics as any }).args as any;
  return { position: e.position as bigint, caller: e.caller, destination: e.destination, arbBlockNum: e.arbBlockNum, ethBlockNum: e.ethBlockNum, timestamp: e.timestamp, callvalue: e.callvalue, data: e.data };
};

export async function bridge(ctx: Ctx): Promise<ModuleResult> {
  const w = ctx.wallet;
  // Withdrawals are always sent by the wallet itself (withdrawEth to ArbSys, outboundTransfer to the gateway router),
  // so its own transactions hold them; a filtered search of the bridge contracts is only the fallback.
  const OUT = ["0x25e16063", "0x7b3a3c8b", "0xd2ce7d65", "0x7b3a3c8b"]; // withdrawEth, outboundTransfer (two forms)
  const own = await ownTxLogs(w, [BRIDGE.arbSys as Address, ...BRIDGE.l2Gateways], (t) => OUT.includes(t.input.slice(0, 10)));
  const me = topicAddr(w).toLowerCase(), gw = new Set(BRIDGE.l2Gateways.map((g) => g.toLowerCase()));
  const [eth, ...perGateway] = own
    ? [
        own.filter((l) => l.topics[0] === L2_TO_L1 && (l.topics[1] ?? "").toLowerCase() === me),
        own.filter((l) => gw.has(l.address.toLowerCase()) && l.topics[0] === WITHDRAWAL && (l.topics[2] ?? "").toLowerCase() === me),
      ]
    : await Promise.all([
        logsAll([L2_TO_L1, topicAddr(w)], BRIDGE.arbSys as Address),
        ...BRIDGE.l2Gateways.map((g) => logsAll([WITHDRAWAL, null, topicAddr(w)], g)),
      ]);
  const exits: Exit[] = [];
  for (const l of eth) {
    const x = decodeExit(l);
    if (x.callvalue > 0n) exits.push({ ...x, l1Token: null, amount: x.callvalue });
  }
  // token withdrawals: the L2ToL1Tx (destination = L1 gateway) sits in the same receipt
  for (const l of perGateway.flat()) {
    const [l1Token, , amount] = decodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "uint256" }], l.data);
    const position = BigInt(l.topics[3]!);
    const rc = await withRetry(() => client.getTransactionReceipt({ hash: l.transactionHash! }));
    const ex = rc.logs.find((x) => x.address.toLowerCase() === BRIDGE.arbSys.toLowerCase() && x.topics[0] === L2_TO_L1 && BigInt(x.topics[3]!) === position);
    if (ex) exits.push({ ...decodeExit(ex as any), l1Token: l1Token as Address, amount: amount as bigint });
  }
  if (!exits.length) return { findings: [], notes: ["no withdrawals"] };

  const spent = await withRetry(() => l1.multicall({
    contracts: exits.map((x) => ({ address: BRIDGE.l1Outbox as Address, abi: outbox, functionName: "isSpent", args: [x.position] })),
    allowFailure: true,
  }));
  const open = exits.filter((_, i) => spent[i].status === "success" && spent[i].result === false);
  if (!open.length) return { findings: [], notes: [`${exits.length} withdrawals, all finalized`] };

  const size = await confirmedSendCount();
  const findings: Finding[] = [];
  for (const x of open) {
    const ready = x.position < size;
    const proof = ready
      ? (await withRetry(() => client.readContract({ address: NODE_INTERFACE, abi: nodeAbi, functionName: "constructOutboxProof", args: [size, x.position] })))[2]
      : null;
    const a = x.l1Token ? [] : await amounts([{ token: "0x0000000000000000000000000000000000000000", raw: x.amount }]);
    findings.push({
      kind: "bridge", title: x.l1Token ? "Token withdrawal to Ethereum not finalized" : "ETH withdrawal to Ethereum not finalized",
      amounts: a, usd: sumUsd(a), status: ready ? "ready" : "waiting",
      action: ready ? "Finalize on Ethereum (paid in ETH gas on Ethereum)" : "Still in the challenge period (about 6–7 days after the withdrawal)",
      ref: { position: x.position.toString(), l1Token: x.l1Token, raw: x.amount.toString() },
      data: ready ? {
        outbox: BRIDGE.l1Outbox, proof, index: x.position.toString(), l2Sender: x.caller, to: x.destination,
        l2Block: x.arbBlockNum.toString(), l1Block: x.ethBlockNum.toString(), l2Timestamp: x.timestamp.toString(),
        value: x.callvalue.toString(), data: x.data,
      } : null,
    });
  }
  return { findings, notes: [`${exits.length} withdrawals, ${open.length} not finalized, confirmed sendCount ${size}`] };
}

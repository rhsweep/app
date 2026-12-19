// RH Sweep scanner — addresses and limits for Robinhood Chain (chain id 4663).
// Every address here was checked against official docs or verified source (see notes).
import type { Address } from "viem";

export const CHAIN_ID = 4663;
// Production: set ALCHEMY_KEY (free tier is enough to start). Without it the scanner falls back to the
// public RPC and a token registry, which misses unpriced junk tokens, NFTs and approval history.
export const ALCHEMY_KEY = process.env.ALCHEMY_KEY || "";
export const RPC_URL = process.env.RH_RPC_URL
  || (ALCHEMY_KEY ? `https://robinhood-mainnet.g.alchemy.com/v2/${ALCHEMY_KEY}` : "https://rpc.mainnet.chain.robinhood.com");
// Alchemy's free tier allows eth_getLogs over only 10 blocks, so logs come from the public RPC (10M-block windows)
// unless ALCHEMY_LOGS=1 says the Alchemy plan takes wide log ranges.
export const ALCHEMY_LOGS = !!ALCHEMY_KEY && process.env.ALCHEMY_LOGS === "1";
export const LOGS_RPC_URL = process.env.RH_LOGS_RPC_URL || (ALCHEMY_LOGS ? RPC_URL : "https://rpc.mainnet.chain.robinhood.com");
export const L1_RPC_URL = process.env.L1_RPC_URL || "https://ethereum-rpc.publicnode.com";

// eth_getLogs on this chain: at most 10,000,000 blocks per call when each topic has one value,
// and a call fails when it would return more than 10,000 logs (then we split the window).
export const LOG_WINDOW = 10_000_000n;

export const ZERO: Address = "0x0000000000000000000000000000000000000000";
export const MULTICALL3: Address = "0xcA11bde05977b3631167028862bE2a173976CA11";
export const WETH: Address = "0x0bd7d308f8e1639fab988df18a8011f41eacad73";
export const USDG: Address = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";

// Uniswap — developers.uniswap.org deployments pages for chain 4663
export const UNI = {
  v2Factory: "0x8bceaa40b9acdfaedf85adf4ff01f5ad6517937f",
  v2Router: "0x89e5db8b5aa49aa85ac63f691524311aeb649eba",
  v3Factory: "0x1f7d7550b1b028f7571e69a784071f0205fd2efa",
  v3Npm: "0x73991a25c818bf1f1128deaab1492d45638de0d3",
  v3Quoter: "0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7",
  swapRouter02: "0xcaf681a66d020601342297493863e78c959e5cb2",
  v4PoolManager: "0x8366a39cc670b4001a1121b8f6a443a643e40951",
  v4PositionManager: "0x58daec3116aae6d93017baaea7749052e8a04fa7",
  v4StateView: "0xf3334192d15450cdd385c8b70e03f9a6bd9e673b",
  v4Quoter: "0x8dc178efb8111bb0973dd9d722ebeff267c98f94",
  universalRouter: "0x8876789976decbfcbbbe364623c63652db8c0904",
  universalRouter212: "0x204FAca1764B154221e35c0d20aBb3c525710498",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
} as const satisfies Record<string, Address>;

// Pons v2 and v3 — factories and fee escrows (v2: Sourcify-verified factory 0x7eD5…; v3 found onchain from live launches, Dec 2026)
export const PONS = {
  factories: [
    "0x7ed598bcef8bd9edd8c97a195c6d13f40801ec7e",
    "0xd3c2280f23d813be8f9a6b5452753efff7799fd7",
    "0x7e1eabd52ae29598e6483f72dcf1a70b14284db8",
    "0x050e5c224466e2d377a7e555e139d51268239b39",
    "0x22e9504714c7cdfb464863d3c7df61b27b05ef79",
  ] as Address[],
  escrows: [
    "0xd3afeb2a57f70ef218aa82451c51b2fb0416ac9e",
    "0xb4ab0e615f13859fb612f4163d48d3afe6bfac78",
    "0xbc39b6502e1a6ab36e4a5c5026a35f08342a0a9c",
    "0xbb7cfc31ce0f041d8c63c6a21d8c1076e29ee95c", // v3 fee escrow (same claim()/claimToken() interface)
  ] as Address[],
  // Pons v1: each launch gets a Uniswap v3 position in a locker; creator rewards are collected per token with
  // collectFees(token) on the locker (docs.ponsfamily.com, v1 tab). Active factory 70/30 split, legacy 90/10.
  v1: [
    { factory: "0xa5aab3f0c6eeadf30ef1d3eb997108e976351feb" as Address, locker: "0x736d76699c26d0d966744cae304c000d471f7f35" as Address },
    { factory: "0x0c37a24f5d23a486fa692d1500881d698b1f77a4" as Address, locker: "0x31ca5e101941a93a7dd6d0497928700625cf54b5" as Address },
  ],
  // Pons v3: no bonding curve, every launch goes straight into a Uniswap v4 pool with locked liquidity.
  // Swap fees build up in the hook; the Pons collector moves them to the v3 escrow on a schedule.
  v3: {
    factory: "0x134216de473810945cd63d6c874e7a5c42e64ced" as Address,
    hook: "0xb496109611aafb4f4b3792fff19f7bc80e5d65cc" as Address,
    collector: "0x6a01d2e83c153e098aef56814240393bb689ca13" as Address,
    locker: "0xa147624fd91da5586ed01506ddf598888e7a4631" as Address,
    escrow: "0xbb7cfc31ce0f041d8c63c6a21d8c1076e29ee95c" as Address,
    tickSpacing: 200,
  },
  profileApi: "https://ponsfamily.com/api/profile/",
};

// Robinhood Chain canonical bridge (docs.robinhood.com/chain/cross-chain-messaging)
export const BRIDGE = {
  arbSys: "0x0000000000000000000000000000000000000064",
  l1Outbox: "0xf0ce991ea4A0d2400A4AB49b20ae333f6Dce3DE9",
  // L2 token gateways (docs.robinhood.com/chain/protocol-contracts) — they emit WithdrawalInitiated
  l2Gateways: [
    "0xfd9b17206278C16DdaacF6AC8f05dBf97EdCb31e", // ERC20 gateway
    "0x912285144fC0f6e89d3Ed16F5Ab72f87A1878959", // Arb-custom gateway
    "0x1D187C3E2dA52D72BC9C41e3AbA0fdFa6a7bF055", // WETH gateway
  ] as Address[],
  // confirmPeriodBlocks 45818 L1 blocks ≈ 6.4 days; we wait 7 days plus a margin before calling it ready
  challengeSeconds: 7 * 24 * 3600 + 3600,
} as const;

// Spenders a normal wallet trusts. Anything else with a live allowance is listed for review.
export const KNOWN_SPENDERS: Record<string, string> = {
  [UNI.permit2.toLowerCase()]: "Uniswap Permit2",
  [UNI.universalRouter.toLowerCase()]: "Uniswap Universal Router",
  [UNI.universalRouter212.toLowerCase()]: "Uniswap Universal Router 2.1",
  [UNI.swapRouter02.toLowerCase()]: "Uniswap SwapRouter02",
  [UNI.v2Router.toLowerCase()]: "Uniswap v2 Router",
  [UNI.v3Npm.toLowerCase()]: "Uniswap v3 Positions",
  [UNI.v4PositionManager.toLowerCase()]: "Uniswap v4 Positions",
  ...Object.fromEntries(PONS.factories.map((f) => [f.toLowerCase(), "Pons launch factory"])),
  [PONS.v3.factory]: "Pons v3 launch factory",
};

// USD values below this are "dust" (worth sweeping into ETH together)
export const DUST_USD = Number(process.env.RH_DUST_USD || 10);
// A price from a DEX pool with less liquidity than this is not trusted
export const MIN_LIQUIDITY_USD = 2_000;

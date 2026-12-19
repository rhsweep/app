const TW = "https://raw.githubusercontent.com/trustwallet/assets/master/blockchains";
export const LOGO = {
  eth: `${TW}/ethereum/info/logo.png`,
  uni: "/logos/uniswap.png",
  usdc: `${TW}/ethereum/assets/0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48/logo.png`,
  rhc: "/logos/robinhood.png",
};
/** Launchpad logos, fetched from each launchpad's own site. Missing ones fall back to initials. */
export const LP_LOGO: Record<string, string> = {
  pons: "/logos/pons.png", bags: "/logos/bags.png", bankr: "/logos/bankr.png", "o1-exchange": "/logos/o1.png", klik: "/logos/klik.png",
  "uniswap-launchpad": "/logos/uniswap.png", launchhood: "/logos/launchhood.png", "robinfun-noxa": "/logos/noxa.png", "cc0-company": "/logos/cc0.png",
  winr: "/logos/winr.png", trench: "/logos/trench.png", clanker: "/logos/clanker.png", "long-xyz": "/logos/long.png", realfun: "/logos/realfun.png", flap: "/logos/flap.png",
};
export const LAUNCHPADS: [string, string][] = [["Pons", "pons"], ["Bags", "bags"], ["Bankr", "bankr"], ["o1 Exchange", "o1-exchange"], ["Klik", "klik"], ["Long.xyz", "long-xyz"], ["Clanker", "clanker"], ["Pools.trade", "uniswap-launchpad"], ["hood.fun", "hood-fun"], ["LaunchHood", "launchhood"], ["RobinFun", "robinfun-noxa"], ["Noxa", "robinfun-noxa"], ["cc0.company", "cc0-company"], ["WINR", "winr"], ["Trench", "trench"], ["Safehood", "safehood"], ["Bottom.fun", "bottom-fun"], ["RealFun", "realfun"], ["Flap", "flap"], ["DYOR.fun", "dyor-fun"], ["ApeStore", "apestore"], ["Fee-hook pools", "launchpad-fee-hook"]];

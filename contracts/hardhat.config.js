require("@nomicfoundation/hardhat-toolbox");

const FORK = process.env.FORK === "1";

module.exports = {
  solidity: {
    version: "0.8.26",
    settings: { optimizer: { enabled: true, runs: 500 }, evmVersion: "cancun" },
  },
  networks: {
    hardhat: FORK
      ? {
          chainId: 4663,
          hardfork: "cancun",
          chains: { 4663: { hardforkHistory: { cancun: 0 } } },
          forking: { url: process.env.RH_RPC_URL || "https://rpc.mainnet.chain.robinhood.com" },
        }
      : {},
  },
  mocha: { timeout: 600_000 },
};

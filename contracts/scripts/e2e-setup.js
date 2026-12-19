// On a running fork node: deploy SweepRouter from a fixed deployer and give a test wallet some dust.
const { ethers, network } = require("hardhat");
const WETH = "0x0bd7d308f8e1639fab988df18a8011f41eacad73", UR = "0x8876789976decbfcbbbe364623c63652db8c0904", USDG = "0x5fc5360d0400a0fd4f2af552add042d716f1d168", TSLA = "0x322f0929c4625ed5bad873c95208d54e1c003b2d";
const FACTORIES = ["0x7ed598bcef8bd9edd8c97a195c6d13f40801ec7e", "0xd3c2280f23d813be8f9a6b5452753efff7799fd7", "0x7e1eabd52ae29598e6483f72dcf1a70b14284db8", "0x050e5c224466e2d377a7e555e139d51268239b39", "0x22e9504714c7cdfb464863d3c7df61b27b05ef79"];
const POOL_MANAGER = "0x8366a39cc670b4001a1121b8f6a443a643e40951";
const erc20 = ["function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)"];
async function as(addr) { await network.provider.request({ method: "hardhat_impersonateAccount", params: [addr] }); await network.provider.send("hardhat_setBalance", [addr, "0xde0b6b3a7640000"]); return ethers.getSigner(addr); }
(async () => {
  const deployer = new ethers.Wallet(ethers.id("rhsweep-e2e-deployer"), ethers.provider);
  await network.provider.send("hardhat_setBalance", [deployer.address, "0xde0b6b3a7640000"]);
  const treasury = ethers.Wallet.createRandom().address;
  const router = await (await ethers.getContractFactory("SweepRouter", deployer)).deploy(deployer.address, WETH, UR, treasury, 50, FACTORIES);
  await router.waitForDeployment();
  const user = process.env.E2E_USER;
  // dust: a few dollars of USDG and TSLA from the v4 PoolManager (holds both), plus graduated Pons tokens passed in E2E_TOKENS
  const pm = await as(POOL_MANAGER);
  await new ethers.Contract(USDG, erc20, pm).transfer(user, 4_000_000n);
  await new ethers.Contract(TSLA, erc20, pm).transfer(user, 10n ** 16n);
  for (const t of (process.env.E2E_TOKENS || "").split(",").filter(Boolean)) {
    const bal = await new ethers.Contract(t, erc20, ethers.provider).balanceOf(POOL_MANAGER);
    if (bal > 10n ** 22n) await new ethers.Contract(t, erc20, pm).transfer(user, bal / 100000n);
  }
  console.log(JSON.stringify({ router: router.target, treasury }));
})().catch((e) => { console.error(e); process.exit(1); });

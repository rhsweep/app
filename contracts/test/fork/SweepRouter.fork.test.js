// Runs against a fork of Robinhood Chain mainnet: FORK=1 npx hardhat test test/fork/SweepRouter.fork.test.js
// Uses the real Uniswap Universal Router, real WETH, real USDG and a real Pons curve.
const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const fs = require("fs");

const A = {
  WETH: "0x0bd7d308f8e1639fab988df18a8011f41eacad73",
  USDG: "0x5fc5360d0400a0fd4f2af552add042d716f1d168",
  UR: "0x8876789976decbfcbbbe364623c63652db8c0904",
  POOL_USDG_WETH_100: "0x52e65B17fB6E5BA00Ed806f37Afcd2DaA50271Ca", // used only as a USDG holder to impersonate
  PONS_FACTORIES: [
    "0x7ed598bcef8bd9edd8c97a195c6d13f40801ec7e",
    "0xd3c2280f23d813be8f9a6b5452753efff7799fd7",
    "0x7e1eabd52ae29598e6483f72dcf1a70b14284db8",
    "0x050e5c224466e2d377a7e555e139d51268239b39",
    "0x22e9504714c7cdfb464863d3c7df61b27b05ef79",
  ],
};
const coder = ethers.AbiCoder.defaultAbiCoder();
const FAR = 2n ** 40n;
const erc20 = ["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)", "function transfer(address,uint256) returns (bool)"];

async function impersonate(addr) {
  await network.provider.request({ method: "hardhat_impersonateAccount", params: [addr] });
  await network.provider.send("hardhat_setBalance", [addr, "0x" + ethers.parseEther("1").toString(16)]);
  return ethers.getSigner(addr);
}

describe("SweepRouter on a Robinhood Chain fork", function () {
  if (process.env.FORK !== "1") return;
  let router, owner, treasury;

  before(async () => {
    [owner, treasury] = await ethers.getSigners();
    router = await (await ethers.getContractFactory("SweepRouter")).deploy(owner.address, A.WETH, A.UR, treasury.address, 50, A.PONS_FACTORIES);
  });

  it("sells USDG through the real Universal Router (v3) and pays 0.5%", async () => {
    const user = (await ethers.getSigners())[2];
    const whale = await impersonate(A.POOL_USDG_WETH_100);
    const usdg = new ethers.Contract(A.USDG, erc20, whale);
    await usdg.transfer(user.address, 25_000_000n); // 25 USDG
    await usdg.connect(user).approve(router.target, 25_000_000n);

    const path = ethers.solidityPacked(["address", "uint24", "address"], [A.USDG, 500, A.WETH]);
    // V3_SWAP_EXACT_IN (0x00) on the Robinhood Chain Universal Router (v2.1 format):
    // recipient, amountIn, amountOutMin, path, payerIsUser=false (uses the UR's own balance), per-hop min prices (empty = off)
    const input = coder.encode(["address", "uint256", "uint256", "bytes", "bool", "uint256[]"], [router.target, 25_000_000n, 0, path, false, []]);
    const step = { token: A.USDG, amount: 25_000_000n, venue: 0, minOut: 0, commands: "0x00", inputs: [input], curve: ethers.ZeroAddress };

    const ub = await ethers.provider.getBalance(user.address);
    const tb = await ethers.provider.getBalance(treasury.address);
    const tx = await router.connect(user).sweep([step], 0, FAR);
    const rc = await tx.wait();
    for (const l of rc.logs) { try { const e = router.interface.parseLog(l); if (e?.name === "StepSkipped") console.log("      skipped:", e.args.reason); } catch {} }
    const got = (await ethers.provider.getBalance(user.address)) - ub + rc.gasUsed * rc.gasPrice;
    const fee = (await ethers.provider.getBalance(treasury.address)) - tb;
    console.log(`      25 USDG -> ${ethers.formatEther(got)} ETH to user, fee ${ethers.formatEther(fee)} ETH, gas ${rc.gasUsed}`);
    expect(got).to.be.gt(ethers.parseEther("0.01"));
    expect(fee * 199n).to.be.closeTo(got, 200n); // fee = 0.5% of total, so user = 199 × fee
    expect(await ethers.provider.getBalance(router.target)).to.equal(0);
    expect(await new ethers.Contract(A.USDG, erc20, user).balanceOf(router.target)).to.equal(0);
  });

  it("sells a real Pons token on its bonding curve", async () => {
    const file = "/tmp/curvewallet.txt";
    if (!fs.existsSync(file)) return this.skip();
    const holder = fs.readFileSync(file, "utf8").trim();
    const prof = await fetch(`https://ponsfamily.com/api/profile/${holder}`).then((r) => r.json());
    const factory = new ethers.Contract(A.PONS_FACTORIES[0], ["function getLaunchedToken(address) view returns ((address token,address curve,address deployer,address creatorFeeRecipient,address pairToken,uint256 graduationThreshold,uint24 poolFee,int24 tickSpacing,uint16 creatorTaxBps,bool buybackEnabled,uint8 phase,uint256 sweptQuote,uint256 sweptTokens,uint256 sweptAt,bool exists))"], owner);
    let tok, curve;
    for (const l of prof.launches) {
      const info = await factory.getLaunchedToken(l.address);
      const bal = await new ethers.Contract(l.address, erc20, owner).balanceOf(holder);
      if (info.exists && info.sweptAt === 0n && info.pairToken === ethers.ZeroAddress && bal > 0n) { tok = l.address; curve = info.curve; break; }
    }
    if (!tok) return this.skip();
    const user = await impersonate(holder);
    const t = new ethers.Contract(tok, erc20, user);
    const amount = await t.balanceOf(holder);
    await t.approve(router.target, amount);
    const step = { token: tok, amount, venue: 1, minOut: 0, commands: "0x", inputs: [], curve };
    const tb = await ethers.provider.getBalance(treasury.address);
    const tx = await router.connect(user).sweep([step], 0, FAR);
    const rc = await tx.wait();
    const fee = (await ethers.provider.getBalance(treasury.address)) - tb;
    const ev = rc.logs.map((l) => { try { return router.interface.parseLog(l); } catch { return null; } }).find((e) => e?.name === "Swept");
    console.log(`      curve sale: ${ethers.formatEther(ev.args.ethOut)} ETH total, fee ${ethers.formatEther(fee)} ETH, skipped ${ev.args.skipped}, gas ${rc.gasUsed}`);
    expect(ev.args.skipped).to.equal(0n);
    expect(ev.args.ethOut).to.be.gt(0n);
    expect(await t.balanceOf(holder)).to.equal(0n);
  });
});

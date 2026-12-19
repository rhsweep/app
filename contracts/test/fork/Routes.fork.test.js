// End-to-end on a Robinhood Chain fork: the scanner's route builder quotes and encodes real routes,
// then SweepRouter executes them. FORK=1 npx hardhat test test/fork/Routes.fork.test.js
const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const WETH = "0x0bd7d308f8e1639fab988df18a8011f41eacad73";
const USDG = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";
const TSLA = "0x322f0929c4625ed5bad873c95208d54e1c003b2d";
const UR = "0x8876789976decbfcbbbe364623c63652db8c0904";
const POOL_MANAGER = "0x8366a39cc670b4001a1121b8f6a443a643e40951";
const V3_FACTORY = "0x1f7d7550b1b028f7571e69a784071f0205fd2efa";
const FACTORIES = ["0x7ed598bcef8bd9edd8c97a195c6d13f40801ec7e", "0xd3c2280f23d813be8f9a6b5452753efff7799fd7", "0x7e1eabd52ae29598e6483f72dcf1a70b14284db8", "0x050e5c224466e2d377a7e555e139d51268239b39", "0x22e9504714c7cdfb464863d3c7df61b27b05ef79"];
const erc20 = ["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)", "function transfer(address,uint256) returns (bool)"];

async function fund(token, to, amount, extraHolders) {
  const v3 = new ethers.Contract(V3_FACTORY, ["function getPool(address,address,uint24) view returns (address)"], ethers.provider);
  const holders = [...extraHolders, POOL_MANAGER];
  for (const fee of [100, 500, 3000, 10000]) holders.push(await v3.getPool(token, WETH, fee));
  for (const h of holders) {
    if (h === ethers.ZeroAddress) continue;
    const bal = await new ethers.Contract(token, erc20, ethers.provider).balanceOf(h);
    if (bal < amount * 2n) continue;
    await network.provider.request({ method: "hardhat_impersonateAccount", params: [h] });
    await network.provider.send("hardhat_setBalance", [h, "0xde0b6b3a7640000"]);
    await new ethers.Contract(token, erc20, await ethers.getSigner(h)).transfer(to, amount);
    return;
  }
  throw new Error(`no holder for ${token}`);
}

describe("Route builder → SweepRouter on a fork", function () {
  if (process.env.FORK !== "1") return;

  it("sells USDG, TSLA, graduated Pons tokens (v4 hook pool, incl. two-hop) in one sweep; a honeypot v2 token is skipped and returned", async () => {
    const [owner, treasury, user] = await ethers.getSigners();
    const router = await (await ethers.getContractFactory("SweepRouter")).deploy(owner.address, WETH, UR, treasury.address, 50, FACTORIES);
    const cands = JSON.parse(fs.readFileSync("/tmp/routecands.json", "utf8"));
    const items = [[USDG, 20_000_000n, []], [TSLA, 2n * 10n ** 16n, []], ...cands.grad.map((t) => [t, 10n ** 21n, []])];
    if (cands.v2) items.push([cands.v2.token, 10n ** 18n, [cands.v2.pair]]);

    for (const [t, a, extra] of items) await fund(t, user.address, a, extra);
    const scanner = path.resolve(__dirname, "../../../scanner");
    const plan = JSON.parse(execFileSync("npx", ["tsx", "src/plan-cli.ts", router.target, user.address, ...items.map(([t, a]) => `${t}:${a}`)], { cwd: scanner, encoding: "utf8", timeout: 600_000 }));
    for (const r of plan.routes) console.log(`      ${r.token.slice(0, 8)} via ${r.via.padEnd(22)} quote ${r.quoteEth} ETH`);

    for (const s of plan.steps) await new ethers.Contract(s.token, erc20, user).approve(router.target, s.amount);
    const quoted = plan.routes.reduce((s, r) => s + ethers.parseEther(r.quoteEth), 0n);
    const tx = await router.connect(user).sweep(plan.steps, plan.minTotalOut, 2n ** 40n);
    const rc = await tx.wait();
    const ev = rc.logs.map((l) => { try { return router.interface.parseLog(l); } catch { return null; } }).filter(Boolean);
    for (const e of ev.filter((e) => e.name === "StepSkipped")) console.log("      skipped", e.args.token, e.args.reason);
    const swept = ev.find((e) => e.name === "Swept");
    console.log(`      ${plan.steps.length} steps, skipped ${swept.args.skipped}, ETH out ${ethers.formatEther(swept.args.ethOut)} (quoted ${ethers.formatEther(quoted)}), fee ${ethers.formatEther(swept.args.fee)}, gas ${rc.gasUsed}`);
    // the v2 test token (NOVA) takes its whole sell in tax: it must be skipped and returned intact
    const skippedTokens = ev.filter((e) => e.name === "StepSkipped").map((e) => e.args.token.toLowerCase());
    expect(skippedTokens).to.deep.equal(cands.v2 ? [cands.v2.token.toLowerCase()] : []);
    if (cands.v2) expect(await new ethers.Contract(cands.v2.token, erc20, ethers.provider).balanceOf(user.address)).to.equal(10n ** 18n);
    const quotedOk = plan.routes.filter((r) => !cands.v2 || r.token.toLowerCase() !== cands.v2.token.toLowerCase()).reduce((s, r) => s + ethers.parseEther(r.quoteEth), 0n);
    expect(swept.args.ethOut).to.be.gte((quotedOk * 97n) / 100n);
    for (const s of plan.steps) expect(await new ethers.Contract(s.token, erc20, ethers.provider).balanceOf(router.target)).to.equal(0n);
    expect(await ethers.provider.getBalance(router.target)).to.equal(0n);
  });
});

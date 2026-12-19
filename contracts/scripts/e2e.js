// Replays the web app's exact batches on a Robinhood Chain fork: FORK=1 npx hardhat run scripts/e2e.js
const { ethers, network } = require("hardhat");
const fs = require("fs");
const WETH = "0x0bd7d308f8e1639fab988df18a8011f41eacad73", UR = "0x8876789976decbfcbbbe364623c63652db8c0904";
const FACTORIES = ["0x7ed598bcef8bd9edd8c97a195c6d13f40801ec7e", "0xd3c2280f23d813be8f9a6b5452753efff7799fd7", "0x7e1eabd52ae29598e6483f72dcf1a70b14284db8", "0x050e5c224466e2d377a7e555e139d51268239b39", "0x22e9504714c7cdfb464863d3c7df61b27b05ef79"];
const CLAIMED = ethers.id("Claimed(address,uint256)");
(async () => {
  let router, treasury;
  if (process.env.ROUTER) { router = await ethers.getContractAt("SweepRouter", process.env.ROUTER); treasury = { address: process.env.TREASURY }; }
  else { const [owner, t] = await ethers.getSigners(); treasury = t; router = await (await ethers.getContractFactory("SweepRouter")).deploy(owner.address, WETH, UR, treasury.address, 50, FACTORIES); }
  console.log("router", router.target);
  const SWEPT = router.interface.getEvent("Swept").topicHash, SKIPPED = router.interface.getEvent("StepSkipped").topicHash;
  const sets = JSON.parse(fs.readFileSync("/tmp/e2e.json", "utf8"));
  const erc = ["function balanceOf(address) view returns (uint256)"];
  for (const s of sets) {
    const w = s.wallet;
    await network.provider.request({ method: "hardhat_impersonateAccount", params: [w] });
    await network.provider.send("hardhat_setBalance", [w, "0x" + ethers.parseEther("0.05").toString(16)]);
    const signer = await ethers.getSigner(w);
    const tokens = [...new Set(s.picked.flatMap((p) => (p.amounts || []).map((a) => a.token.toLowerCase())))];
    const bal = (t) => t === ethers.ZeroAddress ? ethers.provider.getBalance(w) : new ethers.Contract(t, erc, ethers.provider).balanceOf(w);
    const before = await Promise.all(tokens.map(bal)), tb = await ethers.provider.getBalance(treasury.address);
    let gas = 0n, ok = 0, claimed = 0n, claimEvents = 0;
    for (const c of s.calls) {
      try {
        const rc = await (await signer.sendTransaction({ to: c.to, data: c.data, value: BigInt(c.value || 0) })).wait();
        gas += rc.gasUsed * rc.gasPrice; ok++;
        for (const l of rc.logs) {
          if (l.topics[0] === SWEPT) { const e = router.interface.parseLog(l); console.log(`   sweep: ${e.args.steps} steps, ${e.args.skipped} skipped, ${ethers.formatEther(e.args.ethOut)} ETH to wallet, fee ${ethers.formatEther(e.args.fee)}`); }
          if (l.topics[0] === SKIPPED) { const e = router.interface.parseLog(l); console.log(`   skipped ${e.args.token}`); }
        }
        for (const l of rc.logs) if (l.topics[0] === CLAIMED && ethers.getAddress("0x" + l.topics[1].slice(26)) === ethers.getAddress(w)) { claimEvents++; claimed += BigInt(l.data.slice(0, 66)); }
      } catch (e) { console.log(`   call to ${c.to.slice(0, 10)} reverted: ${(e.shortMessage || e.message).slice(0, 120)}`); }
    }
    const after = await Promise.all(tokens.map(bal));
    const exp = {}; for (const p of s.picked) for (const a of p.amounts || []) exp[a.token.toLowerCase()] = (exp[a.token.toLowerCase()] || 0n) + BigInt(a.raw || 0);
    const fee = (await ethers.provider.getBalance(treasury.address)) - tb;
    console.log(`\n${w.slice(0, 8)}… picked: ${s.picked.map((p) => `${p.kind} $${Math.round(p.usd || 0)}`).join(", ")}`);
    console.log(`   ${ok}/${s.calls.length} calls ok, gas ${ethers.formatEther(gas)} ETH, Claimed events ${claimEvents} (${ethers.formatEther(claimed)} ETH)`);
    tokens.forEach((t, i) => {
      const got = after[i] - before[i] + (t === ethers.ZeroAddress ? gas : 0n);
      console.log(`   ${t === ethers.ZeroAddress ? "ETH " : t.slice(0, 10)} expected ${exp[t] ?? 0n} got ${got}${t === ethers.ZeroAddress ? ` (incl. fee paid ${ethers.formatEther(fee)})` : ""}`);
    });
    console.log(`   0.5% fee to treasury: ${ethers.formatEther(fee)} ETH (app quoted ${s.feeEth.toFixed(8)})`);
  }
})().catch((e) => { console.error(e); process.exit(1); });

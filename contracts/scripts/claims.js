const { ethers, network } = require("hardhat");
const fs = require("fs");
(async () => {
  const sets = JSON.parse(fs.readFileSync("/tmp/calls.json", "utf8"));
  const erc = ["function balanceOf(address) view returns (uint256)"];
  for (const s of sets) {
    await network.provider.request({ method: "hardhat_impersonateAccount", params: [s.wallet] });
    await network.provider.send("hardhat_setBalance", [s.wallet, "0x8ac7230489e80000"]);
    const signer = await ethers.getSigner(s.wallet);
    const tokens = [...new Set(s.expect.map((e) => e.token))];
    const bal = async (t) => t === ethers.ZeroAddress ? ethers.provider.getBalance(s.wallet) : new ethers.Contract(t, erc, ethers.provider).balanceOf(s.wallet);
    const before = await Promise.all(tokens.map(bal));
    let gas = 0n, ok = 0;
    for (const c of s.calls) {
      try { const tx = await signer.sendTransaction({ to: c.to, data: c.data, value: c.value ? BigInt(c.value) : 0n }); const rc = await tx.wait(); gas += rc.gasUsed * rc.gasPrice; ok++; }
      catch (e) { console.log(`  ${s.label} call to ${c.to.slice(0, 8)} reverted: ${(e.shortMessage || e.message).slice(0, 100)}`); }
    }
    const after = await Promise.all(tokens.map(bal));
    const gains = tokens.map((t, i) => (after[i] - before[i] + (t === ethers.ZeroAddress ? gas : 0n)) > 0n).filter(Boolean).length;
    console.log(`${s.label}: ${ok}/${s.calls.length} calls ok, ${gains}/${tokens.length} assets increased`);
  }
})();

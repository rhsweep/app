const { ethers, network } = require("hardhat");
(async () => {
  const [owner, treasury, user] = await ethers.getSigners();
  const F = ["0x7ed598bcef8bd9edd8c97a195c6d13f40801ec7e"];
  const router = await (await ethers.getContractFactory("SweepRouter")).deploy(owner.address, "0x0bd7d308f8e1639fab988df18a8011f41eacad73", "0x8876789976decbfcbbbe364623c63652db8c0904", treasury.address, 50, F);
  await router.waitForDeployment();
  await (await router.connect(user).payFee(ethers.encodeBytes32String("claim"), { value: ethers.parseEther("0.005") })).wait(); // = 1 ETH claimed
  const USDG = "0x5fc5360d0400a0fd4f2af552add042d716f1d168", pool = "0x52e65B17fB6E5BA00Ed806f37Afcd2DaA50271Ca";
  await network.provider.request({ method: "hardhat_impersonateAccount", params: [pool] });
  await network.provider.send("hardhat_setBalance", [pool, "0xde0b6b3a7640000"]);
  const erc = ["function transfer(address,uint256) returns (bool)", "function approve(address,uint256) returns (bool)"];
  await (await new ethers.Contract(USDG, erc, await ethers.getSigner(pool)).transfer(user.address, 25_000_000n)).wait();
  await (await new ethers.Contract(USDG, erc, user).approve(router.target, 25_000_000n)).wait();
  const coder = ethers.AbiCoder.defaultAbiCoder();
  const path = ethers.solidityPacked(["address", "uint24", "address"], [USDG, 500, "0x0bd7d308f8e1639fab988df18a8011f41eacad73"]);
  const input = coder.encode(["address", "uint256", "uint256", "bytes", "bool", "uint256[]"], [router.target, 1n << 255n, 0, path, false, []]);
  await (await router.connect(user).sweep([{ token: USDG, amount: 25_000_000n, venue: 0, minOut: 0, commands: "0x00", inputs: [input], curve: ethers.ZeroAddress }], 0, 2n ** 40n)).wait();
  console.log(router.target);
})();

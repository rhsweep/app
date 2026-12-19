const { expect } = require("chai");
const { ethers } = require("hardhat");

const E = (x) => ethers.parseEther(String(x));
const coder = ethers.AbiCoder.defaultAbiCoder();
const FAR = 2n ** 40n;
const V = { UR: 0, CURVE: 1, UNWRAP: 2 };

describe("SweepRouter", () => {
  let owner, user, other, treasury, weth, ur, factory, router, tA, tB, tTax;

  const urStep = (token, amount, ethOut, { payWeth = false, fail = false, minOut = 0n } = {}) => ({
    token: token.target ?? token, amount, venue: V.UR, minOut,
    commands: "0x00", inputs: [coder.encode(["address", "uint256", "bool", "bool"], [token.target ?? token, ethOut, payWeth, fail])],
    curve: ethers.ZeroAddress,
  });

  beforeEach(async () => {
    [owner, user, other, treasury] = await ethers.getSigners();
    weth = await (await ethers.getContractFactory("MockWETH")).deploy();
    ur = await (await ethers.getContractFactory("MockUniversalRouter")).deploy(weth.target);
    await owner.sendTransaction({ to: ur.target, value: E(100) });
    factory = await (await ethers.getContractFactory("MockPonsFactory")).deploy();
    router = await (await ethers.getContractFactory("SweepRouter")).deploy(owner.address, weth.target, ur.target, treasury.address, 50, [factory.target]);
    const T = await ethers.getContractFactory("MockToken");
    tA = await T.deploy("A", 0); tB = await T.deploy("B", 0); tTax = await T.deploy("TAX", 300);
    for (const t of [tA, tB, tTax]) { await t.mint(user.address, E(1000)); await t.connect(user).approve(router.target, E(1000)); }
  });

  const tBal = async (a) => ethers.provider.getBalance(a);

  it("sells two tokens, takes 0.5%, pays the rest to the user, keeps nothing", async () => {
    const t0 = await tBal(treasury.address);
    const tx = router.connect(user).sweep([urStep(tA, E(10), E(1)), urStep(tB, E(5), E(3), { payWeth: true })], 0, FAR);
    await expect(tx).to.changeEtherBalance(user, E(4) - E(4) * 50n / 10000n);
    expect((await tBal(treasury.address)) - t0).to.equal(E(4) * 50n / 10000n);
    expect(await tBal(router.target)).to.equal(0);
    expect(await weth.balanceOf(router.target)).to.equal(0);
    expect(await tA.balanceOf(router.target)).to.equal(0);
    expect(await tA.balanceOf(user.address)).to.equal(E(990));
  });

  it("skips a failed route, returns that token, still sells the others", async () => {
    const tx = router.connect(user).sweep([urStep(tA, E(10), E(1), { fail: true }), urStep(tB, E(5), E(2))], 0, FAR);
    await expect(tx).to.emit(router, "StepSkipped");
    await expect(tx).to.changeEtherBalance(user, E(2) - E(2) * 50n / 10000n);
    expect(await tA.balanceOf(user.address)).to.equal(E(1000)); // fully refunded
    expect(await tA.balanceOf(ur.target)).to.equal(0); // the transfer to the router was undone too
  });

  it("skips a step that pays less than its own minimum", async () => {
    await router.connect(user).sweep([urStep(tA, E(10), E(1), { minOut: E(2) })], 0, FAR);
    expect(await tA.balanceOf(user.address)).to.equal(E(1000));
  });

  it("reverts everything when the user would get less than minTotalOut", async () => {
    await expect(router.connect(user).sweep([urStep(tA, E(10), E(1))], E(1), FAR)).to.be.revertedWithCustomError(router, "BelowMinOut");
    expect(await tA.balanceOf(user.address)).to.equal(E(1000));
  });

  it("reverts after the deadline", async () => {
    await expect(router.connect(user).sweep([urStep(tA, E(1), E(1))], 0, 1)).to.be.revertedWithCustomError(router, "Expired");
  });

  it("handles tokens with a transfer tax (sells what actually arrived)", async () => {
    await router.connect(user).sweep([urStep(tTax, E(100), E(1))], 0, FAR);
    expect(await tTax.balanceOf(router.target)).to.equal(0);
    expect(await tTax.balanceOf(user.address)).to.equal(E(900));
  });

  it("unwraps WETH", async () => {
    await weth.connect(user).deposit({ value: E(2) });
    await weth.connect(user).approve(router.target, E(2));
    const step = { token: weth.target, amount: E(2), venue: V.UNWRAP, minOut: 0, commands: "0x", inputs: [], curve: ethers.ZeroAddress };
    await expect(router.connect(user).sweep([step], 0, FAR)).to.changeEtherBalance(user, E(2) - E(2) * 50n / 10000n);
  });

  it("never pays tokens or WETH that were already sitting in the router to a sweeper", async () => {
    // someone sends tokens and WETH here by mistake
    await tA.mint(router.target, E(50));
    await weth.connect(owner).deposit({ value: E(3) });
    await weth.connect(owner).transfer(router.target, E(3));
    // a sweeper includes that token (with a failing route) and unwraps a little WETH of their own
    await weth.connect(user).deposit({ value: E(1) });
    await weth.connect(user).approve(router.target, E(1));
    const unwrap = { token: weth.target, amount: E(1), venue: V.UNWRAP, minOut: 0, commands: "0x", inputs: [], curve: ethers.ZeroAddress };
    const tx = router.connect(user).sweep([urStep(tA, E(10), E(1), { fail: true }), unwrap], 0, FAR);
    await expect(tx).to.changeEtherBalance(user, E(1) - E(1) * 50n / 10000n);
    expect(await tA.balanceOf(user.address)).to.equal(E(1000)); // own 10 back, nothing extra
    expect(await tA.balanceOf(router.target)).to.equal(E(50));  // the stray 50 stay for rescue
    expect(await weth.balanceOf(router.target)).to.equal(E(3));
  });

  it("sells on a Pons curve the factory knows, refuses one it does not", async () => {
    const good = await (await ethers.getContractFactory("MockCurve")).deploy(tA.target, E("0.001"));
    const fake = await (await ethers.getContractFactory("MockCurve")).deploy(tB.target, E("0.001"));
    for (const c of [good, fake]) await owner.sendTransaction({ to: c.target, value: E(10) });
    await factory.set(tA.target, good.target, ethers.ZeroAddress);
    const s = (t, c) => ({ token: t.target, amount: E(1000), venue: V.CURVE, minOut: 0, commands: "0x", inputs: [], curve: c.target });
    const tx = router.connect(user).sweep([s(tA, good), s(tB, fake)], 0, FAR);
    await expect(tx).to.changeEtherBalance(user, E(1) - E(1) * 50n / 10000n);
    expect(await tB.balanceOf(user.address)).to.equal(E(1000)); // unknown curve: refunded
    expect(await tA.allowance(router.target, good.target)).to.equal(0);
  });

  it("refuses a curve that is not quoted in ETH", async () => {
    const c = await (await ethers.getContractFactory("MockCurve")).deploy(tA.target, E("0.001"));
    await factory.set(tA.target, c.target, tB.target);
    const step = { token: tA.target, amount: E(10), venue: V.CURVE, minOut: 0, commands: "0x", inputs: [], curve: c.target };
    await expect(router.connect(user).sweep([step], 0, FAR)).to.emit(router, "StepSkipped");
    expect(await tA.balanceOf(user.address)).to.equal(E(1000));
  });

  it("runStep can only be called by the router itself", async () => {
    await expect(router.connect(user).runStep(urStep(tA, 1, 1), 1, FAR)).to.be.revertedWithCustomError(router, "OnlySelf");
  });

  it("cannot move tokens a user approved unless that user calls", async () => {
    // other tries to sweep user's approved tokens: transferFrom uses msg.sender (other), who has none
    await expect(router.connect(other).sweep([urStep(tA, E(10), E(1))], 0, FAR)).to.be.reverted;
    expect(await tA.balanceOf(user.address)).to.equal(E(1000));
  });

  it("payFee forwards ETH to the treasury", async () => {
    const tag = ethers.encodeBytes32String("claim");
    await expect(router.connect(user).payFee(tag, { value: E("0.01") })).to.changeEtherBalance(treasury, E("0.01"));
  });

  it("admin: only owner, fee capped at 1%, pause blocks sweeps", async () => {
    await expect(router.connect(user).setFeeBps(10)).to.be.revertedWithCustomError(router, "OwnableUnauthorizedAccount");
    await expect(router.setFeeBps(101)).to.be.revertedWithCustomError(router, "FeeTooHigh");
    await router.setFeeBps(100);
    await router.pause();
    await expect(router.connect(user).sweep([urStep(tA, E(1), E(1))], 0, FAR)).to.be.revertedWithCustomError(router, "EnforcedPause");
    await router.unpause();
    await expect(router.connect(user).sweep([urStep(tA, E(1), E(1))], 0, FAR)).to.changeEtherBalance(user, E(1) - E(1) / 100n);
  });

  it("zero fee works and sends the treasury nothing", async () => {
    await router.setFeeBps(0);
    await expect(router.connect(user).sweep([urStep(tA, E(1), E(1))], 0, FAR)).to.changeEtherBalance(treasury, 0);
  });
});

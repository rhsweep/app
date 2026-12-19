// Content for /claim/[slug]. Every mechanism below was checked against the launchpad's verified contract
// (Sourcify) or its own documentation, and every claim path was simulated or fork-tested by RH Sweep.
export type Guide = {
  slug: string;
  name: string;
  site: string;
  oneLine: string;
  how: string[];          // how creator fees accrue on this launchpad
  manual: string;         // how to claim without RH Sweep
  contracts: { label: string; address: string }[];
};

export const GUIDES: Guide[] = [
  {
    slug: "pons", name: "Pons", site: "https://ponsfamily.com",
    oneLine: "Creator fees from Pons V1, V2 and V3 launches, credited to the Pons fee escrows in ETH and in the stock token your launch was paired with.",
    how: [
      "Trading fees on a Pons launch are split between the protocol and the creator's fee recipient. The creator's part is credited to a Pons fee escrow, per recipient and per currency.",
      "Launches paired with a stock token (NVDA, TSLA, SPY and others) or USDG pay that token, not ETH, so one wallet can hold several balances.",
      "V2 launches start on a bonding curve. While a launch is still on the curve, fees wait inside it until the creator sweeps them. RH Sweep sweeps and claims in the same batch.",
      "V1 launches (the first Pons factory) keep creator rewards inside the launch's locked Uniswap v3 position. RH Sweep collects them with collectFees(token) on the V1 locker. Pons may also collect them for you automatically.",
      "V3 launches skip the curve and trade in a Uniswap v4 pool from the first block. Their fees build up in the Pons V3 hook and Pons moves them to the V3 fee escrow on a schedule, where RH Sweep claims them with the rest.",
    ],
    manual: "Call claim() for ETH and claimToken(token) for each other currency on the fee escrow, from the recipient wallet.",
    contracts: [
      { label: "Fee escrow (V2)", address: "0xd3AFEB2a57f70eF218Aa82451c51B2fb0416Ac9e" },
      { label: "Launch factory (V2)", address: "0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e" },
      { label: "Locker (V1)", address: "0x736D76699C26D0d966744cAe304C000d471f7F35" },
      { label: "Fee escrow (V3)", address: "0xbB7CfC31Ce0f041d8c63c6a21d8c1076E29EE95C" },
      { label: "Launch factory (V3)", address: "0x134216de473810945cd63D6c874E7A5c42E64cEd" },
      { label: "Fee hook (V3)", address: "0xb496109611aAFb4F4b3792fFF19F7bC80e5D65cc" },
    ],
  },
  {
    slug: "bags", name: "Bags", site: "https://bags.fm",
    oneLine: "The creator half of every trade fee accrues in WETH inside each token's BagsFeeShare.",
    how: [
      "Each Bags token has its own BagsFeeShare contract. The creator half of the trade fee goes to the fee claimers set at launch, split by their basis points.",
      "Fees accrue in WETH and can be paid out as native ETH when claimed.",
    ],
    manual: "Resolve the token's feeShare with feeShareForToken(token) on the Bags factory, then call claim(true) on it from a claimer wallet.",
    contracts: [{ label: "Bags factory", address: "0xe8Cc4431adF8b5A847C113EF0c6af9043219Cb37" }],
  },
  {
    slug: "bankr", name: "Bankr", site: "https://bankr.bot",
    oneLine: "Creator share of Doppler pool fees for Bankr launches on Robinhood Chain.",
    how: [
      "Bankr launches on Robinhood Chain use Doppler pools. The creator is a beneficiary with a share of the pool's trading fees, in WETH and in the launched token.",
      "Fees build up in the pool until a beneficiary collects them.",
    ],
    manual: "Call collectFees(poolId) on the launch's Doppler initializer from the beneficiary wallet.",
    contracts: [{ label: "Doppler initializer (example)", address: "0x4e3468951D49f2EEa976eD0D6e75fFCb44a9a544" }],
  },
  {
    slug: "o1-exchange", name: "o1 Exchange", site: "https://o1.exchange",
    oneLine: "Creator fees owed in the o1 Standard, Tax and Launchpad-of-Launchpads fee escrows.",
    how: [
      "o1 launches credit the creator's share of every fee to a fee escrow, per recipient and per currency.",
      "There are separate escrows for Standard launches, Tax launches and child launchpads, so balances can sit in more than one.",
    ],
    manual: "Read owed(yourWallet, currency) on each escrow and call claimTo(currency, yourWallet) where it is above zero.",
    contracts: [
      { label: "Standard fee escrow", address: "0xc5444b417a04a7E1b9C1E327c7D499803c14E5EF" },
      { label: "Tax fee escrow", address: "0x1Dede99A17e1C7775541d73B675470Ba4BeE0318" },
      { label: "Child fee escrow", address: "0x4Bf2F5636778ce67C545fD26de46CFe5402d0152" },
    ],
  },
  {
    slug: "klik", name: "Klik", site: "https://klik.finance",
    oneLine: "ETH creator fees held per token by the Klik launcher.",
    how: ["Each Klik token accrues creator fees in ETH. Only the token's current fee receiver can collect them."],
    manual: "List your tokens with getAllTokensByCreator(yourWallet) on the launcher, then call collectFees(token) for each.",
    contracts: [{ label: "Klik launcher", address: "0x16cF6788B762EE8969744586eD16fc5705140dd7" }],
  },
  {
    slug: "uniswap-launchpad", name: "Pools.trade (Uniswap Liquidity Launchpad)", site: "https://app.uniswap.org",
    oneLine: "Creator fees on Uniswap's Liquidity Launchpad, claimed with the beneficiary NFT.",
    how: [
      "Launches that picked a creator fee route part of the pool's native-currency fees to the UERC20 beneficiary vault.",
      "The vault mints an NFT to each registered beneficiary; whoever holds it can claim.",
    ],
    manual: "Call claim(tokenId, 0, 0) on the beneficiary vault from the wallet that holds the NFT.",
    contracts: [
      { label: "Beneficiary vault v3.3", address: "0x26d2F7AcB07707034406a0dC458351Bb63C02553" },
      { label: "Beneficiary vault v3.2", address: "0xd35E9CA72F64C7F93BE30fad67524323396B36D7" },
    ],
  },
  {
    slug: "hood-fun", name: "hood.fun", site: "https://hood.fun",
    oneLine: "Creator earnings that accrue per token on the hood.fun launchpad.",
    how: ["hood.fun keeps creator earnings on-chain per token until the creator claims them."],
    manual: "Call claimCreatorFees(token) on the hood.fun launchpad for each token you launched.",
    contracts: [
      { label: "Launchpad (current)", address: "0x5fcc1df0dc020cf454e742e9a8ae2554c37a452c" },
      { label: "Launchpad (previous)", address: "0x6a63d96ef77ae569fcb85934cf1bd1ec7fe9b33d" },
    ],
  },
  {
    slug: "launchhood", name: "LaunchHood", site: "https://launchhood.com",
    oneLine: "Your 50% share of the 1% pool fee, held in the LaunchHood liquidity locker.",
    how: [
      "Every LaunchHood coin lists on Uniswap with its liquidity locked forever. Each swap pays a 1% pool fee and creators earn 50% of it.",
      "Fees accrue on both sides of the pool, so a claim pays ETH plus the coin itself.",
    ],
    manual: "Call collectMany(tokenIds) on the liquidity locker with the position ids registered to your wallet.",
    contracts: [{ label: "Liquidity locker", address: "0x99B79154Ff4Fc0e313549B809254B02722631ee0" }],
  },
  {
    slug: "robinfun-noxa", name: "RobinFun and Noxa", site: "https://fun.noxa.fi",
    oneLine: "Locked-liquidity trading fees paid to each token's fee wallet.",
    how: ["RobinFun and Noxa lock each launch's Uniswap position in a locker that collects trading fees for the token's fee wallet."],
    manual: "Call claimFees(token) on the locker from the token's fee wallet.",
    contracts: [
      { label: "RobinFun locker", address: "0x173d8370B4F67535D406F2F46168ec48aa03d26E" },
      { label: "Noxa locker", address: "0x7F03effbd7ceB22A3f80Dd468f67eF27826acD85" },
    ],
  },
  {
    slug: "cc0-company", name: "cc0.company", site: "https://cc0.company",
    oneLine: "The creator's 75% share of launch fees, held in the cc0 fee lockers.",
    how: [
      "cc0.company splits fees on-chain: 75% to the creator, 15% to $cc0company stakers and 10% to the treasury.",
      "LP fees move from the locker into the fee locker, where the creator claims them per token.",
    ],
    manual: "Call collectRewards(token) on the locker, then claim(yourWallet, token) on the fee locker for WETH and your token.",
    contracts: [
      { label: "Fee locker (standard)", address: "0x343d77D94A119D5cEA495aeE8336A3a7Aa5CD385" },
      { label: "Paired locker", address: "0x4FbAccF2CC6aA1F93a99eA087003Ad61af6608CA" },
    ],
  },
  {
    slug: "winr", name: "WINR", site: "https://www.winr.games/claim",
    oneLine: "The creator's 30% of pool fees on WINR launches.",
    how: ["WINR launches lock their Uniswap position in an LP locker. Creators receive 30% of the pool fees."],
    manual: "Read getLpTokenIdsForCreator(yourWallet) on the locker and call collectRewards(tokenId) for each.",
    contracts: [{ label: "LP locker", address: "0xfDf0Be1BAaD1ea8Ad003e1f488e77544Eb4a6Ce8" }],
  },
  {
    slug: "trench", name: "Trench", site: "https://trench.fun",
    oneLine: "Your share of DEX fees after a Trench launch graduates.",
    how: ["After graduation, the LP fee splitter books the creator's share of every swap. One claim covers all of a creator's positions, with WETH unwrapped to ETH."],
    manual: "Call claim(yourWallet) on the LP fee splitter.",
    contracts: [{ label: "LP fee splitter", address: "0x74a40b65320c717F0ECF74f68CcB910edCd08e22" }],
  },
  {
    slug: "safehood", name: "Safehood", site: "https://robinhoodchain.blockscout.com/address/0x8E0b175a36ee0854Cc2dC7AeC4B3f90857A059ca",
    oneLine: "Payouts the Safehood fee distributor could not push to your wallet.",
    how: ["Safehood pushes 100% of trading fees to the creator automatically. If a transfer fails (for example to a contract wallet), the amount waits as a pending payout."],
    manual: "Call withdraw() on the fee distributor from the creator wallet.",
    contracts: [{ label: "Fee distributor", address: "0x8E0b175a36ee0854Cc2dC7AeC4B3f90857A059ca" }],
  },
  {
    slug: "long-xyz", name: "Long.xyz", site: "https://long.xyz",
    oneLine: "Long.xyz launches trade against a stock token. The creator's share of the pool fees waits in the Doppler fee hook until the creator collects it.",
    how: [
      "Long.xyz launches go through the Doppler Airlock and trade in a Uniswap v4 pool whose hook is the Doppler hook initializer.",
      "Pool fees are split by shares set at launch. The creator's shares are kept per pool in the hook, and each beneficiary collects their own part.",
      "Fees are paid in both sides of the pool: the launched token and the stock token it is paired with (NVDA, TSLA, SPCX and others).",
      "Only the beneficiary can collect: collectFees(poolId) pays the caller's share, so RH Sweep builds the call for your wallet to send.",
    ],
    manual: "From the beneficiary wallet, call collectFees(poolId) on the Doppler hook initializer for each launch.",
    contracts: [
      { label: "Long launcher", address: "0x22e99278308b393EA1260859b181aD7e78F5eEEd" },
      { label: "Doppler Airlock", address: "0xEb7C034704EF8dcD2D32324c1545F62Fb4aD0862" },
      { label: "Doppler hook initializer", address: "0x4E3468951d49f2eEa976ed0d6e75FFcb44A9a544" },
    ],
  },
  {
    slug: "clanker", name: "Clanker", site: "https://clanker.world",
    oneLine: "Clanker keeps each launch's liquidity in a locker. LP fees are moved to a fee locker, where the reward recipient claims them.",
    how: [
      "Each Clanker launch records its LP locker in the launch event. Trading fees build up in the locked liquidity position.",
      "collectRewards(token) on the locker (anyone can call it) moves those fees into the fee locker, credited to the reward recipients.",
      "The recipient then claims each currency with claim(feeOwner, token) on the fee locker. Fees arrive in WETH and in the launched token.",
    ],
    manual: "Call collectRewards(token) on the LP locker, then claim(yourWallet, token) on its fee locker for WETH and for the launched token.",
    contracts: [{ label: "Clanker factory", address: "0xD3F2cc1731b7Fd17f28798835C2e02F0a1839a94" }],
  },
  {
    slug: "bottom-fun", name: "Bottom.fun", site: "https://bottom.fun",
    oneLine: "Bottom.fun credits the creator's share of every trade to a balance in its fee router, claimable at any time.",
    how: [
      "Bottom.fun launches trade in a Uniswap v4 pool with the Bottom.fun hook. The hook takes a fee on each trade and routes it through the fee router.",
      "The fee router keeps a balance per creator and per currency (mostly WETH). Referrers have their own balance in the same router.",
      "claimCreator(currency, to) pays the caller's balance. The router pulls any fees still held by the hook first.",
    ],
    manual: "From the creator wallet, call claimCreator(WETH, yourWallet) on the fee router.",
    contracts: [
      { label: "Fee router", address: "0x269a728Af4C5b4B7231AC198A9Ce86BC4011519F" },
      { label: "Token factory", address: "0x1BEd2687321074a198302c004036b51923812B18" },
      { label: "Launch hook", address: "0xd23C94Bd8cBEb48c169C020e16a844AeAB2368cc" },
    ],
  },
  {
    slug: "realfun", name: "RealFun", site: "https://real.fun",
    oneLine: "RealFun launches with a fee wallet get part of the 1% pool fee when the launch's fees are harvested.",
    how: [
      "Each RealFun launch holds a 1% Uniswap v3 position in the launcher.",
      "Launches made with a fee wallet split each harvest between the treasury and that wallet. Other launch modes send fees to the treasury or to holder dividends.",
      "harvestFees(token) can be called by anyone; it pays the fee wallet directly, in WETH and in the launched token.",
    ],
    manual: "Call harvestFees(token) on the launcher for each of your launches.",
    contracts: [{ label: "Single-sided launcher", address: "0xa3A71925be892c609Ac4BE4EFe918Dc9C35fc5e8" }],
  },
  {
    slug: "flap", name: "Flap", site: "https://flap.sh",
    oneLine: "Flap tokens with a beneficiary can collect their share from the Flap portal once the token is on a DEX.",
    how: [
      "Flap launches start on a bonding curve in the Flap portal and move to a DEX pool when they graduate.",
      "Some Flap tokens name a beneficiary that can claim a share from the portal. collectV4Fees(token) gathers pool fees and claim(token) pays out.",
      "RH Sweep finds the tokens you launched through the portal and keeps only the calls that would pay your wallet.",
    ],
    manual: "From the beneficiary wallet, call collectV4Fees(token) and then claim(token) on the Flap portal.",
    contracts: [{ label: "Flap portal", address: "0x26605F322F7Ff986F381bb9A6E3f5dAB0BeAEb09" }],
  },
  {
    slug: "dyor-fun", name: "DYOR.fun", site: "https://dyor.fun",
    oneLine: "DYOR.fun locks each launch's Uniswap v3 position; the fee recipient set at launch collects its fees from the locker.",
    how: [
      "Every DYOR.fun launch creates a Uniswap v3 position and locks it. The launch event records the position id and the fee recipient.",
      "claim(positionId) on the locker collects the position's fees and pays the fee recipient.",
    ],
    manual: "Call claim(positionId) on the DYOR.fun locker for each launch.",
    contracts: [
      { label: "Launch factory", address: "0x80b42aEd46D73f47119dc444bea28a9e68f32bf4" },
      { label: "Locker", address: "0xA8FB5ffB66e8A3A91Ef1e18DE91432D46aAB5871" },
    ],
  },
  {
    slug: "apestore", name: "ApeStore", site: "https://ape.store",
    oneLine: "ApeStore keeps each launch's Uniswap v3 position in its launcher and pays the creator's cut when fees are collected.",
    how: [
      "ApeStore launches pair with WETH in a concentrated-liquidity pool held by the ApeStore launcher.",
      "collectFees(token) on the launcher collects the pool fees; RH Sweep keeps the call only when the simulation shows it paying your wallet.",
    ],
    manual: "Call collectFees(token) on the ApeStore launcher for each of your launches.",
    contracts: [{ label: "ApeStore launcher", address: "0x6E4910eA5a04376032F6564Da9A9e4E88b7A87C1" }],
  },
  {
    slug: "launchpad-fee-hook", name: "Launchpad fee-hook pools", site: "https://robinhoodchain.blockscout.com/address/0xd4ecfa747b1fb2c9195dba71a3f8033cf70e6088",
    oneLine: "Creator fees from pools that use the LaunchpadFeeHook on Uniswap v4.",
    how: ["The hook takes a fee on every exact-input swap and splits it between the token's creator and the platform. Each side's share stays claimable in the hook."],
    manual: "Call claimFees(currency) on the hook for ETH, WETH or USDG.",
    contracts: [{ label: "LaunchpadFeeHook", address: "0xd4ecfa747b1fb2c9195dba71a3f8033cf70e6088" }],
  },
];

export const guide = (slug: string) => GUIDES.find((g) => g.slug === slug);

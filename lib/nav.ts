import type { IconName } from "@/components/Icons";
import type { Kind } from "./scanner/types";

export type Tool = {
  slug: string; name: string; short: string; icon: IconName; href: string; color?: string;
  kinds?: Kind[];            // scan-based tools: which findings this tool shows
  soon?: string;
  long?: string; steps?: string[]; faq?: [string, string][];
};
export type Category = { name: string; blurb: string; tools: Tool[] };

export const CATEGORIES: Category[] = [
  {
    name: "Collect", blurb: "Money that is already yours",
    tools: [
      { slug: "creator-fees", color: "amber", name: "Creator fees", short: "Unclaimed fees from every Robinhood Chain launchpad, Pons to Long.xyz.", icon: "coins", href: "/tools/creator-fees", kinds: ["pons_fees", "launchpad_fees", "pons_unswept"],
        long: "If you launched a token on Robinhood Chain, part of every trade was credited to you. Those fees sit in escrows, curves and lockers until you claim them. RH Sweep reads every launchpad that holds creator fees on Robinhood Chain and claims them in one batch.",
        steps: ["Paste the wallet that launched the token", "Every launchpad is checked and each claim is simulated", "Claim everything in one batch"],
        faq: [["Which launchpads are covered?", "Pons, Long.xyz, Clanker, Bags, Bankr, o1 Exchange, Klik, Pools.trade (Uniswap Liquidity Launchpad), hood.fun, LaunchHood, RobinFun, Noxa, cc0.company, WINR, Trench, Safehood, Bottom.fun, RealFun, Flap, DYOR.fun, ApeStore and the launchpad fee-hook pools. Launchpads that pay creators automatically, with nothing left to claim, are not listed."], ["Are the amounts exact?", "Yes. Each amount comes from simulating the claim from your wallet, so it is what lands in your wallet. Fees still inside a Pons curve are marked as an estimate until the curve is swept."]] },
      { slug: "lp-fees", color: "sky", name: "LP fees", short: "Uncollected Uniswap v3 and v4 position fees.", icon: "pool", href: "/tools/lp-fees", kinds: ["uniswap_fees"],
        long: "Uniswap positions keep earning after you stop looking. RH Sweep finds every v3 and v4 position the wallet owns and collects the fees without touching your liquidity.",
        steps: ["Paste your wallet", "Every v3 and v4 position is read", "Collect all fees at once; liquidity stays in place"] },
      { slug: "bridge", color: "violet", name: "Stuck withdrawals", short: "Bridge exits to Ethereum that were never finalized.", icon: "bridge", href: "/tools/bridge", kinds: ["bridge"],
        long: "Withdrawals from Robinhood Chain to Ethereum need a second transaction on Ethereum once the challenge period ends. Many are never finished. RH Sweep finds them and builds the proof for you.",
        steps: ["Paste your wallet", "Pending withdrawals are matched against confirmed assertions", "Finalize on Ethereum in one click"] },
    ],
  },
  {
    name: "Clean", blurb: "Turn clutter into ETH",
    tools: [
      { slug: "dust", color: "lime", name: "Dust to ETH", short: "Small balances sold on the best route.", icon: "broom", href: "/tools/dust", kinds: ["dust", "weth"],
        long: "Leftover tokens worth a few dollars each add up. RH Sweep routes every one through Uniswap v2, v3, v4 or the Pons curve, skips honeypots, and sends you ETH in one transaction.",
        steps: ["Paste your wallet", "Each token is priced and checked for sell taxes and honeypots", "Sell everything to ETH in one batch"] },
      { slug: "burn", color: "coral", name: "Burn junk tokens", short: "Clear dead and spam tokens from your wallet.", icon: "flame", href: "/tools/burn", kinds: ["junk"], soon: "Rewards soon",
        long: "Spam airdrops and dead tokens clutter your wallet. Burning them is free today. ETH rewards for burns arrive once volume allows it." },
      { slug: "nfts", color: "coral", name: "Burn spam NFTs", short: "Remove NFTs you never asked for.", icon: "image", href: "/tools/nfts", kinds: ["nft"], soon: "Rewards soon",
        long: "Unwanted NFTs are often bait for phishing links. Burn them in one batch. ETH rewards for burns arrive once volume allows it." },
    ],
  },
  {
    name: "Protect", blurb: "Close the doors you left open",
    tools: [
      { slug: "revoke", color: "mint", name: "Revoke approvals", short: "Unlimited allowances to unknown contracts.", icon: "shield", href: "/tools/revoke", kinds: ["approval"],
        long: "Every unlimited approval lets a contract move your tokens later. RH Sweep lists them, flags unknown spenders, and revokes them in the same batch as your claims. Revokes are free.",
        steps: ["Paste your wallet", "Approvals are listed with the spender and its risk", "Revoke the ones you no longer use"] },
    ],
  },
  {
    name: "Move", blurb: "Many wallets, one place",
    tools: [
      { slug: "send", color: "sky", name: "Bulk send", short: "Send tokens to many addresses in one go.", icon: "send", href: "/send" },
      { slug: "multi", color: "silver", name: "Multi-wallet", short: "Scan up to 20 wallets side by side.", icon: "wallets", href: "/multi" },
    ],
  },
  {
    name: "Learn", blurb: "Know where the money comes from",
    tools: [
      { slug: "guides", color: "amber", name: "Launchpad guides", short: "How creator fees work on each launchpad.", icon: "map", href: "/claim" },
      { slug: "api", color: "silver", name: "API for bots", short: "Scan and build claims from your own code.", icon: "api", href: "/docs" },
      { slug: "leaderboard", color: "lime", name: "Leaderboard", short: "Who recovered the most with RH Sweep.", icon: "podium", href: "/leaderboard" },
    ],
  },
];

export const TOOLS = CATEGORIES.flatMap((c) => c.tools.map((t) => ({ ...t, category: c.name })));
export const toolBySlug = (s: string) => TOOLS.find((t) => t.slug === s);
export const SCAN_TOOLS = TOOLS.filter((t) => t.kinds);

export const DOCK = [
  { href: "/", label: "Sweep", icon: "home" as IconName },
  { href: "/tools", label: "Tools", icon: "tools" as IconName },
  { href: "/leaderboard", label: "Ranks", icon: "podium" as IconName },
  { href: "/profile", label: "Profile", icon: "user" as IconName },
  { href: "/docs", label: "Docs", icon: "book" as IconName },
];

export const X_URL = process.env.NEXT_PUBLIC_X_URL || "";

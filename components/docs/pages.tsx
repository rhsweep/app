// Docs page content. Each page lists its sections (for "On this page") and its body.
import type { ReactNode } from "react";
import { GUIDES } from "@/lib/launchpadGuides";
import { SWEEP_ROUTER } from "@/lib/chain";
import { LP_LOGO } from "@/lib/logos";
import { Cards, Endpoint, H2, Hint, Params, Steps } from "./Bits";
import { Code } from "./Code";
import { StatusPanel } from "./StatusPanel";

const BASE = "https://rhsweep.com";
export type DocPage = { title: string; description: string; toc: { id: string; title: string }[]; body: ReactNode };

const EXPLORER = "https://robinhoodchain.blockscout.com/address/";
const routerLine = SWEEP_ROUTER
  ? <><a href={EXPLORER + SWEEP_ROUTER} target="_blank" rel="noreferrer"><code>{SWEEP_ROUTER}</code></a> on Robinhood Chain (chain id 4663).</>
  : <>not deployed yet. Until it is, sweeping dust is off and no fee is charged on claims. Its address will be listed here.</>;
const EFFECTIVE = "December 19, 2026";

const curl = (path: string) => `curl "${BASE}${path}"`;

export const PAGES: Record<string, DocPage> = {
  "": {
    title: "Introduction",
    description: "RH Sweep finds money a Robinhood Chain wallet left behind and collects it in one batch: a single signature with wallets that support batching, one quick confirmation per claim with the rest. The same engine is open to bots and wallets through a free API.",
    toc: [{ id: "what", title: "What RH Sweep does" }, { id: "api", title: "The API in one minute" }, { id: "next", title: "Where to go next" }],
    body: <>
      <H2 id="what">What RH Sweep does</H2>
      <p>A wallet that trades or launches tokens on Robinhood Chain collects leftovers: creator fees waiting on launchpads, fees inside liquidity positions, unwrapped WETH, dust tokens too small to sell one by one, old approvals. RH Sweep reads all of it, prices it, and turns what is worth taking into one batch of transactions the wallet signs itself.</p>
      <Hint kind="success" title="Non-custodial">Nothing is ever signed or held for you. Every claim goes from the wallet that owns it, and the API only returns data and unsigned calls.</Hint>
      <H2 id="api">The API in one minute</H2>
      <p>Four endpoints cover the whole flow. No API key, CORS open, JSON in and out, chain id <code>4663</code>.</p>
      <div className="gb-endpoints">
        <Endpoint method="GET" path="/api/v1/scan" note="Everything a wallet can collect" />
        <Endpoint method="GET" path="/api/v1/calls" note="The same, as ready-to-sign calls" />
        <Endpoint method="POST" path="/api/v1/plan" note="Route dust to ETH yourself" />
        <Endpoint method="GET" path="/api/v1/unclaimed" note="Fees waiting across all launchpads" />
      </div>
      <H2 id="next">Where to go next</H2>
      <Cards items={[
        { href: "/docs/quickstart", title: "Quickstart", text: "Scan a wallet and send its claims in a few lines." },
        { href: "/docs/launchpads", title: "Supported launchpads", text: "Every Robinhood Chain launchpad we read." },
        { href: "/docs/scan", title: "API reference", text: "Fields, kinds and statuses, endpoint by endpoint." },
        { href: "/docs/fees", title: "Fees and safety", text: "What we charge and what the router can never do." },
      ]} />
    </>,
  },

  quickstart: {
    title: "Quickstart",
    description: "From a wallet address to collected fees: scan, fetch the calls, send them from the wallet.",
    toc: [{ id: "steps", title: "Three steps" }, { id: "example", title: "Full example" }],
    body: <>
      <H2 id="steps">Three steps</H2>
      <Steps items={[
        { title: "Scan the wallet", body: <p>Call <code>/api/v1/scan</code> to see what is waiting and what it is worth. Add <code>stream=1</code> to show results as they arrive.</p> },
        { title: "Fetch the calls", body: <p>Call <code>/api/v1/calls</code> with the kinds you want. You get the calls in order, the 0.5% fee included as the last call.</p> },
        { title: "Send them from the wallet", body: <p>Send them as one batch with <code>wallet_sendCalls</code> (EIP-5792) when the wallet supports it, or one transaction at a time.</p> },
      ]} />
      <H2 id="example">Full example</H2>
      <Code tabs={[
        { label: "JavaScript (viem)", code: `import { createWalletClient, custom } from "viem";

const address = "0xYourWallet";
const res = await fetch(\`${BASE}/api/v1/calls?address=\${address}\`);
const { chainId, calls, items } = await res.json();
console.log(items.length, "things to collect");

const wallet = createWalletClient({ account: address, transport: custom(window.ethereum) });
// one batch when the wallet supports EIP-5792
await wallet.sendCalls({ chain: { id: chainId }, calls });` },
        { label: "cURL", code: curl("/api/v1/calls?address=0xYourWallet") },
      ]} />
      <Hint title="Send in order">Claims come before the fee call. A wallet without batching should send them one by one, in the order given.</Hint>
    </>,
  },

  launchpads: {
    title: "Supported launchpads",
    description: "Every Robinhood Chain launchpad whose creator fees RH Sweep can find and collect.",
    toc: [{ id: "list", title: "The list" }, { id: "kinds", title: "How fees are held" }],
    body: <>
      <H2 id="list">The list</H2>
      <p>A scan checks all of them at once. Each has a guide with where its fees sit and how to claim them by hand.</p>
      <div className="gb-pads">
        {GUIDES.map((g) => (
          <a key={g.slug} href={`/claim/${g.slug}`} className="gb-pad">
            {LP_LOGO[g.slug] ? <img src={LP_LOGO[g.slug]} alt="" /> : <span className="ph">{g.name[0]}</span>}
            <span>{g.name}</span>
          </a>
        ))}
      </div>
      <H2 id="kinds">How fees are held</H2>
      <p>Launchpads keep creator fees in one of three ways, and the scan handles each:</p>
      <ul>
        <li><b>Escrows and fee contracts</b> (Pons, Bags, Trench, o1 Exchange): a balance credited to the creator, claimed in one call.</li>
        <li><b>Locked LP positions</b> (Noxa, RobinFun, LaunchHood, DYOR.fun, Klik and others): fees accrue inside the pool and are collected, then paid out.</li>
        <li><b>Fee lockers</b> (Clanker, cc0.company, Doppler launches on Bankr and Long.xyz): collected into a locker first, then claimed.</li>
      </ul>
      <Hint>Missing one? A new launchpad usually takes a day to add. Tell us on X.</Hint>
    </>,
  },

  scan: {
    title: "Scan a wallet",
    description: "Everything a wallet can collect, priced, with the reason each item is or is not ready.",
    toc: [{ id: "request", title: "Request" }, { id: "response", title: "Response" }, { id: "kinds", title: "Kinds and statuses" }, { id: "streaming", title: "Streaming" }],
    body: <>
      <Endpoint method="GET" path="/api/v1/scan" />
      <H2 id="request">Request</H2>
      <Params rows={[
        ["address", "string", "The wallet to scan, a 0x address.", true],
        ["stream", "\"1\"", "Return newline-delimited JSON, one line per finished part. See Streaming."],
      ]} />
      <Code tabs={[{ label: "cURL", code: curl("/api/v1/scan?address=0xYourWallet") }, { label: "JavaScript", code: `const r = await fetch("${BASE}/api/v1/scan?address=0xYourWallet");\nconst report = await r.json();` }]} />
      <H2 id="response">Response</H2>
      <Code title="200 OK" tabs={[{ label: "200 OK", code: `{
  "address": "0x…", "block": "140846211", "mode": "full",
  "totals": { "claimableUsd": 3046.2, "sweepableUsd": 6.91, "estimateUsd": 0.32 },
  "findings": [
    { "kind": "pons_fees", "title": "Pons creator fees", "usd": 3028.16, "status": "ready",
      "amounts": [{ "token": "0x0000…", "symbol": "ETH", "amount": 1.88, "usd": 2666.32 }] }
  ]
}` }]} />
      <p>Values with no trusted price come back as <code>null</code>, never guessed. <code>launchpad_fees</code> findings name their launchpad in <code>ref.platform</code> and carry their own calls in <code>data.calls</code>.</p>
      <H2 id="kinds">Kinds and statuses</H2>
      <Params rows={[
        ["kind", "enum", <>
          <code>pons_fees</code> <code>launchpad_fees</code> <code>pons_unswept</code> <code>uniswap_fees</code> <code>weth</code> <code>dust</code> <code>holding</code> <code>junk</code> <code>nft</code> <code>approval</code> <code>bridge</code>
        </>],
        ["status", "enum", <><code>ready</code> can be collected now · <code>estimate</code> value is approximate · <code>waiting</code> not claimable yet · <code>review</code> needs a look before acting · <code>info</code> for your information</>],
      ]} />
      <H2 id="streaming">Streaming</H2>
      <p>With <code>stream=1</code> each line is the whole report so far, so you can render it as it grows. The last line has no <code>pending</code> field. Most wallets finish in a few seconds; very busy ones can take half a minute.</p>
      <Code title="application/x-ndjson" tabs={[{ label: "application/x-ndjson", code: `{"address":"0x…","findings":[…],"pending":["pons","launchpads"]}
{"address":"0x…","findings":[…],"pending":["launchpads"]}
{"address":"0x…","findings":[…]}` }]} />
    </>,
  },

  calls: {
    title: "Ready-to-sign calls",
    description: "The scan's findings turned into calls the wallet can send as they are, fee included.",
    toc: [{ id: "request", title: "Request" }, { id: "response", title: "Response" }, { id: "sending", title: "Sending" }],
    body: <>
      <Endpoint method="GET" path="/api/v1/calls" />
      <H2 id="request">Request</H2>
      <Params rows={[
        ["address", "string", "The wallet that will send the calls.", true],
        ["kinds", "string", <>Comma-separated kinds. Default: <code>pons_fees,launchpad_fees,pons_unswept,uniswap_fees,weth,dust</code>. Add <code>approval</code>, <code>junk</code> or <code>nft</code> for revokes and burns, which are free.</>],
      ]} />
      <Code tabs={[{ label: "cURL", code: curl("/api/v1/calls?address=0xYourWallet&kinds=pons_fees,uniswap_fees,dust") }]} />
      <H2 id="response">Response</H2>
      <Code title="200 OK" tabs={[{ label: "200 OK", code: `{
  "chainId": 4663,
  "items": [{ "kind": "pons_fees", "usd": 3028.16 }],
  "feeEth": 0.0107,
  "calls": [
    { "to": "0xd3af…", "data": "0x4e71d92d" },
    { "to": "0x7399…", "data": "0xfc6f7865…" },
    { "to": "0xSweepRouter", "data": "0x…", "value": "10700000000000000" }
  ]
}` }]} />
      <H2 id="sending">Sending</H2>
      <p>Send the calls in order, from the scanned wallet. The last call pays the 0.5% fee to the SweepRouter.</p>
      <Hint kind="warning" title="Batching">Some in-app wallets accept <code>wallet_sendCalls</code> but never send the batch. If nothing reaches the chain within a minute or two, fall back to one transaction per call.</Hint>
    </>,
  },

  plan: {
    title: "Plan a dust sweep",
    description: "Route small token balances to ETH through the SweepRouter, with your own amounts.",
    toc: [{ id: "request", title: "Request" }, { id: "response", title: "Response" }, { id: "execute", title: "Executing" }],
    body: <>
      <Endpoint method="POST" path="/api/v1/plan" />
      <H2 id="request">Request</H2>
      <Params rows={[
        ["owner", "string", "The wallet that holds the tokens.", true],
        ["items", "array", <>Up to 40 <code>{"{ token, amount }"}</code>, amounts in base units as strings.</>, true],
      ]} />
      <Code tabs={[{ label: "cURL", code: `curl -X POST "${BASE}/api/v1/plan" \\
  -H "content-type: application/json" \\
  -d '{ "owner": "0xYourWallet", "items": [{ "token": "0x5fc5…", "amount": "20000000" }] }'` }]} />
      <H2 id="response">Response</H2>
      <Code title="200 OK" tabs={[{ label: "200 OK", code: `{
  "router": "0xSweepRouter",
  "routes": [{ "token": "0x5fc5…", "via": "v3 100", "quoteEth": "14016276669191072" }],
  "steps": [{ "token": "0x5fc5…", "amount": "20000000", "venue": 0, "minOut": "…", "commands": "0x00", "inputs": ["0x…"], "curve": "0x0000…" }],
  "minTotalOut": "13527…"
}` }]} />
      <H2 id="execute">Executing</H2>
      <p>Approve each token to the router for its exact amount, then call <code>sweep(steps, minTotalOut, deadline)</code>. Routes cover Pons bonding curves, Pons V2 and V3 pools and Uniswap v2, v3 and v4. A step that cannot be sold is skipped and its token returned; the rest still go through.</p>
      <Hint>Answers <code>503</code> until the SweepRouter is live.</Hint>
    </>,
  },

  unclaimed: {
    title: "Unclaimed fees",
    description: "What sits uncollected across every Robinhood Chain launchpad, by source and by launch.",
    toc: [{ id: "request", title: "Request" }, { id: "response", title: "Response" }, { id: "notes", title: "How it is counted" }],
    body: <>
      <Endpoint method="GET" path="/api/v1/unclaimed" note="Refreshed about every 20 minutes" />
      <H2 id="request">Request</H2>
      <Params rows={[["limit", "number", "How many launches to list, 1 to 50. Default 15."]]} />
      <Code tabs={[{ label: "cURL", code: curl("/api/v1/unclaimed?limit=15") }, { label: "JavaScript", code: `const { usd, launches } = await (await fetch("${BASE}/api/v1/unclaimed")).json();` }]} />
      <H2 id="response">Response</H2>
      <Code title="200 OK" tabs={[{ label: "200 OK", code: `{
  "usd": 2627977,
  "updatedAt": "2026-12-19T06:01:00.425Z",
  "launchpads": 10,
  "sources": [{ "launchpad": "pons", "name": "Pons", "kind": "V2 and V3 fee escrows", "usd": 2036509 }],
  "launches": [{ "rank": 1, "token": "0x0339…", "symbol": "WALLET", "launchpad": "robinfun-noxa", "usd": 227026, "url": "${BASE}/unclaimed/0x0339…" }],
  "history": [{ "d": "2026-12-19", "usd": 2631804 }],
  "notCounted": ["Bankr", "Uniswap Launchpad"],
  "source": "${BASE}/unclaimed"
}` }]} />
      <H2 id="notes">How it is counted</H2>
      <ul>
        <li>Launches are tokens only, never wallets.</li>
        <li>LP-position figures count the whole fee, creator and platform shares together.</li>
        <li><code>history</code> keeps one total per UTC day.</li>
        <li><code>notCounted</code> lists sources whose numbers are not in yet.</li>
      </ul>
      <Hint kind="success" title="Free to use">Please link to <a href="/unclaimed">rhsweep.com/unclaimed</a> as the source.</Hint>
    </>,
  },

  limits: {
    title: "Errors and limits",
    description: "Rate limits per endpoint and what each error means.",
    toc: [{ id: "limits", title: "Rate limits" }, { id: "errors", title: "Errors" }],
    body: <>
      <H2 id="limits">Rate limits</H2>
      <p>Limits are per IP, per minute. Contact us for more.</p>
      <Params rows={[
        ["/api/v1/scan", "20 / min", "Results are cached for about a minute per wallet."],
        ["/api/v1/calls", "20 / min", "Runs a scan underneath."],
        ["/api/v1/plan", "30 / min", "Quotes every route live."],
        ["/api/v1/unclaimed", "60 / min", "Served from the last saved totals."],
      ]} />
      <H2 id="errors">Errors</H2>
      <p>Errors come back as JSON: <code>{"{ \"error\": \"…\" }"}</code>.</p>
      <Params rows={[
        ["400", "Bad request", "The address or body is not valid."],
        ["429", "Too many requests", <>Over the rate limit. Wait the seconds in <code>retry-after</code>.</>],
        ["502", "Upstream failed", "The chain or an index did not answer. Retry in a minute."],
        ["503", "Not ready", <>Totals still being computed, or the router not live yet. Retry later.</>],
      ]} />
    </>,
  },

  fees: {
    title: "Fees and safety",
    description: "What RH Sweep charges, and what the SweepRouter is built never to do.",
    toc: [{ id: "fees", title: "Fees" }, { id: "router", title: "The SweepRouter" }, { id: "checks", title: "Before you sign" }],
    body: <>
      <H2 id="fees">Fees</H2>
      <Params rows={[
        ["Claims, LP fees, swept dust", "0.5%", "Only on what is actually collected."],
        ["Revokes, burns, bulk sends", "Free", "No fee call is added."],
      ]} />
      <H2 id="router">The SweepRouter</H2>
      <ul>
        <li>Never holds funds between transactions.</li>
        <li>Only moves the caller&apos;s own tokens, with the exact amounts approved.</li>
        <li>Its fee can never exceed 1%, by contract.</li>
      </ul>
      <H2 id="checks">Before you sign</H2>
      <p>Every claim is simulated against the chain before it is offered, and only kept if it pays the wallet. Amounts without a trusted price are shown as unknown rather than guessed.</p>
      <Hint kind="warning" title="Wallet warnings">A new domain can trigger a generic phishing warning in some wallets. Check that the calls go to the launchpad contracts and the SweepRouter listed in each item.</Hint>
    </>,
  },

  widgets: {
    title: "Widgets and badges",
    description: "Show what creators have waiting on your launchpad or site, with live figures. Each one links creators to check their wallet.",
    toc: [{ id: "widget", title: "Card widget" }, { id: "badge", title: "Badge" }, { id: "slugs", title: "Launchpad ids" }],
    body: <>
      <H2 id="widget">Card widget</H2>
      <p>An iframe with the amount waiting on one launchpad, refreshed about every 10 minutes. Add <code>?theme=light</code> for light pages.</p>
      <Code tabs={[
        { label: "One launchpad", code: `<iframe src="${BASE}/embed/robinfun-noxa" width="380" height="140" style="border:0" loading="lazy" title="Creator fees waiting"></iframe>` },
        { label: "All of Robinhood Chain", code: `<iframe src="${BASE}/embed/all" width="380" height="140" style="border:0" loading="lazy" title="Creator fees waiting"></iframe>` },
      ]} />
      <div className="gb-embed-preview"><iframe src="/embed/robinfun-noxa" width="380" height="140" style={{ border: 0 }} loading="lazy" title="Widget preview" /></div>
      <H2 id="badge">Badge</H2>
      <p>A small SVG for READMEs, docs and footers.</p>
      <Code tabs={[
        { label: "Markdown", code: `[![Unclaimed fees](${BASE}/api/badge/pons)](${BASE}/claim/pons)` },
        { label: "HTML", code: `<a href="${BASE}/claim/pons"><img src="${BASE}/api/badge/pons" alt="Unclaimed fees"></a>` },
      ]} />
      <p><img src="/api/badge/pons" alt="Badge preview" /> <img src="/api/badge/all" alt="Badge preview, all launchpads" /></p>
      <H2 id="slugs">Launchpad ids</H2>
      <p>Use <code>all</code> for the whole chain, or one of these ids:</p>
      <div className="gb-ids">{GUIDES.map((g) => <code key={g.slug}>{g.slug}</code>)}</div>
      <Hint>A launchpad with nothing waiting shows “Check yours” instead of an amount.</Hint>
    </>,
  },

  changelog: {
    title: "Changelog",
    description: "What changed in RH Sweep and its API, newest first.",
    toc: [{ id: "dec-19", title: "December 19, 2026" }, { id: "launch", title: "Launch" }],
    body: <>
      <H2 id="dec-19">December 19, 2026</H2>
      <ul>
        <li><b>Unclaimed on Robinhood Chain</b>: a live page of creator fees waiting across launchpads, with a share page and image for every top launch and a daily trend.</li>
        <li><b>New API</b>: <code>GET /api/v1/unclaimed</code>, plus embeddable widgets and badges.</li>
        <li><b>Every launchpad</b>: Clanker, Long.xyz, Bottom.fun, RealFun, Flap, DYOR.fun and ApeStore added to scans; Pools.trade renamed.</li>
        <li><b>Faster scans</b>: results stream in as each part finishes (<code>stream=1</code>), busy wallets scan faster, and repeat scans come from cache.</li>
        <li><b>Safer collecting</b>: wallets that cannot batch now get one transaction at a time, with progress tracked on chain.</li>
        <li><b>Docs</b>: rebuilt with search and an outline, plus Terms of use and Privacy.</li>
      </ul>
      <H2 id="launch">Launch</H2>
      <ul>
        <li>Scan any Robinhood Chain wallet for creator fees, LP fees, WETH, dust, spam tokens, NFTs and approvals.</li>
        <li>Collect in one batch, revoke and burn for free, bulk send, and the scan and calls API for bots.</li>
      </ul>
    </>,
  },

  status: {
    title: "Status",
    description: "Whether the chain, the totals and each data source are answering right now.",
    toc: [{ id: "now", title: "Right now" }, { id: "notes", title: "What the lights mean" }],
    body: <>
      <H2 id="now">Right now</H2>
      <StatusPanel />
      <H2 id="notes">What the lights mean</H2>
      <ul>
        <li><b>Green</b>: answering normally.</li>
        <li><b>Amber</b>: working with a gap, such as a slow source left out of a refresh or a snapshot still in progress.</li>
        <li><b>Red</b>: not answering. Scans fall back to other sources where they can.</li>
      </ul>
    </>,
  },

  terms: {
    title: "Terms of use",
    description: `The rules for using RH Sweep, its website and its API. Effective ${EFFECTIVE}.`,
    toc: [
      { id: "service", title: "What RH Sweep is" }, { id: "wallet", title: "Your wallet, your signature" },
      { id: "fees", title: "Fees" }, { id: "contract", title: "The SweepRouter contract" },
      { id: "third", title: "Launchpads and other third parties" }, { id: "info", title: "Prices and information" },
      { id: "risks", title: "Risks" }, { id: "use", title: "Acceptable use" }, { id: "liability", title: "No warranty, limited liability" },
      { id: "disputes", title: "Questions and disputes" },
      { id: "changes", title: "Changes" },
    ],
    body: <>
      <Hint kind="warning" title="Read before you sign">By connecting a wallet, signing a transaction or using the API you agree to these terms. If you do not agree, do not use RH Sweep.</Hint>
      <H2 id="service">What RH Sweep is</H2>
      <p>RH Sweep is software that reads public data on Robinhood Chain, shows what a wallet can collect (creator fees, LP fees, WETH, dust tokens, approvals and similar), and prepares transactions for the wallet owner to review and sign. It is not a bank, broker, exchange, custodian or financial adviser, and nothing on the site is financial, investment, tax or legal advice.</p>
      <H2 id="wallet">Your wallet, your signature</H2>
      <ul>
        <li>RH Sweep is non-custodial. We never hold your funds, never see your private keys or seed phrase, and cannot move anything without your signature.</li>
        <li>Every transaction is sent from your own wallet. You are responsible for reading what your wallet shows before you sign, including the contracts called and the amounts.</li>
        <li>Transactions on a blockchain are final. We cannot cancel, reverse or refund them.</li>
        <li>You must only scan or act for wallets you own or are allowed to manage. Scanning a public address is read-only.</li>
      </ul>
      <H2 id="fees">Fees</H2>
      <ul>
        <li>A fee of 0.5% applies to what is collected (claims, LP fees and dust swept to ETH). It is shown before you sign and paid in the same batch.</li>
        <li>Revokes, burns and bulk sends are free of our fee.</li>
        <li>Network gas is paid by you to the network, not to us.</li>
        <li>The fee is set in the SweepRouter contract and can never exceed 1%. We may lower it, and will update this page if it changes.</li>
      </ul>
      <H2 id="contract">The SweepRouter contract</H2>
      <p>The SweepRouter is {routerLine}</p>
      <p>It only moves tokens you approve to it, for the amounts you approve, and does not keep funds between transactions. Smart contracts can still contain bugs. Approve only what a sweep needs, and revoke approvals you no longer use.</p>
      <H2 id="third">Launchpads and other third parties</H2>
      <p>Most of what RH Sweep collects sits in contracts run by others: launchpads, pools, lockers, escrows, bridges and token issuers. We do not control them. Their rules, fees, delays, upgrades, pauses or failures are theirs, and a claim can fail or pay less than shown because of them. Wallets, RPC providers, block explorers and price sources we rely on are also third parties.</p>
      <H2 id="info">Prices and information</H2>
      <p>Amounts and values are estimates read at a moment in time. Prices come from public sources and can be missing, delayed or wrong; values without a trusted price are shown as unknown. Every claim is simulated before it is offered, but the chain can change between the simulation and your transaction. Figures on the Unclaimed pages and in the API are provided as information only.</p>
      <H2 id="risks">Risks</H2>
      <ul>
        <li>Smart contract risk: ours and the third-party contracts we call can have bugs or be exploited.</li>
        <li>Market risk: token prices can move, and swaps can return less than quoted within the slippage limit.</li>
        <li>Token risk: some tokens are scams, can block transfers or charge hidden taxes. Burning or selling them can fail.</li>
        <li>Wallet and phishing risk: only use RH Sweep at its official address and check every request your wallet shows.</li>
      </ul>
      <H2 id="use">Acceptable use</H2>
      <p>Do not use RH Sweep to break any law or sanctions that apply to you, to move funds you do not own, to attack or overload the service, or to get around API rate limits. We may block access, addresses or IPs to protect the service or its users.</p>
      <H2 id="liability">No warranty, limited liability</H2>
      <p>RH Sweep is provided as is and as available, without warranties of any kind. To the fullest extent the law allows, RH Sweep and its contributors are not liable for any loss of funds, profits or data, or any indirect or consequential damage, arising from your use of the site, the API or the contracts, including losses caused by third-party contracts, wrong prices, bugs, network failures or your own transactions.</p>
      <H2 id="disputes">Questions and disputes</H2>
      <p>If something went wrong, contact us first through <a href="https://x.com/rhsweep">@rhsweep on X</a> or a <a href="https://github.com/rhsweep/app/issues">GitHub issue</a>, with the transaction hash. We will try to resolve it with you informally within 30 days before either side takes any other step. If any part of these terms cannot be enforced, the rest still applies.</p>
      <H2 id="changes">Changes</H2>
      <p>We may update these terms. The date at the top shows the current version, and using RH Sweep after a change means you accept it.</p>
    </>,
  },

  privacy: {
    title: "Privacy",
    description: `What RH Sweep reads, keeps and shares. Effective ${EFFECTIVE}.`,
    toc: [{ id: "collect", title: "What we use" }, { id: "keep", title: "What we keep" }, { id: "share", title: "Who else sees it" }, { id: "choices", title: "Your choices" }],
    body: <>
      <Hint kind="success" title="No accounts, no keys">There is no sign-up. We never ask for or see private keys or seed phrases.</Hint>
      <H2 id="collect">What we use</H2>
      <ul>
        <li><b>Wallet addresses</b> you scan or connect, to read their public on-chain data.</li>
        <li><b>Basic request data</b> such as IP address and browser, used for rate limits and to keep the service running.</li>
      </ul>
      <p>Blockchain data is public by nature: anyone can look up an address and its transactions on an explorer.</p>
      <H2 id="keep">What we keep</H2>
      <ul>
        <li>Scan results are cached for a few minutes so repeat scans are fast, then expire.</li>
        <li>Server logs are kept for a limited time by our host for debugging and security.</li>
        <li>Leaderboard, stats and profile pages are built from public transactions to the SweepRouter, not from a database about you.</li>
        <li>We do not use advertising trackers.</li>
      </ul>
      <H2 id="share">Who else sees it</H2>
      <p>To answer a scan, the address is sent to the services that hold the data: RPC providers (Alchemy and the public Robinhood Chain RPC), the Blockscout explorer API, price and token-safety sources (such as DEX Screener and GoPlus), and launchpad APIs where needed (such as Bankr). Our host, Vercel, processes requests. Wallet apps you connect have their own privacy terms.</p>
      <H2 id="choices">Your choices</H2>
      <p>You can use RH Sweep without connecting a wallet by pasting an address, and you can disconnect at any time from your wallet. We do not sell personal data.</p>
    </>,
  },
};

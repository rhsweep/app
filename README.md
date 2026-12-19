<div align="center">

<img src=".github/assets/banner.png" alt="RH Sweep: every launchpad, one scan" width="100%" />

<h3>The wallet cleaner for Robinhood Chain</h3>

<p>Find the money a wallet left behind: creator fees on every launchpad, uncollected LP fees, dust, stuck withdrawals.<br />Collect it in one batch, from your own wallet.</p>

<p>
  <a href="https://rhsweep.vercel.app"><img alt="Live" src="https://img.shields.io/badge/app-live-5b6bf0?style=flat-square" /></a>
  <a href="https://rhsweep.vercel.app/docs"><img alt="Docs" src="https://img.shields.io/badge/docs-read-171826?style=flat-square" /></a>
  <a href="https://rhsweep.vercel.app/docs/scan"><img alt="API" src="https://img.shields.io/badge/API-free-171826?style=flat-square" /></a>
  <img alt="Chain" src="https://img.shields.io/badge/Robinhood%20Chain-4663-c4f82a?style=flat-square&labelColor=171826" />
  <a href="https://robinhoodchain.blockscout.com/address/0x8B1cE55736Baf62CBAD0368eB54b505bb1142356?tab=contract"><img alt="Contract verified" src="https://img.shields.io/badge/contract-verified-7ee2a8?style=flat-square&labelColor=171826" /></a>
  <img alt="Non-custodial" src="https://img.shields.io/badge/non--custodial-yes-7ee2a8?style=flat-square&labelColor=171826" />
</p>

<p>
  <a href="https://rhsweep.vercel.app">App</a> ·
  <a href="https://rhsweep.vercel.app/unclaimed">Unclaimed on Robinhood Chain</a> ·
  <a href="https://rhsweep.vercel.app/docs">Docs</a> ·
  <a href="https://rhsweep.vercel.app/docs/status">Status</a>
</p>

</div>

---

## What it does

Trading and launching tokens leaves money scattered across contracts that nobody checks. RH Sweep reads all of it for one wallet, prices it, simulates every claim against the chain, and turns what pays into a single batch of transactions the wallet signs itself.

| | |
| --- | --- |
| **Creator fees** | Escrows, fee contracts and LP lockers of every Robinhood Chain launchpad |
| **LP fees** | Uncollected fees in Uniswap v3 and v4 positions, including closed positions with tokens left inside |
| **Dust** | Small token balances sold to ETH in one transaction through the SweepRouter |
| **WETH** | Wrapped ETH unwrapped back to ETH |
| **Bridge** | Withdrawals to Ethereum that were never finalized, with the proof built for you |
| **Cleanup** | Risky approvals to revoke, spam tokens and NFTs to burn, bulk sends (free) |

A typical wallet scans in about 4 to 8 seconds, results stream in as each part finishes, and nothing is ever signed or held on your behalf.

## Supported launchpads

<table>
  <tr>
    <td><img src="public/logos/pons.png" width="18" /> Pons</td>
    <td><img src="public/logos/bags.png" width="18" /> Bags</td>
    <td><img src="public/logos/bankr.png" width="18" /> Bankr</td>
    <td><img src="public/logos/long.png" width="18" /> Long.xyz</td>
  </tr>
  <tr>
    <td><img src="public/logos/clanker.png" width="18" /> Clanker</td>
    <td><img src="public/logos/noxa.png" width="18" /> RobinFun / Noxa</td>
    <td><img src="public/logos/launchhood.png" width="18" /> LaunchHood</td>
    <td><img src="public/logos/klik.png" width="18" /> Klik</td>
  </tr>
  <tr>
    <td><img src="public/logos/uniswap.png" width="18" /> Pools.trade</td>
    <td><img src="public/logos/trench.png" width="18" /> Trench</td>
    <td><img src="public/logos/cc0.png" width="18" /> cc0.company</td>
    <td><img src="public/logos/winr.png" width="18" /> WINR</td>
  </tr>
  <tr>
    <td><img src="public/logos/realfun.png" width="18" /> RealFun</td>
    <td><img src="public/logos/flap.png" width="18" /> Flap</td>
    <td><img src="public/logos/o1.png" width="18" /> o1 Exchange</td>
    <td>hood.fun · DYOR.fun · ApeStore · Bottom.fun · Safehood</td>
  </tr>
</table>

Each one has a claim guide at `rhsweep.vercel.app/claim/<launchpad>`.

## API

Free, no key, CORS open. Full reference in the [docs](https://rhsweep.vercel.app/docs).

| Endpoint | Returns |
| --- | --- |
| `GET /api/v1/scan?address=0x…` | Everything a wallet can collect, priced, with a status per item. `stream=1` for NDJSON |
| `GET /api/v1/calls?address=0x…` | The same as ready-to-sign calls, fee included |
| `POST /api/v1/plan` | Routes to sell dust to ETH through the SweepRouter |
| `GET /api/v1/unclaimed` | Creator fees waiting across all launchpads, by source and by launch |

```bash
curl "https://rhsweep.vercel.app/api/v1/scan?address=0xYourWallet"
```

Embeddable widgets and badges for launchpads are described in [Widgets and badges](https://rhsweep.vercel.app/docs/widgets).

## Contract

| | |
| --- | --- |
| **SweepRouter** | [`0x8B1cE55736Baf62CBAD0368eB54b505bb1142356`](https://robinhoodchain.blockscout.com/address/0x8B1cE55736Baf62CBAD0368eB54b505bb1142356) |
| **Network** | Robinhood Chain (chain id 4663) |
| **Fee** | 0.5% on what is collected, hard-capped at 1% in the contract |

Source is verified on Blockscout. The router only moves the caller's own tokens with exact approvals, keeps nothing between transactions, and has no upgrade proxy. Claims themselves are sent from the creator's wallet straight to the launchpad contracts. Source, tests and fork results are in [`contracts/`](contracts/).

> The contract has not had an external audit. Approve only what a sweep needs.

## Project layout

```
app/          Next.js App Router: pages, API routes, scheduled jobs, share images
components/   UI, including the docs site
lib/scanner/  The scanner: one module per source (launchpads, Pons, Uniswap, bridge, approvals, wallet)
lib/          Network totals, LP snapshots, pricing, docs content
contracts/    SweepRouter (Solidity, Hardhat) with unit and mainnet-fork tests
public/       Logos and artwork
```

## Running locally

```bash
npm install
npm run dev        # http://localhost:3000
npm run typecheck
```

Optional environment variables:

| Variable | Used for |
| --- | --- |
| `BLOCKSCOUT_API_KEY` | Indexed log search, comma-separated keys rotate when one runs out of daily credits |
| `ALCHEMY_KEY` | Faster RPC and simulations |
| `NEXT_PUBLIC_SWEEP_ROUTER` | Dust sweeping and the claim fee |
| `SHARE_SECRET` | Signing share cards (required in production) |
| `BLOB_READ_WRITE_TOKEN` | Daily LP snapshots and history (Vercel Blob) |
| `NEXT_PUBLIC_SITE_URL` | Canonical URL |

Without keys the scanner falls back to the public Robinhood Chain RPC, which works but is slower.

## Security

Found a vulnerability? Please report it privately, see [SECURITY.md](SECURITY.md). Do not open a public issue.

---

<div align="center">
  <sub>Terms of use: <a href="https://rhsweep.vercel.app/terms">rhsweep.vercel.app/terms</a> · Not affiliated with Robinhood or any launchpad listed.</sub>
</div>

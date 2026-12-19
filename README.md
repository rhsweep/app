# RH Sweep

The wallet cleaner for Robinhood Chain. Scan any wallet for unclaimed creator fees (15 launchpads, Pons V1–V3), uncollected Uniswap v3/v4 LP fees, dust, stuck bridge withdrawals and risky approvals, and collect it all in one signature.

- `app/`, `components/`, `lib/`: the Next.js site and the scanner
- `contracts/`: `SweepRouter` (Hardhat), sells dust to ETH in one transaction, 0.5% fee, non-custodial
- `scripts/lp-snapshot.mts`: offline snapshot of fees inside locked LP positions

## Environment

| Variable | Needed for |
| --- | --- |
| `BLOCKSCOUT_API_KEY` | Free key(s) from dev.blockscout.com, comma-separated; the next key is used when one runs out of daily credits. Lets the server use Blockscout's indexed log search (fast scans). |
| `ALCHEMY_KEY` | Fast RPC and the daily LP snapshot |
| `NEXT_PUBLIC_SWEEP_ROUTER` | Dust sweeping and the 0.5% claim fee (after the router is deployed) |
| `SHARE_SECRET` | Signing share cards (required in production) |
| `BLOB_READ_WRITE_TOKEN` | Storing the daily LP snapshot (Vercel Blob) |
| `NEXT_PUBLIC_SITE_URL` | Canonical URL (optional) |
| `NEXT_PUBLIC_X_URL` | X profile link (optional) |

```bash
npm install
npm run dev
```

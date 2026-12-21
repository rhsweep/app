# RH Sweep — SweepRouter

`contracts/SweepRouter.sol` sells many small token balances of the caller to ETH in one transaction and takes a fee (0.5% = 50 bps, hard cap 1%).

- Pulls only `msg.sender`'s tokens (exact approvals), holds nothing between transactions.
- Each step is a self-call in try/catch: a failed route is undone and its token returned; the others still sell.
- Venues: Uniswap Universal Router (v2/v3/v4 commands, `payerIsUser = false`), Pons bonding curve (must match a Pons factory's `getLaunchedToken`, ETH-quoted only), WETH unwrap.
- `minOut` per step (skip if lower) and `minTotalOut` for the whole sweep (revert if lower).
- `payFee(tag)` forwards the claim fee (Pons escrow / Uniswap claims go straight to the user's wallet in the same batch).
- Owner: treasury, fee (≤ 1%), add Pons factory, pause, rescue mistaken transfers. No upgrade proxy; cannot move user tokens.

## Robinhood Chain Universal Router input format

The Universal Router on chain 4663 (`0x8876…0904` and 2.1.2 `0x204F…0498`) uses the v2.1 inputs with per-hop slippage.
`V3_SWAP_EXACT_IN` (0x00) is `abi.encode(recipient, amountIn, amountOutMin, path, payerIsUser, uint256[] minHopPriceX36)` — pass `[]` to turn per-hop checks off. The older 5-field encoding reverts with `SliceOutOfBounds()`.

## Tests

```
npx hardhat test                                            # 14 unit tests with mocks
FORK=1 npx hardhat test test/fork/SweepRouter.fork.test.js  # real Universal Router + real Pons curve on a mainnet fork
```

Fork results (Dec 18, 2026): 25 USDG → 0.01757 ETH via v3 0.05% pool, fee 0.0000878 ETH (0.5%), 227k gas; a Pons curve sale of 2.9M tokens → 0.00488 ETH, 187k gas.

## Deployment

| | |
| --- | --- |
| Address | [`0x0476e1F37e9914AF1Ff102f07f5445Fa1269A9D6`](https://robinhoodchain.blockscout.com/address/0x0476e1F37e9914AF1Ff102f07f5445Fa1269A9D6) |
| Network | Robinhood Chain (4663) |
| Deployed | December 21, 2026, through the standard CREATE2 deployer `0x4e59b44847b379578588920cA78FbF26c0B4956C` |
| Fee | 50 bps (hard cap 100 bps) |
| Source | Verified on Blockscout |

Not audited by a third party.

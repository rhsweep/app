# Security policy

RH Sweep prepares transactions that users sign with their own wallets, and the SweepRouter handles token approvals. We take reports seriously.

## Reporting a vulnerability

Please report privately through GitHub: **Security → Report a vulnerability** on this repository. Include what you found, how to reproduce it, and the impact you expect.

Do not open a public issue, and do not test against wallets or funds that are not yours.

We aim to reply within 72 hours and will credit you when the fix ships, unless you prefer to stay anonymous.

## Scope

- `contracts/SweepRouter.sol`, deployed at `0x8B1cE55736Baf62CBAD0368eB54b505bb1142356` on Robinhood Chain
- The transactions built by the app and the API (`/api/v1/*`): wrong recipients, wrong amounts, missing checks
- The website at rhsweep.vercel.app

Third-party launchpad contracts are out of scope; please report those to their teams.

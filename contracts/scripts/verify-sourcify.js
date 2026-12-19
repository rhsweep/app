// Verify a deployed SweepRouter on Sourcify (Robinhood Chain 4663): node scripts/verify-sourcify.js <address>
const fs = require("fs");
const path = require("path");
(async () => {
  const address = process.argv[2];
  if (!/^0x[0-9a-fA-F]{40}$/.test(address || "")) throw new Error("usage: verify-sourcify.js <address>");
  const dir = path.join(__dirname, "../artifacts/build-info");
  const info = fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"))).find((b) => b.output.contracts["contracts/SweepRouter.sol"]);
  const res = await fetch(`https://sourcify.dev/server/v2/verify/4663/${address}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ stdJsonInput: info.input, compilerVersion: info.solcLongVersion, contractIdentifier: "contracts/SweepRouter.sol:SweepRouter" }),
  });
  console.log(res.status, await res.text());
})();

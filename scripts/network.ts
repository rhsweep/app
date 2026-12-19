import { networkStats } from "../lib/networkStats";
networkStats().then((n) => { console.log(JSON.stringify(n, null, 1)); process.exit(0); }).catch((e) => { console.error(e); process.exit(1); });

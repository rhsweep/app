"use client";
import { ApiController } from "@reown/appkit-controllers";
import { createAppKit } from "@reown/appkit/react";
import { WagmiAdapter } from "@reown/appkit-adapter-wagmi";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { http, WagmiProvider } from "wagmi";
import { mainnet } from "wagmi/chains";
import { robinhood } from "@/lib/chain";

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://rhsweep.vercel.app";
// A Reown (WalletConnect) project id is public by design: it identifies the app to the relay, it is not a secret.
const PROJECT_ID = process.env.NEXT_PUBLIC_REOWN_PROJECT_ID || "c35f344e6c56e011b375d45fa569a075";

// Robinhood Chain first; Ethereum only to finalize bridge withdrawals.
const networks = [robinhood, mainnet] as [typeof robinhood, typeof mainnet];

const adapter = new WagmiAdapter({
  networks,
  projectId: PROJECT_ID,
  ssr: true,
  transports: { [robinhood.id]: http(), [mainnet.id]: http("https://ethereum-rpc.publicnode.com") },
});

// The connect modal: browser extensions (EIP-6963), mobile wallets over WalletConnect (QR on desktop,
// deep link on phones) and the full wallet list. No email or social sign-in, no swaps or on-ramp.
createAppKit({
  adapters: [adapter],
  networks,
  defaultNetwork: robinhood,
  projectId: PROJECT_ID,
  metadata: { name: "RH Sweep", description: "The wallet cleaner for Robinhood Chain", url: SITE, icons: [`${SITE}/apple-icon.png`] },
  chainImages: { [robinhood.id]: "/logos/robinhood.png", [mainnet.id]: "/logos/eth.png" },
  featuredWalletIds: [
    "c57ca95b47569778a828d19178114f4db188b89b763c899ba0be274e97267d96", // MetaMask
    "18388be9ac2d02726dbac9777c96efaac06d744b2f6d580fccdd4127a6d01fd1", // Rabby
    "971e689d0a5be527bac79629b4ee9b925e82208e5168b733496a09c0faed0709", // OKX Wallet
  ],
  themeMode: "dark",
  themeVariables: {
    "--w3m-accent": "#5b6bf0",
    "--w3m-color-mix": "#171826",
    "--w3m-color-mix-strength": 40,
    "--w3m-border-radius-master": "3px",
    "--w3m-font-family": "var(--font-sans), 'Hanken Grotesk', system-ui, sans-serif",
    "--w3m-z-index": 1000,
  },
  features: { analytics: false, email: false, socials: false, swaps: false, onramp: false, history: false, send: false, receive: false },
});

// Only the three featured wallets in the list; every other wallet stays under "Search Wallet".
if (typeof window !== "undefined") {
  ApiController.subscribeKey("recommended", (list) => { if (list.length) ApiController.state.recommended = []; });
  ApiController.state.recommended = [];
}
const config = adapter.wagmiConfig;

declare module "wagmi" {
  interface Register { config: typeof config }
}

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient());
  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </WagmiProvider>
  );
}

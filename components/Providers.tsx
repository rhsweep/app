"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { createConfig, http, WagmiProvider } from "wagmi";
import { mainnet } from "wagmi/chains";
import { coinbaseWallet, injected, metaMask } from "wagmi/connectors";
import { robinhood } from "@/lib/chain";

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://rhsweep.vercel.app";

// Browser wallets announce themselves (EIP-6963), so MetaMask, Rabby, Coinbase Wallet etc. all show up.
// On phones without an extension, MetaMask and Coinbase Wallet connect to their apps (deep link or QR).
const config = createConfig({
  chains: [robinhood, mainnet], // Ethereum only to finalize bridge withdrawals
  connectors: [
    injected(),
    metaMask({ dapp: { name: "RH Sweep", url: SITE }, analytics: { enabled: false } } as any),
    coinbaseWallet({ appName: "RH Sweep", appLogoUrl: `${SITE}/icon.svg`, preference: { options: "eoaOnly" } }),
  ],
  transports: { [robinhood.id]: http(), [mainnet.id]: http("https://ethereum-rpc.publicnode.com") },
  ssr: true,
});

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

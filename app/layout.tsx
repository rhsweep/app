import type { Metadata, Viewport } from "next";
import { Geist_Mono, Hanken_Grotesk } from "next/font/google";
import { Providers } from "@/components/Providers";
import "./globals.css";

const sans = Hanken_Grotesk({ subsets: ["latin"], weight: ["300", "400", "500", "600"], variable: "--font-sans" });
const mono = Geist_Mono({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-mono" });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://rhsweep.com"),
  title: "RH Sweep — the wallet cleaner for Robinhood Chain",
  description: "Find unclaimed creator fees, idle LP fees, dust and risky approvals in any Robinhood Chain wallet, and collect them in one batch.",
  openGraph: { title: "RH Sweep", description: "Every wallet leaves money behind. Collect yours.", siteName: "RH Sweep", type: "website" },
  twitter: { card: "summary_large_image", site: "@rhsweep", creator: "@rhsweep", title: "RH Sweep", description: "Every wallet leaves money behind. Collect yours." },
};
export const viewport: Viewport = { themeColor: "#171826", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body><Providers>{children}</Providers></body>
    </html>
  );
}

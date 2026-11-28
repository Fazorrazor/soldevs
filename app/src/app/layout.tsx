import type { Metadata } from "next";
import { WalletProvider } from "@/components/WalletProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ulysses by SolDevs — Auto-Save Stablecoin Vault on Solana",
  description:
    "Behavioural auto-savings on Solana Devnet: automatically save a predefined percentage of every transaction into your chosen stablecoin with an onchain Rust firewall and AI coach.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="ulysses-root min-h-screen antialiased">
        <WalletProvider>{children}</WalletProvider>
      </body>
    </html>
  );
}

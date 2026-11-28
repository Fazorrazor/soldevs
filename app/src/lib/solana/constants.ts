import { PublicKey } from "@solana/web3.js";

export const AUTOSAVE_PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_AUTOSAVE_PROGRAM_ID ??
    "AztvYF6USKq5grBqgyaLZkHX4AKYvvsHUtyeuHC6fn7m"
);

export const SOLANA_RPC_URL =
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? "https://api.devnet.solana.com";

export const DEFAULT_SWEEPER_PUBKEY: PublicKey | null = (() => {
  const raw = process.env.NEXT_PUBLIC_SWEEPER_PUBKEY?.trim();
  if (!raw) return null;
  try {
    return new PublicKey(raw);
  } catch {
    return null;
  }
})();

export interface StablecoinOption {
  symbol: "USDC" | "USDT" | "PYUSD";
  name: string;
  mint: string;
  decimals: number;
  isToken2022?: boolean;
}

/**
 * Default Devnet stablecoin mints (Circle Devnet USDC, plus customizable mints
 * via scripts/setup-devnet-mints.ts for local/devnet testing).
 */
export const DEVNET_STABLECOINS: StablecoinOption[] = [
  {
    symbol: "USDC",
    name: "USD Coin (Devnet Test Mint)",
    mint: "GY6w4vkZWeLT4LHTHPWHVjKnDkzy17zSiu26WkFJ1UV8",
    decimals: 6,
  },
  {
    symbol: "USDT",
    name: "Tether USD (Devnet Test Mint)",
    mint: "Fbj1b9cm6UapSNpKrKmuEG526AohLLZye4xcGna6j1nr",
    decimals: 6,
  },
  {
    symbol: "PYUSD",
    name: "PayPal USD (Devnet Token-2022)",
    mint: "CXk2AMBfi3TwaEL2468s6zP8xq9NxTXjp9gjMgzeUynM",
    decimals: 6,
    isToken2022: true,
  },
];

export function deriveVaultPda(owner: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("vault"), owner.toBuffer()],
    AUTOSAVE_PROGRAM_ID
  );
}

export function deriveAllowlistPda(
  vault: PublicKey,
  recipient: PublicKey
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("allowlist"), vault.toBuffer(), recipient.toBuffer()],
    AUTOSAVE_PROGRAM_ID
  );
}

export function deriveProcessedTxPda(
  vault: PublicKey,
  txHash: Uint8Array
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("tx"), vault.toBuffer(), Buffer.from(txHash)],
    AUTOSAVE_PROGRAM_ID
  );
}

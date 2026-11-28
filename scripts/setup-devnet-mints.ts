import { Connection, Keypair } from "@solana/web3.js";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import fs from "fs";
import os from "os";
import path from "path";

/**
 * Helper script to create Devnet test stablecoin mints (mock USDC / USDT)
 * and mint initial test balances to your deployer wallet for live demos.
 *
 * Run via (bash/WSL): NODE_PATH=./app/node_modules pnpm --dir app exec tsx ../scripts/setup-devnet-mints.ts
 * Run via (PowerShell): $env:NODE_PATH=(Resolve-Path app/node_modules).Path; pnpm --dir app exec tsx ../scripts/setup-devnet-mints.ts
 */
async function main() {
  const keypairPath =
    process.env.SOLANA_KEYPAIR_PATH ??
    path.join(os.homedir(), ".config", "solana", "id.json");
  const secret = JSON.parse(fs.readFileSync(keypairPath, "utf-8")) as number[];
  const payer = Keypair.fromSecretKey(Uint8Array.from(secret));

  const rpcUrl =
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
  const connection = new Connection(rpcUrl, "confirmed");

  console.log("Deployer wallet:", payer.publicKey.toBase58());
  const balance = await connection.getBalance(payer.publicKey);
  console.log("Devnet SOL balance:", balance / 1e9, "SOL");

  if (balance < 0.1 * 1e9) {
    console.error(
      "Need at least 0.1 Devnet SOL. Get free Devnet SOL at https://faucet.solana.com"
    );
    process.exit(1);
  }

  for (const symbol of ["MockUSDC", "MockUSDT"]) {
    const mint = await createMint(connection, payer, payer.publicKey, null, 6);
    const ata = await getOrCreateAssociatedTokenAccount(
      connection,
      payer,
      mint,
      payer.publicKey
    );
    await mintTo(connection, payer, mint, ata.address, payer, 10_000 * 1_000_000);
    console.log(`${symbol} Mint: ${mint.toBase58()} (minted 10,000 tokens to ${ata.address.toBase58()})`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

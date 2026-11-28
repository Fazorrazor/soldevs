import { NextRequest, NextResponse } from "next/server";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import fs from "fs";
import os from "os";
import path from "path";
import { z } from "zod";
import { DEVNET_STABLECOINS, SOLANA_RPC_URL } from "@/lib/solana/constants";

const FaucetRequestSchema = z.object({
  walletAddress: z.string().min(32).max(44),
  symbol: z.enum(["USDC", "USDT"]).default("USDC"),
  amount: z.number().positive().max(1_000).default(500),
});

function loadMintAuthority(): Keypair {
  const envKey = process.env.SWEEPER_PRIVATE_KEY?.trim();
  if (envKey) {
    if (envKey.startsWith("[")) {
      return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(envKey)));
    }
    // Support hex or base64 encoded 64-byte secret key
    const buf = Buffer.from(envKey, "base64");
    if (buf.length === 64) {
      return Keypair.fromSecretKey(Uint8Array.from(buf));
    }
  }

  const candidatePaths = [
    process.env.SOLANA_KEYPAIR_PATH,
    path.join(os.homedir(), ".config", "solana", "id.json"),
    "\\\\wsl.localhost\\Ubuntu\\home\\fazorrazor\\.config\\solana\\id.json",
  ].filter(Boolean) as string[];

  for (const filePath of candidatePaths) {
    if (fs.existsSync(filePath)) {
      const raw = JSON.parse(fs.readFileSync(filePath, "utf-8")) as number[];
      return Keypair.fromSecretKey(Uint8Array.from(raw));
    }
  }

  throw new Error(
    "Mint authority keypair not configured. Set SWEEPER_PRIVATE_KEY or SOLANA_KEYPAIR_PATH."
  );
}

/**
 * Devnet-only test stablecoin faucet so judges and users can mint MockUSDC or
 * MockUSDT directly to their connected Phantom/Solflare wallet in 1 click.
 */
export async function POST(req: NextRequest) {
  if (process.env.NEXT_PUBLIC_SOLANA_CLUSTER === "mainnet-beta") {
    return NextResponse.json(
      { error: "Faucet is disabled on mainnet-beta" },
      { status: 403 }
    );
  }

  try {
    const parsed = FaucetRequestSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { walletAddress, symbol, amount } = parsed.data;
    const recipient = new PublicKey(walletAddress);
    const stablecoin = DEVNET_STABLECOINS.find((c) => c.symbol === symbol);
    if (!stablecoin) {
      return NextResponse.json(
        { error: `Unsupported faucet stablecoin: ${symbol}` },
        { status: 400 }
      );
    }

    const payer = loadMintAuthority();
    const connection = new Connection(SOLANA_RPC_URL, "confirmed");
    const mint = new PublicKey(stablecoin.mint);

    const ata = await getOrCreateAssociatedTokenAccount(
      connection,
      payer,
      mint,
      recipient
    );

    const amountBaseUnits = BigInt(
      Math.round(amount * 10 ** stablecoin.decimals)
    );
    const signature = await mintTo(
      connection,
      payer,
      mint,
      ata.address,
      payer,
      amountBaseUnits
    );

    return NextResponse.json({
      minted: amount,
      symbol,
      mint: mint.toBase58(),
      tokenAccount: ata.address.toBase58(),
      signature,
      explorerUrl: `https://explorer.solana.com/tx/${signature}?cluster=devnet`,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: "Failed to mint Devnet test stablecoins",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}

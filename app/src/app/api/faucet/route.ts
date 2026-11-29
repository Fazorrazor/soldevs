import { NextRequest, NextResponse } from "next/server";
import { metric } from "@vercel/functions";
import {
  Connection,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { z } from "zod";
import { DEVNET_STABLECOINS, SOLANA_RPC_URL } from "@/lib/solana/constants";
import { loadOptionalSweeperKeypair } from "@/lib/solana/sweeper";

const FaucetRequestSchema = z.object({
  walletAddress: z.string().min(32).max(44),
  symbol: z.enum(["USDC", "USDT", "SOL"]).default("USDC"),
  amount: z.number().positive().max(1_000).default(500),
});

const MIN_GAS_SOL = 0.02;
const TOPUP_GAS_SOL = 0.05;

/**
 * Devnet-only test faucet:
 * - Mints 500 MockUSDC or MockUSDT straight to the connected wallet.
 * - If the wallet has < 0.02 Devnet SOL (e.g. a brand-new Phantom account),
 *   automatically tops up 0.05 Devnet SOL for network/account setup fees so
 *   onboarding never fails with "Not enough SOL".
 * - Also supports `symbol: "SOL"` for a direct 0.05 SOL gas top-up.
 */
export async function POST(req: NextRequest) {
  const startedAt = performance.now();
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
    const payer = loadOptionalSweeperKeypair();
    if (!payer) {
      return NextResponse.json(
        { error: "Devnet faucet authority is not configured on this server." },
        { status: 500 }
      );
    }

    const connection = new Connection(SOLANA_RPC_URL, "confirmed");

    // Helper: top up 0.05 Devnet SOL if wallet lacks gas
    let gasSignature: string | null = null;
    let gasAddedSol = 0;
    const currentSol = (await connection.getBalance(recipient)) / LAMPORTS_PER_SOL;
    if (symbol === "SOL" || currentSol < MIN_GAS_SOL) {
      const payerSol =
        (await connection.getBalance(payer.publicKey)) / LAMPORTS_PER_SOL;
      if (payerSol > 0.25) {
        const gasTx = new Transaction().add(
          SystemProgram.transfer({
            fromPubkey: payer.publicKey,
            toPubkey: recipient,
            lamports: Math.round(TOPUP_GAS_SOL * LAMPORTS_PER_SOL),
          })
        );
        gasSignature = await sendAndConfirmTransaction(connection, gasTx, [payer]);
        gasAddedSol = TOPUP_GAS_SOL;
      }
    }

    if (symbol === "SOL") {
      if (!gasSignature) {
        return NextResponse.json(
          { error: "Devnet gas faucet is temporarily low on SOL." },
          { status: 503 }
        );
      }
      metric("faucet.requests", 1, { outcome: "success", symbol: "SOL" });
      metric("faucet.duration_ms", performance.now() - startedAt, {
        outcome: "success",
      });
      return NextResponse.json({
        minted: gasAddedSol,
        symbol: "SOL",
        signature: gasSignature,
        gasAddedSol,
        explorerUrl: `https://explorer.solana.com/tx/${gasSignature}?cluster=devnet`,
      });
    }

    const stablecoin = DEVNET_STABLECOINS.find((c) => c.symbol === symbol);
    if (!stablecoin) {
      return NextResponse.json(
        { error: `Unsupported faucet stablecoin: ${symbol}` },
        { status: 400 }
      );
    }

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

    metric("faucet.requests", 1, { outcome: "success", symbol });
    metric("faucet.duration_ms", performance.now() - startedAt, {
      outcome: "success",
    });

    return NextResponse.json({
      minted: amount,
      symbol,
      mint: mint.toBase58(),
      tokenAccount: ata.address.toBase58(),
      signature,
      gasAddedSol,
      gasSignature,
      explorerUrl: `https://explorer.solana.com/tx/${signature}?cluster=devnet`,
    });
  } catch (error) {
    metric("faucet.requests", 1, { outcome: "error" });
    metric("faucet.duration_ms", performance.now() - startedAt, {
      outcome: "error",
    });
    return NextResponse.json(
      {
        error: "Failed to add Devnet test funds",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}

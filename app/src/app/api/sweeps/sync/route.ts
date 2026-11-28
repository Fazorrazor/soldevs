import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { metric } from "@vercel/functions";
import {
  Connection,
  PublicKey,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { z } from "zod";
import {
  AUTOSAVE_PROGRAM_ID,
  DEVNET_STABLECOINS,
  SOLANA_RPC_URL,
  deriveProcessedTxPda,
  deriveVaultPda,
} from "@/lib/solana/constants";
import {
  buildAutoSweepTx,
  detectTokenProgramForMint,
  fetchVaultConfig,
} from "@/lib/solana/client";
import { fetchSolUsdPrice } from "@/lib/solana/pricing";
import { loadOptionalSweeperKeypair } from "@/lib/solana/sweeper";
import { getSupabaseServerClient } from "@/lib/supabase";

const MIN_NATIVE_SOL_TRIGGER = 0.001;

const SyncRequestSchema = z.object({
  walletAddress: z.string().min(32).max(44),
  lookbackMinutes: z.number().min(1).max(60).default(15),
});

/**
 * Replay-safe auto-sweep reconciler for external wallet transfers.
 * Scans the connected wallet's recent confirmed Devnet transactions (within
 * `lookbackMinutes`), skips anything already processed onchain (`ProcessedTx` PDA)
 * or touching our own program/swap pool, and executes `auto_sweep` with live
 * Jupiter/Coinbase SOL/USD pricing. Guarantees instant auto-saving even when
 * Helius Devnet webhook delivery is delayed or dropped.
 */
export async function POST(req: NextRequest) {
  const startedAt = performance.now();
  try {
    const parsed = SyncRequestSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Valid walletAddress is required" },
        { status: 400 }
      );
    }

    const { walletAddress, lookbackMinutes } = parsed.data;
    const ownerPk = new PublicKey(walletAddress);
    const connection = new Connection(SOLANA_RPC_URL, "confirmed");
    const sweeper = loadOptionalSweeperKeypair();

    if (!sweeper) {
      metric("sweeps_sync.requests", 1, { outcome: "no_sweeper" });
      return NextResponse.json({ swept: [], skippedReason: "no_sweeper" });
    }

    const vault = await fetchVaultConfig(connection, ownerPk);
    if (!vault || vault.isPaused) {
      return NextResponse.json({
        swept: [],
        skippedReason: !vault ? "no_vault" : "vault_paused",
      });
    }

    if (
      !sweeper.publicKey.equals(vault.sweeperAuthority) &&
      !sweeper.publicKey.equals(vault.owner)
    ) {
      return NextResponse.json({
        swept: [],
        skippedReason: "unauthorized_sweeper",
      });
    }

    const [vaultPda] = deriveVaultPda(ownerPk);
    const targetMint = vault.targetStablecoinMint;
    const targetStablecoin =
      DEVNET_STABLECOINS.find((c) => c.mint === targetMint.toBase58())
        ?.symbol ?? "USDC";
    const sweeperAddr = sweeper.publicKey.toBase58();
    const programIdStr = AUTOSAVE_PROGRAM_ID.toBase58();
    const cutoffSec = Math.floor(Date.now() / 1000) - lookbackMinutes * 60;

    const sigInfos = await connection.getSignaturesForAddress(ownerPk, {
      limit: 8,
    });
    const recentValid = sigInfos.filter(
      (s) => !s.err && (!s.blockTime || s.blockTime >= cutoffSec)
    );

    if (recentValid.length === 0) {
      metric("sweeps_sync.requests", 1, { outcome: "noop" });
      return NextResponse.json({ swept: [] });
    }

    const supabase = getSupabaseServerClient();
    const existingSet = new Set<string>();
    if (supabase) {
      const { data: existingRows } = await supabase
        .from("detected_sweeps")
        .select("source_signature, status")
        .eq("wallet_address", walletAddress)
        .in(
          "source_signature",
          recentValid.map((s) => s.signature)
        );
      for (const row of existingRows ?? []) {
        if (row.status === "swept" || row.status === "blocked") {
          existingSet.add(row.source_signature);
        }
      }
    }

    const { decimals } = await detectTokenProgramForMint(connection, targetMint);
    let cachedSolPrice: { priceUsd: number; source: string } | null = null;
    const sweptResults = [];

    // Process oldest-first so chronological ordering stays clean
    for (const sigInfo of [...recentValid].reverse()) {
      const signature = sigInfo.signature;
      if (existingSet.has(signature)) continue;

      const txHash = createHash("sha256").update(signature).digest();
      const [processedTxPda] = deriveProcessedTxPda(vaultPda, txHash);

      // Onchain replay protection check before parsing full tx
      const alreadyProcessed = await connection.getAccountInfo(processedTxPda);
      if (alreadyProcessed) continue;

      const parsedTx = await connection.getParsedTransaction(signature, {
        commitment: "confirmed",
        maxSupportedTransactionVersion: 0,
      });
      if (!parsedTx || parsedTx.meta?.err) continue;

      const ixs = parsedTx.transaction.message.instructions;

      // Skip any transaction that invoked our own autosave_vault program
      const touchesSelfProgram = ixs.some(
        (ix) => ix.programId.toBase58() === programIdStr
      );
      if (touchesSelfProgram) continue;

      // Skip transactions initiated by another fee payer (e.g., incoming deposits/faucet)
      const feePayer =
        parsedTx.transaction.message.accountKeys[0]?.pubkey?.toBase58();
      if (feePayer !== walletAddress) continue;

      // Skip in-app SOL Send & Save swap pool transfers
      const sendsToSwapPool = ixs.some(
        (ix) =>
          "parsed" in ix &&
          ix.program === "system" &&
          ix.parsed?.type === "transfer" &&
          ix.parsed?.info?.source === walletAddress &&
          ix.parsed?.info?.destination === sweeperAddr
      );
      if (sendsToSwapPool) continue;

      // Detect outgoing native SOL transfer
      let outgoingSolLamports = 0;
      for (const ix of ixs) {
        if (
          "parsed" in ix &&
          ix.program === "system" &&
          ix.parsed?.type === "transfer" &&
          ix.parsed?.info?.source === walletAddress &&
          ix.parsed?.info?.destination !== walletAddress
        ) {
          outgoingSolLamports += Number(ix.parsed?.info?.lamports ?? 0);
        }
      }

      // Detect outgoing SPL token transfer
      let outgoingTokenAmount = 0;
      let outgoingTokenMint: string | null = null;
      if (outgoingSolLamports / 1e9 < MIN_NATIVE_SOL_TRIGGER) {
        for (const ix of ixs) {
          if (
            "parsed" in ix &&
            (ix.program === "spl-token" || ix.program === "spl-token-2022") &&
            (ix.parsed?.type === "transfer" ||
              ix.parsed?.type === "transferChecked") &&
            ix.parsed?.info?.authority === walletAddress
          ) {
            const uiAmt =
              Number(ix.parsed?.info?.tokenAmount?.uiAmount ?? 0) ||
              Number(ix.parsed?.info?.amount ?? 0) / 10 ** decimals;
            if (uiAmt > 0) {
              outgoingTokenAmount += uiAmt;
              outgoingTokenMint = ix.parsed?.info?.mint ?? targetMint.toBase58();
            }
          }
        }
      }

      const solAmount = outgoingSolLamports / 1e9;
      const isSol = solAmount >= MIN_NATIVE_SOL_TRIGGER;
      if (!isSol && outgoingTokenAmount <= 0) continue;

      let referenceUsdAmount = outgoingTokenAmount;
      let sourceAmount = outgoingTokenAmount;
      let priceUsd: number | null = null;

      if (isSol) {
        if (!cachedSolPrice) {
          cachedSolPrice = await fetchSolUsdPrice();
        }
        priceUsd = cachedSolPrice.priceUsd;
        sourceAmount = solAmount;
        referenceUsdAmount = Number((solAmount * priceUsd).toFixed(6));
      }

      const savedAmount = (referenceUsdAmount * vault.savingsBps) / 10_000;
      const referenceBaseUnits = BigInt(
        Math.round(referenceUsdAmount * 10 ** decimals)
      );
      if (referenceBaseUnits <= 0n) continue;

      let status: "swept" | "failed" = "swept";
      let sweepSignature: string | null = null;
      let errorMessage: string | null = null;

      try {
        const sweepTx = await buildAutoSweepTx(connection, {
          sweeper: sweeper.publicKey,
          owner: ownerPk,
          stablecoinMint: targetMint,
          referenceTxAmountBaseUnits: referenceBaseUnits,
          txHash,
        });
        sweepSignature = await sendAndConfirmTransaction(connection, sweepTx, [
          sweeper,
        ]);
      } catch (err) {
        status = "failed";
        const rawErr = err instanceof Error ? err.message : String(err);
        errorMessage = rawErr.includes("insufficient funds")
          ? `Not enough ${targetStablecoin} balance or allowance to auto-save $${savedAmount.toFixed(2)} ${targetStablecoin}.`
          : rawErr;
      }

      if (supabase) {
        await supabase.from("detected_sweeps").upsert(
          {
            wallet_address: walletAddress,
            vault_pda: vaultPda.toBase58(),
            source_signature: signature,
            tx_hash_hex: txHash.toString("hex"),
            processed_tx_pda: processedTxPda.toBase58(),
            source_asset: isSol ? "SOL" : (outgoingTokenMint ?? targetStablecoin),
            reference_amount: sourceAmount,
            savings_bps: vault.savingsBps,
            saved_amount: savedAmount,
            target_stablecoin: targetStablecoin,
            mode: "auto_sweep",
            status,
            sweep_signature: sweepSignature,
            error_message: errorMessage,
          },
          { onConflict: "source_signature" }
        );

        await supabase.from("alerts").insert({
          wallet_address: walletAddress,
          severity: status === "swept" ? "info" : "critical",
          title:
            status === "swept"
              ? `Auto-saved $${savedAmount.toFixed(2)} ${targetStablecoin}`
              : "Auto-save could not complete",
          message:
            status === "swept"
              ? isSol && priceUsd
                ? `Detected ${sourceAmount.toFixed(4)} SOL (~$${referenceUsdAmount.toFixed(2)} at $${priceUsd.toFixed(2)}/SOL) and saved $${savedAmount.toFixed(2)} ${targetStablecoin}.`
                : `Detected ${sourceAmount.toFixed(2)} ${targetStablecoin} transfer and saved $${savedAmount.toFixed(2)} ${targetStablecoin}.`
              : (errorMessage ?? "Auto-save failed"),
          tx_signature: sweepSignature ?? signature,
        });
      }

      sweptResults.push({
        sourceSignature: signature,
        sweepSignature,
        asset: isSol ? "SOL" : targetStablecoin,
        sourceAmount,
        priceUsd,
        savedAmount,
        targetStablecoin,
        status,
        errorMessage,
      });
    }

    metric("sweeps_sync.requests", 1, { outcome: "success" });
    metric("sweeps_sync.swept_count", sweptResults.length);
    metric("sweeps_sync.duration_ms", performance.now() - startedAt, {
      outcome: "success",
    });

    return NextResponse.json({
      swept: sweptResults,
      checked: recentValid.length,
    });
  } catch (error) {
    metric("sweeps_sync.requests", 1, { outcome: "error" });
    metric("sweeps_sync.duration_ms", performance.now() - startedAt, {
      outcome: "error",
    });
    return NextResponse.json(
      {
        error: "Auto-sweep sync failed",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}

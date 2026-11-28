import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { metric } from "@vercel/functions";
import {
  Connection,
  Keypair,
  PublicKey,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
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
import { getSupabaseServerClient } from "@/lib/supabase";

interface HeliusInstructionLike {
  programId?: string;
  innerInstructions?: Array<{ programId?: string }>;
}

function invokesAutosaveProgram(tx: {
  instructions?: HeliusInstructionLike[];
}): boolean {
  const programId = AUTOSAVE_PROGRAM_ID.toBase58();
  if (!Array.isArray(tx?.instructions)) return false;
  return tx.instructions.some(
    (ix) =>
      ix?.programId === programId ||
      (Array.isArray(ix?.innerInstructions) &&
        ix.innerInstructions.some((inner) => inner?.programId === programId))
  );
}

function loadOptionalSweeperKeypair(): Keypair | null {
  const raw = process.env.SWEEPER_PRIVATE_KEY?.trim();
  if (!raw) return null;
  try {
    if (raw.startsWith("[")) {
      return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
    }
    const buf = Buffer.from(raw, "base64");
    if (buf.length === 64) {
      return Keypair.fromSecretKey(Uint8Array.from(buf));
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Helius Enhanced Transaction Webhook receiver.
 * 1. Detects external outgoing transfers from a watched wallet (skipping self-program txs).
 * 2. Reads the user's live onchain `VaultConfig` PDA to get their savings % & target stablecoin.
 * 3. If `SWEEPER_PRIVATE_KEY` is configured and matches the vault's sweeper authority,
 *    automatically executes the replay-protected `auto_sweep` instruction on Solana.
 * 4. Persists the sweep event to Supabase (`detected_sweeps`) and logs any persistence errors.
 */
export async function POST(req: NextRequest) {
  const startedAt = performance.now();
  try {
    const webhookSecret = process.env.HELIUS_WEBHOOK_SECRET?.trim();
    if (webhookSecret) {
      const authHeader = req.headers.get("authorization");
      if (authHeader !== webhookSecret) {
        metric("helius_webhook.requests", 1, { outcome: "unauthorized" });
        metric("helius_webhook.duration_ms", performance.now() - startedAt, {
          outcome: "unauthorized",
        });
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
    }

    const payload = await req.json();
    const events = Array.isArray(payload) ? payload : [payload];
    const connection = new Connection(SOLANA_RPC_URL, "confirmed");
    const sweeper = loadOptionalSweeperKeypair();
    const supabase = getSupabaseServerClient();
    const results = [];

    for (const tx of events) {
      const signature: string | undefined = tx?.signature;
      const feePayer: string | undefined = tx?.feePayer;
      const nativeTransfers = Array.isArray(tx?.nativeTransfers)
        ? tx.nativeTransfers
        : [];
      const tokenTransfers = Array.isArray(tx?.tokenTransfers)
        ? tx.tokenTransfers
        : [];

      if (!signature || !feePayer) continue;

      // Skip transactions that already invoked our own autosave_vault program
      // (prevents double-saving on split_send or recursive auto_sweep loops).
      if (invokesAutosaveProgram(tx)) continue;

      const outgoingToken = tokenTransfers.find(
        (t: { fromUserAccount?: string; tokenAmount?: number }) =>
          t.fromUserAccount === feePayer && (t.tokenAmount ?? 0) > 0
      );
      const outgoingNative = nativeTransfers.find(
        (t: { fromUserAccount?: string; amount?: number }) =>
          t.fromUserAccount === feePayer && (t.amount ?? 0) > 0
      );

      if (!outgoingToken && !outgoingNative) continue;

      const ownerPubkey = new PublicKey(feePayer);
      const [vaultPda] = deriveVaultPda(ownerPubkey);
      const txHash = createHash("sha256").update(signature).digest();
      const [processedTxPda] = deriveProcessedTxPda(vaultPda, txHash);

      const vault = await fetchVaultConfig(connection, ownerPubkey);
      const savingsBps = vault?.savingsBps ?? Number(tx?.savingsBps ?? 500);
      const targetMint =
        vault?.targetStablecoinMint ?? new PublicKey(DEVNET_STABLECOINS[0].mint);
      const targetStablecoin =
        DEVNET_STABLECOINS.find((c) => c.mint === targetMint.toBase58())
          ?.symbol ?? "USDC";

      const referenceAmount = outgoingToken
        ? Number(outgoingToken.tokenAmount)
        : Number(outgoingNative.amount) / 1e9;
      const savedAmount = (referenceAmount * savingsBps) / 10_000;

      let status: "pending" | "swept" | "failed" | "blocked" = "pending";
      let sweepSignature: string | null = null;
      let errorMessage: string | null = null;

      if (vault?.isPaused) {
        status = "blocked";
        errorMessage = "Vault is paused by owner";
      } else if (
        vault &&
        sweeper &&
        (sweeper.publicKey.equals(vault.sweeperAuthority) ||
          sweeper.publicKey.equals(vault.owner))
      ) {
        try {
          const { decimals } = await detectTokenProgramForMint(
            connection,
            targetMint
          );
          const referenceBaseUnits = BigInt(
            Math.round(referenceAmount * 10 ** decimals)
          );
          if (referenceBaseUnits > 0n) {
            const sweepTx = await buildAutoSweepTx(connection, {
              sweeper: sweeper.publicKey,
              owner: ownerPubkey,
              stablecoinMint: targetMint,
              referenceTxAmountBaseUnits: referenceBaseUnits,
              txHash,
            });
            sweepSignature = await sendAndConfirmTransaction(
              connection,
              sweepTx,
              [sweeper]
            );
            status = "swept";
          }
        } catch (err) {
          status = "failed";
          errorMessage = err instanceof Error ? err.message : String(err);
        }
      }

      let persisted = false;
      let dbError: string | null = null;

      if (supabase) {
        const { error: upsertError } = await supabase
          .from("detected_sweeps")
          .upsert(
            {
              wallet_address: feePayer,
              vault_pda: vaultPda.toBase58(),
              source_signature: signature,
              tx_hash_hex: txHash.toString("hex"),
              processed_tx_pda: processedTxPda.toBase58(),
              source_asset: outgoingToken ? outgoingToken.mint : "SOL",
              reference_amount: referenceAmount,
              savings_bps: savingsBps,
              saved_amount: savedAmount,
              target_stablecoin: targetStablecoin,
              mode: "auto_sweep",
              status,
              sweep_signature: sweepSignature,
              error_message: errorMessage,
            },
            { onConflict: "source_signature" }
          );

        if (upsertError) {
          dbError = upsertError.message;
          console.error(
            "[helius-webhook] Failed to persist detected_sweep:",
            upsertError.message
          );
        } else {
          persisted = true;
          if (status === "swept" || status === "blocked" || status === "failed") {
            const severity =
              status === "swept"
                ? "info"
                : status === "blocked"
                  ? "warning"
                  : "critical";
            const alertTitle =
              status === "swept"
                ? `Auto-saved ${savedAmount.toFixed(2)} ${targetStablecoin}`
                : status === "blocked"
                  ? "Auto-sweep skipped (vault paused)"
                  : "Auto-sweep failed";
            const alertMessage =
              status === "swept"
                ? `Detected outgoing transfer (${referenceAmount.toFixed(4)} ${outgoingToken ? targetStablecoin : "SOL"}) and swept ${savedAmount.toFixed(2)} ${targetStablecoin} into your Vault PDA.`
                : errorMessage ?? `Auto-sweep status: ${status}`;
            const { error: alertError } = await supabase.from("alerts").insert({
              wallet_address: feePayer,
              severity,
              title: alertTitle,
              message: alertMessage,
              tx_signature: sweepSignature ?? signature,
            });
            if (alertError) {
              console.error(
                "[helius-webhook] Failed to persist alert:",
                alertError.message
              );
            }
          }
        }
      }

      results.push({
        signature,
        owner: feePayer,
        vaultPda: vaultPda.toBase58(),
        processedTxPda: processedTxPda.toBase58(),
        txHashHex: txHash.toString("hex"),
        asset: outgoingToken ? outgoingToken.mint : "SOL",
        targetStablecoin,
        referenceAmount,
        savingsBps,
        savedAmount,
        status,
        sweepSignature,
        errorMessage,
        persisted,
        dbError,
      });
    }

    metric("helius_webhook.requests", 1, { outcome: "success" });
    metric("helius_webhook.events_detected", results.length);
    metric("helius_webhook.duration_ms", performance.now() - startedAt, {
      outcome: "success",
    });

    return NextResponse.json({ detected: results.length, sweeps: results });
  } catch (error) {
    metric("helius_webhook.requests", 1, { outcome: "error" });
    metric("helius_webhook.duration_ms", performance.now() - startedAt, {
      outcome: "error",
    });
    return NextResponse.json(
      {
        error: "Failed to process Helius webhook",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 400 }
    );
  }
}

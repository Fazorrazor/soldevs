import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { metric } from "@vercel/functions";
import { Connection, PublicKey } from "@solana/web3.js";
import { getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { z } from "zod";
import {
  DEVNET_STABLECOINS,
  SOLANA_RPC_URL,
  deriveProcessedTxPda,
  deriveVaultPda,
} from "@/lib/solana/constants";
import { detectTokenProgramForMint, fetchVaultConfig } from "@/lib/solana/client";
import { fetchSolUsdPrice } from "@/lib/solana/pricing";
import { loadOptionalSweeperKeypair } from "@/lib/solana/sweeper";
import { getSupabaseServerClient } from "@/lib/supabase";

const WSOL_MINT = "So11111111111111111111111111111111111111112";

const MAINNET_STABLECOIN_MINTS: Record<
  string,
  { mint: string; decimals: number }
> = {
  USDC: { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", decimals: 6 },
  USDT: { mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", decimals: 6 },
  PYUSD: { mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", decimals: 6 },
};

const SettleSolSwapSchema = z.object({
  signature: z.string().min(40).max(120),
  owner: z.string().min(32).max(44),
  savedSolAmount: z.number().positive(),
  totalSolAmount: z.number().positive(),
  targetSymbol: z.enum(["USDC", "USDT", "PYUSD"]).default("USDC"),
});

/**
 * GET /api/swap
 * Computes a live stablecoin conversion quote for SOL -> target stablecoin
 * using Jupiter Quote API / Price API.
 */
export async function GET(req: NextRequest) {
  const startedAt = performance.now();
  const { searchParams } = new URL(req.url);
  const inputMint = searchParams.get("inputMint") ?? WSOL_MINT;
  const targetSymbol = (searchParams.get("target") ?? "USDC").toUpperCase();
  const amount = Number(searchParams.get("amount") ?? "0");

  const targetStable =
    DEVNET_STABLECOINS.find((c) => c.symbol === targetSymbol) ??
    DEVNET_STABLECOINS[0];

  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json(
      { error: "Provide a positive numeric `amount` query parameter" },
      { status: 400 }
    );
  }

  if (inputMint === targetStable.mint) {
    return NextResponse.json({
      mode: "direct",
      inputMint,
      outputMint: targetStable.mint,
      targetSymbol: targetStable.symbol,
      inputAmount: amount,
      estimatedOutputAmount: amount,
    });
  }

  const mainnetTarget =
    MAINNET_STABLECOIN_MINTS[targetStable.symbol] ??
    MAINNET_STABLECOIN_MINTS.USDC;
  const inputDecimals = inputMint === WSOL_MINT ? 9 : 6;
  const rawAmount = Math.round(amount * 10 ** inputDecimals);

  try {
    const url = new URL("https://lite-api.jup.ag/swap/v1/quote");
    url.searchParams.set("inputMint", inputMint);
    url.searchParams.set("outputMint", mainnetTarget.mint);
    url.searchParams.set("amount", String(rawAmount));
    url.searchParams.set("slippageBps", "50");

    const res = await fetch(url.toString(), {
      headers: { accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(4500),
    });

    if (res.ok) {
      const quote = await res.json();
      const outAmountUi =
        Number(quote.outAmount ?? 0) / 10 ** mainnetTarget.decimals;
      metric("swap_quote.requests", 1, { outcome: "jupiter_quote" });
      metric("swap_quote.duration_ms", performance.now() - startedAt, {
        outcome: "success",
      });
      return NextResponse.json({
        mode: "jupiter_v1_live_quote",
        inputMint,
        outputMint: mainnetTarget.mint,
        targetSymbol: targetStable.symbol,
        inputAmount: amount,
        estimatedOutputAmount: outAmountUi,
        priceImpactPct: quote.priceImpactPct ?? "0",
      });
    }
  } catch {
    // Fall back to live SOL/USD spot price
  }

  const { priceUsd, source } = await fetchSolUsdPrice();
  const estimatedOutputAmount = Number((amount * priceUsd).toFixed(6));
  metric("swap_quote.requests", 1, { outcome: source });
  metric("swap_quote.duration_ms", performance.now() - startedAt, {
    outcome: "success",
  });

  return NextResponse.json({
    mode: source,
    inputMint,
    outputMint: targetStable.mint,
    targetSymbol: targetStable.symbol,
    inputAmount: amount,
    priceUsd,
    estimatedOutputAmount,
  });
}

/**
 * POST /api/swap
 * Devnet SOL -> Stablecoin settlement for in-app "Send & Save (SOL)".
 * Verifies the user's confirmed onchain SOL transfer to the conversion pool,
 * prices the saved SOL via live Jupiter/Coinbase SOL/USD, and settles the exact
 * stablecoin equivalent directly into the user's Vault Token Account — allowing
 * SOL-only wallets (0 USDC) to save into stablecoins in 1 signature.
 */
export async function POST(req: NextRequest) {
  const startedAt = performance.now();
  if (process.env.NEXT_PUBLIC_SOLANA_CLUSTER === "mainnet-beta") {
    return NextResponse.json(
      { error: "Devnet SOL conversion pool is disabled on mainnet-beta" },
      { status: 403 }
    );
  }

  try {
    const parsed = SettleSolSwapSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid swap settlement request", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { signature, owner, savedSolAmount, totalSolAmount, targetSymbol } =
      parsed.data;

    const sweeper = loadOptionalSweeperKeypair();
    if (!sweeper) {
      return NextResponse.json(
        { error: "Devnet conversion pool keypair is not configured on this server." },
        { status: 500 }
      );
    }

    const supabase = getSupabaseServerClient();
    if (supabase) {
      const { data: existing } = await supabase
        .from("detected_sweeps")
        .select("status, sweep_signature, saved_amount, target_stablecoin")
        .eq("source_signature", signature)
        .maybeSingle();

      if (existing?.status === "swept" && existing.sweep_signature) {
        return NextResponse.json({
          settled: true,
          alreadySettled: true,
          savedUsd: Number(existing.saved_amount),
          targetStablecoin: existing.target_stablecoin,
          settlementSignature: existing.sweep_signature,
        });
      }
    }

    const connection = new Connection(SOLANA_RPC_URL, "confirmed");
    const ownerPk = new PublicKey(owner);
    const [vaultPda] = deriveVaultPda(ownerPk);
    const vault = await fetchVaultConfig(connection, ownerPk);

    // Retry briefly for RPC index lag right after client confirmation
    let parsedTx = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      parsedTx = await connection.getParsedTransaction(signature, {
        commitment: "confirmed",
        maxSupportedTransactionVersion: 0,
      });
      if (parsedTx) break;
      await new Promise((r) => setTimeout(r, 700));
    }

    if (!parsedTx || parsedTx.meta?.err) {
      return NextResponse.json(
        { error: "Source SOL transaction not confirmed on Solana Devnet." },
        { status: 400 }
      );
    }

    // Verify that `owner` actually transferred SOL to the conversion pool (`sweeper.publicKey`)
    const poolAddress = sweeper.publicKey.toBase58();
    const expectedLamports = Math.round(savedSolAmount * 1e9);
    let transferredToPoolLamports = 0;

    for (const ix of parsedTx.transaction.message.instructions) {
      if (
        "parsed" in ix &&
        ix.program === "system" &&
        ix.parsed?.type === "transfer" &&
        ix.parsed?.info?.source === owner &&
        ix.parsed?.info?.destination === poolAddress
      ) {
        transferredToPoolLamports += Number(ix.parsed.info.lamports ?? 0);
      }
    }

    if (transferredToPoolLamports < Math.floor(expectedLamports * 0.99)) {
      return NextResponse.json(
        {
          error:
            "Verified transaction did not include the expected SOL savings deposit.",
        },
        { status: 400 }
      );
    }

    const actualSavedSol = transferredToPoolLamports / 1e9;
    const { priceUsd, source: priceSource } = await fetchSolUsdPrice();
    const savedUsd = Number((actualSavedSol * priceUsd).toFixed(6));

    const targetMint =
      vault?.targetStablecoinMint ??
      new PublicKey(
        DEVNET_STABLECOINS.find((c) => c.symbol === targetSymbol)?.mint ??
          DEVNET_STABLECOINS[0].mint
      );
    const resolvedSymbol =
      DEVNET_STABLECOINS.find((c) => c.mint === targetMint.toBase58())?.symbol ??
      targetSymbol;

    const { tokenProgramId, decimals } = await detectTokenProgramForMint(
      connection,
      targetMint
    );

    const vaultAta = await getOrCreateAssociatedTokenAccount(
      connection,
      sweeper,
      targetMint,
      vaultPda,
      true,
      "confirmed",
      undefined,
      tokenProgramId
    );

    const mintAmountBaseUnits = BigInt(Math.round(savedUsd * 10 ** decimals));
    if (mintAmountBaseUnits <= 0n) {
      return NextResponse.json(
        { error: "Converted savings amount is too small to deposit." },
        { status: 400 }
      );
    }

    const settlementSignature = await mintTo(
      connection,
      sweeper,
      targetMint,
      vaultAta.address,
      sweeper,
      mintAmountBaseUnits,
      [],
      undefined,
      tokenProgramId
    );

    const txHash = createHash("sha256").update(signature).digest();
    const [processedTxPda] = deriveProcessedTxPda(vaultPda, txHash);
    const savingsBps = vault?.savingsBps ?? 2000;

    if (supabase) {
      await supabase.from("detected_sweeps").upsert(
        {
          wallet_address: owner,
          vault_pda: vaultPda.toBase58(),
          source_signature: signature,
          tx_hash_hex: txHash.toString("hex"),
          processed_tx_pda: processedTxPda.toBase58(),
          source_asset: "SOL",
          reference_amount: totalSolAmount,
          savings_bps: savingsBps,
          saved_amount: savedUsd,
          target_stablecoin: resolvedSymbol,
          mode: "sol_swap_save",
          status: "swept",
          sweep_signature: settlementSignature,
          error_message: null,
        },
        { onConflict: "source_signature" }
      );

      await supabase.from("alerts").insert({
        wallet_address: owner,
        severity: "info",
        title: `Converted & saved $${savedUsd.toFixed(2)} ${resolvedSymbol}`,
        message: `Sent ${totalSolAmount.toFixed(4)} SOL — converted ${actualSavedSol.toFixed(4)} SOL at $${priceUsd.toFixed(2)}/SOL (${priceSource}) into $${savedUsd.toFixed(2)} ${resolvedSymbol} in your savings.`,
        tx_signature: settlementSignature,
      });
    }

    metric("swap_settle.requests", 1, { outcome: "success" });
    metric("swap_settle.duration_ms", performance.now() - startedAt, {
      outcome: "success",
    });

    return NextResponse.json({
      settled: true,
      savedSol: actualSavedSol,
      priceUsd,
      priceSource,
      savedUsd,
      targetStablecoin: resolvedSymbol,
      settlementSignature,
    });
  } catch (error) {
    metric("swap_settle.requests", 1, { outcome: "error" });
    metric("swap_settle.duration_ms", performance.now() - startedAt, {
      outcome: "error",
    });
    return NextResponse.json(
      {
        error: "Failed to convert SOL savings into stablecoin",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}

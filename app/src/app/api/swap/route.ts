import { NextRequest, NextResponse } from "next/server";
import { DEVNET_STABLECOINS } from "@/lib/solana/constants";

const MAINNET_STABLECOIN_MINTS: Record<string, { mint: string; decimals: number }> = {
  USDC: { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", decimals: 6 },
  USDT: { mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", decimals: 6 },
  PYUSD: { mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", decimals: 6 },
};

/**
 * Computes a stablecoin conversion quote for the saved percentage of a transaction.
 * - On Mainnet (or when `?liveQuote=true`), queries the live Jupiter Quote API.
 * - On Devnet, maps directly to the deployed Devnet test stablecoin mints.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const inputMint =
    searchParams.get("inputMint") ??
    "So11111111111111111111111111111111111111112"; // Wrapped SOL
  const targetSymbol = (searchParams.get("target") ?? "USDC").toUpperCase();
  const amount = Number(searchParams.get("amount") ?? "0");
  const useLiveJupiter =
    searchParams.get("liveQuote") === "true" ||
    process.env.NEXT_PUBLIC_SOLANA_CLUSTER === "mainnet-beta";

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

  if (useLiveJupiter) {
    const mainnetTarget =
      MAINNET_STABLECOIN_MINTS[targetStable.symbol] ??
      MAINNET_STABLECOIN_MINTS.USDC;
    const inputDecimals =
      inputMint === "So11111111111111111111111111111111111111112" ? 9 : 6;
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
      });

      if (res.ok) {
        const quote = await res.json();
        const outAmountUi =
          Number(quote.outAmount ?? 0) / 10 ** mainnetTarget.decimals;
        return NextResponse.json({
          mode: "jupiter_v1_live_quote",
          inputMint,
          outputMint: mainnetTarget.mint,
          targetSymbol: targetStable.symbol,
          inputAmount: amount,
          estimatedOutputAmount: outAmountUi,
          priceImpactPct: quote.priceImpactPct ?? "0",
          rawQuote: quote,
        });
      }
    } catch {
      // Fall through to Devnet deterministic quote
    }
  }

  return NextResponse.json({
    mode: "devnet_direct_stablecoin",
    inputMint,
    outputMint: targetStable.mint,
    targetSymbol: targetStable.symbol,
    inputAmount: amount,
    estimatedOutputAmount: amount,
    note: "Devnet uses direct test stablecoin mints; pass ?liveQuote=true or switch to mainnet-beta for Jupiter routing.",
  });
}

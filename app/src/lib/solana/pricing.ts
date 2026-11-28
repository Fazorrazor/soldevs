const WSOL_MINT = "So11111111111111111111111111111111111111112";
const MAINNET_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export interface SolPriceResult {
  priceUsd: number;
  source: "jupiter_price" | "jupiter_quote" | "coinbase" | "fallback";
}

/**
 * Fetches live SOL/USD price using Solana-native Jupiter APIs first,
 * falling back to Coinbase Spot if Jupiter is temporarily unavailable.
 */
export async function fetchSolUsdPrice(): Promise<SolPriceResult> {
  // 1. Primary: Jupiter Price API v3 (Solana-native)
  try {
    const res = await fetch(
      `https://lite-api.jup.ag/price/v3?ids=${WSOL_MINT}`,
      {
        headers: { accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(4500),
      }
    );
    if (res.ok) {
      const data = (await res.json()) as Record<
        string,
        { usdPrice?: number | string }
      >;
      const price = Number(data?.[WSOL_MINT]?.usdPrice);
      if (Number.isFinite(price) && price > 0) {
        return { priceUsd: price, source: "jupiter_price" };
      }
    }
  } catch {
    // Fall through to Jupiter Quote API
  }

  // 2. Fallback 1: Jupiter Swap Quote v1 (1 SOL -> USDC)
  try {
    const url = new URL("https://lite-api.jup.ag/swap/v1/quote");
    url.searchParams.set("inputMint", WSOL_MINT);
    url.searchParams.set("outputMint", MAINNET_USDC_MINT);
    url.searchParams.set("amount", "1000000000");
    url.searchParams.set("slippageBps", "50");

    const res = await fetch(url.toString(), {
      headers: { accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const quote = (await res.json()) as { outAmount?: string };
      const price = Number(quote?.outAmount) / 1e6;
      if (Number.isFinite(price) && price > 0) {
        return { priceUsd: price, source: "jupiter_quote" };
      }
    }
  } catch {
    // Fall through to Coinbase Spot
  }

  // 3. Fallback 2: Coinbase Spot API
  try {
    const res = await fetch("https://api.coinbase.com/v2/prices/SOL-USD/spot", {
      headers: { accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const json = (await res.json()) as { data?: { amount?: string } };
      const price = Number(json?.data?.amount);
      if (Number.isFinite(price) && price > 0) {
        return { priceUsd: price, source: "coinbase" };
      }
    }
  } catch {
    // Fall through to safe fallback
  }

  return { priceUsd: 70, source: "fallback" };
}

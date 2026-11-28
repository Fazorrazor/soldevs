import { NextResponse } from "next/server";
import { metric } from "@vercel/functions";
import { fetchSolUsdPrice } from "@/lib/solana/pricing";

export async function GET() {
  const startedAt = performance.now();
  try {
    const result = await fetchSolUsdPrice();
    metric("price_api.requests", 1, { outcome: "success", source: result.source });
    metric("price_api.duration_ms", performance.now() - startedAt, {
      outcome: "success",
    });

    return NextResponse.json(
      {
        symbol: "SOL",
        priceUsd: result.priceUsd,
        source: result.source,
        updatedAt: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    metric("price_api.requests", 1, { outcome: "error" });
    metric("price_api.duration_ms", performance.now() - startedAt, {
      outcome: "error",
    });
    return NextResponse.json(
      {
        error: "Failed to fetch live SOL price",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}

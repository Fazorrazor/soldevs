import { NextRequest, NextResponse } from "next/server";
import { metric } from "@vercel/functions";
import { getSupabaseServerClient } from "@/lib/supabase";

/**
 * Returns recent detected external wallet sweeps and alerts from Supabase
 * for the connected wallet so users see both wallet sends and auto-saves in-app.
 */
export async function GET(req: NextRequest) {
  const startedAt = performance.now();
  const wallet = new URL(req.url).searchParams.get("wallet")?.trim();

  if (!wallet || wallet.length < 32 || wallet.length > 44) {
    metric("transactions_api.requests", 1, { outcome: "invalid_wallet" });
    return NextResponse.json(
      { error: "Valid `wallet` query parameter is required" },
      { status: 400 }
    );
  }

  const supabase = getSupabaseServerClient();
  if (!supabase) {
    metric("transactions_api.requests", 1, { outcome: "no_supabase" });
    return NextResponse.json({ sweeps: [], alerts: [] });
  }

  try {
    const [sweepsRes, alertsRes] = await Promise.all([
      supabase
        .from("detected_sweeps")
        .select(
          "id, source_signature, source_asset, reference_amount, savings_bps, saved_amount, target_stablecoin, mode, status, sweep_signature, error_message, created_at"
        )
        .eq("wallet_address", wallet)
        .order("created_at", { ascending: false })
        .limit(25),
      supabase
        .from("alerts")
        .select("id, severity, title, message, tx_signature, is_read, created_at")
        .eq("wallet_address", wallet)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

    metric("transactions_api.requests", 1, { outcome: "success" });
    metric("transactions_api.duration_ms", performance.now() - startedAt, {
      outcome: "success",
    });

    return NextResponse.json(
      {
        sweeps: sweepsRes.data ?? [],
        alerts: alertsRes.data ?? [],
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    metric("transactions_api.requests", 1, { outcome: "error" });
    metric("transactions_api.duration_ms", performance.now() - startedAt, {
      outcome: "error",
    });
    return NextResponse.json(
      {
        error: "Failed to load transaction history",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}

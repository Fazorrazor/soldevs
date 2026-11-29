import { NextRequest, NextResponse } from "next/server";
import { metric } from "@vercel/functions";
import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import { deriveVaultPda } from "@/lib/solana/constants";
import { getSupabaseServerClient } from "@/lib/supabase";

const MIN_TARGET_USD = 500;

const CreateGoalSchema = z
  .object({
    walletAddress: z.string().min(32).max(44),
    title: z.string().min(1).max(120),
    mode: z.enum(["Flexible", "Target"]).default("Target"),
    savingsRatePct: z.number().min(1).max(50).default(10),
    targetAmountUsd: z.number().min(0).default(0),
    targetStablecoin: z.enum(["USDC", "USDT", "PYUSD"]).default("USDC"),
    targetDate: z.string().optional().nullable(),
  })
  .refine(
    (data) => data.mode === "Flexible" || data.targetAmountUsd >= MIN_TARGET_USD,
    {
      message: `Target savings plans must have a target of at least $${MIN_TARGET_USD}.`,
      path: ["targetAmountUsd"],
    }
  );

const UpdateGoalSchema = z.object({
  id: z.string().uuid(),
  walletAddress: z.string().min(32).max(44),
  title: z.string().min(1).max(120).optional(),
  mode: z.enum(["Flexible", "Target"]).optional(),
  savingsRatePct: z.number().min(1).max(50).optional(),
  targetAmountUsd: z.number().min(0).optional(),
  currentAmountUsd: z.number().min(0).optional(),
  status: z.enum(["active", "completed", "archived"]).optional(),
});

export async function GET(req: NextRequest) {
  const startedAt = performance.now();
  const walletAddress = new URL(req.url).searchParams.get("wallet");
  if (!walletAddress) {
    return NextResponse.json(
      { error: "Missing `wallet` query parameter" },
      { status: 400 }
    );
  }

  const supabase = getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({
      goals: [],
      configured: false,
      note: "Supabase credentials not configured.",
    });
  }

  const { data, error } = await supabase
    .from("savings_goals")
    .select("*")
    .eq("wallet_address", walletAddress)
    .neq("status", "archived")
    .order("created_at", { ascending: false });

  if (error) {
    metric("goals_api.requests", 1, { outcome: "error", method: "GET" });
    return NextResponse.json(
      { error: "Failed to load savings plans", details: error.message },
      { status: 500 }
    );
  }

  metric("goals_api.requests", 1, { outcome: "success", method: "GET" });
  metric("goals_api.duration_ms", performance.now() - startedAt, {
    outcome: "success",
  });

  return NextResponse.json(
    { goals: data ?? [], configured: true },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: NextRequest) {
  const startedAt = performance.now();
  try {
    const parsed = CreateGoalSchema.safeParse(await req.json());
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message ?? "Invalid savings plan";
      return NextResponse.json(
        { error: firstIssue, details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const supabase = getSupabaseServerClient();
    if (!supabase) {
      return NextResponse.json(
        { error: "Supabase is not configured" },
        { status: 503 }
      );
    }

    const owner = new PublicKey(parsed.data.walletAddress);
    const [vaultPda] = deriveVaultPda(owner);

    const { data, error } = await supabase
      .from("savings_goals")
      .insert({
        wallet_address: owner.toBase58(),
        vault_pda: vaultPda.toBase58(),
        title: parsed.data.title.trim(),
        mode: parsed.data.mode,
        savings_rate_pct: parsed.data.savingsRatePct,
        target_amount_usd:
          parsed.data.mode === "Flexible" ? 0 : parsed.data.targetAmountUsd,
        target_stablecoin: parsed.data.targetStablecoin,
        target_date: parsed.data.targetDate ?? null,
      })
      .select()
      .single();

    if (error) {
      metric("goals_api.requests", 1, { outcome: "error", method: "POST" });
      return NextResponse.json(
        { error: "Failed to create savings plan", details: error.message },
        { status: 500 }
      );
    }

    metric("goals_api.requests", 1, { outcome: "success", method: "POST" });
    metric("goals_api.duration_ms", performance.now() - startedAt, {
      outcome: "success",
    });

    return NextResponse.json({ goal: data }, { status: 201 });
  } catch (error) {
    metric("goals_api.requests", 1, { outcome: "error", method: "POST" });
    return NextResponse.json(
      {
        error: "Invalid request",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 400 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const parsed = UpdateGoalSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid update payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    if (
      parsed.data.mode !== "Flexible" &&
      parsed.data.targetAmountUsd !== undefined &&
      parsed.data.targetAmountUsd > 0 &&
      parsed.data.targetAmountUsd < MIN_TARGET_USD
    ) {
      return NextResponse.json(
        { error: `Target savings plans must be at least $${MIN_TARGET_USD}.` },
        { status: 400 }
      );
    }

    const supabase = getSupabaseServerClient();
    if (!supabase) {
      return NextResponse.json(
        { error: "Supabase is not configured" },
        { status: 503 }
      );
    }

    const updates: Record<string, unknown> = {};
    if (parsed.data.title !== undefined) updates.title = parsed.data.title;
    if (parsed.data.mode !== undefined) updates.mode = parsed.data.mode;
    if (parsed.data.savingsRatePct !== undefined)
      updates.savings_rate_pct = parsed.data.savingsRatePct;
    if (parsed.data.targetAmountUsd !== undefined)
      updates.target_amount_usd = parsed.data.targetAmountUsd;
    if (parsed.data.currentAmountUsd !== undefined)
      updates.current_amount_usd = parsed.data.currentAmountUsd;
    if (parsed.data.status !== undefined) updates.status = parsed.data.status;

    const { data, error } = await supabase
      .from("savings_goals")
      .update(updates)
      .eq("id", parsed.data.id)
      .eq("wallet_address", parsed.data.walletAddress)
      .select()
      .single();

    if (error) {
      return NextResponse.json(
        { error: "Failed to update savings plan", details: error.message },
        { status: 500 }
      );
    }

    return NextResponse.json({ goal: data });
  } catch (error) {
    return NextResponse.json(
      {
        error: "Invalid request",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  const wallet = searchParams.get("wallet");
  if (!id || !wallet) {
    return NextResponse.json(
      { error: "Both `id` and `wallet` query parameters are required" },
      { status: 400 }
    );
  }

  const supabase = getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase is not configured" },
      { status: 503 }
    );
  }

  const { error } = await supabase
    .from("savings_goals")
    .update({ status: "archived" })
    .eq("id", id)
    .eq("wallet_address", wallet);

  if (error) {
    return NextResponse.json(
      { error: "Failed to archive savings plan", details: error.message },
      { status: 500 }
    );
  }

  return NextResponse.json({ archived: true });
}

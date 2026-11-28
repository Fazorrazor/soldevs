import { NextRequest, NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import { deriveVaultPda } from "@/lib/solana/constants";
import { getSupabaseServerClient } from "@/lib/supabase";

const CreateGoalSchema = z.object({
  walletAddress: z.string().min(32).max(44),
  title: z.string().min(1).max(120),
  targetAmountUsd: z.number().positive(),
  targetStablecoin: z.enum(["USDC", "USDT", "PYUSD"]).default("USDC"),
  targetDate: z.string().optional().nullable(),
});

const UpdateGoalSchema = z.object({
  id: z.string().uuid(),
  walletAddress: z.string().min(32).max(44),
  title: z.string().min(1).max(120).optional(),
  targetAmountUsd: z.number().positive().optional(),
  currentAmountUsd: z.number().min(0).optional(),
  status: z.enum(["active", "completed", "archived"]).optional(),
});

export async function GET(req: NextRequest) {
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
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json(
      { error: "Failed to load savings goals", details: error.message },
      { status: 500 }
    );
  }

  return NextResponse.json({ goals: data ?? [], configured: true });
}

export async function POST(req: NextRequest) {
  try {
    const parsed = CreateGoalSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid goal payload", details: parsed.error.flatten() },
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
        title: parsed.data.title,
        target_amount_usd: parsed.data.targetAmountUsd,
        target_stablecoin: parsed.data.targetStablecoin,
        target_date: parsed.data.targetDate ?? null,
      })
      .select()
      .single();

    if (error) {
      return NextResponse.json(
        { error: "Failed to create savings goal", details: error.message },
        { status: 500 }
      );
    }

    return NextResponse.json({ goal: data }, { status: 201 });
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

export async function PATCH(req: NextRequest) {
  try {
    const parsed = UpdateGoalSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid update payload", details: parsed.error.flatten() },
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
        { error: "Failed to update savings goal", details: error.message },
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

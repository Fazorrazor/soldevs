import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { Connection, PublicKey } from "@solana/web3.js";
import { z } from "zod";
import { DEVNET_STABLECOINS, SOLANA_RPC_URL } from "@/lib/solana/constants";
import { fetchVaultSummary } from "@/lib/solana/client";

const CoachRequestSchema = z.object({
  question: z.string().min(1).max(1_000),
  walletAddress: z.string().min(32).max(44).optional(),
  previousInteractionId: z.string().optional(),
  savingsPercent: z.number().min(0).max(50).optional(),
  targetStablecoin: z.string().optional(),
  totalSaved: z.number().min(0).optional(),
});

const COACH_SYSTEM_INSTRUCTION = `You are the SolDevs AI Money Coach inside a Solana Auto-Save Stablecoin Vault & Onchain Firewall app.
Rules:
- Explain finances, savings progress, and onchain firewall guardrails in clear, concise, everyday English (avoid unnecessary crypto jargon).
- Never claim you executed a transaction—always remind the user that any suggested rule change or transfer requires their explicit wallet approval.
- Keep responses under 140 words unless the user asks for a detailed breakdown.`;

export async function POST(req: NextRequest) {
  try {
    const parsed = CoachRequestSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { question, walletAddress, previousInteractionId } = parsed.data;
    let savingsPercent = parsed.data.savingsPercent ?? 5;
    let targetStablecoin = parsed.data.targetStablecoin ?? "USDC";
    let totalSaved = parsed.data.totalSaved ?? 0;
    let vaultBalanceUi = 0;
    let dailyLimitUi = 0;
    let isPaused = false;
    let savedTxCount = 0;
    let onchainSynced = false;

    if (walletAddress) {
      try {
        const connection = new Connection(SOLANA_RPC_URL, "confirmed");
        const summary = await fetchVaultSummary(
          connection,
          new PublicKey(walletAddress)
        );
        if (summary.vault) {
          const divisor = 10 ** summary.decimals;
          savingsPercent = summary.vault.savingsBps / 100;
          totalSaved = Number(summary.vault.totalSaved) / divisor;
          vaultBalanceUi = summary.vaultBalanceUi;
          dailyLimitUi = Number(summary.vault.dailyLimit) / divisor;
          isPaused = summary.vault.isPaused;
          savedTxCount = summary.vault.savedTxCount;
          const matched = DEVNET_STABLECOINS.find(
            (c) => c.mint === summary.vault?.targetStablecoinMint.toBase58()
          );
          if (matched) targetStablecoin = matched.symbol;
          onchainSynced = true;
        }
      } catch {
        // Proceed with caller-provided fallback stats
      }
    }

    const contextBlock = [
      `Onchain Vault Synced: ${onchainSynced ? "yes" : "no"}`,
      `Savings Rate: ${savingsPercent}% per outgoing transaction`,
      `Target Stablecoin: ${targetStablecoin}`,
      `Current Vault Balance: $${vaultBalanceUi.toFixed(2)} ${targetStablecoin}`,
      `Lifetime Auto-Saved: $${totalSaved.toFixed(2)} across ${savedTxCount} transactions`,
      `Daily Spending Limit: ${dailyLimitUi > 0 ? `$${dailyLimitUi.toFixed(2)}` : "Unlimited"}`,
      `Firewall Status: ${isPaused ? "PAUSED (all outflows blocked)" : "ACTIVE"}`,
    ].join("\n");

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (apiKey) {
      const client = new GoogleGenAI({ apiKey });
      const models = [
        "gemini-4-hydrogen",
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
      ] as const;

      let lastErr: unknown = null;
      for (const model of models) {
        try {
          const interaction = await client.interactions.create({
            model,
            system_instruction: COACH_SYSTEM_INSTRUCTION,
            input: `User Vault Context:\n${contextBlock}\n\nUser Question:\n${question}`,
            ...(previousInteractionId
              ? { previous_interaction_id: previousInteractionId }
              : {}),
          });

          return NextResponse.json({
            reply: interaction.output_text ?? "No response generated.",
            interactionId: interaction.id,
            provider: model,
            onchainSynced,
            requiresUserApproval: true,
          });
        } catch (err) {
          lastErr = err;
        }
      }
      console.warn("All Gemini models temporarily unavailable:", lastErr);
    }

    const fallbackReply = `You are currently saving ${savingsPercent}% of each transaction into ${targetStablecoin} (vault balance: $${vaultBalanceUi.toFixed(2)}, lifetime saved: $${totalSaved.toFixed(2)} across ${savedTxCount} transactions). Your firewall is ${isPaused ? "PAUSED" : "ACTIVE"} with a daily cap of ${dailyLimitUi > 0 ? `$${dailyLimitUi.toFixed(2)}` : "no limit"}. Add GEMINI_API_KEY in app/.env.local to unlock live AI coaching responses.`;

    return NextResponse.json({
      reply: fallbackReply,
      provider: "fallback",
      onchainSynced,
      requiresUserApproval: true,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: "AI Coach request failed",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}

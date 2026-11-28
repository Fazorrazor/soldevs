import { NextRequest, NextResponse } from "next/server";
import { Connection, VersionedTransaction } from "@solana/web3.js";
import { SOLANA_RPC_URL } from "@/lib/solana/constants";

/**
 * Pre-sign Solana transaction simulator & plain-English safety summary.
 */
export async function POST(req: NextRequest) {
  try {
    const { serializedTxBase64 } = (await req.json()) as {
      serializedTxBase64?: string;
    };

    if (!serializedTxBase64) {
      return NextResponse.json(
        { error: "Missing serializedTxBase64" },
        { status: 400 }
      );
    }

    const connection = new Connection(SOLANA_RPC_URL, "confirmed");
    const txBytes = Buffer.from(serializedTxBase64, "base64");
    const tx = VersionedTransaction.deserialize(txBytes);

    const simulation = await connection.simulateTransaction(tx, {
      sigVerify: false,
      replaceRecentBlockhash: true,
    });

    const failed = Boolean(simulation.value.err);
    const logs = simulation.value.logs ?? [];
    const blockedByFirewall = logs.some(
      (line) =>
        line.includes("VaultPaused") || line.includes("DailyLimitExceeded")
    );

    return NextResponse.json({
      safeToSign: !failed,
      blockedByFirewall,
      summary: blockedByFirewall
        ? "Blocked by your onchain Firewall Vault rules (daily limit reached or vault paused)."
        : failed
          ? "Simulation failed—do not sign this transaction until you review the error."
          : "Simulation succeeded cleanly with no firewall violations.",
      unitsConsumed: simulation.value.unitsConsumed ?? 0,
      err: simulation.value.err,
      logs,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: "Failed to simulate transaction",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 400 }
    );
  }
}

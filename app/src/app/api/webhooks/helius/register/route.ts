import { NextRequest, NextResponse } from "next/server";
import { metric } from "@vercel/functions";
import { PublicKey } from "@solana/web3.js";
import { z } from "zod";

const HELIUS_WEBHOOKS_BASE = "https://api.helius.xyz/v0/webhooks";
const MAX_FREE_TIER_ADDRESSES = 25;

interface HeliusWebhookRecord {
  webhookID: string;
  webhookURL: string;
  accountAddresses?: string[];
  transactionTypes?: string[];
  webhookType: string;
  authHeader?: string;
  active?: boolean;
}

const RegisterSchema = z.object({
  walletAddress: z.string().min(32).max(44),
});

function getHeliusApiKey(): string | null {
  return process.env.HELIUS_API_KEY?.trim() || null;
}

async function fetchDevnetAutosaveWebhook(
  apiKey: string
): Promise<HeliusWebhookRecord | null> {
  const res = await fetch(
    `${HELIUS_WEBHOOKS_BASE}?api-key=${encodeURIComponent(apiKey)}`,
    { cache: "no-store" }
  );
  if (!res.ok) {
    throw new Error(`Helius webhook lookup failed (HTTP ${res.status})`);
  }
  const webhooks = (await res.json()) as HeliusWebhookRecord[];
  if (!Array.isArray(webhooks)) return null;

  const matched =
    webhooks.find(
      (w) =>
        w.webhookType === "enhancedDevnet" &&
        typeof w.webhookURL === "string" &&
        w.webhookURL.includes("/api/webhooks/helius")
    ) ??
    webhooks.find(
      (w) =>
        typeof w.webhookURL === "string" &&
        w.webhookURL.includes("/api/webhooks/helius")
    ) ??
    null;

  if (!matched) return null;

  // Helius's list endpoint omits `accountAddresses`; fetch the full webhook
  // record by ID so status checks and PUT updates always preserve all addresses.
  const detailRes = await fetch(
    `${HELIUS_WEBHOOKS_BASE}/${encodeURIComponent(matched.webhookID)}?api-key=${encodeURIComponent(apiKey)}`,
    { cache: "no-store" }
  );
  if (!detailRes.ok) {
    throw new Error(
      `Helius webhook detail lookup failed (HTTP ${detailRes.status})`
    );
  }
  return (await detailRes.json()) as HeliusWebhookRecord;
}

/**
 * Checks whether the Helius Devnet Enhanced webhook is active and whether a
 * given wallet address is currently enrolled.
 */
export async function GET(req: NextRequest) {
  const startedAt = performance.now();
  try {
    const apiKey = getHeliusApiKey();
    if (!apiKey) {
      return NextResponse.json({
        configured: false,
        connected: false,
        watching: false,
        watchedCount: 0,
      });
    }

    const walletParam = new URL(req.url).searchParams.get("wallet")?.trim();
    let normalizedWallet: string | null = null;
    if (walletParam) {
      normalizedWallet = new PublicKey(walletParam).toBase58();
    }

    const webhook = await fetchDevnetAutosaveWebhook(apiKey);
    const addresses = webhook?.accountAddresses ?? [];
    const watching = normalizedWallet
      ? addresses.includes(normalizedWallet)
      : false;

    metric("helius_webhook.status_check", 1, { outcome: "success" });
    metric("helius_webhook.register_duration_ms", performance.now() - startedAt, {
      action: "status",
    });

    return NextResponse.json({
      configured: true,
      connected: Boolean(webhook && webhook.active !== false),
      webhookId: webhook?.webhookID ?? null,
      webhookUrl: webhook?.webhookURL ?? null,
      webhookType: webhook?.webhookType ?? null,
      watchedCount: addresses.length,
      watching,
    });
  } catch (error) {
    metric("helius_webhook.status_check", 1, { outcome: "error" });
    return NextResponse.json(
      {
        configured: true,
        connected: false,
        watching: false,
        error: error instanceof Error ? error.message : String(error),
      },
      { status: 502 }
    );
  }
}

/**
 * Enrolls a Solana wallet address into the active Helius Devnet Enhanced webhook
 * so external outgoing transfers trigger `/api/webhooks/helius` automatically.
 */
export async function POST(req: NextRequest) {
  const startedAt = performance.now();
  try {
    const parsed = RegisterSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid walletAddress", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const walletAddress = new PublicKey(parsed.data.walletAddress).toBase58();
    const apiKey = getHeliusApiKey();
    if (!apiKey) {
      return NextResponse.json(
        { error: "HELIUS_API_KEY is not configured on the server" },
        { status: 503 }
      );
    }

    const webhook = await fetchDevnetAutosaveWebhook(apiKey);
    if (!webhook) {
      metric("helius_webhook.wallet_registered", 1, { outcome: "no_webhook" });
      return NextResponse.json(
        { error: "No Helius webhook found pointing to /api/webhooks/helius" },
        { status: 404 }
      );
    }

    const currentAddresses = webhook.accountAddresses ?? [];
    if (currentAddresses.includes(walletAddress)) {
      metric("helius_webhook.wallet_registered", 1, {
        outcome: "already_registered",
      });
      metric(
        "helius_webhook.register_duration_ms",
        performance.now() - startedAt,
        { action: "register" }
      );
      return NextResponse.json({
        connected: true,
        watching: true,
        alreadyRegistered: true,
        webhookId: webhook.webhookID,
        watchedCount: currentAddresses.length,
      });
    }

    if (currentAddresses.length >= MAX_FREE_TIER_ADDRESSES) {
      metric("helius_webhook.wallet_registered", 1, { outcome: "cap_reached" });
      return NextResponse.json(
        {
          error: `Helius free-tier webhook address limit (${MAX_FREE_TIER_ADDRESSES}) reached`,
        },
        { status: 409 }
      );
    }

    const updatedAddresses = [...currentAddresses, walletAddress];
    const updateRes = await fetch(
      `${HELIUS_WEBHOOKS_BASE}/${encodeURIComponent(webhook.webhookID)}?api-key=${encodeURIComponent(apiKey)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          webhookURL: webhook.webhookURL,
          transactionTypes: webhook.transactionTypes ?? ["ANY"],
          accountAddresses: updatedAddresses,
          webhookType: webhook.webhookType,
          ...(webhook.authHeader ? { authHeader: webhook.authHeader } : {}),
        }),
      }
    );

    if (!updateRes.ok) {
      const errText = await updateRes.text();
      metric("helius_webhook.wallet_registered", 1, { outcome: "error" });
      return NextResponse.json(
        {
          error: "Failed to update Helius webhook addresses",
          details: errText || `HTTP ${updateRes.status}`,
        },
        { status: 502 }
      );
    }

    metric("helius_webhook.wallet_registered", 1, { outcome: "registered" });
    metric(
      "helius_webhook.register_duration_ms",
      performance.now() - startedAt,
      { action: "register" }
    );

    return NextResponse.json({
      connected: true,
      watching: true,
      alreadyRegistered: false,
      webhookId: webhook.webhookID,
      watchedCount: updatedAddresses.length,
    });
  } catch (error) {
    metric("helius_webhook.wallet_registered", 1, { outcome: "error" });
    return NextResponse.json(
      {
        error: "Failed to register wallet with Helius webhook",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 400 }
    );
  }
}

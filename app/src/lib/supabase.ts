import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export interface SavingsGoalRecord {
  id: string;
  wallet_address: string;
  vault_pda: string;
  title: string;
  target_amount_usd: number;
  current_amount_usd: number;
  target_stablecoin: "USDC" | "USDT" | "PYUSD";
  target_date: string | null;
  status: "active" | "completed" | "archived";
  created_at: string;
  updated_at: string;
}

export interface DetectedSweepRecord {
  id: string;
  wallet_address: string;
  vault_pda: string;
  source_signature: string;
  tx_hash_hex: string;
  processed_tx_pda: string;
  source_asset: string;
  reference_amount: number;
  savings_bps: number;
  saved_amount: number;
  target_stablecoin: string;
  mode: "split_send" | "auto_sweep";
  status: "pending" | "swept" | "failed" | "blocked";
  sweep_signature: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface AlertRecord {
  id: string;
  wallet_address: string;
  severity: "info" | "warning" | "critical";
  title: string;
  message: string;
  tx_signature: string | null;
  is_read: boolean;
  created_at: string;
}

let cachedPublicClient: SupabaseClient | null = null;
let cachedAdminClient: SupabaseClient | null = null;

/**
 * Public Supabase client (uses publishable/anon key).
 * Returns null if NEXT_PUBLIC_SUPABASE_URL or key is not configured.
 */
export function getSupabasePublicClient(): SupabaseClient | null {
  if (cachedPublicClient) return cachedPublicClient;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!url || !key) return null;
  cachedPublicClient = createClient(url, key, {
    auth: { persistSession: false },
  });
  return cachedPublicClient;
}

/**
 * Server-side Supabase client (uses service role key when configured for
 * webhooks and backend routes, falling back to public client if absent).
 */
export function getSupabaseServerClient(): SupabaseClient | null {
  if (cachedAdminClient) return cachedAdminClient;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (url && serviceKey) {
    cachedAdminClient = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    return cachedAdminClient;
  }

  return getSupabasePublicClient();
}

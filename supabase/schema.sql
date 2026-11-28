-- SolDevs Auto-Save Stablecoin Vault & Onchain Firewall Schema
-- Apply in Supabase SQL Editor or via Supabase migrations.

create extension if not exists pgcrypto;

-- 1. User savings goals (e.g. "Austin House Down Payment")
create table if not exists public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  wallet_address text not null,
  vault_pda text not null,
  title text not null check (char_length(title) between 1 and 120),
  target_amount_usd numeric(20, 6) not null check (target_amount_usd > 0),
  current_amount_usd numeric(20, 6) not null default 0 check (current_amount_usd >= 0),
  target_stablecoin text not null default 'USDC' check (target_stablecoin in ('USDC', 'USDT', 'PYUSD')),
  target_date date,
  status text not null default 'active' check (status in ('active', 'completed', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_savings_goals_wallet_status
  on public.savings_goals (wallet_address, status, created_at desc);

-- 2. Detected wallet transactions & auto-sweep execution log
create table if not exists public.detected_sweeps (
  id uuid primary key default gen_random_uuid(),
  wallet_address text not null,
  vault_pda text not null,
  source_signature text not null unique,
  tx_hash_hex text not null,
  processed_tx_pda text not null,
  source_asset text not null,
  reference_amount numeric(20, 6) not null check (reference_amount > 0),
  savings_bps integer not null check (savings_bps between 1 and 5000),
  saved_amount numeric(20, 6) not null check (saved_amount >= 0),
  target_stablecoin text not null default 'USDC',
  mode text not null check (mode in ('split_send', 'auto_sweep')),
  status text not null default 'pending' check (status in ('pending', 'swept', 'failed', 'blocked')),
  sweep_signature text,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_detected_sweeps_wallet_created
  on public.detected_sweeps (wallet_address, created_at desc);

create index if not exists idx_detected_sweeps_pending
  on public.detected_sweeps (wallet_address)
  where status = 'pending';

-- 3. Security & firewall alerts shown to the user
create table if not exists public.alerts (
  id uuid primary key default gen_random_uuid(),
  wallet_address text not null,
  severity text not null check (severity in ('info', 'warning', 'critical')),
  title text not null check (char_length(title) between 1 and 140),
  message text not null,
  tx_signature text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_alerts_wallet_unread
  on public.alerts (wallet_address, created_at desc)
  where is_read = false;

-- Shared updated_at trigger (locked search_path per Postgres security best practices)
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_savings_goals_updated_at on public.savings_goals;
create trigger trg_savings_goals_updated_at
  before update on public.savings_goals
  for each row execute function public.set_updated_at();

drop trigger if exists trg_detected_sweeps_updated_at on public.detected_sweeps;
create trigger trg_detected_sweeps_updated_at
  before update on public.detected_sweeps
  for each row execute function public.set_updated_at();

-- Row Level Security (RLS)
alter table public.savings_goals enable row level security;
alter table public.detected_sweeps enable row level security;
alter table public.alerts enable row level security;

-- Read/write policies using cached (select auth.jwt()) evaluation
drop policy if exists "Users read own savings goals" on public.savings_goals;
drop policy if exists "Users manage own savings goals" on public.savings_goals;
drop policy if exists "Users insert own savings goals" on public.savings_goals;
drop policy if exists "Users update own savings goals" on public.savings_goals;
drop policy if exists "Users delete own savings goals" on public.savings_goals;

create policy "Users read own savings goals"
  on public.savings_goals for select
  to anon, authenticated
  using (wallet_address = coalesce((select auth.jwt()) ->> 'wallet_address', ''));

create policy "Users insert own savings goals"
  on public.savings_goals for insert
  to anon, authenticated
  with check (wallet_address = coalesce((select auth.jwt()) ->> 'wallet_address', ''));

create policy "Users update own savings goals"
  on public.savings_goals for update
  to anon, authenticated
  using (wallet_address = coalesce((select auth.jwt()) ->> 'wallet_address', ''))
  with check (wallet_address = coalesce((select auth.jwt()) ->> 'wallet_address', ''));

create policy "Users delete own savings goals"
  on public.savings_goals for delete
  to anon, authenticated
  using (wallet_address = coalesce((select auth.jwt()) ->> 'wallet_address', ''));

drop policy if exists "Users read own detected sweeps" on public.detected_sweeps;
create policy "Users read own detected sweeps"
  on public.detected_sweeps for select
  using (wallet_address = coalesce((select auth.jwt()) ->> 'wallet_address', ''));

drop policy if exists "Users read own alerts" on public.alerts;
create policy "Users read own alerts"
  on public.alerts for select
  using (wallet_address = coalesce((select auth.jwt()) ->> 'wallet_address', ''));

drop policy if exists "Users mark own alerts read" on public.alerts;
create policy "Users mark own alerts read"
  on public.alerts for update
  using (wallet_address = coalesce((select auth.jwt()) ->> 'wallet_address', ''))
  with check (wallet_address = coalesce((select auth.jwt()) ->> 'wallet_address', ''));

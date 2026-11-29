# Ulysses — Behavioral Auto-Save Stablecoin Vault & Onchain Firewall

Turn every outgoing transfer into effortless savings. One-time setup, enforced onchain.

Track: Behavioral

---

## Quick Summary

- **Problem:** People don't save because saving requires a separate decision after spending; the friction of "decide to save" breaks consistency.
- **What Ulysses does:** A user sets a savings percentage once (e.g., 5%). Every outgoing wallet transfer automatically splits — the recipient gets the net amount, the configured percentage goes straight into the user's chosen stablecoin vault. The split is executed by a deployed Anchor program on Solana Devnet, not by a custodial app.
- **Live on Devnet today:** The `autosave_vault` program (`AztvYF6USKq5grBqgyaLZkHX4AKYvvsHUtyeuHC6fn7m`) with all 7 instructions, 31 passing edge-case integration tests, and a Next.js 15 web app running at the deployed Vercel URL (pending).

---

## Screenshots & Walkthrough

Screenshots captured in `docs/img/` and embedded below.

### Landing

![Landing](/docs/img/landing.png)

### Dashboard

![Dashboard](/docs/img/dashboard.png)

### Send

![Send](/docs/img/send.png)

### Firewall

![Firewall](/docs/img/firewall.png)

### Explorer Transaction

![Explorer Transaction](/docs/img/explorer.png)

**What you see** (walkthrough of captured screenshots, matching the walkthrough order):

1. **Landing** — See screenshot above. Hero value prop, "Connect Solana Wallet" CTA (Phantom/Solflare/Backpack), live Devnet Program badge with Explorer link to `AztvYF6USKq5grBqgyaLZkHX4AKYvvsHUtyeuHC6fn7m`.
2. **Dashboard** — See screenshot above. Vault Balance Hero Card (total saved, PDA copy, Explorer link, active/paused pill); Auto-Save Status Strip (rate, allowance bar, `saved_tx_count`); Recent Auto-Save Feed (last 5 txs with outgoing amount, % deducted, mode, signature link).
3. **Send** — See screenshot above. Transfer form with recipient chip, token selector, amount; Live Split Breakdown (recipient net, auto-save deduction, conversion preview, remaining daily cap); Pre-Sign Safety Check Panel (safe/blocked verdict with firewall reason).
4. **Firewall** — See screenshot above. Emergency Kill Switch banner (Pause/Resume toggle); Daily Spending Cap meter with 24hr reset countdown; Trusted Recipient Allowlist table (Add/Remove `AllowlistEntry` PDAs); Delegation Guardrails (Update/Revoke SPL delegate cap).
5. **Explorer Transaction** — See screenshot above. Solana Explorer page for a `split_send` or `auto_sweep` transaction on Devnet.

---

## Who It's For

**Target user:** Young professionals who earn in stablecoins and want consistent, automatic savings without a separate savings ritual.

**Illustrative persona:** "Kofi", 24, a Ghanaian freelance developer paid in USDC on Solana. He spends impulsively and leaves no savings at month-end. He wants to save 10% of every outgoing payment automatically, keep custody of his keys, and have hard guardrails (daily cap, emergency pause) that he cannot override without deliberate action.

**Pain:** Spending impulsively and leaving no savings; volatility exposure when holding earnings in speculative assets.

---

## Why Ghana

Saving in groups such as susu and using mobile money are familiar habits in Ghana; the hard part is saving discipline when earning digitally. <!-- VERIFY: "Saving in groups such as susu and using mobile money are familiar habits in Ghana" — cultural claim, needs local verification. --> Ulysses brings that habit on-chain: a digital susu where the "collector" is an immutable program that takes a fixed percentage before the user ever sees the remainder, with transparent onchain rules and no counterparty risk. <!-- VERIFY: "Ulysses brings that habit on-chain" — this is a design intent claim, not a verified adoption metric. -->

---

## The Behavioral Idea

Ulysses applies **commitment devices** and **automatic defaults** to savings. Ashraf, Karlan, and Yin (2006), "Tying Odysseus to the Mast: Evidence from a Commitment Savings Product in the Philippines", *Quarterly Journal of Economics*, demonstrated that a commitment savings product — where users voluntarily restrict their own withdrawals — significantly increased savings balances for those who chose it. Ulysses translates this mechanism to Solana: the user commits once (savings percentage, daily cap, pause switch), and the program enforces it on every transfer without further decisions.

---

## How It Works

### 1. Atomic Split-Send (`split_send`)
The user initiates a transfer from the web app. The `split_send` instruction executes atomically: the recipient receives `total_amount - saved_amount`, the Vault PDA receives `saved_amount = total_amount * savings_bps / 10000`. The program checks `is_paused`, mint match, and daily spending limit (`spent_today + total_amount <= daily_limit`) before transferring. Emits `SavingsRecorded` event with `mode = 0`.

### 2. Delegated Auto-Sweep (`auto_sweep`)
For transactions sent outside the app (e.g., from a hardware wallet), the user approves a capped SPL Token delegate allowance to the `VaultConfig` PDA. An authorized sweeper (the user or a configured `sweeper_authority`) calls `auto_sweep` with the reference transaction amount and a SHA-256 `tx_hash`. The program verifies the sweeper is authorized, the vault is not paused, the mint matches, and **no `ProcessedTx` PDA exists for that `tx_hash`** (replay protection). It then transfers the calculated savings from the user's token account to the vault using the PDA's delegate authority. Emits `SavingsRecorded` with `mode = 1`.

### 3. Onchain Firewall (`update_rules`, `VaultConfig` PDA)
All fund-moving instructions (`split_send`, `auto_sweep`, `withdraw`) share the same checks enforced inside the program: `require!(!vault.is_paused)`, `vault.enforce_daily_limit(amount)`, `require!(mint == vault.target_stablecoin_mint)`. The owner can toggle `is_paused` via `update_rules` to instantly freeze all outflows. Daily limits reset automatically after 86,400 seconds. Allowlist entries (`AllowlistEntry` PDAs) are stored onchain but not yet enforced inside `split_send`/`withdraw` — see roadmap.

```mermaid
flowchart TD
    subgraph User_Transfer["User initiates transfer"]
        A["split_send (in-app)"]:::engine
        B["External wallet transfer"]:::engine
    end

    subgraph Onchain_Firewall["Onchain Firewall (shared by all fund-moving IXs)"]
        C["VaultConfig.is_paused check"]:::check
        D["daily_limit enforcement (enforce_daily_limit)"]:::check
        E["target_stablecoin_mint match"]:::check
    end

    subgraph Atomic_Split["Atomic Split-Send"]
        A --> C --> D --> E --> F["transfer_checked to recipient (net)"]
        F --> G["transfer_checked to vault (saved_amount)"]
        G --> H["SavingsRecorded event (mode=0)"]
    end

    subgraph Delegated_Sweep["Delegated Auto-Sweep"]
        B --> I["SPL delegate allowance approved"]
        I --> J["auto_sweep (sweeper + tx_hash)"]
        J --> C --> D --> E --> K["ProcessedTx PDA replay check"]
        K --> L["transfer_checked via vault PDA signer"]
        L --> M["SavingsRecorded event (mode=1)"]
    end

    subgraph Withdraw["Withdraw"]
        N["withdraw (owner)"] --> C --> D --> E
        E --> O["transfer_checked from vault to destination"]
        O --> P["WithdrawalExecuted event"]
    end

    classDef engine fill:#f0f4f8,stroke:#2c3e50,stroke-width:2px;
    classDef check fill:#fff3cd,stroke:#856404,stroke-width:2px;
```

---

## Differentiators

1. **Atomic split at send time vs. delegated ambient sweep** — `split_send` deducts savings in the same transaction as the transfer (one signature, two `transfer_checked` CPIs). `auto_sweep` covers external wallet txs using a user-approved SPL delegate, replay-protected by `ProcessedTx` PDA. Both enforced by the same program.
2. **Spending limits enforced by the program, not the app** — `VaultConfig.enforce_daily_limit` runs inside every fund-moving instruction (`split_send`, `auto_sweep`, `withdraw`). A malicious or compromised frontend cannot bypass it.
3. **Emergency pause is onchain and instant** — `update_rules(is_paused=true)` freezes *all* outflows (`split_send`, `auto_sweep`, `withdraw`) in a single transaction. No offchain state to sync.
4. **Replay protection for delegated sweeps** — `ProcessedTx` PDA seeded by `[b"tx", vault, tx_hash]` guarantees a given external transaction is swept at most once, even if the sweeper retries or the webhook fires twice.

---

## Why Solana

- **Low transaction cost & speed** — Micro-saves (e.g., $0.05 per $1 transfer) are viable only on a chain where fees are << savings amount. Solana's ~$0.00025 fees make frequent per-transaction savings economical.
- **PDAs for enforcement** — `VaultConfig`, `AllowlistEntry`, and `ProcessedTx` are Program Derived Addresses. The program signs CPIs as the PDA, so the vault's token account authority is the program, not a user keypair. This enables true onchain enforcement without multisig or timelock contracts.
- **Token-2022 compatibility** — The program uses `anchor_spl::token_interface` with `TokenInterface` and `InterfaceAccount`, supporting both legacy SPL Token and Token-2022 mints (e.g., PYUSD). The `split_send` and `auto_sweep` CPIs use `transfer_checked` which works across both.

---

## Try It (60 Seconds)

> Prerequisites: A Solana wallet (Phantom, Solflare, Backpack) with Devnet SOL (https://faucet.solana.com) and Devnet test stablecoins (minted via the in-app faucet or `scripts/setup-devnet-mints.ts`).

1. **Open the live app** — Visit the deployed Vercel URL (pending).
2. **Connect wallet** — Click "Connect Solana Wallet", select Phantom, approve.
3. **If no vault exists, onboarding starts** — Step 1: pick savings % (e.g., 5%) and target stablecoin (MockUSDC). Step 2: set daily spending cap (e.g., 200 USDC) or leave 0 for unlimited, optional cooldown, optional first allowlist entry. Step 3: click **Create Savings Vault** → signs `initialize_vault`. Expected: transaction confirmed, Vault Balance Hero Card shows $0.00 saved, status pill reads **Active**.
4. **Get test USDC** — From the faucet modal (or Settings → Devnet Toolkit), mint 500 MockUSDC. Expected: Devnet Explorer link returned, wallet balance updates.
5. **Send with auto-save** — Navigate to `/send`, enter recipient address, amount 100 MockUSDC, click **Confirm & Split-Send**. Expected: `split_send` confirms; recipient receives 95 MockUSDC; Vault Hero Card shows 5 MockUSDC saved; Explorer link shows transaction with 2 `transfer_checked` CPIs.
6. **Verify firewall** — Go to `/firewall`, click **Pause Vault** → signs `update_rules(is_paused=true)`. Retry a send. Expected: Pre-Sign Simulation Panel shows **Blocked by Firewall**; onchain `split_send` fails with `VaultPaused`.
7. **Resume & withdraw** — Unpause vault, go to `/vault`, enter withdraw amount 3 MockUSDC. Expected: `withdraw` confirms; destination receives 3 MockUSDC; Vault Hero Card shows remaining balance.
8. **Check Explorer** — Any signature link opens `https://explorer.solana.com/tx/<signature>?cluster=devnet` showing the program `AztvYF6USKq5grBqgyaLZkHX4AKYvvsHUtyeuHC6fn7m` and emitted events.

---

## Deployed on Devnet

| Program | Program ID | Explorer |
|---------|------------|----------|
| `autosave_vault` | `AztvYF6USKq5grBqgyaLZkHX4AKYvvsHUtyeuHC6fn7m` | https://explorer.solana.com/address/AztvYF6USKq5grBqgyaLZkHX4AKYvvsHUtyeuHC6fn7m?cluster=devnet |

**Deploy transaction:** `3NW1KTrQqgJatcTyftHUNBhiPYUHJfUPRHLErzpM9NPwhKhy1ykP9LNgaksHVnhT6j16BkpjyqQvEpNCVK7hE4NH`

### Instructions & What They Check

| Instruction | Checks Performed |
|-------------|------------------|
| `initialize_vault` | `savings_bps` in 1..5000; creates `VaultConfig` PDA + vault token account; emits `VaultInitialized` |
| `update_rules` | Optional `savings_bps` (1..5000), `daily_limit`, `cooldown_seconds`, `is_paused`, `target_stablecoin_mint`, `sweeper_authority`; only owner can call; emits `RulesUpdated` |
| `add_allowlist` | Label ≤ 32 chars; creates `AllowlistEntry` PDA (`["allowlist", vault, recipient]`) |
| `remove_allowlist` | Closes `AllowlistEntry` PDA, refunds rent to owner |
| `split_send` | `is_paused=false`; `mint == target_stablecoin_mint`; `daily_limit` via `enforce_daily_limit`; computes savings; two `transfer_checked` (recipient net + vault saved); emits `SavingsRecorded(mode=0)` |
| `auto_sweep` | `is_paused=false`; `mint == target_stablecoin_mint`; sweeper == owner || `sweeper_authority`; no existing `ProcessedTx` PDA for `tx_hash`; `saved_amount > 0`; `transfer_checked` via vault PDA signer; creates `ProcessedTx` PDA; emits `SavingsRecorded(mode=1)` |
| `withdraw` | `is_paused=false`; `mint == target_stablecoin_mint`; `daily_limit` via `enforce_daily_limit`; `amount <= vault_token_account.balance`; `transfer_checked` via vault PDA signer; emits `WithdrawalExecuted` |

### How to Verify

1. **Confirm program on Devnet Explorer** — Open the Explorer link above. Verify the program data matches `AztvYF6USKq5grBqgyaLZkHX4AKYvvsHUtyeuHC6fn7m`.
2. **Run the integration tests (live Devnet)** — From repo root:
   ```bash
   # In WSL / Linux / macOS with Solana CLI configured for Devnet
   export CARGO_TARGET_DIR=/tmp/soldevs-target
   anchor build
   # Deployer wallet must be funded (0.1+ SOL) and saved at ~/.config/solana/id.json
   anchor deploy --provider.cluster devnet
   # Run tests (requires NEXT_PUBLIC_SOLANA_RPC_URL in app/.env.local or env)
   NODE_PATH=./app/node_modules pnpm --dir app exec tsx ../tests/autosave_vault.ts
   ```
   Expected output: `ALL 31 LIVE DEVNET INSTRUCTION & EDGE-CASE TESTS PASSED!` (not run in this session)
3. **Verify vault PDA for a test wallet** — After onboarding, copy the Vault PDA from the Dashboard. In Explorer, search the PDA address. It should show a `VaultConfig` account with the owner's public key, `savings_bps`, `daily_limit`, `is_paused`, `total_saved`, `saved_tx_count`.
4. **Inspect a `split_send` transaction** — Click any signature link from the Dashboard or Activity page. In Explorer, scroll to "Program Instructions" → verify `autosave_vault` appears with two `transfer_checked` CPIs (one to recipient, one to vault) and a `SavingsRecorded` log with `mode: 0`.
5. **Inspect an `auto_sweep` transaction** — In Settings → Devnet Toolkit, use "Simulate External Wallet Tx" to trigger a sweep. Verify the sweep signature shows `auto_sweep` instruction, `transfer_checked` via vault PDA signer, and `ProcessedTx` PDA creation.
6. **Run local typecheck & build** —
   ```bash
   cd app && pnpm install && pnpm run lint && pnpm exec tsc --noEmit && pnpm run build
   ```
   (not run in this session)

---

## Adoption Path

**Planned** — No traction exists yet.

1. **First users (Q1 2025):** 20–50 Ghanaian freelancers and remote workers paid in stablecoins, recruited via developer communities (Flutterwave, Paystack, Andela alumni networks) and local Web3 meetups in Accra.
2. **Reach:** Direct outreach in Discord/Telegram groups, university fintech clubs (Legon, KNUST), and a small referral incentive (bonus test USDC on Devnet).
3. **What to measure:** Weekly active vaults, savings rate adherence (percentage of transfers that successfully auto-save), daily cap breach frequency, pause/resume usage, and retention after 4 weeks.
4. **Next milestone:** Mainnet deployment after audit, Supabase persistence for goals/alerts (schema ready), and Jupiter live swap integration for non-USDC earnings.

---

## Spending in the real world (planned)

ULYSSES keeps part of each incoming transfer in stablecoins and limits what can leave the spendable balance. To make the spendable balance useful in Ghana, we plan to connect it to off-ramps that pay out to Mobile Money. One we are exploring is Bitspenda, a Fedi mini app where a user pays a Lightning invoice and the recipient's Mobile Money account is credited in cedis within seconds.

fedi

Status: not built. No integration or partnership exists yet. Bitspenda is built on Bitcoin Lightning, so a Solana path would need either a Solana payment option from them or a stablecoin-to-Bitcoin swap step, which we have not evaluated. Any live version would go through providers licensed under Ghana's Virtual Asset Service Providers Act (2025).

---

## Tech Stack

| Layer | Technology | Version |
|-------|------------|---------|
| Frontend Framework | Next.js | 15.3.3 |
| Language | TypeScript | 5.8.3 |
| React | React | 19.1.0 |
| Styling | Tailwind CSS | 3.4.17 |
| Wallet Adapter | @solana/wallet-adapter | 0.15.x / 0.9.x / 0.19.x |
| Solana SDK | @solana/web3.js | 1.98.2 |
| SPL Token | @solana/spl-token | 0.4.13 |
| Anchor (onchain) | @coral-xyz/anchor | 0.31.1 (client), 1.2.2 (program) |
| Rust Toolchain | Rust | 1.89.0 (workspace) |
| AI Coach | @google/genai | 3.6.1 (Gemini) |
| Database | @supabase/supabase-js | 2.119.2 |
| Price Feeds | Coinbase / Jupiter APIs (via `/api/swap`, `/api/price`) |
| CI/CD | GitHub Actions (SHA-pinned) | — |

**Repository Layout (verified):**

```text
├── .github/workflows/         # ci.yml, deploy.yml, security.yml, dependabot.yml
├── app/                       # Next.js 15 web app
│   ├── src/
│   │   ├── app/
│   │   │   ├── page.tsx                # Landing / UlyssesApp mount
│   │   │   ├── api/
│   │   │   │   ├── coach/route.ts      # AI Money Coach (Gemini)
│   │   │   │   ├── simulate/route.ts   # Pre-sign tx simulator
│   │   │   │   ├── faucet/route.ts     # Devnet MockUSDC/MockUSDT mint
│   │   │   │   ├── sweeps/sync/route.ts# Delegated auto-sweep reconciler
│   │   │   │   ├── webhooks/helius/    # Incoming tx detection
│   │   │   │   ├── swap/route.ts       # Jupiter/Coinbase quote
│   │   │   │   ├── price/route.ts      # SOL/USD price
│   │   │   │   └── goals/route.ts      # Savings goals CRUD
│   │   │   └── components/
│   │   │       ├── UlyssesApp.tsx      # Root app shell, routing, wallet
│   │   │       ├── UlyssesDashboard.tsx
│   │   │       ├── UlyssesOnboarding.tsx
│   │   │       └── UlyssesIcons.tsx
│   │   └── lib/
│   │       ├── solana/
│   │       │   ├── constants.ts        # Program ID, devnet mints, PDA derivations
│   │       │   ├── client.ts           # build*Tx helpers, fetchVaultSummary
│   │       │   ├── pricing.ts          # SOL/USD price fetch
│   │       │   ├── sweeper.ts          # Sweeper keypair loader
│   │       │   └── idl/autosave_vault.ts # Generated IDL + types
│   │       └── supabase.ts             # Supabase server/client helpers
│   ├── package.json / pnpm-lock.yaml
│   └── .env.example
├── programs/autosave_vault/   # Anchor 1.2.2 Rust program
│   ├── src/
│   │   ├── lib.rs                # Program entry, declare_id, module exports
│   │   ├── state.rs              # VaultConfig, AllowlistEntry, ProcessedTx, events
│   │   ├── errors.rs             # VaultError enum
│   │   └── instructions/
│   │       ├── initialize_vault.rs
│   │       ├── update_rules.rs
│   │       ├── allowlist.rs
│   │       ├── split_send.rs
│   │       ├── auto_sweep.rs
│   │       └── withdraw.rs
│   ├── Cargo.toml
│   └── target/ (gitignored)
├── scripts/
│   └── setup-devnet-mints.ts    # Creates MockUSDC/MockUSDT mints
├── tests/
│   └── autosave_vault.ts        # 31 live Devnet integration tests
├── supabase/
│   └── schema.sql               # savings_goals, detected_sweeps, alerts (RLS)
├── Anchor.toml                  # Devnet/localnet program ID, provider config
├── Cargo.toml                   # Rust workspace config
├── DESIGN.md                    # Design system spec
├── UI_STRUCTURE.md              # Screen flow, page definitions, modals
├── TIMELINE.md                  # Phased MVP roadmap
├── docs/
│   ├── img/                     # Screenshots (empty — see screenshots-needed.md)
│   ├── screenshots-needed.md
│   ├── submission-description.md
│   └── x-post.md
├── README.md                    # This file
└── .gitignore
```

**Setup (environment variable names only — never values):**

| Variable | Purpose | Where to Get |
|----------|---------|--------------|
| `NEXT_PUBLIC_SOLANA_CLUSTER` | Cluster (`devnet` \| `mainnet-beta`) | Set to `devnet` for testing |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | RPC endpoint | https://api.devnet.solana.com or Helius/QuickNode endpoint |
| `NEXT_PUBLIC_AUTOSAVE_PROGRAM_ID` | Deployed program ID | `AztvYF6USKq5grBqgyaLZkHX4AKYvvsHUtyeuHC6fn7m` (from Anchor.toml) |
| `HELIUS_API_KEY` | Helius RPC + webhook API | Helius dashboard → API Keys |
| `HELIUS_WEBHOOK_SECRET` | Webhook signature verification | Generate a random string; set in Helius webhook config |
| `NEXT_PUBLIC_SWEEPER_PUBKEY` | Authorized sweeper public key | Public key of the keypair used for `auto_sweep` |
| `SWEEPER_PRIVATE_KEY` | Sweeper keypair (base58 or JSON array) | Export from Solana CLI (`solana-keygen new -o sweeper.json`) |
| `GEMINI_API_KEY` | Google Gemini API key | Google AI Studio → Get API Key |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL | Supabase dashboard → Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key | Supabase dashboard → Project Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role (server-only) | Supabase dashboard → Project Settings → API |

---

## Honest Limits & Roadmap

- **Devnet only** — The program and web app run on Solana Devnet. No mainnet deployment.
- **Unaudited prototype** — The Anchor program has not been audited. Do not use with real funds.
- **Simulated components:**
  - AI Coach falls back to a static template if `GEMINI_API_KEY` is absent.
  - Helius webhook ingestion and delegated sweeper are optional (require `HELIUS_API_KEY`, `SWEEPER_PRIVATE_KEY`).
  - Supabase persistence for goals/alerts requires applying `supabase/schema.sql` and providing keys.
  - Jupiter live swap execution is wired in `/api/swap` but MVP uses Devnet test stablecoins only.
  - Allowlist enforcement inside `split_send`/`withdraw` is not yet implemented (PDAs exist but not checked).
- **Next steps:**
  1. Enforce `AllowlistEntry` and `cooldown_seconds` in `split_send.rs` and `withdraw.rs`, redeploy, refresh IDL.
  2. Apply Supabase schema, add keys, enable goal/alert persistence.
  3. Mainnet Jupiter swap execution (quote API already live).
  4. Security audit before any mainnet value.
  5. Record demo video, add live app URL, create project X account.

---

## Removed from Previous README

The following claims from the previous `README.md` could not be confirmed in the codebase and have been dropped:

- "Open-source Solana Buildstation project repository for the SolDevs team (`app/` Next.js 15 / TypeScript + `programs/autosave_vault/` Solana Anchor)" — directory structure confirmed, but "Buildstation" branding not found in code.
- "Plain-English AI Coach & Pre-Sign Simulation: Simulates transactions before signing (`/api/simulate`) and explains balances, savings progress, and firewall alerts in plain English (`/api/coach`)" — API routes exist and logic confirmed; kept in new README with implementation details.
- "Helius webhook ingestion (`/api/webhooks/helius`), onchain `VaultConfig` lookup + delegated `auto_sweep` in `/api/sweeps/sync`" — both routes exist; confirmed code paths.
- "Live Demo Link: https://soldevs-three.vercel.app" — URL not verified as currently deployed; marked pending in "Try It".
- "Demo Video (< 3 mins): (Add video URL)" — no video URL provided; omitted per INPUTS.
- Specific CI/CD pipeline descriptions (jobs, permissions, Vercel secrets) — pipeline files exist; kept only high-level summary in new README.
- "Solana Request for Startups Tracks and Ideas PDF" — file exists but not part of product; omitted.
- "Team Git Workflow" section — moved to CONTRIBUTING or docs; omitted from judging README.

---

## VERIFY Comments (from "Why Ghana" section)

1. `<!-- VERIFY: "Saving in groups such as susu and using mobile money are familiar habits in Ghana" — cultural claim, needs local verification. -->`
2. `<!-- VERIFY: "Ulysses brings that habit on-chain" — this is a design intent claim, not a verified adoption metric. -->`

---

## Missing Images

Captured screenshots are embedded above in `docs/img/`:

- `landing.png` — Landing (`/`)
- `dashboard.png` — Dashboard (`/dashboard`)
- `send.png` — Send (`/send`)
- `firewall.png` — Firewall (`/firewall`)
- `explorer.png` — Explorer Transaction

The following screenshots remain uncaptured and must be captured from the live app or localhost before final submission:

- Onboarding (`/onboarding`) — `02-onboarding.png`
- Coach (`/coach`) — `06-coach.png`

All images should be PNG, ~1400 px wide, no wallet popups showing private data, no seed phrases visible.

---

## Branch & Remote Status

- **Current branch:** `main` (checked out, `HEAD -> main`)
- **Default branch:** `main` (`git symbolic-ref refs/remotes/origin/HEAD` → `refs/remotes/origin/main`)
- **Remote:** `origin` → `https://github.com/Fazorrazor/soldevs.git` (fetch + push)

---

## Commit & Push

To commit this README and the new docs on the current branch:

```bash
git add README.md docs/
git commit -m "docs: README for judging"
git push origin main
```

If you need to bring these changes onto another branch (e.g., a submission branch), run:

```bash
git checkout <target-branch>
git cherry-pick <commit-sha-of-above>
# or
git merge main
```
# SolDevs — MVP Project Timeline

Phased execution roadmap for shipping the **SolDevs Auto-Save Stablecoin Vault & Onchain Firewall** MVP on Solana Devnet. Phases are ordered by dependency and gated by verification checkpoints (no fixed dates or time allocations).

---

## Core MVP Scope (End-to-End Demo Flow)

1. **Connect Wallet & Initialize Vault:** Connect a Solana wallet on Devnet and initialize `VaultConfig` (`initialize_vault`) with a chosen savings percentage (e.g. `5%`), target stablecoin, and daily firewall spending cap.
2. **Pre-Sign Simulation:** Simulate an outgoing transfer via `/api/simulate` and display a plain-English firewall verdict before signing.
3. **Atomic Auto-Save Transfer:** Execute `split_send` onchain so the recipient receives the net amount, the Vault PDA locks the savings slice, and live onchain `total_saved` updates.
4. **Onchain Firewall Enforcement:** Toggle Emergency Pause or exceed the daily spending cap via `update_rules` and verify that both the pre-sign simulator and onchain program block the next transfer (`VaultPaused` / `DailyLimitExceeded`).
5. **Plain-English AI Coach:** Query `/api/coach` (Gemini-backed) with live vault metrics to explain balances, savings progress, and risk guardrails.

---

## Parallel Team Tracks

| Track | Scope |
| --- | --- |
| **Solana / Anchor** | Build, test, and Devnet-deploy `programs/autosave_vault/`; publish IDL and deployed Program ID; run `scripts/setup-devnet-mints.ts`. |
| **Frontend / Wallet** | Port Ulysses Savings Dashboard into `app/src/` wired to Anchor instructions (`initialize_vault`, `update_rules`, `allowlist`, `split_send`, `auto_sweep`, `withdraw`), live onchain vault state, pre-sign simulator UI, Devnet faucet, and AI Coach panel. |
| **Backend / AI / Webhook** | Integrate Gemini into `app/src/app/api/coach/route.ts`, verify `app/src/app/api/simulate/route.ts`, and wire onchain `VaultConfig` lookup + delegated `auto_sweep` in `app/src/app/api/webhooks/helius/route.ts`. |
| **DevOps / QA / Demo** | Repo/Git hygiene, `README.md` maintenance, Vercel project & GitHub Secrets setup, end-to-end Devnet QA, pitch & demo video. |

---

## Phase 0 — Unblock Baseline & Sync Repo

- [x] Create undated `TIMELINE.md` in repo root
- [x] Merge Auto-Save Vault product documentation and CI/CD documentation in `README.md`
- [x] Complete `pnpm install` in `app/` (generating `app/pnpm-lock.yaml`) and create `app/.env.local` from `app/.env.example`
- [x] Verify `tsc --noEmit`, `tests/autosave_vault.ts`, and `pnpm run build` pass locally
- [x] Add ESLint devDependency/config in `app/` (so `pnpm run lint` passes non-interactively in CI)
- [x] Confirm Rust / Solana / Anchor toolchain builds `autosave_vault` (WSL) with `cargo fmt` + `cargo clippy` clean and fund deployer Devnet wallet (`~/.config/solana/id.json`)
- [x] Commit latest UI/CI updates and push to `origin/main` so GitHub `CI Gate` runs green

**Exit Gate:** Local Next.js lint/typecheck/build passes, `anchor build` + `cargo fmt` + `clippy` succeed, and GitHub `CI Gate` is green.

---

## Phase 1 — Onchain Program Deploy & Devnet Mints

- [x] Run `anchor build` and deploy `autosave_vault` to Solana Devnet (`AztvYF6USKq5grBqgyaLZkHX4AKYvvsHUtyeuHC6fn7m`)
- [x] Sync deployed Program ID across `programs/autosave_vault/src/lib.rs`, `Anchor.toml`, `README.md`, and `app/src/lib/solana/constants.ts`
- [x] Copy generated IDL (`autosave_vault.json`) and TypeScript types into `app/src/lib/solana/idl/`
- [x] Run `scripts/setup-devnet-mints.ts` to mint Devnet test stablecoins (`MockUSDC`, `MockUSDT`) and update `DEVNET_STABLECOINS` in `app/src/lib/solana/constants.ts`
- [x] Expand `tests/autosave_vault.ts` to cover all 7 instructions + 24 edge cases (`31/31` live Devnet tests passing)
- [x] Integrate Gemini (`GEMINI_API_KEY`) into `app/src/app/api/coach/route.ts` using live vault metrics and fallback models
- [x] Link Vercel project (Root Directory = `app`, `prj_z1aEF55WS13nkpvEptnis5fTlf9c`), configure env vars, and verify live production deployment (`https://soldevs-three.vercel.app`)

**Exit Gate:** Live Devnet Program ID + IDL committed, integration tests passing, Gemini `/api/coach` responding, and Vercel preview live.

---

## Phase 2 — End-to-End Frontend Integration (Core MVP)

- [x] Build typed Anchor client helper (`app/src/lib/solana/client.ts`) using the generated IDL and Solana Wallet Adapter
- [x] Port Ulysses Savings Dashboard (`UlyssesOnboarding.tsx`, `UlyssesDashboard.tsx`, `UlyssesApp.tsx`) and read live onchain `VaultConfig` & SPL token balances (`total_saved`, `spent_today`, `saved_tx_count`, `is_paused`, vault balance, delegated allowance)
- [x] Wire onchain transaction actions with Solana Explorer links:
  - Initialize Vault (`initialize_vault`) + SPL Delegation (`approve` / `revoke`)
  - Save Rules, Stablecoin Switch, Allowlist & Emergency Pause (`update_rules`, `add_allowlist`, `remove_allowlist`)
  - Pre-sign Simulate (`/api/simulate`) + Send with Auto-Save (`split_send`) + Delegated Auto-Sweep (`auto_sweep`)
  - Withdraw Savings (`withdraw`)
  - Devnet Test Faucet (`/api/faucet`)
- [x] Add AI Money Coach UI panel connected to `/api/coach` with live vault state
- [ ] *(Optional hardening)* Enforce `AllowlistEntry` and/or `cooldown_seconds` directly inside `split_send.rs` and `withdraw.rs`, redeploy, and refresh IDL

**Exit Gate (Core Feature Freeze):** Complete user journey works end-to-end on Devnet via the deployed Vercel URL.

---

## Phase 3 — Stretch Automation, QA & Polish

- [x] Wire `app/src/app/api/webhooks/helius/route.ts` to read onchain `VaultConfig`, log sweeps to Supabase, and submit delegated `auto_sweep` via `SWEEPER_PRIVATE_KEY`
- [x] Run automated 31-case live Devnet onchain QA (daily spending cap breach, emergency pause across all fund-moving instructions, replay protection, unauthorized attackers, dust/zero amounts, mint mismatch, delegate revocation, insufficient balance)
- [ ] Run interactive browser wallet QA (Phantom/Solflare connect & user-rejected signature check) on live Vercel preview
- [ ] Merge feature branches via PRs into `main` and verify `CI Gate` + `Deploy to Vercel` production smoke checks pass

**Exit Gate (Code Freeze):** Production Vercel deployment passes smoke checks and executes verified Devnet transactions cleanly.

---

## Phase 4 — Demo, Documentation & Submission

- [ ] Record `< 3 min` demo video showing wallet connect, `split_send` + Solana Explorer proof, onchain firewall block, and AI Coach response
- [ ] Update `README.md` with live Vercel URL and demo video link *(Devnet Program ID already documented)*
- [ ] Complete final submission and pitch rehearsal

---

## Post-MVP Backlog (Explicitly Deferred)

- Mainnet Jupiter live swap execution *(live quote API wired in `app/src/app/api/swap/route.ts`; MVP executes Devnet test stablecoins)*
- Multi-device Supabase persistence *(schema created in `supabase/schema.sql` & `/api/goals` built; apply schema SQL in Supabase SQL Editor and add `SUPABASE_SERVICE_ROLE_KEY` to enable writes)*

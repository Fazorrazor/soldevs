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
| **Frontend / Wallet** | Wire `app/src/app/page.tsx` to Anchor instructions (`initialize_vault`, `update_rules`, `split_send`, `withdraw`), live onchain vault state, pre-sign simulator UI, and AI Coach panel. |
| **Backend / AI / Webhook** | Integrate Gemini into `app/src/app/api/coach/route.ts`, verify `app/src/app/api/simulate/route.ts`, and (stretch) wire onchain `VaultConfig` lookup + delegated `auto_sweep` in `app/src/app/api/webhooks/helius/route.ts`. |
| **DevOps / QA / Demo** | Repo/Git hygiene, `README.md` maintenance, Vercel project & GitHub Secrets setup, end-to-end Devnet QA, pitch & demo video. |

---

## Phase 0 — Unblock Baseline & Sync Repo

- [x] Create undated `TIMELINE.md` in repo root
- [x] Merge Auto-Save Vault product documentation and CI/CD documentation in `README.md`
- [x] Complete `pnpm install` in `app/` (generating `app/pnpm-lock.yaml`) and create `app/.env.local` from `app/.env.example`
- [x] Verify `tsc --noEmit`, `tests/autosave_vault.ts`, and `pnpm run build` pass locally
- [ ] Add ESLint devDependency/config in `app/` (so `pnpm run lint` passes non-interactively in CI)
- [ ] Commit scaffolded files (`app/`, `programs/`, `scripts/`, `tests/`, `TIMELINE.md`) and push to `origin/main` so GitHub `CI Gate` runs cleanly
- [ ] Confirm Rust / Solana / Anchor toolchain builds `autosave_vault` (WSL / Linux / macOS) and fund deployer Devnet wallet (`~/.config/solana/id.json`)

**Exit Gate:** Local Next.js build passes, `anchor build` succeeds, and GitHub `CI Gate` is green.

---

## Phase 1 — Onchain Program Deploy & Devnet Mints

- [ ] Run `anchor build` and `anchor deploy --provider.cluster devnet`
- [ ] Sync deployed Program ID across `programs/autosave_vault/src/lib.rs`, `Anchor.toml`, and `app/src/lib/solana/constants.ts`
- [ ] Copy generated IDL (`target/idl/autosave_vault.json`) into `app/src/lib/solana/`
- [ ] Run `scripts/setup-devnet-mints.ts` to mint Devnet test stablecoins and update `DEVNET_STABLECOINS` in `app/src/lib/solana/constants.ts`
- [ ] Expand `tests/autosave_vault.ts` to cover `initialize_vault` -> `split_send` -> `update_rules` (pause/cap) -> blocked transfer -> `withdraw`
- [ ] Integrate Gemini (`GEMINI_API_KEY`) into `app/src/app/api/coach/route.ts` using live vault metrics
- [ ] Link Vercel project (Root Directory = `app`), add `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` to GitHub Secrets, and verify preview deployment

**Exit Gate:** Live Devnet Program ID + IDL committed, integration tests passing, Gemini `/api/coach` responding, and Vercel preview live.

---

## Phase 2 — End-to-End Frontend Integration (Core MVP)

- [ ] Build typed Anchor client helper (`app/src/lib/solana/vaultClient.ts`) using the generated IDL and Solana Wallet Adapter
- [ ] Read live onchain `VaultConfig` and SPL token balances in `app/src/app/page.tsx` (`total_saved`, `spent_today`, `saved_tx_count`, `is_paused`, vault balance)
- [ ] Wire onchain transaction actions with Solana Explorer links:
  - Initialize Vault (`initialize_vault`)
  - Save Rules & Emergency Pause (`update_rules`)
  - Pre-sign Simulate (`/api/simulate`) + Send with Auto-Save (`split_send`)
  - Withdraw Savings (`withdraw`)
- [ ] Add AI Money Coach UI panel connected to `/api/coach` with live vault state
- [ ] *(Optional hardening)* Enforce `AllowlistEntry` and/or `cooldown_seconds` in `split_send.rs` and `withdraw.rs`, redeploy, and refresh IDL

**Exit Gate (Core Feature Freeze):** Complete user journey works end-to-end on Devnet via the deployed Vercel URL.

---

## Phase 3 — Stretch Automation, QA & Polish

- [ ] *(Stretch — defer if Core MVP needs hardening)* Wire `app/src/app/api/webhooks/helius/route.ts` to read onchain `VaultConfig` and submit delegated `auto_sweep` via `SWEEPER_PRIVATE_KEY`
- [ ] Run end-to-end Devnet QA covering:
  - New wallet onboarding (no vault PDA yet)
  - Daily spending cap breach (`DailyLimitExceeded` caught by simulator and program)
  - Emergency pause active (`VaultPaused` caught by simulator and program)
  - Insufficient balance and user-rejected wallet signature handling
- [ ] Merge feature branches via PRs into `main` and verify `CI Gate` + `Deploy to Vercel` production smoke checks pass

**Exit Gate (Code Freeze):** Production Vercel deployment passes smoke checks and executes verified Devnet transactions cleanly.

---

## Phase 4 — Demo, Documentation & Submission

- [ ] Record `< 3 min` demo video showing wallet connect, `split_send` + Solana Explorer proof, onchain firewall block, and AI Coach response
- [ ] Update `README.md` with final Devnet Program ID, live Vercel URL, and demo video link
- [ ] Complete final submission and pitch rehearsal

---

## Post-MVP Backlog (Explicitly Deferred)

- Mainnet Jupiter v6 live swap execution (MVP uses Devnet test stablecoins and deterministic quote fallback in `app/src/app/api/swap/route.ts`)
- Supabase persistence for historical savings streaks, analytics, and multi-device goals (MVP reads live state from onchain `VaultConfig` and Solana RPC)
- Automated Helius webhook relayer sweeping external wallet transactions (only if Core MVP `split_send` is complete and verified)

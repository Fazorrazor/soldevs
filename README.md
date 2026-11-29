![Ulysses by SolDevs Banner](assets/ulysses-banner.png)

# Ulysses by SolDevs — Auto-Save Stablecoin Vault on Solana

Open-source Solana Buildstation application built by the **SolDevs** team (`app/` Next.js 15 / TypeScript + `programs/autosave_vault/` Solana Anchor).

## Demo

- **Live App:** https://soldevs-three.vercel.app
- **Demo Video (YouTube):** https://youtu.be/Jc-vxZe0teU
- **Solana Devnet Program:** [`AztvYF6USKq5grBqgyaLZkHX4AKYvvsHUtyeuHC6fn7m`](https://explorer.solana.com/address/AztvYF6USKq5grBqgyaLZkHX4AKYvvsHUtyeuHC6fn7m?cluster=devnet)

## What It Does

1. **Connect Wallet & Set Rules:** Users connect their Solana wallet (Phantom, Solflare, Backpack, or Mobile Wallet Adapter), choose a predefined **savings percentage per transaction** (1%–50%), pick their **preferred stablecoin** (`USDC`, `USDT`, or Token-2022 `PYUSD`), create Flexible or Target (`$500+`) savings plans, and configure daily spending limits, saved recipients, and instant pause.
2. **Automatic Per-Transaction Savings & Stablecoin Vault:** Outgoing transfers execute atomically via `split_send` (or automatically detect external SOL/token transfers and sweep the savings percentage via delegated `auto_sweep` with `ProcessedTx` PDA replay protection and live Jupiter SOL/USD pricing) so savings accrue directly in the user's non-custodial Vault PDA.
3. **Plain-English AI Coach & Pre-Sign Simulation:** Simulates transactions before signing (`/api/simulate`) and explains balances, savings progress, and daily limit alerts in plain English (`/api/coach`).

## Screenshots

### Landing & Guided Onboarding
![Ulysses Landing Page](assets/screenshots/landing-desktop.png)

### Vault Overview & Interactive 12-Week Projection
![Ulysses Dashboard Overview](assets/screenshots/dashboard-overview.png)

### Send & Save (USDC & SOL Live Split Breakdown)
![Ulysses Send and Save](assets/screenshots/send-and-save.png)

### Savings Rules, Auto-Save Allowance & Saved Recipients
![Ulysses Savings Rules](assets/screenshots/savings-rules.png)

### Responsive Mobile Experience (iOS & Android)
<table>
  <tr>
    <td align="center">
      <img src="assets/screenshots/mobile-overview.png" alt="Ulysses Mobile Overview" width="320" /><br />
      <sub><b>Mobile Overview &amp; Bottom Tab Bar</b></sub>
    </td>
    <td align="center">
      <img src="assets/screenshots/mobile-send.png" alt="Ulysses Mobile Send and Save" width="320" /><br />
      <sub><b>Mobile Send &amp; Save Split Preview</b></sub>
    </td>
  </tr>
</table>

## Solana Deployment (Devnet)

- **Network:** Solana Devnet (`https://api.devnet.solana.com`)
- **Program Name:** `autosave_vault` (Rust / Anchor `1.2.2`)
- **Program ID:** `AztvYF6USKq5grBqgyaLZkHX4AKYvvsHUtyeuHC6fn7m`
- **Solana Explorer:** https://explorer.solana.com/address/AztvYF6USKq5grBqgyaLZkHX4AKYvvsHUtyeuHC6fn7m?cluster=devnet
- **Deploy Transaction:** `3NW1KTrQqgJatcTyftHUNBhiPYUHJfUPRHLErzpM9NPwhKhy1ykP9LNgaksHVnhT6j16BkpjyqQvEpNCVK7hE4NH`

## Project Structure

```text
├── Anchor.toml                         # Anchor config (Devnet)
├── Cargo.toml                          # Rust workspace config
├── TIMELINE.md                         # Phased MVP execution timeline
├── programs/autosave_vault/            # Rust (Anchor) Solana program
│   └── src/
│       ├── lib.rs                      # Program entrypoints
│       ├── state.rs                    # VaultConfig, AllowlistEntry, ProcessedTx PDAs
│       ├── errors.rs                   # Custom firewall & savings errors
│       └── instructions/               # initialize_vault, update_rules, allowlist, split_send, auto_sweep, withdraw
├── app/                                # Next.js 15 + Tailwind + Solana Wallet Adapter + APIs
│   └── src/
│       ├── app/page.tsx                # Auto-Save & Stablecoin Vault dashboard
│       └── app/api/                    # Helius webhook, swap quote, tx simulator, AI coach
├── scripts/setup-devnet-mints.ts       # Creates Devnet test stablecoins for demos
└── tests/autosave_vault.ts             # Integration tests
```

## Setup & Local Development

### 1. Build & Deploy the Solana Program (WSL / Linux / macOS)

```bash
export CARGO_TARGET_DIR=/tmp/soldevs-target
anchor build

# Fund your Devnet wallet at https://faucet.solana.com, then deploy:
anchor deploy --provider.cluster devnet
```

### 2. Run the Next.js Web App

```bash
cd app
cp .env.example .env.local
pnpm install
pnpm dev
```

---

## CI/CD Pipeline

Scaffolded following top-starred GitHub SE/DevOps skill standards (SHA-pinned actions, least-privilege permissions, explicit job timeouts, fork-PR secret guardrails, security scanning, and post-deploy smoke checks):

- **`.github/workflows/ci.yml` (`CI Gate`)** — Runs on every push and PR to `main`:
  - **Web CI (`app/`, `pnpm`):** `lint`, TypeScript typecheck (`tsc --noEmit`), `test`, and `next build`.
  - **Solana Anchor CI (`.`, Rust):** `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, and `anchor build`.
  - **CI Gate:** Aggregates both jobs into one required status check for `main` branch protection.
- **`.github/workflows/security.yml` (`Security`)** — Runs on PRs to `main` and weekly on Mondays:
  - GitHub Dependency Review (`fail-on-severity: high`), `pnpm audit --audit-level=high`, and `cargo audit`.
- **`.github/workflows/deploy.yml` (`Deploy to Vercel`)** — Uses `vercel pull` → `vercel build` → `vercel deploy --prebuilt` with GitHub Environments and HTTP smoke checks:
  - Posts/updates a sticky **Preview URL** comment on internal PRs into `main`.
  - Deploys to **Production** on every push/merge to `main`.
- **`.github/dependabot.yml`** — Weekly dependency updates for GitHub Actions (`/`), npm (`/app`), and Cargo (`/`).
- **`.prettierrc` & `.lintstagedrc.json`** — Standardized formatting config ready for Husky pre-commit hooks.

### Enabling Vercel Deployments

Add these three repository secrets in **Settings → Secrets and variables → Actions**:

| Secret | Where to get it |
| --- | --- |
| `VERCEL_TOKEN` | Vercel Dashboard → Account Settings → Tokens |
| `VERCEL_ORG_ID` | `orgId` inside `.vercel/project.json` after running `vercel link` |
| `VERCEL_PROJECT_ID` | `projectId` inside `.vercel/project.json` after running `vercel link` |

> Set **Root Directory** to `app` in Vercel Project Settings so `vercel build` targets `app/package.json`. For instant rollback, run `vercel rollback`.

## Team Git Workflow

`main` is protected:

1. Create a feature branch (`git checkout -b feat/my-feature`).
2. Push your branch and open a Pull Request into `main`.
3. Wait for `CI Gate` to pass and get a teammate review before merging.

## Resources

- `Solana Request for Startups Tracks and Ideas_261128_140029.pdf` — Solana Request for Startups tracks and ideas speaker guide.

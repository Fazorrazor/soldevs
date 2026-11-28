# SolDevs

Solana Buildstation project repository for the SolDevs team (`app/` Next.js 15 / TypeScript + `programs/autosave_vault/` Solana Anchor).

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

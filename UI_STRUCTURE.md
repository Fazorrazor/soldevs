# SolDevs — UI Structure & Screen Specification

This document defines the complete page architecture, screens, modals, components, and onchain/API mappings for the **SolDevs Auto-Save Stablecoin Vault & Onchain Firewall** web application (`app/`).

---

## 1. Navigation & Screen Flow

```mermaid
flowchart TD
    Landing["/ (Landing & Wallet Connect)"]
    Onboarding["/onboarding (3-Step Vault Setup)"]
    Dashboard["/dashboard (Main Overview)"]
    Send["/send (Split-Send & Pre-Sign Guard)"]
    Activity["/activity (Detected Txs & Auto-Sweeps)"]
    Vault["/vault (Stablecoin Vault, Goals & Withdraw)"]
    Firewall["/firewall (Spending Caps, Allowlist & Pause)"]
    Coach["/coach (AI Money Coach)"]
    Settings["/settings (Rules & Devnet Demo Tools)"]

    Landing -->|Wallet connected · No Vault PDA| Onboarding
    Landing -->|Wallet connected · Vault exists| Dashboard
    Onboarding -->|initialize_vault confirmed| Dashboard

    Dashboard --> Send
    Dashboard --> Activity
    Dashboard --> Vault
    Dashboard --> Firewall
    Dashboard --> Coach
    Dashboard --> Settings
```

---

## 2. Global App Shell (Shared Across Authenticated Pages)

| Shell Region | Components | Purpose |
|---|---|---|
| **Top Navigation Bar** | Brand logo, Devnet network pill, primary route links, Emergency Pause status indicator, `WalletMultiButton` | Persistent navigation, wallet state, and immediate visibility if the vault is paused. |
| **Responsive Nav Drawer / Bottom Bar** | Mobile equivalents of Dashboard, Send, Activity, Firewall, Coach | Clean mobile experience for quick approvals and balance checks. |
| **Transaction Toast Stack** | Pending spinner → Confirmed link (Solana Explorer) or Blocked warning | Real-time feedback for every Anchor instruction and firewall rejection. |

---

## 3. Page & Screen Definitions

### Screen 1: Landing & Wallet Connect (`/`)
* **Purpose:** Entry screen for disconnected visitors explaining how automatic per-transaction saving into stablecoins works.
* **Key Sections:**
  1. Hero value proposition + "Connect Solana Wallet" primary CTA (Phantom, Solflare, Backpack via Wallet Standard).
  2. 3-card visual explainer: *Connect Wallet → Auto-Save % Per Transaction → Convert & Lock in Your Chosen Stablecoin*.
  3. Live Devnet Program verification badge (`AztvYF6USKq5grBqgyaLZkHX4AKYvvsHUtyeuHC6fn7m` with Explorer link).
* **Transition Logic:** On wallet connect, checks if `VaultConfig` PDA (`["vault", owner]`) exists on Devnet → routes to `/onboarding` if missing, or `/dashboard` if active.

---

### Screen 2: Vault Onboarding Wizard (`/onboarding`)
* **Purpose:** Guided first-time setup to create the user's onchain `VaultConfig` PDA and configure auto-save + firewall rules.
* **Sub-Screens / Steps:**
  * **Step 1 — Savings & Stablecoin Setup:**
    * Savings percentage selector (`2%`, `5%`, `10%`, `15%`, or custom `0.01%–50%`).
    * Target stablecoin picker (`USDC`, `USDT`, `PYUSD` Token-2022).
  * **Step 2 — Firewall Guardrails:**
    * Daily spending cap input (0 = unlimited).
    * Optional large-withdrawal cooldown timer.
    * Optional first trusted recipient allowlist address + label.
  * **Step 3 — Deploy Vault & Enable Auto-Save:**
    * Plain-English summary of rules to be written onchain.
    * CTA 1: **Create Savings Vault** → calls `initialize_vault` on Solana Devnet.
    * CTA 2 *(Optional)*: **Approve Auto-Save Delegation** → grants a capped SPL Token delegate allowance to the `VaultConfig` PDA so external wallet transactions can auto-sweep seamlessly.
    * Helper link: **Get Free Devnet Test USDC/USDT** (opens Devnet Faucet modal).

---

### Screen 3: Main Dashboard (`/dashboard`)
* **Purpose:** Primary control center showing total stablecoins saved, active auto-save rules, savings goals, and recent auto-saved transactions.
* **Key Sections:**
  1. **Vault Balance Hero Card:** Total saved balance in chosen stablecoin (`USDC`/`USDT`/`PYUSD`), Vault PDA copy button, Explorer link, and active/paused status pill.
  2. **Auto-Save Status Strip:** Current savings rate (e.g., `5% per tx`), delegated auto-sweep allowance remaining bar, and total transactions auto-saved (`saved_tx_count`).
  3. **Quick Actions Row:** `Send with Auto-Save`, `Withdraw`, `Pause Vault`, `Ask AI Coach`.
  4. **Savings Goal Progress Card:** Visual progress bar toward the user's primary target (e.g., *"Austin House Down Payment — $1,250 / $5,000"*).
  5. **Recent Auto-Save Feed:** Last 5 transactions showing outgoing amount, `%` deducted, converted stablecoin amount, mode (`Split-Send` or `Auto-Sweep`), and Devnet signature link.

---

### Screen 4: Send & Auto-Save Split (`/send`)
* **Purpose:** Send tokens while atomically deducting the user's configured savings percentage into their stablecoin vault, guarded by pre-sign simulation.
* **Key Sections:**
  1. **Transfer Form:** Recipient Solana address (with quick-pick chips from onchain `AllowlistEntry` PDAs), token selector, and total transfer amount.
  2. **Live Split & Conversion Breakdown Card:**
     * Amount sent to recipient.
     * Auto-save % deducted + stablecoin conversion preview (via `GET /api/swap`).
     * Remaining daily spending cap after this transfer.
  3. **Pre-Sign Safety Check Panel:** Calls `POST /api/simulate` before wallet approval and displays a plain-English verdict (*Safe to sign* vs. *Blocked by daily limit / paused vault / suspicious instruction*).
  4. **Confirm & Split-Send CTA:** Executes `split_send` onchain.

---

### Screen 5: Activity & Auto-Sweep Monitor (`/activity`)
* **Purpose:** Full visibility into every outgoing wallet transaction detected by the system, its calculated savings deduction, stablecoin conversion, and replay-protection status.
* **Key Sections:**
  1. **Filter Bar:** `All`, `Auto-Swept`, `Split-Sent`, `Pending Sweep`, `Withdrawals`, `Blocked`.
  2. **Transaction Table / Cards:**
     * Timestamp & outgoing transaction link.
     * Detected outgoing amount & asset.
     * Calculated savings % & converted stablecoin amount (`USDC`/`USDT`/`PYUSD`).
     * Status badge (`Swept Onchain`, `Pending Approval`, `Blocked by Firewall`).
     * `ProcessedTx` PDA indicator (proving the tx cannot be double-deducted).
  3. **Manual Batch Sweep Action:** If a user's delegated allowance was exhausted, allows a 1-tap catch-up sweep (`auto_sweep`) for pending detected transactions.
* **Data Sources:** Helius webhook ingestion (`/api/webhooks/helius`), onchain `SavingsRecorded` events, and Supabase activity log.

---

### Screen 6: Savings Vault, Goals & Withdrawals (`/vault`)
* **Purpose:** Manage accumulated stablecoin savings, track financial goals, and withdraw saved funds under firewall rules.
* **Key Sections:**
  1. **Stablecoin Holdings Breakdown:** Vault ATA balances per stablecoin mint (`USDC`, `USDT`, `PYUSD`), with switch-target shortcut.
  2. **Withdraw Form:** Destination address (defaults to connected personal wallet), amount input, daily cap meter (`spent_today / daily_limit`), pre-sign simulation check, and **Withdraw** CTA (`withdraw`).
  3. **Savings Goals Panel:** Create, edit, and archive personal savings goals (title, target USD amount, target date, progress bar).

---

### Screen 7: Onchain Firewall & Security (`/firewall`)
* **Purpose:** Dedicated security screen giving users direct control over their onchain Rust guardrails.
* **Key Sections:**
  1. **Emergency Kill Switch Banner:** High-visibility **Pause Vault / Resume Vault** toggle calling `update_rules(is_paused)`—immediately freezes all outgoing `split_send`, `auto_sweep`, and `withdraw` instructions onchain.
  2. **Daily Spending Cap Card:** Current `spent_today` vs. `daily_limit` meter, next 24-hour reset countdown, and inline limit editor (`update_rules`).
  3. **Trusted Recipient Allowlist Table:** List of active onchain `AllowlistEntry` PDAs (label + wallet address) with **Add Recipient** (`add_allowlist`) and **Remove** (`remove_allowlist`) actions.
  4. **Auto-Save Delegation Guardrails:** Shows the current SPL Token delegate cap granted to the `VaultConfig` PDA with **Update Allowance** and **Revoke Delegation** buttons.

---

### Screen 8: AI Money Coach (`/coach`)
* **Purpose:** Plain-English financial coach that explains vault activity, savings pace, and risks without ever moving funds autonomously.
* **Key Sections:**
  1. **Live Context Strip:** Current total saved, active savings %, target stablecoin, and firewall status passed as read-only context.
  2. **Quick Prompt Chips:**
     * *"Why did my balance change today?"*
     * *"How long until I reach my savings goal?"*
     * *"Should I adjust my savings percentage or daily cap?"*
  3. **Chat Feed (`/api/coach`):** Plain-English responses with **Proposed Action Cards** (e.g., *"Increase savings rate from 5% to 8%"*) containing an explicit **Review & Approve on Solana** button so the user always signs.

---

### Screen 9: Settings & Devnet Demo Tools (`/settings`)
* **Purpose:** Rule preferences, technical transparency, and built-in demo helpers for judges testing on Devnet.
* **Key Sections:**
  1. **Auto-Save Rule Settings:** Change savings percentage (`savings_bps`), switch target stablecoin mint (`target_stablecoin_mint`), and configure sweeper authority (`update_rules`).
  2. **Network & Contract Info:** Cluster (`Devnet`), Program ID, Vault PDA, and direct Solana Explorer links.
  3. **Hackathon Devnet Toolkit:**
     * **Mint Test Stablecoins:** Sends Devnet `MockUSDC` / `MockUSDT` to the connected wallet for testing.
     * **Simulate External Wallet Tx:** Triggers `/api/webhooks/helius` with a test outgoing transfer to demonstrate live auto-sweep detection during the <3-minute demo.
     * **Raw Onchain Account Inspector:** Displays decoded `VaultConfig` PDA JSON directly from Solana Devnet.

---

## 4. Modals & Overlays

| Modal / Overlay | Triggered From | Purpose |
|---|---|---|
| **Wallet Connect Modal** | Top bar / Landing | Select Phantom, Solflare, Backpack, or any Wallet Standard wallet. |
| **Pre-Sign Simulation Modal** | `/send`, `/vault`, `/coach` | Runs `/api/simulate` and shows plain-English summary of exact balance changes and firewall checks before wallet prompt. |
| **Emergency Pause Confirm Modal** | Top bar / `/dashboard` / `/firewall` | Confirms pausing or resuming all vault outflows onchain. |
| **Devnet Test Faucet Modal** | `/onboarding`, `/dashboard`, `/settings` | Mints free Devnet `MockUSDC` / `MockUSDT` to the connected wallet. |
| **Transaction Receipt Modal** | Any confirmed Solana tx | Displays transaction signature, saved stablecoin delta, and Solana Explorer button. |

---

## 5. Required UI States

Every screen must handle these core states cleanly:
1. **Disconnected Wallet** → Prompt to connect wallet (redirects to `/`).
2. **Connected · No Vault Yet** → Prompt / redirect to `/onboarding`.
3. **Vault Active** → Full interactive state with live Devnet balances.
4. **Vault Paused (`is_paused = true`)** → Red top banner across all pages; disables send/sweep/withdraw buttons with 1-click "Resume in Firewall" link.
5. **Daily Spending Cap Reached** → Clear inline explanation showing remaining cap and reset time; blocks submission before signing.
6. **Delegation Allowance Depleted** → Banner on `/dashboard` & `/activity` prompting user to top up their SPL delegate cap or manually sweep pending savings.
7. **Simulation Warning / Error** → Plain-English error alert explaining why a transaction was flagged or blocked.

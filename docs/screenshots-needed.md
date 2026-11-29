# Screenshots Needed for Hackathon Judging

The following screenshots must be captured from the live deployed app and included in the submission package. Each entry specifies the exact route, URL state/parameters to be in, and the filename to save as. All images should be PNG, ~1400 px wide, no wallet popups showing private data, no seed phrases visible.

| # | Route | State / What to Be In | Filename |
|---|-------|----------------------|----------|
| 1 | `/` (Landing & Wallet Connect) | Visitor view: hero value proposition + "Connect Solana Wallet" CTA + live Devnet Program verification badge showing `AztvYF6USKq5grBqgyaLZkHX4AKYvvsHUtyeuHC6fn7m` with Explorer link. Wallet connect panel expanded with Phantom selected. | `01-landing.png` |
| 2 | `/onboarding` (3-Step Vault Setup) | Step 2 — Firewall Guardrails: Daily spending cap input (`0` = unlimited shown), optional cooldown timer visible, first trusted recipient allowlist address with label field, "Create Savings Vault" CTA. | `02-onboarding.png` |
| 3 | `/dashboard` (Main Overview) | Full dashboard: Vault Balance Hero Card showing total saved USDC balance, Vault PDA copy button, Explorer link, active/paused status pill; Auto-Save Status Strip with current rate (e.g. `5% per tx`), delegated allowance bar, `saved_tx_count`; Recent Auto-Save Feed with last 5 transactions showing outgoing amount, `%` deducted, converted stablecoin amount, mode (`Split-Send` or `Auto-Sweep`), and Devnet signature link. | `03-dashboard.png` |
| 4 | `/send` (Split-Send & Pre-Sign Guard) | Transfer form: recipient address chip, USDC token selector, total amount field; Live Split & Conversion Breakdown Card showing amount sent to recipient, auto-save % deducted, stablecoin conversion preview, remaining daily spending cap; Pre-Sign Safety Check Panel displaying verdict. | `04-send.png` |
| 5 | `/firewall` (Onchain Firewall & Security) | Emergency Kill Switch Banner: red top bar with **Pause Vault / Resume Vault** toggle; Daily Spending Cap Card showing `spent_today` vs. `daily_limit` meter with next 24hr reset countdown; Trusted Recipient Allowlist Table listing active `AllowlistEntry` PDAs (label + wallet address) with **Add Recipient** and **Remove** buttons; Auto-Save Delegation Guardrails showing current SPL Token delegate cap with **Update Allowance** and **Revoke Delegation** buttons. | `05-firewall.png` |
| 6 | `/coach` (AI Money Coach) | Live Context Strip: current total saved, active savings %, target stablecoin, and firewall status; Quick Prompt Chips: `Why did my balance change today?`, `How long until I reach my savings goal?`, `Should I adjust my savings percentage or daily cap?`; Chat Feed with a sample response showing Plain-English explanation and Proposed Action Cards (e.g., `Increase savings rate from 5% to 8%`) with Review & Approve on Solana button. | `06-coach.png` |
| 7 | Explorer transaction page | Solana Explorer transaction page showing a successful `split_send` or `auto_sweep` transaction to `AztvYF6USKq5grBqgyaLZkHX4AKYvvsHUtyeuHC6fn7m`, with `https://explorer.solana.com/tx/<signature>?cluster=devnet` URL open. | `07-explorer-tx.png` |

---

**Important notes:**
- Capture each screen on Solana **devnet** with a connected test wallet and test stablecoins (MockUSDC/MockUSDT) minted via the Devnet faucet.
- Do **not** include seed phrases, private keys, or any secret data in any screenshot.
- If the live Vercel deployment is not yet available, use `localhost:3000` with a funded test wallet and the Devnet faucet.
- All seven images are required for the judging package. If any file cannot be captured, note it in the final report and list the missing filename.
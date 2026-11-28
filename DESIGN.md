# ULYSSES — Design System & UI/UX Architecture

Synthesized from top open-source UI/UX engineering skills on GitHub:
- **Impeccable (`pbakaus/impeccable`)** — Operate mode discipline, craft floor, banned anti-patterns
- **Design Engineering (`emilkowalski/skills`)** — Custom easing curves, tactile press feedback, interruptible transitions, `@starting-style`, touch-safe hover gating
- **Vercel Web Interface Guidelines (`vercel-labs/web-interface-guidelines`)** — Keyboard accessibility, `:focus-visible`, `aria-live`, semantic HTML, `tabular-nums`, `Intl.NumberFormat`, `prefers-reduced-motion`
- **Frontend Design (`anthropics/skills`)** — Restrained brand POV, anti-slop typography, purposeful visual hierarchy
- **UI/UX Pro Max (`nextlevelbuilder/ui-ux-pro-max-skill`)** — Contrast AA 4.5:1+, touch target discipline, skeleton loading, progressive empty states

---

## 1. Surface Mode & Aesthetic Direction
- **Mode:** **Operate** (financial vault & onchain security console). Precision, clarity, and immediate trust outrank decoration.
- **Visual Identity:** Calm Institutional Fintech — full-bleed warm alabaster surfaces (`#F8F8F7`), a cooler recessed navigation rail (`#F2F2F0`), crisp elevated white cards (`#FFFFFF`), obsidian ink (`#111618`) for primary anchors, and deepened terracotta (`#C85A3F`) reserved strictly for progress, active accent cues, and focus rings.

## 2. Semantic Color Tokens
| Token | Value | Role |
|---|---|---|
| `--bg-canvas` | `#F8F8F7` | Main workspace surface |
| `--bg-sidebar` | `#F2F2F0` | Navigation rail tonal layer |
| `--bg-surface` | `#FFFFFF` | Primary cards, inputs, tables |
| `--bg-ink` | `#111618` | Primary CTAs, hero vault KPI anchor |
| `--text-primary` | `#111618` | Primary headings & figures (~17:1) |
| `--text-secondary` | `#4F5659` | Body & helper text (~7.5:1) |
| `--text-muted` | `#687073` | Captions & metadata (~4.9:1, AA pass) |
| `--accent` | `#C85A3F` | Terracotta progress, focus rings, active chart line |
| `--success` | `#1A744B` | Active protection, confirmed transactions, savings delta |
| `--warning` | `#9A5518` | High daily cap usage (>75%), caution states |
| `--danger` | `#B4372E` | Emergency pause, blocked firewall verdict, destructive actions |

## 3. Typography & Numeric Discipline
- **UI Font:** `DM Sans` self-hosted via `next/font/google` (`--font-sans`).
- **Mono Font:** `JetBrains Mono` self-hosted via `next/font/google` (`--font-mono`) for Solana addresses, PDAs, signatures, compute units, and JSON inspector output.
- **Financial Numerals:** `font-variant-numeric: tabular-nums` and `Intl.NumberFormat` on every currency amount, percentage, axis label, and table column.
- **Craft Floor Rules:** Zero ALL-CAPS eyebrow kickers above headings, balanced heading wrapping (`text-wrap: balance`), and proper typographic ellipsis (`…`).

## 4. Motion & Interaction Standards
- `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` (150–220ms UI transitions).
- `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)` (300ms slide-out drawers).
- Tactile `:active` scale (`scale(0.97)`) on buttons; never animate from `scale(0)` (modals enter from `scale(0.96)`).
- Hover elevations gated behind `@media (hover: hover) and (pointer: fine)`.
- Full `prefers-reduced-motion: reduce` support.

## 5. Data Honesty & Operational UX
- **Never render synthetic upward curves when vault balance is `$0.00`.** Overview chart separates **Live Vault** (honest baseline + real data points + empty-state CTA) from **12-Wk Projection** (explicitly labeled interactive projection model).
- **Empty States Teach Action:** When connected with an empty vault, a compact 3-step Quick-Start strip guides judges/users through minting test USDC, running a split-send, and reviewing firewall guardrails.
- **Accessibility Floor:** Skip link, semantic `<button>` rows, `Escape` dismissal for modals/drawers, `role="dialog"`, `aria-live="polite"` toasts, `aria-label` on all icon buttons, and visible `:focus-visible` rings.

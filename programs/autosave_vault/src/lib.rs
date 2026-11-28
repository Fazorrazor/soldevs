use anchor_lang::prelude::*;

pub mod errors;
pub mod instructions;
pub mod state;

use instructions::*;

declare_id!("AztvYF6USKq5grBqgyaLZkHX4AKYvvsHUtyeuHC6fn7m");

#[program]
pub mod autosave_vault {
    use super::*;

    pub fn initialize_vault(
        ctx: Context<InitializeVault>,
        savings_bps: u16,
        daily_limit: u64,
        cooldown_seconds: i64,
        sweeper_authority: Pubkey,
    ) -> Result<()> {
        instructions::initialize_vault::handler(
            ctx,
            savings_bps,
            daily_limit,
            cooldown_seconds,
            sweeper_authority,
        )
    }

    pub fn update_rules(
        ctx: Context<UpdateRules>,
        savings_bps: Option<u16>,
        daily_limit: Option<u64>,
        cooldown_seconds: Option<i64>,
        is_paused: Option<bool>,
        target_stablecoin_mint: Option<Pubkey>,
        sweeper_authority: Option<Pubkey>,
    ) -> Result<()> {
        instructions::update_rules::handler(
            ctx,
            savings_bps,
            daily_limit,
            cooldown_seconds,
            is_paused,
            target_stablecoin_mint,
            sweeper_authority,
        )
    }

    pub fn add_allowlist(
        ctx: Context<AddAllowlist>,
        recipient: Pubkey,
        label: String,
    ) -> Result<()> {
        instructions::allowlist::add_handler(ctx, recipient, label)
    }

    pub fn remove_allowlist(
        ctx: Context<RemoveAllowlist>,
        recipient: Pubkey,
    ) -> Result<()> {
        instructions::allowlist::remove_handler(ctx, recipient)
    }

    pub fn split_send(ctx: Context<SplitSend>, total_amount: u64) -> Result<()> {
        instructions::split_send::handler(ctx, total_amount)
    }

    pub fn auto_sweep(
        ctx: Context<AutoSweep>,
        reference_tx_amount: u64,
        tx_hash: [u8; 32],
    ) -> Result<()> {
        instructions::auto_sweep::handler(ctx, reference_tx_amount, tx_hash)
    }

    pub fn withdraw(ctx: Context<Withdraw>, amount: u64) -> Result<()> {
        instructions::withdraw::handler(ctx, amount)
    }
}

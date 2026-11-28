use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};

use crate::errors::VaultError;
use crate::state::{VaultConfig, VaultInitialized, MAX_SAVINGS_BPS};

#[derive(Accounts)]
pub struct InitializeVault<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,

    /// Chosen stablecoin mint (e.g. USDC, USDT, PYUSD)
    pub target_stablecoin_mint: InterfaceAccount<'info, Mint>,

    #[account(
        init,
        payer = owner,
        space = 8 + VaultConfig::INIT_SPACE,
        seeds = [b"vault", owner.key().as_ref()],
        bump
    )]
    pub vault: Account<'info, VaultConfig>,

    #[account(
        init_if_needed,
        payer = owner,
        associated_token::mint = target_stablecoin_mint,
        associated_token::authority = vault,
        associated_token::token_program = token_program
    )]
    pub vault_token_account: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn handler(
    ctx: Context<InitializeVault>,
    savings_bps: u16,
    daily_limit: u64,
    cooldown_seconds: i64,
    sweeper_authority: Pubkey,
) -> Result<()> {
    require!(
        savings_bps >= 1 && savings_bps <= MAX_SAVINGS_BPS,
        VaultError::InvalidSavingsBps
    );

    let now = Clock::get()?.unix_timestamp;
    let vault = &mut ctx.accounts.vault;
    vault.owner = ctx.accounts.owner.key();
    vault.sweeper_authority = sweeper_authority;
    vault.target_stablecoin_mint = ctx.accounts.target_stablecoin_mint.key();
    vault.savings_bps = savings_bps;
    vault.daily_limit = daily_limit;
    vault.spent_today = 0;
    vault.last_reset_ts = now;
    vault.cooldown_seconds = cooldown_seconds.max(0);
    vault.total_saved = 0;
    vault.saved_tx_count = 0;
    vault.is_paused = false;
    vault.bump = ctx.bumps.vault;

    emit!(VaultInitialized {
        vault: vault.key(),
        owner: vault.owner,
        target_stablecoin_mint: vault.target_stablecoin_mint,
        savings_bps: vault.savings_bps,
        daily_limit: vault.daily_limit,
    });

    Ok(())
}

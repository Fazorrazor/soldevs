use anchor_lang::prelude::*;

use crate::errors::VaultError;
use crate::state::{RulesUpdated, VaultConfig, MAX_SAVINGS_BPS};

#[derive(Accounts)]
pub struct UpdateRules<'info> {
    pub owner: Signer<'info>,

    #[account(
        mut,
        seeds = [b"vault", owner.key().as_ref()],
        bump = vault.bump,
        has_one = owner
    )]
    pub vault: Account<'info, VaultConfig>,
}

pub fn handler(
    ctx: Context<UpdateRules>,
    savings_bps: Option<u16>,
    daily_limit: Option<u64>,
    cooldown_seconds: Option<i64>,
    is_paused: Option<bool>,
    target_stablecoin_mint: Option<Pubkey>,
    sweeper_authority: Option<Pubkey>,
) -> Result<()> {
    let vault = &mut ctx.accounts.vault;

    if let Some(bps) = savings_bps {
        require!(
            (1..=MAX_SAVINGS_BPS).contains(&bps),
            VaultError::InvalidSavingsBps
        );
        vault.savings_bps = bps;
    }
    if let Some(limit) = daily_limit {
        vault.daily_limit = limit;
    }
    if let Some(cooldown) = cooldown_seconds {
        vault.cooldown_seconds = cooldown.max(0);
    }
    if let Some(paused) = is_paused {
        vault.is_paused = paused;
    }
    if let Some(mint) = target_stablecoin_mint {
        vault.target_stablecoin_mint = mint;
    }
    if let Some(sweeper) = sweeper_authority {
        vault.sweeper_authority = sweeper;
    }

    emit!(RulesUpdated {
        vault: vault.key(),
        savings_bps: vault.savings_bps,
        target_stablecoin_mint: vault.target_stablecoin_mint,
        daily_limit: vault.daily_limit,
        is_paused: vault.is_paused,
    });

    Ok(())
}

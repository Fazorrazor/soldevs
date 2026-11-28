use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::errors::VaultError;
use crate::state::{SavingsRecorded, VaultConfig};

/// Atomic payment + automatic savings deduction in the user's chosen stablecoin.
#[derive(Accounts)]
pub struct SplitSend<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,

    #[account(
        mut,
        seeds = [b"vault", owner.key().as_ref()],
        bump = vault.bump,
        has_one = owner
    )]
    pub vault: Account<'info, VaultConfig>,

    pub stablecoin_mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        token::mint = stablecoin_mint,
        token::authority = owner
    )]
    pub owner_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = stablecoin_mint
    )]
    pub recipient_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = stablecoin_mint,
        token::authority = vault
    )]
    pub vault_token_account: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
}

pub fn handler(ctx: Context<SplitSend>, total_amount: u64) -> Result<()> {
    require!(total_amount > 0, VaultError::ZeroAmount);

    let vault = &mut ctx.accounts.vault;
    require!(!vault.is_paused, VaultError::VaultPaused);
    require!(
        ctx.accounts.stablecoin_mint.key() == vault.target_stablecoin_mint,
        VaultError::MintMismatch
    );

    let now = Clock::get()?.unix_timestamp;
    vault.enforce_daily_limit(total_amount, now)?;

    let saved_amount = vault.compute_savings(total_amount)?;
    let recipient_amount = total_amount
        .checked_sub(saved_amount)
        .ok_or(VaultError::MathOverflow)?;

    let decimals = ctx.accounts.stablecoin_mint.decimals;

    if recipient_amount > 0 {
        let cpi_accounts = TransferChecked {
            from: ctx.accounts.owner_token_account.to_account_info(),
            mint: ctx.accounts.stablecoin_mint.to_account_info(),
            to: ctx.accounts.recipient_token_account.to_account_info(),
            authority: ctx.accounts.owner.to_account_info(),
        };
        token_interface::transfer_checked(
            CpiContext::new(ctx.accounts.token_program.key(), cpi_accounts),
            recipient_amount,
            decimals,
        )?;
    }

    if saved_amount > 0 {
        let cpi_accounts = TransferChecked {
            from: ctx.accounts.owner_token_account.to_account_info(),
            mint: ctx.accounts.stablecoin_mint.to_account_info(),
            to: ctx.accounts.vault_token_account.to_account_info(),
            authority: ctx.accounts.owner.to_account_info(),
        };
        token_interface::transfer_checked(
            CpiContext::new(ctx.accounts.token_program.key(), cpi_accounts),
            saved_amount,
            decimals,
        )?;
    }

    vault.total_saved = vault
        .total_saved
        .checked_add(saved_amount)
        .ok_or(VaultError::MathOverflow)?;
    vault.saved_tx_count = vault
        .saved_tx_count
        .checked_add(1)
        .ok_or(VaultError::MathOverflow)?;

    emit!(SavingsRecorded {
        vault: vault.key(),
        owner: vault.owner,
        stablecoin_mint: ctx.accounts.stablecoin_mint.key(),
        reference_amount: total_amount,
        saved_amount,
        total_saved: vault.total_saved,
        mode: 0,
    });

    Ok(())
}

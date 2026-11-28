use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::errors::VaultError;
use crate::state::{VaultConfig, WithdrawalExecuted};

#[derive(Accounts)]
pub struct Withdraw<'info> {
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
        token::authority = vault
    )]
    pub vault_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = stablecoin_mint
    )]
    pub destination_token_account: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
}

pub fn handler(ctx: Context<Withdraw>, amount: u64) -> Result<()> {
    require!(amount > 0, VaultError::ZeroAmount);

    let vault = &mut ctx.accounts.vault;
    require!(!vault.is_paused, VaultError::VaultPaused);

    let now = Clock::get()?.unix_timestamp;
    vault.enforce_daily_limit(amount, now)?;

    let owner_key = vault.owner;
    let bump = vault.bump;
    let signer_seeds: &[&[&[u8]]] = &[&[b"vault", owner_key.as_ref(), &[bump]]];

    let cpi_accounts = TransferChecked {
        from: ctx.accounts.vault_token_account.to_account_info(),
        mint: ctx.accounts.stablecoin_mint.to_account_info(),
        to: ctx.accounts.destination_token_account.to_account_info(),
        authority: vault.to_account_info(),
    };

    token_interface::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            cpi_accounts,
            signer_seeds,
        ),
        amount,
        ctx.accounts.stablecoin_mint.decimals,
    )?;

    emit!(WithdrawalExecuted {
        vault: vault.key(),
        owner: vault.owner,
        destination: ctx.accounts.destination_token_account.key(),
        amount,
    });

    Ok(())
}

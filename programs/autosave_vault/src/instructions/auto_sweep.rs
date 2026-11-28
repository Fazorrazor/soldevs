use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::errors::VaultError;
use crate::state::{ProcessedTx, SavingsRecorded, VaultConfig};

/// Automatically deducts the user's configured savings % for an external wallet
/// transaction using a user-approved SPL Token Delegate allowance on the Vault PDA.
/// Replay-protected via a unique ProcessedTx PDA per transaction hash.
#[derive(Accounts)]
#[instruction(reference_tx_amount: u64, tx_hash: [u8; 32])]
pub struct AutoSweep<'info> {
    /// Either the vault owner or the configured sweeper authority (e.g. Helius watcher relayer).
    #[account(mut)]
    pub sweeper: Signer<'info>,

    #[account(
        mut,
        seeds = [b"vault", vault.owner.as_ref()],
        bump = vault.bump
    )]
    pub vault: Account<'info, VaultConfig>,

    #[account(
        init,
        payer = sweeper,
        space = 8 + ProcessedTx::INIT_SPACE,
        seeds = [b"tx", vault.key().as_ref(), &tx_hash],
        bump
    )]
    pub processed_tx: Account<'info, ProcessedTx>,

    pub stablecoin_mint: InterfaceAccount<'info, Mint>,

    /// User's token account that has delegated a capped allowance to the `vault` PDA.
    #[account(
        mut,
        token::mint = stablecoin_mint,
        token::authority = vault.owner
    )]
    pub owner_token_account: InterfaceAccount<'info, TokenAccount>,

    /// Vault's protected stablecoin savings account.
    #[account(
        mut,
        token::mint = stablecoin_mint,
        token::authority = vault
    )]
    pub vault_token_account: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

pub fn handler(
    ctx: Context<AutoSweep>,
    reference_tx_amount: u64,
    tx_hash: [u8; 32],
) -> Result<()> {
    require!(reference_tx_amount > 0, VaultError::ZeroAmount);

    let vault = &mut ctx.accounts.vault;
    require!(!vault.is_paused, VaultError::VaultPaused);
    require!(
        ctx.accounts.sweeper.key() == vault.owner
            || ctx.accounts.sweeper.key() == vault.sweeper_authority,
        VaultError::UnauthorizedSweeper
    );
    require!(
        ctx.accounts.stablecoin_mint.key() == vault.target_stablecoin_mint,
        VaultError::MintMismatch
    );

    let saved_amount = vault.compute_savings(reference_tx_amount)?;
    require!(saved_amount > 0, VaultError::ZeroAmount);

    let owner_key = vault.owner;
    let bump = vault.bump;
    let signer_seeds: &[&[&[u8]]] = &[&[b"vault", owner_key.as_ref(), &[bump]]];

    let cpi_accounts = TransferChecked {
        from: ctx.accounts.owner_token_account.to_account_info(),
        mint: ctx.accounts.stablecoin_mint.to_account_info(),
        to: ctx.accounts.vault_token_account.to_account_info(),
        authority: vault.to_account_info(),
    };

    token_interface::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            cpi_accounts,
            signer_seeds,
        ),
        saved_amount,
        ctx.accounts.stablecoin_mint.decimals,
    )?;

    let now = Clock::get()?.unix_timestamp;
    vault.total_saved = vault
        .total_saved
        .checked_add(saved_amount)
        .ok_or(VaultError::MathOverflow)?;
    vault.saved_tx_count = vault
        .saved_tx_count
        .checked_add(1)
        .ok_or(VaultError::MathOverflow)?;

    let processed = &mut ctx.accounts.processed_tx;
    processed.vault = vault.key();
    processed.tx_hash = tx_hash;
    processed.saved_amount = saved_amount;
    processed.processed_at = now;
    processed.bump = ctx.bumps.processed_tx;

    emit!(SavingsRecorded {
        vault: vault.key(),
        owner: vault.owner,
        stablecoin_mint: ctx.accounts.stablecoin_mint.key(),
        reference_amount: reference_tx_amount,
        saved_amount,
        total_saved: vault.total_saved,
        mode: 1,
    });

    Ok(())
}

use anchor_lang::prelude::*;

use crate::errors::VaultError;
use crate::state::{AllowlistEntry, VaultConfig};

#[derive(Accounts)]
#[instruction(recipient: Pubkey)]
pub struct AddAllowlist<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,

    #[account(
        seeds = [b"vault", owner.key().as_ref()],
        bump = vault.bump,
        has_one = owner
    )]
    pub vault: Account<'info, VaultConfig>,

    #[account(
        init_if_needed,
        payer = owner,
        space = 8 + AllowlistEntry::INIT_SPACE,
        seeds = [b"allowlist", vault.key().as_ref(), recipient.as_ref()],
        bump
    )]
    pub allowlist_entry: Account<'info, AllowlistEntry>,

    pub system_program: Program<'info, System>,
}

pub fn add_handler(ctx: Context<AddAllowlist>, recipient: Pubkey, label: String) -> Result<()> {
    require!(label.len() <= 32, VaultError::LabelTooLong);

    let entry = &mut ctx.accounts.allowlist_entry;
    entry.vault = ctx.accounts.vault.key();
    entry.recipient = recipient;
    entry.label = label;
    entry.is_active = true;
    entry.bump = ctx.bumps.allowlist_entry;

    Ok(())
}

#[derive(Accounts)]
#[instruction(recipient: Pubkey)]
pub struct RemoveAllowlist<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,

    #[account(
        seeds = [b"vault", owner.key().as_ref()],
        bump = vault.bump,
        has_one = owner
    )]
    pub vault: Account<'info, VaultConfig>,

    #[account(
        mut,
        close = owner,
        seeds = [b"allowlist", vault.key().as_ref(), recipient.as_ref()],
        bump = allowlist_entry.bump
    )]
    pub allowlist_entry: Account<'info, AllowlistEntry>,
}

pub fn remove_handler(_ctx: Context<RemoveAllowlist>, _recipient: Pubkey) -> Result<()> {
    Ok(())
}

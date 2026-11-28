use anchor_lang::prelude::*;

#[error_code]
pub enum VaultError {
    #[msg("Vault is currently paused by the owner")]
    VaultPaused,
    #[msg("Savings percentage must be between 1 bps (0.01%) and 5000 bps (50%)")]
    InvalidSavingsBps,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Transfer exceeds the configured daily spending limit")]
    DailyLimitExceeded,
    #[msg("Caller is not authorized to trigger auto-sweep for this vault")]
    UnauthorizedSweeper,
    #[msg("Token mint does not match the vault's configured target stablecoin")]
    MintMismatch,
    #[msg("Arithmetic overflow occurred while calculating savings")]
    MathOverflow,
    #[msg("Allowlist label exceeds 32 characters")]
    LabelTooLong,
}

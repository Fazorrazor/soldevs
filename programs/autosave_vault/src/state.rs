use crate::errors::VaultError;
use anchor_lang::prelude::*;

pub const MAX_SAVINGS_BPS: u16 = 5_000; // 50% max auto-save
pub const BPS_DENOMINATOR: u128 = 10_000;
pub const SECONDS_PER_DAY: i64 = 86_400;

#[account]
#[derive(InitSpace)]
pub struct VaultConfig {
    pub owner: Pubkey,
    pub sweeper_authority: Pubkey,
    pub target_stablecoin_mint: Pubkey,
    pub savings_bps: u16,
    pub daily_limit: u64,
    pub spent_today: u64,
    pub last_reset_ts: i64,
    pub cooldown_seconds: i64,
    pub total_saved: u64,
    pub saved_tx_count: u64,
    pub is_paused: bool,
    pub bump: u8,
}

impl VaultConfig {
    pub fn compute_savings(&self, reference_amount: u64) -> Result<u64> {
        let saved = (reference_amount as u128)
            .checked_mul(self.savings_bps as u128)
            .ok_or(VaultError::MathOverflow)?
            .checked_div(BPS_DENOMINATOR)
            .ok_or(VaultError::MathOverflow)?;
        u64::try_from(saved).map_err(|_| error!(VaultError::MathOverflow))
    }

    pub fn enforce_daily_limit(&mut self, amount: u64, now: i64) -> Result<()> {
        if now.saturating_sub(self.last_reset_ts) >= SECONDS_PER_DAY {
            self.spent_today = 0;
            self.last_reset_ts = now;
        }
        if self.daily_limit > 0 {
            let next_spent = self
                .spent_today
                .checked_add(amount)
                .ok_or(VaultError::MathOverflow)?;
            require!(
                next_spent <= self.daily_limit,
                VaultError::DailyLimitExceeded
            );
            self.spent_today = next_spent;
        }
        Ok(())
    }
}

#[account]
#[derive(InitSpace)]
pub struct AllowlistEntry {
    pub vault: Pubkey,
    pub recipient: Pubkey,
    #[max_len(32)]
    pub label: String,
    pub is_active: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct ProcessedTx {
    pub vault: Pubkey,
    pub tx_hash: [u8; 32],
    pub saved_amount: u64,
    pub processed_at: i64,
    pub bump: u8,
}

#[event]
pub struct VaultInitialized {
    pub vault: Pubkey,
    pub owner: Pubkey,
    pub target_stablecoin_mint: Pubkey,
    pub savings_bps: u16,
    pub daily_limit: u64,
}

#[event]
pub struct RulesUpdated {
    pub vault: Pubkey,
    pub savings_bps: u16,
    pub target_stablecoin_mint: Pubkey,
    pub daily_limit: u64,
    pub is_paused: bool,
}

#[event]
pub struct SavingsRecorded {
    pub vault: Pubkey,
    pub owner: Pubkey,
    pub stablecoin_mint: Pubkey,
    pub reference_amount: u64,
    pub saved_amount: u64,
    pub total_saved: u64,
    pub mode: u8, // 0 = split_send, 1 = auto_sweep
}

#[event]
pub struct WithdrawalExecuted {
    pub vault: Pubkey,
    pub owner: Pubkey,
    pub destination: Pubkey,
    pub amount: u64,
}

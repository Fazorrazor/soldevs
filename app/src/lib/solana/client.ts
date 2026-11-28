import * as anchor from "@coral-xyz/anchor";
import { BN, Program, AnchorProvider, type Idl } from "@coral-xyz/anchor";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createApproveCheckedInstruction,
  createAssociatedTokenAccountIdempotentInstruction,
  createRevokeInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
  getMint,
} from "@solana/spl-token";
import {
  Connection,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import rawIdl from "./idl/autosave_vault.json";
import type { AutosaveVault } from "./idl/autosave_vault";
import {
  AUTOSAVE_PROGRAM_ID,
  deriveAllowlistPda,
  deriveProcessedTxPda,
  deriveVaultPda,
} from "./constants";

export interface VaultState {
  address: PublicKey;
  owner: PublicKey;
  sweeperAuthority: PublicKey;
  targetStablecoinMint: PublicKey;
  savingsBps: number;
  dailyLimit: bigint;
  spentToday: bigint;
  lastResetTs: number;
  cooldownSeconds: number;
  totalSaved: bigint;
  savedTxCount: number;
  isPaused: boolean;
  bump: number;
}

export interface AllowlistItem {
  address: PublicKey;
  vault: PublicKey;
  recipient: PublicKey;
  label: string;
  isActive: boolean;
}

export interface VaultSummary {
  vault: VaultState | null;
  vaultTokenAccount: PublicKey | null;
  vaultBalanceRaw: bigint;
  vaultBalanceUi: number;
  ownerTokenBalanceRaw: bigint;
  ownerTokenBalanceUi: number;
  delegatedAllowanceRaw: bigint;
  delegatedAllowanceUi: number;
  decimals: number;
}

type AnchorWalletLike = {
  publicKey: PublicKey;
  signTransaction: <T extends Transaction | anchor.web3.VersionedTransaction>(
    tx: T
  ) => Promise<T>;
  signAllTransactions: <
    T extends Transaction | anchor.web3.VersionedTransaction,
  >(
    txs: T[]
  ) => Promise<T[]>;
};

export function getTokenProgramId(isToken2022?: boolean): PublicKey {
  return isToken2022 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
}

export async function detectTokenProgramForMint(
  connection: Connection,
  mint: PublicKey
): Promise<{ tokenProgramId: PublicKey; decimals: number }> {
  const accountInfo = await connection.getAccountInfo(mint);
  const tokenProgramId = accountInfo?.owner.equals(TOKEN_2022_PROGRAM_ID)
    ? TOKEN_2022_PROGRAM_ID
    : TOKEN_PROGRAM_ID;
  const mintInfo = await getMint(connection, mint, "confirmed", tokenProgramId);
  return { tokenProgramId, decimals: mintInfo.decimals };
}

export function getAutosaveProgram(
  connection: Connection,
  wallet?: AnchorWalletLike
): Program<AutosaveVault> {
  const dummyWallet: AnchorWalletLike = wallet ?? {
    publicKey: PublicKey.default,
    signTransaction: async (tx) => tx,
    signAllTransactions: async (txs) => txs,
  };
  const provider = new AnchorProvider(connection, dummyWallet, {
    commitment: "confirmed",
  });
  return new Program<AutosaveVault>(rawIdl as unknown as AutosaveVault, provider);
}

export async function fetchVaultConfig(
  connection: Connection,
  owner: PublicKey
): Promise<VaultState | null> {
  const program = getAutosaveProgram(connection);
  const [vaultPda] = deriveVaultPda(owner);
  try {
    const account = await program.account.vaultConfig.fetch(vaultPda);
    return {
      address: vaultPda,
      owner: account.owner,
      sweeperAuthority: account.sweeperAuthority,
      targetStablecoinMint: account.targetStablecoinMint,
      savingsBps: account.savingsBps,
      dailyLimit: BigInt(account.dailyLimit.toString()),
      spentToday: BigInt(account.spentToday.toString()),
      lastResetTs: Number(account.lastResetTs.toString()),
      cooldownSeconds: Number(account.cooldownSeconds.toString()),
      totalSaved: BigInt(account.totalSaved.toString()),
      savedTxCount: Number(account.savedTxCount.toString()),
      isPaused: account.isPaused,
      bump: account.bump,
    };
  } catch {
    return null;
  }
}

export async function fetchVaultSummary(
  connection: Connection,
  owner: PublicKey
): Promise<VaultSummary> {
  const vault = await fetchVaultConfig(connection, owner);
  if (!vault) {
    return {
      vault: null,
      vaultTokenAccount: null,
      vaultBalanceRaw: 0n,
      vaultBalanceUi: 0,
      ownerTokenBalanceRaw: 0n,
      ownerTokenBalanceUi: 0,
      delegatedAllowanceRaw: 0n,
      delegatedAllowanceUi: 0,
      decimals: 6,
    };
  }

  const { tokenProgramId, decimals } = await detectTokenProgramForMint(
    connection,
    vault.targetStablecoinMint
  );
  const divisor = 10 ** decimals;

  const vaultAta = getAssociatedTokenAddressSync(
    vault.targetStablecoinMint,
    vault.address,
    true,
    tokenProgramId
  );
  const ownerAta = getAssociatedTokenAddressSync(
    vault.targetStablecoinMint,
    owner,
    false,
    tokenProgramId
  );

  let vaultBalanceRaw = 0n;
  let ownerTokenBalanceRaw = 0n;
  let delegatedAllowanceRaw = 0n;

  try {
    const vAcc = await getAccount(connection, vaultAta, "confirmed", tokenProgramId);
    vaultBalanceRaw = vAcc.amount;
  } catch {
    // Vault ATA not funded yet
  }

  try {
    const oAcc = await getAccount(connection, ownerAta, "confirmed", tokenProgramId);
    ownerTokenBalanceRaw = oAcc.amount;
    if (oAcc.delegate && oAcc.delegate.equals(vault.address)) {
      delegatedAllowanceRaw = oAcc.delegatedAmount;
    }
  } catch {
    // Owner ATA not created yet
  }

  return {
    vault,
    vaultTokenAccount: vaultAta,
    vaultBalanceRaw,
    vaultBalanceUi: Number(vaultBalanceRaw) / divisor,
    ownerTokenBalanceRaw,
    ownerTokenBalanceUi: Number(ownerTokenBalanceRaw) / divisor,
    delegatedAllowanceRaw,
    delegatedAllowanceUi: Number(delegatedAllowanceRaw) / divisor,
    decimals,
  };
}

export async function fetchAllowlistEntries(
  connection: Connection,
  owner: PublicKey
): Promise<AllowlistItem[]> {
  const program = getAutosaveProgram(connection);
  const [vaultPda] = deriveVaultPda(owner);
  const records = await program.account.allowlistEntry.all([
    {
      memcmp: {
        offset: 8, // After 8-byte Anchor discriminator
        bytes: vaultPda.toBase58(),
      },
    },
  ]);

  return records.map((r) => ({
    address: r.publicKey,
    vault: r.account.vault,
    recipient: r.account.recipient,
    label: r.account.label,
    isActive: r.account.isActive,
  }));
}

export async function buildInitializeVaultTx(
  connection: Connection,
  params: {
    owner: PublicKey;
    targetStablecoinMint: PublicKey;
    savingsBps: number;
    dailyLimitBaseUnits: bigint;
    cooldownSeconds?: number;
    sweeperAuthority?: PublicKey;
  }
): Promise<Transaction> {
  const program = getAutosaveProgram(connection);
  const { tokenProgramId } = await detectTokenProgramForMint(
    connection,
    params.targetStablecoinMint
  );
  const [vaultPda] = deriveVaultPda(params.owner);
  const vaultAta = getAssociatedTokenAddressSync(
    params.targetStablecoinMint,
    vaultPda,
    true,
    tokenProgramId
  );

  const ix = await program.methods
    .initializeVault(
      params.savingsBps,
      new BN(params.dailyLimitBaseUnits.toString()),
      new BN(params.cooldownSeconds ?? 0),
      params.sweeperAuthority ?? params.owner
    )
    .accountsPartial({
      owner: params.owner,
      targetStablecoinMint: params.targetStablecoinMint,
      vault: vaultPda,
      vaultTokenAccount: vaultAta,
      tokenProgram: tokenProgramId,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  return new Transaction().add(ix);
}

export async function buildUpdateRulesTx(
  connection: Connection,
  params: {
    owner: PublicKey;
    savingsBps?: number | null;
    dailyLimitBaseUnits?: bigint | null;
    cooldownSeconds?: number | null;
    isPaused?: boolean | null;
    targetStablecoinMint?: PublicKey | null;
    sweeperAuthority?: PublicKey | null;
  }
): Promise<Transaction> {
  const program = getAutosaveProgram(connection);
  const [vaultPda] = deriveVaultPda(params.owner);

  const ix = await program.methods
    .updateRules(
      params.savingsBps ?? null,
      params.dailyLimitBaseUnits != null
        ? new BN(params.dailyLimitBaseUnits.toString())
        : null,
      params.cooldownSeconds != null ? new BN(params.cooldownSeconds) : null,
      params.isPaused ?? null,
      params.targetStablecoinMint ?? null,
      params.sweeperAuthority ?? null
    )
    .accountsPartial({
      owner: params.owner,
      vault: vaultPda,
    })
    .instruction();

  return new Transaction().add(ix);
}

export async function buildAddAllowlistTx(
  connection: Connection,
  owner: PublicKey,
  recipient: PublicKey,
  label: string
): Promise<Transaction> {
  const program = getAutosaveProgram(connection);
  const [vaultPda] = deriveVaultPda(owner);
  const [allowlistPda] = deriveAllowlistPda(vaultPda, recipient);

  const ix = await program.methods
    .addAllowlist(recipient, label)
    .accountsPartial({
      owner,
      vault: vaultPda,
      allowlistEntry: allowlistPda,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  return new Transaction().add(ix);
}

export async function buildRemoveAllowlistTx(
  connection: Connection,
  owner: PublicKey,
  recipient: PublicKey
): Promise<Transaction> {
  const program = getAutosaveProgram(connection);
  const [vaultPda] = deriveVaultPda(owner);
  const [allowlistPda] = deriveAllowlistPda(vaultPda, recipient);

  const ix = await program.methods
    .removeAllowlist(recipient)
    .accountsPartial({
      owner,
      vault: vaultPda,
      allowlistEntry: allowlistPda,
    })
    .instruction();

  return new Transaction().add(ix);
}

export async function buildApproveDelegateTx(
  connection: Connection,
  params: {
    owner: PublicKey;
    stablecoinMint: PublicKey;
    allowanceBaseUnits: bigint;
  }
): Promise<Transaction> {
  const { tokenProgramId, decimals } = await detectTokenProgramForMint(
    connection,
    params.stablecoinMint
  );
  const [vaultPda] = deriveVaultPda(params.owner);
  const ownerAta = getAssociatedTokenAddressSync(
    params.stablecoinMint,
    params.owner,
    false,
    tokenProgramId
  );

  const tx = new Transaction();
  tx.add(
    createAssociatedTokenAccountIdempotentInstruction(
      params.owner,
      ownerAta,
      params.owner,
      params.stablecoinMint,
      tokenProgramId
    )
  );
  tx.add(
    createApproveCheckedInstruction(
      ownerAta,
      params.stablecoinMint,
      vaultPda,
      params.owner,
      params.allowanceBaseUnits,
      decimals,
      [],
      tokenProgramId
    )
  );
  return tx;
}

export async function buildRevokeDelegateTx(
  connection: Connection,
  owner: PublicKey,
  stablecoinMint: PublicKey
): Promise<Transaction> {
  const { tokenProgramId } = await detectTokenProgramForMint(
    connection,
    stablecoinMint
  );
  const ownerAta = getAssociatedTokenAddressSync(
    stablecoinMint,
    owner,
    false,
    tokenProgramId
  );
  return new Transaction().add(
    createRevokeInstruction(ownerAta, owner, [], tokenProgramId)
  );
}

export async function buildSplitSendTx(
  connection: Connection,
  params: {
    owner: PublicKey;
    recipient: PublicKey;
    stablecoinMint: PublicKey;
    totalAmountBaseUnits: bigint;
  }
): Promise<Transaction> {
  const program = getAutosaveProgram(connection);
  const { tokenProgramId } = await detectTokenProgramForMint(
    connection,
    params.stablecoinMint
  );
  const [vaultPda] = deriveVaultPda(params.owner);
  const ownerAta = getAssociatedTokenAddressSync(
    params.stablecoinMint,
    params.owner,
    false,
    tokenProgramId
  );
  const recipientAta = getAssociatedTokenAddressSync(
    params.stablecoinMint,
    params.recipient,
    false,
    tokenProgramId
  );
  const vaultAta = getAssociatedTokenAddressSync(
    params.stablecoinMint,
    vaultPda,
    true,
    tokenProgramId
  );

  const tx = new Transaction();
  // Ensure recipient & vault ATAs exist before atomic split
  tx.add(
    createAssociatedTokenAccountIdempotentInstruction(
      params.owner,
      recipientAta,
      params.recipient,
      params.stablecoinMint,
      tokenProgramId
    ),
    createAssociatedTokenAccountIdempotentInstruction(
      params.owner,
      vaultAta,
      vaultPda,
      params.stablecoinMint,
      tokenProgramId
    )
  );

  const ix = await program.methods
    .splitSend(new BN(params.totalAmountBaseUnits.toString()))
    .accountsPartial({
      owner: params.owner,
      vault: vaultPda,
      stablecoinMint: params.stablecoinMint,
      ownerTokenAccount: ownerAta,
      recipientTokenAccount: recipientAta,
      vaultTokenAccount: vaultAta,
      tokenProgram: tokenProgramId,
    })
    .instruction();

  tx.add(ix);
  return tx;
}

export async function buildAutoSweepTx(
  connection: Connection,
  params: {
    sweeper: PublicKey;
    owner: PublicKey;
    stablecoinMint: PublicKey;
    referenceTxAmountBaseUnits: bigint;
    txHash: Uint8Array;
  }
): Promise<Transaction> {
  const program = getAutosaveProgram(connection);
  const { tokenProgramId } = await detectTokenProgramForMint(
    connection,
    params.stablecoinMint
  );
  const [vaultPda] = deriveVaultPda(params.owner);
  const [processedTxPda] = deriveProcessedTxPda(vaultPda, params.txHash);
  const ownerAta = getAssociatedTokenAddressSync(
    params.stablecoinMint,
    params.owner,
    false,
    tokenProgramId
  );
  const vaultAta = getAssociatedTokenAddressSync(
    params.stablecoinMint,
    vaultPda,
    true,
    tokenProgramId
  );

  const ix = await program.methods
    .autoSweep(
      new BN(params.referenceTxAmountBaseUnits.toString()),
      Array.from(params.txHash)
    )
    .accountsPartial({
      sweeper: params.sweeper,
      vault: vaultPda,
      processedTx: processedTxPda,
      stablecoinMint: params.stablecoinMint,
      ownerTokenAccount: ownerAta,
      vaultTokenAccount: vaultAta,
      tokenProgram: tokenProgramId,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  return new Transaction().add(ix);
}

export async function buildWithdrawTx(
  connection: Connection,
  params: {
    owner: PublicKey;
    destinationOwner?: PublicKey;
    stablecoinMint: PublicKey;
    amountBaseUnits: bigint;
  }
): Promise<Transaction> {
  const program = getAutosaveProgram(connection);
  const { tokenProgramId } = await detectTokenProgramForMint(
    connection,
    params.stablecoinMint
  );
  const [vaultPda] = deriveVaultPda(params.owner);
  const destinationOwner = params.destinationOwner ?? params.owner;
  const vaultAta = getAssociatedTokenAddressSync(
    params.stablecoinMint,
    vaultPda,
    true,
    tokenProgramId
  );
  const destinationAta = getAssociatedTokenAddressSync(
    params.stablecoinMint,
    destinationOwner,
    false,
    tokenProgramId
  );

  const tx = new Transaction();
  tx.add(
    createAssociatedTokenAccountIdempotentInstruction(
      params.owner,
      destinationAta,
      destinationOwner,
      params.stablecoinMint,
      tokenProgramId
    )
  );

  const ix = await program.methods
    .withdraw(new BN(params.amountBaseUnits.toString()))
    .accountsPartial({
      owner: params.owner,
      vault: vaultPda,
      stablecoinMint: params.stablecoinMint,
      vaultTokenAccount: vaultAta,
      destinationTokenAccount: destinationAta,
      tokenProgram: tokenProgramId,
    })
    .instruction();

  tx.add(ix);
  return tx;
}

export { AUTOSAVE_PROGRAM_ID, rawIdl as AUTOSAVE_IDL };
export type { AutosaveVault, Idl };

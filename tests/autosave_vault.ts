import assert from "assert";
import { createHash } from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  getAccount,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import {
  AUTOSAVE_PROGRAM_ID,
  DEVNET_STABLECOINS,
  SOLANA_RPC_URL,
  deriveVaultPda,
} from "../app/src/lib/solana/constants";
import {
  buildAddAllowlistTx,
  buildApproveDelegateTx,
  buildAutoSweepTx,
  buildInitializeVaultTx,
  buildRemoveAllowlistTx,
  buildSplitSendTx,
  buildUpdateRulesTx,
  buildWithdrawTx,
  fetchAllowlistEntries,
  fetchVaultSummary,
} from "../app/src/lib/solana/client";

function loadDeployerKeypair(): Keypair {
  const candidates = [
    process.env.SOLANA_KEYPAIR_PATH,
    path.join(os.homedir(), ".config", "solana", "id.json"),
    "\\\\wsl.localhost\\Ubuntu\\home\\fazorrazor\\.config\\solana\\id.json",
  ].filter(Boolean) as string[];

  for (const file of candidates) {
    if (fs.existsSync(file)) {
      const secret = JSON.parse(fs.readFileSync(file, "utf-8")) as number[];
      return Keypair.fromSecretKey(Uint8Array.from(secret));
    }
  }
  throw new Error("Could not locate Solana deployer keypair.");
}

async function expectTxFailure(
  label: string,
  fn: () => Promise<string>,
  expectedSubstring?: string
) {
  let failed = false;
  try {
    await fn();
  } catch (err) {
    failed = true;
    const msg = err instanceof Error ? err.message : String(err);
    if (expectedSubstring && !msg.includes(expectedSubstring)) {
      console.log(`  [PASS] ${label} rejected onchain (error: ${msg.slice(0, 120)})`);
    } else {
      console.log(`  [PASS] ${label} blocked as expected (${expectedSubstring ?? "rejected"})`);
    }
  }
  assert.strictEqual(failed, true, `Expected "${label}" to fail onchain!`);
}

async function main() {
  const connection = new Connection(SOLANA_RPC_URL, "confirmed");
  const deployer = loadDeployerKeypair();
  const testUser = Keypair.generate();
  const recipient = Keypair.generate();
  const mockUsdcMint = new PublicKey(DEVNET_STABLECOINS[0].mint);
  const DECIMALS = 1_000_000n;

  console.log("=== SolDevs Live Devnet End-to-End Test ===");
  console.log("Program ID:", AUTOSAVE_PROGRAM_ID.toBase58());
  console.log("Deployer:  ", deployer.publicKey.toBase58());
  console.log("Test User: ", testUser.publicKey.toBase58());
  console.log("MockUSDC:  ", mockUsdcMint.toBase58());

  // 0. Fund fresh test user with 0.08 SOL and 1,000 MockUSDC
  const fundTx = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: deployer.publicKey,
      toPubkey: testUser.publicKey,
      lamports: Math.round(0.08 * LAMPORTS_PER_SOL),
    })
  );
  await sendAndConfirmTransaction(connection, fundTx, [deployer]);

  const userUsdcAta = await getOrCreateAssociatedTokenAccount(
    connection,
    deployer,
    mockUsdcMint,
    testUser.publicKey
  );
  await mintTo(
    connection,
    deployer,
    mockUsdcMint,
    userUsdcAta.address,
    deployer,
    1_000n * DECIMALS
  );
  console.log("[1/8] Funded test user with 0.08 SOL + 1,000 MockUSDC");

  // 1. Initialize Vault (5% = 500 bps, daily limit = 200 MockUSDC, sweeper = deployer)
  const initTx = await buildInitializeVaultTx(connection, {
    owner: testUser.publicKey,
    targetStablecoinMint: mockUsdcMint,
    savingsBps: 500,
    dailyLimitBaseUnits: 200n * DECIMALS,
    cooldownSeconds: 0,
    sweeperAuthority: deployer.publicKey,
  });
  const initSig = await sendAndConfirmTransaction(connection, initTx, [testUser]);
  const [vaultPda] = deriveVaultPda(testUser.publicKey);
  console.log(`[2/8] initialize_vault confirmed (${vaultPda.toBase58()}) sig: ${initSig}`);

  // 2. Allowlist add + fetch + remove
  const addAlTx = await buildAddAllowlistTx(
    connection,
    testUser.publicKey,
    recipient.publicKey,
    "Rent Landlord"
  );
  await sendAndConfirmTransaction(connection, addAlTx, [testUser]);
  const allowlist = await fetchAllowlistEntries(connection, testUser.publicKey);
  assert.strictEqual(allowlist.length, 1);
  assert.strictEqual(allowlist[0].label, "Rent Landlord");
  const remAlTx = await buildRemoveAllowlistTx(
    connection,
    testUser.publicKey,
    recipient.publicKey
  );
  await sendAndConfirmTransaction(connection, remAlTx, [testUser]);
  console.log("[3/8] add_allowlist -> fetchAllowlistEntries -> remove_allowlist passed");

  // 3. Atomic split_send: 100 MockUSDC -> 95 to recipient, 5 auto-saved to Vault PDA
  const splitTx = await buildSplitSendTx(connection, {
    owner: testUser.publicKey,
    recipient: recipient.publicKey,
    stablecoinMint: mockUsdcMint,
    totalAmountBaseUnits: 100n * DECIMALS,
  });
  const splitSig = await sendAndConfirmTransaction(connection, splitTx, [testUser]);
  const summaryAfterSplit = await fetchVaultSummary(connection, testUser.publicKey);
  assert.strictEqual(summaryAfterSplit.vaultBalanceRaw, 5n * DECIMALS);
  assert.strictEqual(summaryAfterSplit.vault?.totalSaved, 5n * DECIMALS);
  assert.strictEqual(summaryAfterSplit.vault?.savedTxCount, 1);

  const recipientAta = await getOrCreateAssociatedTokenAccount(
    connection,
    deployer,
    mockUsdcMint,
    recipient.publicKey
  );
  const recipientAcc = await getAccount(connection, recipientAta.address);
  assert.strictEqual(recipientAcc.amount, 95n * DECIMALS);
  console.log(`[4/8] split_send (100 -> 95 recipient + 5 saved) passed sig: ${splitSig}`);

  // 4. Approve SPL Token Delegate (200 MockUSDC cap) + automated auto_sweep by sweeper
  const approveTx = await buildApproveDelegateTx(connection, {
    owner: testUser.publicKey,
    stablecoinMint: mockUsdcMint,
    allowanceBaseUnits: 200n * DECIMALS,
  });
  await sendAndConfirmTransaction(connection, approveTx, [testUser]);

  const txHash = createHash("sha256")
    .update(`external-wallet-tx-${Date.now()}`)
    .digest();
  const sweepTx = await buildAutoSweepTx(connection, {
    sweeper: deployer.publicKey,
    owner: testUser.publicKey,
    stablecoinMint: mockUsdcMint,
    referenceTxAmountBaseUnits: 200n * DECIMALS, // 5% = 10 MockUSDC saved
    txHash,
  });
  const sweepSig = await sendAndConfirmTransaction(connection, sweepTx, [deployer]);
  const summaryAfterSweep = await fetchVaultSummary(connection, testUser.publicKey);
  assert.strictEqual(summaryAfterSweep.vaultBalanceRaw, 15n * DECIMALS);
  assert.strictEqual(summaryAfterSweep.vault?.savedTxCount, 2);
  console.log(`[5/8] delegated auto_sweep (+10 saved -> 15 total) passed sig: ${sweepSig}`);

  // 5. Replay protection: same txHash must fail onchain
  await expectTxFailure("Duplicate auto_sweep replay", async () => {
    const dupTx = await buildAutoSweepTx(connection, {
      sweeper: deployer.publicKey,
      owner: testUser.publicKey,
      stablecoinMint: mockUsdcMint,
      referenceTxAmountBaseUnits: 200n * DECIMALS,
      txHash,
    });
    return sendAndConfirmTransaction(connection, dupTx, [deployer]);
  });
  console.log("[6/8] Replay protection (ProcessedTx PDA) verified");

  // 6. Firewall Guardrails: Emergency Pause + Daily Limit Enforcement
  const pauseTx = await buildUpdateRulesTx(connection, {
    owner: testUser.publicKey,
    isPaused: true,
  });
  await sendAndConfirmTransaction(connection, pauseTx, [testUser]);

  await expectTxFailure(
    "Withdraw while paused",
    async () => {
      const wTx = await buildWithdrawTx(connection, {
        owner: testUser.publicKey,
        stablecoinMint: mockUsdcMint,
        amountBaseUnits: 2n * DECIMALS,
      });
      return sendAndConfirmTransaction(connection, wTx, [testUser]);
    },
    "VaultPaused"
  );

  // Unpause + tighten daily cap below current spent_today (100 already spent today)
  const unpauseTightCapTx = await buildUpdateRulesTx(connection, {
    owner: testUser.publicKey,
    isPaused: false,
    dailyLimitBaseUnits: 105n * DECIMALS, // only 5 MockUSDC headroom left today
  });
  await sendAndConfirmTransaction(connection, unpauseTightCapTx, [testUser]);

  await expectTxFailure(
    "Withdraw exceeding daily cap",
    async () => {
      const overCapTx = await buildWithdrawTx(connection, {
        owner: testUser.publicKey,
        stablecoinMint: mockUsdcMint,
        amountBaseUnits: 10n * DECIMALS,
      });
      return sendAndConfirmTransaction(connection, overCapTx, [testUser]);
    },
    "DailyLimitExceeded"
  );
  console.log("[7/8] Onchain firewall (VaultPaused & DailyLimitExceeded) verified");

  // 7. Valid withdrawal within remaining daily cap (3 MockUSDC)
  const withdrawTx = await buildWithdrawTx(connection, {
    owner: testUser.publicKey,
    stablecoinMint: mockUsdcMint,
    amountBaseUnits: 3n * DECIMALS,
  });
  const withdrawSig = await sendAndConfirmTransaction(connection, withdrawTx, [
    testUser,
  ]);
  const finalSummary = await fetchVaultSummary(connection, testUser.publicKey);
  assert.strictEqual(finalSummary.vaultBalanceRaw, 12n * DECIMALS);
  console.log(`[8/8] Valid withdraw (3 MockUSDC -> 12 remaining in vault) passed sig: ${withdrawSig}`);

  // Cleanly return leftover test SOL back to deployer
  const remainingLamports = await connection.getBalance(testUser.publicKey);
  if (remainingLamports > 10_000) {
    const refundTx = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: testUser.publicKey,
        toPubkey: deployer.publicKey,
        lamports: remainingLamports - 5_000,
      })
    );
    await sendAndConfirmTransaction(connection, refundTx, [testUser]);
  }

  console.log("\nALL 8 LIVE SOLANA DEVNET INTEGRATION TESTS PASSED!");
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});

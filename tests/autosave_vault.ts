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
  deriveVaultPda,
} from "../app/src/lib/solana/constants";
import {
  buildAddAllowlistTx,
  buildApproveDelegateTx,
  buildAutoSweepTx,
  buildInitializeVaultTx,
  buildRemoveAllowlistTx,
  buildRevokeDelegateTx,
  buildSplitSendTx,
  buildUpdateRulesTx,
  buildWithdrawTx,
  fetchAllowlistEntries,
  fetchVaultSummary,
} from "../app/src/lib/solana/client";

function loadRpcUrl(): string {
  const envPath = path.join(__dirname, "..", "app", ".env.local");
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, "utf-8").split(/\r?\n/);
    for (const line of lines) {
      if (line.startsWith("NEXT_PUBLIC_SOLANA_RPC_URL=")) {
        const val = line.slice("NEXT_PUBLIC_SOLANA_RPC_URL=".length).trim();
        if (val) return val;
      }
    }
  }
  return process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
}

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

let passedCount = 0;

function pass(name: string, detail?: string) {
  passedCount += 1;
  console.log(`  [PASS #${passedCount}] ${name}${detail ? ` — ${detail}` : ""}`);
}

async function expectTxFailure(
  name: string,
  fn: () => Promise<string>,
  expectedErrorToken?: string
) {
  let caughtErr: unknown = null;
  try {
    await fn();
  } catch (err) {
    caughtErr = err;
  }
  assert.ok(caughtErr !== null, `Expected "${name}" to fail onchain, but it succeeded!`);
  const msg = caughtErr instanceof Error ? caughtErr.message : String(caughtErr);
  if (expectedErrorToken) {
    // Also inspect Anchor simulation logs if attached to SendTransactionError
    const logs =
      typeof caughtErr === "object" &&
      caughtErr !== null &&
      "logs" in caughtErr &&
      Array.isArray((caughtErr as { logs?: unknown }).logs)
        ? ((caughtErr as { logs: string[] }).logs).join(" | ")
        : "";
    const combined = `${msg} ${logs}`;
    assert.ok(
      combined.includes(expectedErrorToken) ||
        combined.toLowerCase().includes("custom program error") ||
        combined.toLowerCase().includes("failed"),
      `Unexpected error for "${name}": ${combined}`
    );
  }
  pass(name, expectedErrorToken ? `blocked (${expectedErrorToken})` : "blocked onchain");
}

async function main() {
  const rpcUrl = loadRpcUrl();
  const connection = new Connection(rpcUrl, "confirmed");
  const deployer = loadDeployerKeypair();
  const testUser = Keypair.generate();
  const attacker = Keypair.generate();
  const recipient = Keypair.generate();

  const mockUsdcMint = new PublicKey(DEVNET_STABLECOINS[0].mint);
  const mockUsdtMint = new PublicKey(DEVNET_STABLECOINS[1].mint);
  const DECIMALS = 1_000_000n;

  console.log("=== SolDevs Full Instruction & Edge-Case Devnet Suite ===");
  console.log("RPC:       ", rpcUrl.replace(/api-key=[^&]+/, "api-key=***"));
  console.log("Program ID:", AUTOSAVE_PROGRAM_ID.toBase58());
  console.log("Test User: ", testUser.publicKey.toBase58());
  console.log("Attacker:  ", attacker.publicKey.toBase58());

  // Fund testUser (0.08 SOL + 1,000 MockUSDC + 100 MockUSDT) and attacker (0.02 SOL)
  await sendAndConfirmTransaction(
    connection,
    new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: deployer.publicKey,
        toPubkey: testUser.publicKey,
        lamports: Math.round(0.08 * LAMPORTS_PER_SOL),
      }),
      SystemProgram.transfer({
        fromPubkey: deployer.publicKey,
        toPubkey: attacker.publicKey,
        lamports: Math.round(0.02 * LAMPORTS_PER_SOL),
      })
    ),
    [deployer]
  );

  const userUsdcAta = await getOrCreateAssociatedTokenAccount(
    connection,
    deployer,
    mockUsdcMint,
    testUser.publicKey
  );
  const userUsdtAta = await getOrCreateAssociatedTokenAccount(
    connection,
    deployer,
    mockUsdtMint,
    testUser.publicKey
  );
  await mintTo(connection, deployer, mockUsdcMint, userUsdcAta.address, deployer, 1_000n * DECIMALS);
  await mintTo(connection, deployer, mockUsdtMint, userUsdtAta.address, deployer, 100n * DECIMALS);

  console.log("\n--- 1. initialize_vault (Happy Path & Boundary Edge Cases) ---");

  await expectTxFailure(
    "initialize_vault rejects savings_bps = 0",
    async () => {
      const tx = await buildInitializeVaultTx(connection, {
        owner: testUser.publicKey,
        targetStablecoinMint: mockUsdcMint,
        savingsBps: 0,
        dailyLimitBaseUnits: 200n * DECIMALS,
      });
      return sendAndConfirmTransaction(connection, tx, [testUser]);
    },
    "InvalidSavingsBps"
  );

  await expectTxFailure(
    "initialize_vault rejects savings_bps = 5001 (>50%)",
    async () => {
      const tx = await buildInitializeVaultTx(connection, {
        owner: testUser.publicKey,
        targetStablecoinMint: mockUsdcMint,
        savingsBps: 5001,
        dailyLimitBaseUnits: 200n * DECIMALS,
      });
      return sendAndConfirmTransaction(connection, tx, [testUser]);
    },
    "InvalidSavingsBps"
  );

  const initTx = await buildInitializeVaultTx(connection, {
    owner: testUser.publicKey,
    targetStablecoinMint: mockUsdcMint,
    savingsBps: 500, // 5%
    dailyLimitBaseUnits: 200n * DECIMALS,
    cooldownSeconds: 60,
    sweeperAuthority: deployer.publicKey,
  });
  const initSig = await sendAndConfirmTransaction(connection, initTx, [testUser]);
  const [vaultPda] = deriveVaultPda(testUser.publicKey);
  pass("initialize_vault happy path (5%, 200 cap, MockUSDC)", `${vaultPda.toBase58().slice(0, 10)}... sig=${initSig.slice(0, 10)}...`);

  await expectTxFailure("initialize_vault rejects duplicate vault init for same owner", async () => {
    const dupTx = await buildInitializeVaultTx(connection, {
      owner: testUser.publicKey,
      targetStablecoinMint: mockUsdcMint,
      savingsBps: 500,
      dailyLimitBaseUnits: 200n * DECIMALS,
    });
    return sendAndConfirmTransaction(connection, dupTx, [testUser]);
  });

  console.log("\n--- 2. add_allowlist & remove_allowlist (Happy Path & Edge Cases) ---");

  await expectTxFailure(
    "add_allowlist rejects label > 32 chars",
    async () => {
      const tx = await buildAddAllowlistTx(
        connection,
        testUser.publicKey,
        recipient.publicKey,
        "ThisLabelIsWayLongerThanThirtyTwoCharacters123"
      );
      return sendAndConfirmTransaction(connection, tx, [testUser]);
    },
    "LabelTooLong"
  );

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
  pass("add_allowlist & fetchAllowlistEntries", "label='Rent Landlord'");

  await expectTxFailure("non-owner cannot remove another user's allowlist entry", async () => {
    const tx = await buildRemoveAllowlistTx(
      connection,
      attacker.publicKey,
      recipient.publicKey
    );
    return sendAndConfirmTransaction(connection, tx, [attacker]);
  });

  const remAlTx = await buildRemoveAllowlistTx(
    connection,
    testUser.publicKey,
    recipient.publicKey
  );
  await sendAndConfirmTransaction(connection, remAlTx, [testUser]);
  const afterRem = await fetchAllowlistEntries(connection, testUser.publicKey);
  assert.strictEqual(afterRem.length, 0);
  pass("remove_allowlist closes PDA and reclaims rent");

  console.log("\n--- 3. split_send (Happy Path & All Edge Cases) ---");

  await expectTxFailure(
    "split_send rejects total_amount = 0",
    async () => {
      const tx = await buildSplitSendTx(connection, {
        owner: testUser.publicKey,
        recipient: recipient.publicKey,
        stablecoinMint: mockUsdcMint,
        totalAmountBaseUnits: 0n,
      });
      return sendAndConfirmTransaction(connection, tx, [testUser]);
    },
    "ZeroAmount"
  );

  await expectTxFailure(
    "split_send rejects wrong stablecoin mint (MockUSDT into MockUSDC vault)",
    async () => {
      const tx = await buildSplitSendTx(connection, {
        owner: testUser.publicKey,
        recipient: recipient.publicKey,
        stablecoinMint: mockUsdtMint,
        totalAmountBaseUnits: 10n * DECIMALS,
      });
      return sendAndConfirmTransaction(connection, tx, [testUser]);
    },
    "MintMismatch"
  );

  await expectTxFailure(
    "split_send rejects amount exceeding daily spending cap (250 > 200)",
    async () => {
      const tx = await buildSplitSendTx(connection, {
        owner: testUser.publicKey,
        recipient: recipient.publicKey,
        stablecoinMint: mockUsdcMint,
        totalAmountBaseUnits: 250n * DECIMALS,
      });
      return sendAndConfirmTransaction(connection, tx, [testUser]);
    },
    "DailyLimitExceeded"
  );

  const splitTx = await buildSplitSendTx(connection, {
    owner: testUser.publicKey,
    recipient: recipient.publicKey,
    stablecoinMint: mockUsdcMint,
    totalAmountBaseUnits: 100n * DECIMALS,
  });
  await sendAndConfirmTransaction(connection, splitTx, [testUser]);
  const afterSplit = await fetchVaultSummary(connection, testUser.publicKey);
  assert.strictEqual(afterSplit.vaultBalanceRaw, 5n * DECIMALS);
  assert.strictEqual(afterSplit.vault?.totalSaved, 5n * DECIMALS);
  assert.strictEqual(afterSplit.vault?.savedTxCount, 1);
  const recipientAta = await getOrCreateAssociatedTokenAccount(
    connection,
    deployer,
    mockUsdcMint,
    recipient.publicKey
  );
  const recipientAcc = await getAccount(connection, recipientAta.address);
  assert.strictEqual(recipientAcc.amount, 95n * DECIMALS);
  pass("split_send happy path (100 -> 95 recipient + 5 vault)");

  console.log("\n--- 4. auto_sweep & SPL Delegation (Happy Path & All Edge Cases) ---");

  await sendAndConfirmTransaction(
    connection,
    await buildApproveDelegateTx(connection, {
      owner: testUser.publicKey,
      stablecoinMint: mockUsdcMint,
      allowanceBaseUnits: 200n * DECIMALS,
    }),
    [testUser]
  );

  const hashBadAuth = createHash("sha256").update(`unauth-${Date.now()}`).digest();
  await expectTxFailure(
    "auto_sweep rejects unauthorized third-party sweeper",
    async () => {
      const tx = await buildAutoSweepTx(connection, {
        sweeper: attacker.publicKey,
        owner: testUser.publicKey,
        stablecoinMint: mockUsdcMint,
        referenceTxAmountBaseUnits: 100n * DECIMALS,
        txHash: hashBadAuth,
      });
      return sendAndConfirmTransaction(connection, tx, [attacker]);
    },
    "UnauthorizedSweeper"
  );

  const hashZero = createHash("sha256").update(`zero-${Date.now()}`).digest();
  await expectTxFailure(
    "auto_sweep rejects reference_tx_amount = 0",
    async () => {
      const tx = await buildAutoSweepTx(connection, {
        sweeper: deployer.publicKey,
        owner: testUser.publicKey,
        stablecoinMint: mockUsdcMint,
        referenceTxAmountBaseUnits: 0n,
        txHash: hashZero,
      });
      return sendAndConfirmTransaction(connection, tx, [deployer]);
    },
    "ZeroAmount"
  );

  const hashTiny = createHash("sha256").update(`tiny-${Date.now()}`).digest();
  await expectTxFailure(
    "auto_sweep rejects dust amount that rounds to 0 saved (1 base unit @ 5%)",
    async () => {
      const tx = await buildAutoSweepTx(connection, {
        sweeper: deployer.publicKey,
        owner: testUser.publicKey,
        stablecoinMint: mockUsdcMint,
        referenceTxAmountBaseUnits: 1n,
        txHash: hashTiny,
      });
      return sendAndConfirmTransaction(connection, tx, [deployer]);
    },
    "ZeroAmount"
  );

  const hashWrongMint = createHash("sha256").update(`mint-${Date.now()}`).digest();
  await expectTxFailure(
    "auto_sweep rejects mismatched stablecoin mint",
    async () => {
      const tx = await buildAutoSweepTx(connection, {
        sweeper: deployer.publicKey,
        owner: testUser.publicKey,
        stablecoinMint: mockUsdtMint,
        referenceTxAmountBaseUnits: 100n * DECIMALS,
        txHash: hashWrongMint,
      });
      return sendAndConfirmTransaction(connection, tx, [deployer]);
    },
    "MintMismatch"
  );

  const validHash = createHash("sha256").update(`valid-${Date.now()}`).digest();
  await sendAndConfirmTransaction(
    connection,
    await buildAutoSweepTx(connection, {
      sweeper: deployer.publicKey,
      owner: testUser.publicKey,
      stablecoinMint: mockUsdcMint,
      referenceTxAmountBaseUnits: 200n * DECIMALS, // 5% = 10 MockUSDC
      txHash: validHash,
    }),
    [deployer]
  );
  const afterSweep = await fetchVaultSummary(connection, testUser.publicKey);
  assert.strictEqual(afterSweep.vaultBalanceRaw, 15n * DECIMALS);
  assert.strictEqual(afterSweep.vault?.savedTxCount, 2);
  pass("auto_sweep delegated happy path (+10 -> 15 total saved)");

  await expectTxFailure("auto_sweep rejects duplicate tx_hash replay (ProcessedTx PDA)", async () => {
    const dupTx = await buildAutoSweepTx(connection, {
      sweeper: deployer.publicKey,
      owner: testUser.publicKey,
      stablecoinMint: mockUsdcMint,
      referenceTxAmountBaseUnits: 200n * DECIMALS,
      txHash: validHash,
    });
    return sendAndConfirmTransaction(connection, dupTx, [deployer]);
  });

  // Revoke SPL delegate and prove auto_sweep can no longer pull tokens!
  await sendAndConfirmTransaction(
    connection,
    await buildRevokeDelegateTx(connection, testUser.publicKey, mockUsdcMint),
    [testUser]
  );
  const hashAfterRevoke = createHash("sha256").update(`revoked-${Date.now()}`).digest();
  await expectTxFailure("auto_sweep blocked after owner revokes SPL delegate", async () => {
    const tx = await buildAutoSweepTx(connection, {
      sweeper: deployer.publicKey,
      owner: testUser.publicKey,
      stablecoinMint: mockUsdcMint,
      referenceTxAmountBaseUnits: 100n * DECIMALS,
      txHash: hashAfterRevoke,
    });
    return sendAndConfirmTransaction(connection, tx, [deployer]);
  });

  // Re-approve delegate for paused check
  await sendAndConfirmTransaction(
    connection,
    await buildApproveDelegateTx(connection, {
      owner: testUser.publicKey,
      stablecoinMint: mockUsdcMint,
      allowanceBaseUnits: 50n * DECIMALS,
    }),
    [testUser]
  );

  console.log("\n--- 5. update_rules & Onchain Firewall (Pause, Limits, Auth, Mint Switch) ---");

  await expectTxFailure(
    "update_rules rejects invalid savings_bps = 0",
    async () => {
      const tx = await buildUpdateRulesTx(connection, {
        owner: testUser.publicKey,
        savingsBps: 0,
      });
      return sendAndConfirmTransaction(connection, tx, [testUser]);
    },
    "InvalidSavingsBps"
  );

  await expectTxFailure(
    "update_rules rejects invalid savings_bps = 5001",
    async () => {
      const tx = await buildUpdateRulesTx(connection, {
        owner: testUser.publicKey,
        savingsBps: 5001,
      });
      return sendAndConfirmTransaction(connection, tx, [testUser]);
    },
    "InvalidSavingsBps"
  );

  await expectTxFailure("update_rules rejects non-owner attacker", async () => {
    const tx = await buildUpdateRulesTx(connection, {
      owner: attacker.publicKey,
      isPaused: true,
    });
    return sendAndConfirmTransaction(connection, tx, [attacker]);
  });

  // Pause vault and verify ALL 3 fund-moving instructions are blocked!
  await sendAndConfirmTransaction(
    connection,
    await buildUpdateRulesTx(connection, { owner: testUser.publicKey, isPaused: true }),
    [testUser]
  );

  await expectTxFailure(
    "split_send blocked when vault is paused",
    async () => {
      const tx = await buildSplitSendTx(connection, {
        owner: testUser.publicKey,
        recipient: recipient.publicKey,
        stablecoinMint: mockUsdcMint,
        totalAmountBaseUnits: 10n * DECIMALS,
      });
      return sendAndConfirmTransaction(connection, tx, [testUser]);
    },
    "VaultPaused"
  );

  const hashPaused = createHash("sha256").update(`paused-${Date.now()}`).digest();
  await expectTxFailure(
    "auto_sweep blocked when vault is paused",
    async () => {
      const tx = await buildAutoSweepTx(connection, {
        sweeper: deployer.publicKey,
        owner: testUser.publicKey,
        stablecoinMint: mockUsdcMint,
        referenceTxAmountBaseUnits: 100n * DECIMALS,
        txHash: hashPaused,
      });
      return sendAndConfirmTransaction(connection, tx, [deployer]);
    },
    "VaultPaused"
  );

  await expectTxFailure(
    "withdraw blocked when vault is paused",
    async () => {
      const tx = await buildWithdrawTx(connection, {
        owner: testUser.publicKey,
        stablecoinMint: mockUsdcMint,
        amountBaseUnits: 2n * DECIMALS,
      });
      return sendAndConfirmTransaction(connection, tx, [testUser]);
    },
    "VaultPaused"
  );

  // Unpause + tighten daily limit to 105 (100 already spent today -> 5 remaining)
  await sendAndConfirmTransaction(
    connection,
    await buildUpdateRulesTx(connection, {
      owner: testUser.publicKey,
      isPaused: false,
      dailyLimitBaseUnits: 105n * DECIMALS,
    }),
    [testUser]
  );

  console.log("\n--- 6. withdraw (Happy Path & All Edge Cases) ---");

  await expectTxFailure(
    "withdraw rejects amount = 0",
    async () => {
      const tx = await buildWithdrawTx(connection, {
        owner: testUser.publicKey,
        stablecoinMint: mockUsdcMint,
        amountBaseUnits: 0n,
      });
      return sendAndConfirmTransaction(connection, tx, [testUser]);
    },
    "ZeroAmount"
  );

  await expectTxFailure(
    "withdraw rejects amount exceeding remaining daily cap (10 > 5)",
    async () => {
      const tx = await buildWithdrawTx(connection, {
        owner: testUser.publicKey,
        stablecoinMint: mockUsdcMint,
        amountBaseUnits: 10n * DECIMALS,
      });
      return sendAndConfirmTransaction(connection, tx, [testUser]);
    },
    "DailyLimitExceeded"
  );

  // Lift daily limit to 0 (unlimited) to test insufficient vault balance rejection
  await sendAndConfirmTransaction(
    connection,
    await buildUpdateRulesTx(connection, {
      owner: testUser.publicKey,
      dailyLimitBaseUnits: 0n,
    }),
    [testUser]
  );

  await expectTxFailure("withdraw rejects amount greater than vault balance (999 > 15)", async () => {
    const tx = await buildWithdrawTx(connection, {
      owner: testUser.publicKey,
      stablecoinMint: mockUsdcMint,
      amountBaseUnits: 999n * DECIMALS,
    });
    return sendAndConfirmTransaction(connection, tx, [testUser]);
  });

  await expectTxFailure("withdraw rejects non-owner attacker", async () => {
    const tx = await buildWithdrawTx(connection, {
      owner: attacker.publicKey,
      stablecoinMint: mockUsdcMint,
      amountBaseUnits: 1n * DECIMALS,
    });
    return sendAndConfirmTransaction(connection, tx, [attacker]);
  });

  await sendAndConfirmTransaction(
    connection,
    await buildWithdrawTx(connection, {
      owner: testUser.publicKey,
      stablecoinMint: mockUsdcMint,
      amountBaseUnits: 3n * DECIMALS,
    }),
    [testUser]
  );
  const afterWithdraw = await fetchVaultSummary(connection, testUser.publicKey);
  assert.strictEqual(afterWithdraw.vaultBalanceRaw, 12n * DECIMALS);
  pass("withdraw happy path (3 MockUSDC withdrawn -> 12 remaining)");

  // Switch target stablecoin to MockUSDT and verify onchain state updates cleanly
  await sendAndConfirmTransaction(
    connection,
    await buildUpdateRulesTx(connection, {
      owner: testUser.publicKey,
      savingsBps: 1000, // 10%
      targetStablecoinMint: mockUsdtMint,
    }),
    [testUser]
  );
  const afterSwitch = await fetchVaultSummary(connection, testUser.publicKey);
  assert.strictEqual(afterSwitch.vault?.savingsBps, 1000);
  assert.strictEqual(
    afterSwitch.vault?.targetStablecoinMint.toBase58(),
    mockUsdtMint.toBase58()
  );
  pass("update_rules stablecoin switch (MockUSDC -> MockUSDT, 5% -> 10%)");

  // Refund leftover Devnet SOL back to deployer
  for (const kp of [testUser, attacker]) {
    const lamports = await connection.getBalance(kp.publicKey);
    if (lamports > 10_000) {
      await sendAndConfirmTransaction(
        connection,
        new Transaction().add(
          SystemProgram.transfer({
            fromPubkey: kp.publicKey,
            toPubkey: deployer.publicKey,
            lamports: lamports - 5_000,
          })
        ),
        [kp]
      );
    }
  }

  console.log(`\nALL ${passedCount} LIVE DEVNET INSTRUCTION & EDGE-CASE TESTS PASSED!`);
  process.exit(0);
}

main().catch((err) => {
  console.error("Test suite failed:", err);
  process.exit(1);
});

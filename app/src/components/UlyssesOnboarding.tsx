"use client";

import { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import {
  DEFAULT_SWEEPER_PUBKEY,
  DEVNET_STABLECOINS,
  deriveVaultPda,
  type StablecoinOption,
} from "@/lib/solana/constants";
import {
  buildApproveDelegateTx,
  buildInitializeVaultTx,
  fetchVaultSummary,
} from "@/lib/solana/client";
import {
  BrandMark,
  Button,
  Icon,
  Status,
  explorerTxUrl,
  formatUsd,
  formatUsdWhole,
  shortAddr,
} from "./UlyssesIcons";

export type SavingsMode = "Target" | "Flexible";

export interface OnboardingResult {
  mode: SavingsMode;
  goalName: string;
  targetAmount: number;
  initSignature?: string;
}

interface ToastItem {
  id: number;
  title: string;
  message: string;
  tone: "success" | "error" | "info";
}

const STAGES = [
  "Welcome",
  "Connect Wallet",
  "Savings Setup",
  "Firewall & Mode",
  "Create Vault",
  "Activate Auto-Save",
];

export function UlyssesOnboarding({
  initialStep = 0,
  onComplete,
}: {
  initialStep?: number;
  onComplete: (result: OnboardingResult) => void;
}) {
  const { connection } = useConnection();
  const { publicKey, connected, sendTransaction, disconnect, wallet } =
    useWallet();
  const { setVisible } = useWalletModal();

  const [step, setStep] = useState<number>(initialStep);
  const [solBalance, setSolBalance] = useState<number>(0);
  const [stablecoinBalance, setStablecoinBalance] = useState<number>(0);
  const [checkingBalances, setCheckingBalances] = useState<boolean>(false);
  const [hasExistingVault, setHasExistingVault] = useState<boolean>(false);

  // Rule configuration state
  const [ratePercent, setRatePercent] = useState<number>(5);
  const [selectedCoin, setSelectedCoin] = useState<StablecoinOption>(
    DEVNET_STABLECOINS[0]
  );
  const [dailyCap, setDailyCap] = useState<string>("");
  const [mode, setMode] = useState<SavingsMode>("Flexible");
  const [goalName, setGoalName] = useState<string>("");
  const [targetAmount, setTargetAmount] = useState<string>("");

  // Execution state
  const [busy, setBusy] = useState<boolean>(false);
  const [faucetBusy, setFaucetBusy] = useState<boolean>(false);
  const [initSignature, setInitSignature] = useState<string | null>(null);
  const [delegateSignature, setDelegateSignature] = useState<string | null>(
    null
  );
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = (
    title: string,
    message: string,
    tone: ToastItem["tone"] = "success"
  ) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, title, message, tone }]);
    window.setTimeout(
      () => setToasts((prev) => prev.filter((t) => t.id !== id)),
      5000
    );
  };

  const loadWalletInfo = async (ownerPk: PublicKey) => {
    setCheckingBalances(true);
    try {
      const [lamports, summary, ...tokenResults] = await Promise.all([
        connection.getBalance(ownerPk),
        fetchVaultSummary(connection, ownerPk),
        ...DEVNET_STABLECOINS.map((coin) =>
          connection
            .getParsedTokenAccountsByOwner(ownerPk, {
              mint: new PublicKey(coin.mint),
            })
            .catch(() => ({ value: [] }))
        ),
      ]);
      const totalStable = tokenResults.reduce((acc, res) => {
        const amt = res.value.reduce(
          (sum, acct) =>
            sum + Number(acct.account.data.parsed?.info?.tokenAmount?.uiAmount ?? 0),
          0
        );
        return acc + amt;
      }, 0);
      setSolBalance(lamports / LAMPORTS_PER_SOL);
      setStablecoinBalance(totalStable);
      setHasExistingVault(Boolean(summary.vault));
    } catch {
      // Ignore transient RPC read errors
    } finally {
      setCheckingBalances(false);
    }
  };

  useEffect(() => {
    setStep(initialStep);
  }, [initialStep]);

  useEffect(() => {
    if (!publicKey) {
      setSolBalance(0);
      setStablecoinBalance(0);
      setHasExistingVault(false);
      return;
    }
    void loadWalletInfo(publicKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, publicKey]);

  const vaultPda = publicKey ? deriveVaultPda(publicKey)[0].toBase58() : null;
  const progress = Math.max(8, Math.round((step / 5) * 100));

  const requestFaucet = async (symbol: "USDC" | "USDT" | "SOL") => {
    if (!publicKey) return;
    setFaucetBusy(true);
    try {
      const res = await fetch("/api/faucet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          walletAddress: publicKey.toBase58(),
          symbol,
          amount: symbol === "SOL" ? 0.05 : 500,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.details || data.error);
      if (symbol === "SOL") {
        setSolBalance((prev) => prev + Number(data.gasAddedSol ?? 0.05));
        pushToast(
          "Added 0.05 Devnet SOL",
          "Network fee balance confirmed — you can now create your savings account."
        );
      } else {
        setStablecoinBalance((prev) => prev + 500);
        if (Number(data.gasAddedSol ?? 0) > 0) {
          setSolBalance((prev) => prev + Number(data.gasAddedSol));
        }
        pushToast(
          `Added 500 Devnet ${symbol}`,
          Number(data.gasAddedSol ?? 0) > 0
            ? `Test ${symbol} + 0.05 SOL for network fees confirmed in your wallet.`
            : `Test ${symbol} confirmed in your wallet. You can continue setup now.`
        );
      }
      void loadWalletInfo(publicKey);
    } catch (err) {
      pushToast(
        "Faucet request failed",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setFaucetBusy(false);
    }
  };

  const handleInitializeVault = async () => {
    if (!publicKey) {
      setVisible(true);
      return;
    }
    if (solBalance < 0.006) {
      pushToast(
        "Small SOL Balance Needed",
        "Click Add 0.05 Devnet SOL below to cover Solana's one-time account setup fee (~0.003 SOL).",
        "error"
      );
      return;
    }
    setBusy(true);
    try {
      const mint = new PublicKey(selectedCoin.mint);
      const dailyLimitUnits = BigInt(
        Math.max(0, Math.round((Number(dailyCap) || 0) * 10 ** selectedCoin.decimals))
      );
      const tx = await buildInitializeVaultTx(connection, {
        owner: publicKey,
        targetStablecoinMint: mint,
        savingsBps: Math.round(ratePercent * 100),
        dailyLimitBaseUnits: dailyLimitUnits,
        cooldownSeconds: 0,
        sweeperAuthority: DEFAULT_SWEEPER_PUBKEY ?? publicKey,
      });

      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, "confirmed");
      setInitSignature(sig);
      setHasExistingVault(true);
      pushToast(
        "Savings Account Created",
        "Your savings account is live and ready to use."
      );

      // Persist the user's initial savings plan to Supabase
      fetch("/api/goals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          walletAddress: publicKey.toBase58(),
          title:
            mode === "Target"
              ? goalName.trim() || "Target Savings"
              : "Flexible Savings",
          mode,
          savingsRatePct: ratePercent,
          targetAmountUsd: mode === "Target" ? Number(targetAmount) || 500 : 0,
          targetStablecoin: selectedCoin.symbol,
        }),
      }).catch(() => {});

      // Automatically enroll the new vault owner wallet in the live Helius Devnet webhook
      fetch("/api/webhooks/helius/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ walletAddress: publicKey.toBase58() }),
      }).catch(() => {});

      setStep(5);
    } catch (err) {
      pushToast(
        "Could not create savings account",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setBusy(false);
    }
  };

  const handleApproveDelegation = async () => {
    if (!publicKey) return;
    setBusy(true);
    try {
      const mint = new PublicKey(selectedCoin.mint);
      const tx = await buildApproveDelegateTx(connection, {
        owner: publicKey,
        stablecoinMint: mint,
        allowanceBaseUnits: BigInt(1_000 * 10 ** selectedCoin.decimals),
      });
      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, "confirmed");
      setDelegateSignature(sig);
      pushToast(
        "Auto-save delegation active",
        `Capped 1,000 ${selectedCoin.symbol} delegate allowance approved.`
      );
    } catch (err) {
      pushToast(
        "Delegation failed",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setBusy(false);
    }
  };

  const finishSetup = () => {
    onComplete({
      mode,
      goalName,
      targetAmount: Number(targetAmount) || 0,
      initSignature: initSignature ?? undefined,
    });
  };

  return (
    <div className="onboarding">
      <header className="ob-top">
        <div className="ob-brand">
          <BrandMark />
          <b>ULYSSES</b>
        </div>
        <div className="ob-top-actions">
          {connected && publicKey ? (
            <Button variant="secondary" onClick={() => finishSetup()}>
              Open Dashboard
              <span className="hide-mobile">
                {" "}
                ({shortAddr(publicKey.toBase58())})
              </span>
            </Button>
          ) : (
            <>
              <span className="ob-header-hint">Already have a wallet?</span>
              <Button variant="secondary" onClick={() => setVisible(true)}>
                Connect Wallet
              </Button>
            </>
          )}
        </div>
      </header>

      {step > 0 && (
        <div className="ob-progress">
          <div className="ob-progress-meta">
            <span>Step {step} of 5</span>
            <b>{STAGES[step]}</b>
            <span>{progress}% complete</span>
          </div>
          <div>
            <i style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}

      <main className={step === 0 ? "ob-welcome-main" : "ob-main"}>
        {step === 0 && (
          <section className="ob-welcome">
            <div className="ob-welcome-copy">
              <h1>
                Build a better
                <br />
                savings habit.
              </h1>
              <p>
                Ulysses automatically sets aside your chosen percentage from
                every wallet transaction into your preferred stablecoin (USDC,
                USDT, or PYUSD), protected by your daily spending limits.
              </p>
              <div className="ob-welcome-actions">
                <Button icon="forward" onClick={() => setStep(1)}>
                  Get started
                </Button>
                <Button
                  variant="secondary"
                  icon="wallet"
                  onClick={() => {
                    if (connected) {
                      finishSetup();
                    } else {
                      setVisible(true);
                    }
                  }}
                >
                  {connected ? "Go to Dashboard" : "Connect Wallet"}
                </Button>
              </div>
            </div>

            <div className="ob-welcome-visual">
              <div className="ob-orbit">
                <span>
                  <Icon name="spark" size={26} />
                </span>
              </div>
              <div className="ob-float-card balance">
                <small>Protected savings account</small>
                <strong>
                  $0.00 <em>{selectedCoin.symbol}</em>
                </strong>
                <Status tone="green">Ready to activate</Status>
              </div>
              <div className="ob-float-card rate">
                <small>Auto-save per tx</small>
                <strong>{ratePercent}%</strong>
                <div>
                  <i style={{ width: `${Math.min(100, ratePercent * 4)}%` }} />
                </div>
              </div>
              <div className="ob-float-card approval">
                <span>
                  <Icon name="shield" />
                </span>
                <div>
                  <b style={{ fontSize: 11, display: "block" }}>
                    Spending Protection Active
                  </b>
                  <small>Daily caps + instant pause</small>
                </div>
              </div>
            </div>
          </section>
        )}

        {step === 1 && (
          <section className="ob-shell">
            <div className="ob-heading">
              <h1>Connect your Solana wallet</h1>
              <p>
                Connect Phantom, Solflare, or Backpack on Solana Devnet. Your
                keys always stay in your wallet.
              </p>
            </div>
            <div className="ob-card">
              {!connected || !publicKey ? (
                <div style={{ textAlign: "center", padding: "20px 0" }}>
                  <span
                    className="big-icon"
                    style={{ margin: "0 auto 14px" }}
                  >
                    <Icon name="wallet" size={24} />
                  </span>
                  <h2 style={{ marginBottom: 8 }}>Ready to connect</h2>
                  <p style={{ marginBottom: 20 }}>
                    Make sure your browser wallet is switched to{" "}
                    <b>Solana Devnet</b>.
                  </p>
                  <Button icon="wallet" onClick={() => setVisible(true)}>
                    Select Solana Wallet
                  </Button>
                </div>
              ) : (
                <>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: 10,
                      paddingBottom: 16,
                      borderBottom: "1px solid #ececea",
                    }}
                  >
                    <div>
                      <small style={{ color: "#85898a", fontSize: 11 }}>
                        Connected with {wallet?.adapter.name ?? "Solana Wallet"}
                      </small>
                      <div style={{ fontWeight: 700, fontSize: 15, marginTop: 2 }}>
                        {shortAddr(publicKey.toBase58())}
                      </div>
                    </div>
                    <Status tone="green">Connected · Devnet</Status>
                  </div>

                  <dl className="info-list">
                    <div>
                      <dt>SOL balance</dt>
                      <dd className="tnum">{solBalance.toFixed(4)} SOL</dd>
                    </div>
                    <div>
                      <dt>Stablecoin balance (USDC / USDT)</dt>
                      <dd className="tnum">
                        {checkingBalances ? (
                          "Checking…"
                        ) : (
                          <Status tone={stablecoinBalance > 0 ? "green" : "red"}>
                            {formatUsd(stablecoinBalance)}
                          </Status>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>Savings account status</dt>
                      <dd>
                        {hasExistingVault ? (
                          <Status tone="green">Already set up</Status>
                        ) : (
                          <Status tone="orange">Ready to create</Status>
                        )}
                      </dd>
                    </div>
                  </dl>

                  {stablecoinBalance > 0 ? (
                    <div
                      className="notice success-notice"
                      style={{ alignItems: "center" }}
                    >
                      <Icon name="check" />
                      <div style={{ flex: 1 }}>
                        <b>Stablecoin balance verified</b>
                        <p>
                          Your wallet holds {formatUsd(stablecoinBalance)} in
                          stablecoins so Ulysses can automatically save even
                          when you spend SOL or other tokens.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="notice notice-with-actions">
                      <Icon name="shield" />
                      <div className="notice-body">
                        <b>Stablecoin required before continuing</b>
                        <p>
                          Hold USDC or USDT in your wallet so Ulysses can
                          automatically set aside your savings percentage on SOL
                          and other wallet transactions.
                        </p>
                      </div>
                      <div className="notice-actions">
                        <Button
                          variant="primary"
                          disabled={faucetBusy}
                          onClick={() => requestFaucet("USDC")}
                        >
                          {faucetBusy ? "Adding…" : "+500 USDC"}
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={faucetBusy}
                          onClick={() => requestFaucet("USDT")}
                        >
                          +500 USDT
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}

              <div className="ob-actions">
                <Button variant="secondary" icon="back" onClick={() => setStep(0)}>
                  Back
                </Button>
                {connected && (
                  <Button variant="secondary" onClick={() => disconnect()}>
                    Disconnect
                  </Button>
                )}
                {connected && hasExistingVault ? (
                  <Button
                    icon="forward"
                    disabled={stablecoinBalance <= 0 && !checkingBalances}
                    onClick={finishSetup}
                  >
                    {stablecoinBalance <= 0 && !checkingBalances
                      ? "Add Stablecoin to Continue"
                      : "Open Dashboard"}
                  </Button>
                ) : (
                  <Button
                    icon="forward"
                    disabled={
                      !connected ||
                      checkingBalances ||
                      stablecoinBalance <= 0
                    }
                    onClick={() => setStep(2)}
                  >
                    {connected && !checkingBalances && stablecoinBalance <= 0
                      ? "Add Stablecoin to Continue"
                      : "Continue"}
                  </Button>
                )}
              </div>
            </div>
          </section>
        )}

        {step === 2 && (
          <section className="ob-shell wide">
            <div className="ob-heading">
              <h1>Set your savings rate &amp; stablecoin</h1>
              <p>
                Choose what percentage of every outgoing transaction is
                automatically deducted and converted into your chosen stablecoin.
              </p>
            </div>
            <div className="ob-card">
              <div className="rate-layout">
                <div>
                  <div className="rate-options">
                    {[2, 5, 10, 15, 20].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        className={ratePercent === pct ? "active" : ""}
                        onClick={() => setRatePercent(pct)}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                  <div className="rate-slider">
                    <div>
                      <span style={{ fontSize: 11, color: "#85898a" }}>
                        Custom savings percentage
                      </span>
                      <strong style={{ fontSize: 24 }}>{ratePercent}%</strong>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={50}
                      value={ratePercent}
                      onChange={(e) => setRatePercent(Number(e.target.value))}
                    />
                    <div style={{ fontSize: 10, color: "#9b9e9f" }}>
                      <span>1%</span>
                      <span>50% max</span>
                    </div>
                  </div>

                  <div style={{ marginTop: 20 }}>
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        color: "var(--text-secondary)",
                      }}
                    >
                      Savings Currency
                    </span>
                    <div className="chips" style={{ marginTop: 10 }}>
                      {DEVNET_STABLECOINS.map((coin) => (
                        <button
                          key={coin.symbol}
                          type="button"
                          className={
                            selectedCoin.symbol === coin.symbol ? "active" : ""
                          }
                          onClick={() => setSelectedCoin(coin)}
                        >
                          <Icon name="check" size={13} />
                          {coin.symbol}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="example-card">
                  <b
                    style={{
                      fontSize: 12.5,
                      color: "var(--accent)",
                      display: "block",
                    }}
                  >
                    Auto-Save Preview
                  </b>
                  <p style={{ marginTop: 12 }}>
                    When your wallet sends a payment worth
                  </p>
                  <strong
                    className="tnum"
                    style={{ fontSize: 28, display: "block", marginTop: 4 }}
                  >
                    {formatUsd(100)}
                  </strong>
                  <hr
                    style={{
                      border: 0,
                      borderTop: "1px solid var(--accent-border)",
                      margin: "16px 0",
                    }}
                  />
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 13,
                    }}
                  >
                    <span>Recipient receives</span>
                    <b className="tnum">{formatUsd(100)}</b>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 13,
                      marginTop: 8,
                    }}
                  >
                    <span>Auto-saved from wallet</span>
                    <b className="tnum" style={{ color: "var(--accent)" }}>
                      +{formatUsd(ratePercent)} {selectedCoin.symbol}
                    </b>
                  </div>
                  <p
                    style={{
                      marginTop: 12,
                      fontSize: 11.5,
                      lineHeight: 1.45,
                      color: "var(--text-secondary)",
                    }}
                  >
                    Your recipient always gets the full amount you send. Ulysses
                    moves {ratePercent}% separately from your wallet&apos;s{" "}
                    {selectedCoin.symbol} balance into savings.
                  </p>
                </div>
              </div>

              <div className="ob-actions">
                <Button variant="secondary" icon="back" onClick={() => setStep(1)}>
                  Back
                </Button>
                <Button icon="forward" onClick={() => setStep(3)}>
                  Continue
                </Button>
              </div>
            </div>
          </section>
        )}

        {step === 3 && (
          <section className="ob-shell wide">
            <div className="ob-heading">
              <h1>Firewall guardrails &amp; savings mode</h1>
              <p>
                Set your onchain daily spending limit and choose whether to save
                flexibly or toward a target goal.
              </p>
            </div>
            <div className="ob-card">
              <div className="mode-grid">
                <button
                  type="button"
                  className={`mode-card ${mode === "Flexible" ? "selected" : ""}`}
                  onClick={() => setMode("Flexible")}
                >
                  <span className="iconbox" style={{ marginBottom: 12 }}>
                    <Icon name="wallet" />
                  </span>
                  <h2 style={{ marginBottom: 4 }}>Flexible Savings</h2>
                  <p>
                    Auto-save every transaction and withdraw saved{" "}
                    {selectedCoin.symbol} anytime under your daily firewall cap.
                  </p>
                </button>
                <button
                  type="button"
                  className={`mode-card ${mode === "Target" ? "selected" : ""}`}
                  onClick={() => setMode("Target")}
                >
                  <span className="iconbox" style={{ marginBottom: 12 }}>
                    <Icon name="target" />
                  </span>
                  <h2 style={{ marginBottom: 4 }}>Target Savings</h2>
                  <p>
                    Track a specific financial goal (e.g. house down payment or
                    emergency fund) with live completion progress.
                  </p>
                </button>
              </div>

              <div className="two-col" style={{ marginTop: 18, marginBottom: 0 }}>
                <label className="ulysses-field">
                  Daily Spending Limit ({selectedCoin.symbol})
                  <input
                    type="number"
                    min="0"
                    value={dailyCap}
                    onChange={(e) => setDailyCap(e.target.value)}
                    placeholder="0.00 (leave blank for unlimited)"
                  />
                </label>

                {mode === "Target" ? (
                  <div>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        gap: 10,
                      }}
                    >
                      <label className="ulysses-field">
                        Goal Name
                        <input
                          placeholder="Enter goal name"
                          value={goalName}
                          onChange={(e) => setGoalName(e.target.value)}
                        />
                      </label>
                      <label className="ulysses-field">
                        Target ({selectedCoin.symbol})
                        <input
                          type="number"
                          min="500"
                          placeholder="Min 500"
                          value={targetAmount}
                          onChange={(e) => setTargetAmount(e.target.value)}
                        />
                      </label>
                    </div>
                    <small
                      style={{
                        display: "block",
                        marginTop: 6,
                        fontSize: 11.5,
                        color:
                          targetAmount !== "" && Number(targetAmount) < 500
                            ? "var(--danger)"
                            : "var(--text-muted)",
                      }}
                    >
                      {targetAmount !== "" && Number(targetAmount) < 500
                        ? "Target must be at least $500."
                        : "Minimum target amount is $500."}
                    </small>
                  </div>
                ) : (
                  <div className="notice success-notice" style={{ marginTop: 14 }}>
                    <Icon name="shield" />
                    <div>
                      <b>Instant Pause Included</b>
                      <p>
                        You can pause savings and withdrawals in 1 click anytime
                        from Savings Rules.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              <div className="ob-actions">
                <Button variant="secondary" icon="back" onClick={() => setStep(2)}>
                  Back
                </Button>
                <Button
                  icon="forward"
                  disabled={
                    mode === "Target" &&
                    (!goalName.trim() || (Number(targetAmount) || 0) < 500)
                  }
                  onClick={() => setStep(4)}
                >
                  Review &amp; Create Account
                </Button>
              </div>
            </div>
          </section>
        )}

        {step === 4 && (
          <section className="ob-shell">
            <div className="ob-heading">
              <h1>Create your savings account</h1>
              <p>
                Review your rules and approve once in your wallet to activate
                your personal savings account.
              </p>
            </div>
            <div className="ob-card">
              <dl className="info-list">
                <div>
                  <dt>Connected wallet</dt>
                  <dd>{shortAddr(publicKey?.toBase58())}</dd>
                </div>
                <div>
                  <dt>Savings percentage</dt>
                  <dd>{ratePercent}% per transaction</dd>
                </div>
                <div>
                  <dt>Savings currency</dt>
                  <dd>{selectedCoin.symbol}</dd>
                </div>
                <div>
                  <dt>Daily spending limit</dt>
                  <dd>
                    {Number(dailyCap) > 0
                      ? `$${dailyCap} ${selectedCoin.symbol}`
                      : "Unlimited"}
                  </dd>
                </div>
                <div>
                  <dt>Savings plan</dt>
                  <dd className="tnum">
                    {mode} Savings
                    {mode === "Target"
                      ? ` (${goalName} · ${formatUsdWhole(Number(targetAmount) || 0)})`
                      : ""}
                  </dd>
                </div>
                <div>
                  <dt>One-time network fee</dt>
                  <dd className="tnum">~0.003 SOL (Solana account setup)</dd>
                </div>
              </dl>

              {solBalance < 0.006 ? (
                <div className="notice error-notice notice-with-actions">
                  <Icon name="shield" />
                  <div className="notice-body">
                    <b>Small SOL balance needed for network fee</b>
                    <p>
                      Solana requires a small one-time network fee (~0.003 SOL)
                      to create your savings account. Your {selectedCoin.symbol}{" "}
                      is not touched. Add test SOL to continue.
                    </p>
                  </div>
                  <div className="notice-actions">
                    <Button
                      size="sm"
                      disabled={faucetBusy}
                      onClick={() => requestFaucet("SOL")}
                    >
                      {faucetBusy ? "Adding…" : "Add 0.05 Devnet SOL"}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="notice">
                  <Icon name="shield" />
                  <div>
                    <b>Why Phantom asks for approval</b>
                    <p>
                      Creating your private savings account requires a small
                      one-time Solana network fee (~0.003 SOL, shown as the
                      exact SOL amount in Phantom). None of your{" "}
                      {selectedCoin.symbol} or savings are taken — your keys
                      always stay in your wallet.
                    </p>
                  </div>
                </div>
              )}

              <div className="ob-actions">
                <Button variant="secondary" icon="back" onClick={() => setStep(3)}>
                  Back
                </Button>
                <Button
                  icon="vault"
                  disabled={busy || solBalance < 0.006}
                  onClick={handleInitializeVault}
                >
                  {busy ? "Creating Account…" : "Approve & Create Account"}
                </Button>
              </div>
            </div>
          </section>
        )}

        {step === 5 && (
          <section className="ob-shell">
            <div className="ob-heading">
              <h1>Your savings account is live!</h1>
              <p>
                Approve a capped auto-save allowance so outgoing wallet
                transactions save automatically in the background. You can add
                more savings plans anytime in My Savings.
              </p>
            </div>
            <div className="ob-card">
              <div className="notice success-notice" style={{ marginTop: 0 }}>
                <Icon name="check" />
                <div>
                  <b>Savings Account Ready</b>
                  <p>
                    Account: <code>{shortAddr(vaultPda)}</code>{" "}
                    {initSignature && (
                      <>
                        ·{" "}
                        <a
                          href={explorerTxUrl(initSignature)}
                          target="_blank"
                          rel="noreferrer"
                          style={{ textDecoration: "underline" }}
                        >
                          View on Explorer
                        </a>
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="notice">
                <Icon name="spark" />
                <div style={{ flex: 1 }}>
                  <b>Enable Automatic Background Savings</b>
                  <p>
                    Approves a capped $1,000 {selectedCoin.symbol} allowance so
                    your wallet saves automatically without popups. You can
                    revoke it in 1 click anytime.
                  </p>
                </div>
                <Button
                  variant={delegateSignature ? "secondary" : "primary"}
                  disabled={busy || Boolean(delegateSignature)}
                  onClick={handleApproveDelegation}
                >
                  {delegateSignature
                    ? "Auto-Save Enabled"
                    : busy
                      ? "Approving…"
                      : "Approve $1,000 Limit"}
                </Button>
              </div>

              <div className="ob-actions">
                <Button variant="secondary" onClick={finishSetup}>
                  Skip for now
                </Button>
                <Button icon="forward" onClick={finishSetup}>
                  Open Dashboard
                </Button>
              </div>
            </div>
          </section>
        )}
      </main>

      <div className="toast-stack" aria-live="polite" aria-atomic="false">
        {toasts.map((t) => (
          <div className={`toast ${t.tone}`} key={t.id} role="status">
            <span aria-hidden="true">
              <Icon name={t.tone === "error" ? "info" : "check"} size={14} />
            </span>
            <div>
              <b>{t.title}</b>
              <p>{t.message}</p>
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setToasts((v) => v.filter((x) => x.id !== t.id))}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

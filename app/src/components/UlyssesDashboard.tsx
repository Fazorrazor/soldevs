"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { PublicKey, VersionedTransaction, TransactionMessage } from "@solana/web3.js";
import {
  AUTOSAVE_PROGRAM_ID,
  DEVNET_STABLECOINS,
  type StablecoinOption,
} from "@/lib/solana/constants";
import {
  buildAddAllowlistTx,
  buildApproveDelegateTx,
  buildAutoSweepTx,
  buildRemoveAllowlistTx,
  buildRevokeDelegateTx,
  buildSplitSendTx,
  buildUpdateRulesTx,
  buildWithdrawTx,
  fetchAllowlistEntries,
  fetchVaultSummary,
  type AllowlistItem,
  type VaultSummary,
} from "@/lib/solana/client";
import {
  BrandMark,
  Button,
  Card,
  Icon,
  Metric,
  Progress,
  Status,
  explorerAddrUrl,
  explorerTxUrl,
  shortAddr,
} from "./UlyssesIcons";
import type { SavingsMode } from "./UlyssesOnboarding";

type Page =
  | "Overview"
  | "My Savings"
  | "Send & Save"
  | "Transactions"
  | "Savings Rules"
  | "Withdrawals"
  | "AI Coach"
  | "Notifications"
  | "Settings";

interface ActivityEntry {
  signature: string;
  title: string;
  type: string;
  date: string;
  amount: string;
  contribution: string;
  status: string;
  tone: "green" | "orange" | "blue" | "red" | "gray";
}

interface SimVerdict {
  safeToSign: boolean;
  blockedByFirewall: boolean;
  summary: string;
  unitsConsumed: number;
}

interface CoachMessage {
  role: "user" | "assistant";
  text: string;
  provider?: string;
}

interface NoticeItem {
  id: string;
  title: string;
  body: string;
  time: string;
  tone: "green" | "orange" | "blue" | "purple" | "red";
  icon: string;
  unread: boolean;
}

const NAV_ITEMS: { name: Page; icon: string }[] = [
  { name: "Overview", icon: "grid" },
  { name: "My Savings", icon: "vault" },
  { name: "Send & Save", icon: "send" },
  { name: "Transactions", icon: "swap" },
  { name: "Savings Rules", icon: "sliders" },
  { name: "Withdrawals", icon: "arrow" },
  { name: "AI Coach", icon: "spark" },
  { name: "Notifications", icon: "bell" },
  { name: "Settings", icon: "settings" },
];

async function sha256Bytes(text: string): Promise<Uint8Array> {
  const encoded = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return new Uint8Array(digest);
}

export function UlyssesDashboard({
  initialMode,
  initialGoalName,
  initialTargetAmount,
  onOpenOnboarding,
}: {
  initialMode: SavingsMode;
  initialGoalName: string;
  initialTargetAmount: number;
  onOpenOnboarding: () => void;
}) {
  const { connection } = useConnection();
  const { publicKey, connected, sendTransaction, disconnect, wallet } =
    useWallet();
  const { setVisible } = useWalletModal();

  const [page, setPage] = useState<Page>("Overview");
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mode, setMode] = useState<SavingsMode>(initialMode);
  const [goalName] = useState(initialGoalName);
  const [targetAmount] = useState(initialTargetAmount);

  // Live onchain state
  const [summary, setSummary] = useState<VaultSummary | null>(null);
  const [allowlist, setAllowlist] = useState<AllowlistItem[]>([]);
  const [onchainActivity, setOnchainActivity] = useState<ActivityEntry[]>([]);
  const [selectedTx, setSelectedTx] = useState<ActivityEntry | null>(null);
  const [loadingState, setLoadingState] = useState(false);

  // Action busy flags
  const [txBusy, setTxBusy] = useState(false);
  const [simBusy, setSimBusy] = useState(false);
  const [faucetBusy, setFaucetBusy] = useState(false);
  const [webhookBusy, setWebhookBusy] = useState(false);
  const [webhookStatus, setWebhookStatus] = useState<{
    connected: boolean;
    watching: boolean;
    watchedCount: number;
  } | null>(null);

  // Send & Save state
  const [sendRecipient, setSendRecipient] = useState("");
  const [sendAmount, setSendAmount] = useState("100");
  const [sendSim, setSendSim] = useState<SimVerdict | null>(null);
  const [sweepAmount, setSweepAmount] = useState("150");

  // Withdraw state
  const [withdrawDest, setWithdrawDest] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("5");
  const [withdrawSim, setWithdrawSim] = useState<SimVerdict | null>(null);

  // Rules & Firewall state
  const [rateModalOpen, setRateModalOpen] = useState(false);
  const [editRatePct, setEditRatePct] = useState(5);
  const [editDailyCap, setEditDailyCap] = useState("500");
  const [newAllowlistAddr, setNewAllowlistAddr] = useState("");
  const [newAllowlistLabel, setNewAllowlistLabel] = useState("");
  const [delegateCapInput, setDelegateCapInput] = useState("1000");

  // AI Coach state
  const [coachMessages, setCoachMessages] = useState<CoachMessage[]>([
    {
      role: "assistant",
      text: "Hi! I'm your Ulysses AI Money Coach. I read your live Solana Devnet vault metrics and explain your savings progress and firewall safety in plain English—without ever moving funds without your signature.",
    },
  ]);
  const [coachInput, setCoachInput] = useState("");
  const [coachLoading, setCoachLoading] = useState(false);
  const [previousInteractionId, setPreviousInteractionId] = useState<
    string | undefined
  >(undefined);

  // Notifications & Toasts
  const [notices, setNotices] = useState<NoticeItem[]>([
    {
      id: "init-1",
      title: "Vault connected to Solana Devnet",
      body: "Live Helius Devnet RPC is synced with your autosave_vault program.",
      time: "Just now",
      tone: "green",
      icon: "vault",
      unread: true,
    },
  ]);
  const [toasts, setToasts] = useState<
    { id: number; title: string; message: string; tone: "success" | "error" | "info"; tx?: string }[]
  >([]);

  // Settings tab
  const [settingsTab, setSettingsTab] = useState<
    "wallet" | "security" | "lab" | "inspector"
  >("wallet");

  const pushToast = useCallback(
    (
      title: string,
      message: string,
      tone: "success" | "error" | "info" = "success",
      tx?: string
    ) => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev, { id, title, message, tone, tx }]);
      setNotices((prev) => [
        {
          id: String(id),
          title,
          body: message,
          time: "Just now",
          tone: tone === "error" ? "red" : tone === "info" ? "blue" : "green",
          icon: tone === "error" ? "shield" : "check",
          unread: true,
        },
        ...prev,
      ]);
      window.setTimeout(
        () => setToasts((prev) => prev.filter((x) => x.id !== id)),
        5500
      );
    },
    []
  );

  const refreshOnchainState = useCallback(async () => {
    if (!publicKey) return;
    setLoadingState(true);
    try {
      const [vSummary, entries] = await Promise.all([
        fetchVaultSummary(connection, publicKey),
        fetchAllowlistEntries(connection, publicKey).catch(() => []),
      ]);
      setSummary(vSummary);
      setAllowlist(entries);

      if (vSummary.vault) {
        const div = 10 ** vSummary.decimals;
        setEditRatePct(vSummary.vault.savingsBps / 100);
        setEditDailyCap(String(Number(vSummary.vault.dailyLimit) / div));

        const sigs = await connection.getSignaturesForAddress(
          vSummary.vault.address,
          { limit: 12 }
        );
        setOnchainActivity(
          sigs.map((s) => ({
            signature: s.signature,
            title: s.err ? "Blocked / Failed Vault Tx" : "Confirmed Vault Tx",
            type: "Onchain Program",
            date: s.blockTime
              ? new Date(s.blockTime * 1000).toLocaleString()
              : "Recent",
            amount: shortAddr(s.signature),
            contribution: `${(vSummary.vault!.savingsBps / 100).toFixed(1)}% rule`,
            status: s.err ? "Blocked / Failed" : "Confirmed",
            tone: s.err ? "red" : "green",
          }))
        );
      }
    } catch (err) {
      pushToast(
        "Failed to sync Devnet state",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setLoadingState(false);
    }
  }, [connection, publicKey, pushToast]);

  useEffect(() => {
    refreshOnchainState();
  }, [refreshOnchainState]);

  const refreshWebhookStatus = useCallback(async () => {
    if (!publicKey) {
      setWebhookStatus(null);
      return;
    }
    try {
      const res = await fetch(
        `/api/webhooks/helius/register?wallet=${encodeURIComponent(publicKey.toBase58())}`
      );
      if (!res.ok) return;
      const data = await res.json();
      setWebhookStatus({
        connected: Boolean(data.connected),
        watching: Boolean(data.watching),
        watchedCount: Number(data.watchedCount ?? 0),
      });
    } catch {
      // Non-blocking status check
    }
  }, [publicKey]);

  useEffect(() => {
    refreshWebhookStatus();
  }, [refreshWebhookStatus]);

  const handleRegisterWebhook = async () => {
    if (!publicKey) return;
    setWebhookBusy(true);
    try {
      const res = await fetch("/api/webhooks/helius/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ walletAddress: publicKey.toBase58() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.details || data.error);
      setWebhookStatus({
        connected: Boolean(data.connected),
        watching: Boolean(data.watching),
        watchedCount: Number(data.watchedCount ?? 0),
      });
      pushToast(
        data.alreadyRegistered
          ? "Helius Webhook Already Watching"
          : "Wallet Enrolled in Helius Webhook",
        `Devnet outgoing transfers for ${shortAddr(publicKey.toBase58())} are now monitored in real time.`
      );
    } catch (err) {
      pushToast(
        "Helius webhook enrollment failed",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setWebhookBusy(false);
    }
  };

  const activeCoin: StablecoinOption = useMemo(() => {
    const mintStr = summary?.vault?.targetStablecoinMint.toBase58();
    return (
      DEVNET_STABLECOINS.find((c) => c.mint === mintStr) ?? DEVNET_STABLECOINS[0]
    );
  }, [summary]);

  const decimals = summary?.decimals ?? 6;
  const divisor = 10 ** decimals;
  const vault = summary?.vault ?? null;
  const savingsPct = vault ? vault.savingsBps / 100 : 5;
  const vaultBalanceUi = summary?.vaultBalanceUi ?? 0;
  const ownerBalanceUi = summary?.ownerTokenBalanceUi ?? 0;
  const delegatedUi = summary?.delegatedAllowanceUi ?? 0;
  const totalSavedUi = vault ? Number(vault.totalSaved) / divisor : 0;
  const dailyLimitUi = vault ? Number(vault.dailyLimit) / divisor : 0;
  const spentTodayUi = vault ? Number(vault.spentToday) / divisor : 0;
  const isPaused = vault?.isPaused ?? false;
  const goalPct =
    targetAmount > 0
      ? Math.min(100, Math.round((vaultBalanceUi / targetAmount) * 100))
      : 0;
  const unreadCount = notices.filter((n) => n.unread).length;

  const simulateBuiltTx = async (
    legacyTx: import("@solana/web3.js").Transaction
  ): Promise<SimVerdict> => {
    if (!publicKey) throw new Error("Connect wallet first");
    const { blockhash } = await connection.getLatestBlockhash("confirmed");
    const msg = new TransactionMessage({
      payerKey: publicKey,
      recentBlockhash: blockhash,
      instructions: legacyTx.instructions,
    }).compileToV0Message();
    const vtx = new VersionedTransaction(msg);
    const base64 = Buffer.from(vtx.serialize()).toString("base64");

    const res = await fetch("/api/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ serializedTxBase64: base64 }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.details || data.error);
    return data as SimVerdict;
  };

  const handleFaucet = async (symbol: "USDC" | "USDT") => {
    if (!publicKey) return;
    setFaucetBusy(true);
    try {
      const res = await fetch("/api/faucet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          walletAddress: publicKey.toBase58(),
          symbol,
          amount: 500,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.details || data.error);
      pushToast(
        `Minted 500 Devnet ${symbol}`,
        "Funds arrived in your connected wallet.",
        "success",
        data.signature
      );
      await refreshOnchainState();
    } catch (err) {
      pushToast(
        "Faucet failed",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setFaucetBusy(false);
    }
  };

  const handleSimulateSplitSend = async () => {
    if (!publicKey || !vault) return;
    setSimBusy(true);
    setSendSim(null);
    try {
      const recipientPk = new PublicKey(
        sendRecipient.trim() || publicKey.toBase58()
      );
      const amountUnits = BigInt(
        Math.round((Number(sendAmount) || 0) * divisor)
      );
      const tx = await buildSplitSendTx(connection, {
        owner: publicKey,
        recipient: recipientPk,
        stablecoinMint: vault.targetStablecoinMint,
        totalAmountBaseUnits: amountUnits,
      });
      const verdict = await simulateBuiltTx(tx);
      setSendSim(verdict);
      pushToast(
        verdict.safeToSign
          ? "Pre-Sign Simulation Passed"
          : "Blocked by Pre-Sign Firewall",
        verdict.summary,
        verdict.safeToSign ? "info" : "error"
      );
    } catch (err) {
      pushToast(
        "Simulation error",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setSimBusy(false);
    }
  };

  const handleSplitSend = async () => {
    if (!publicKey || !vault) return;
    setTxBusy(true);
    try {
      const recipientPk = new PublicKey(
        sendRecipient.trim() || publicKey.toBase58()
      );
      const amountUnits = BigInt(
        Math.round((Number(sendAmount) || 0) * divisor)
      );
      const tx = await buildSplitSendTx(connection, {
        owner: publicKey,
        recipient: recipientPk,
        stablecoinMint: vault.targetStablecoinMint,
        totalAmountBaseUnits: amountUnits,
      });
      const verdict = await simulateBuiltTx(tx);
      setSendSim(verdict);
      if (!verdict.safeToSign) {
        pushToast("Transfer Blocked Before Signing", verdict.summary, "error");
        return;
      }

      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, "confirmed");
      const saved = ((Number(sendAmount) || 0) * savingsPct) / 100;
      pushToast(
        "Split-Send Confirmed Onchain",
        `Auto-saved +$${saved.toFixed(2)} ${activeCoin.symbol} into your Vault PDA.`,
        "success",
        sig
      );
      await refreshOnchainState();
    } catch (err) {
      pushToast(
        "Split-Send rejected",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setTxBusy(false);
    }
  };

  const handleTestAutoSweep = async () => {
    if (!publicKey || !vault) return;
    setTxBusy(true);
    try {
      const refNum = Number(sweepAmount) || 0;
      const refUnits = BigInt(Math.round(refNum * divisor));
      const syntheticSig = `demo-external-tx-${Date.now()}`;
      const txHash = await sha256Bytes(syntheticSig);

      // Ensure connected wallet is enrolled in the live Helius Devnet webhook
      if (!webhookStatus?.watching) {
        fetch("/api/webhooks/helius/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ walletAddress: publicKey.toBase58() }),
        })
          .then(() => refreshWebhookStatus())
          .catch(() => {});
      }

      const tx = await buildAutoSweepTx(connection, {
        sweeper: publicKey,
        owner: publicKey,
        stablecoinMint: vault.targetStablecoinMint,
        referenceTxAmountBaseUnits: refUnits,
        txHash,
      });
      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, "confirmed");
      const saved = (refNum * savingsPct) / 100;
      pushToast(
        "Delegated Auto-Sweep Confirmed",
        `Detected $${refNum.toFixed(2)} external tx → deducted +$${saved.toFixed(2)} ${activeCoin.symbol} (replay-protected).`,
        "success",
        sig
      );
      await refreshOnchainState();
    } catch (err) {
      pushToast(
        "Auto-Sweep failed",
        err instanceof Error
          ? `${err.message} (Make sure SPL delegate allowance is approved in Savings Rules.)`
          : String(err),
        "error"
      );
    } finally {
      setTxBusy(false);
    }
  };

  const handleTogglePause = async () => {
    if (!publicKey || !vault) return;
    setTxBusy(true);
    try {
      const nextPaused = !vault.isPaused;
      const tx = await buildUpdateRulesTx(connection, {
        owner: publicKey,
        isPaused: nextPaused,
      });
      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, "confirmed");
      pushToast(
        nextPaused ? "Emergency Pause Activated" : "Vault Resumed",
        nextPaused
          ? "All vault outflows are now blocked onchain by Rust."
          : "Normal auto-save and withdrawal rules restored.",
        nextPaused ? "info" : "success",
        sig
      );
      await refreshOnchainState();
    } catch (err) {
      pushToast(
        "Pause toggle failed",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setTxBusy(false);
    }
  };

  const handleSaveRules = async (overrideMint?: PublicKey) => {
    if (!publicKey || !vault) return;
    setTxBusy(true);
    try {
      const tx = await buildUpdateRulesTx(connection, {
        owner: publicKey,
        savingsBps: Math.round(editRatePct * 100),
        dailyLimitBaseUnits: BigInt(
          Math.max(0, Math.round((Number(editDailyCap) || 0) * divisor))
        ),
        targetStablecoinMint: overrideMint ?? null,
      });
      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, "confirmed");
      setRateModalOpen(false);
      pushToast(
        "Onchain Rules Updated",
        `Saved ${editRatePct}% rate and $${editDailyCap} daily cap on Devnet.`,
        "success",
        sig
      );
      await refreshOnchainState();
    } catch (err) {
      pushToast(
        "Rule update failed",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setTxBusy(false);
    }
  };

  const handleAddAllowlist = async () => {
    if (!publicKey || !newAllowlistAddr.trim()) return;
    setTxBusy(true);
    try {
      const recipientPk = new PublicKey(newAllowlistAddr.trim());
      const tx = await buildAddAllowlistTx(
        connection,
        publicKey,
        recipientPk,
        newAllowlistLabel.trim() || "Trusted Address"
      );
      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, "confirmed");
      setNewAllowlistAddr("");
      setNewAllowlistLabel("");
      pushToast(
        "Allowlist Entry Added",
        `${shortAddr(recipientPk.toBase58())} added to your onchain firewall.`,
        "success",
        sig
      );
      await refreshOnchainState();
    } catch (err) {
      pushToast(
        "Add allowlist failed",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setTxBusy(false);
    }
  };

  const handleRemoveAllowlist = async (recipientPk: PublicKey) => {
    if (!publicKey) return;
    setTxBusy(true);
    try {
      const tx = await buildRemoveAllowlistTx(connection, publicKey, recipientPk);
      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, "confirmed");
      pushToast(
        "Allowlist Entry Removed",
        `Closed PDA for ${shortAddr(recipientPk.toBase58())}.`,
        "info",
        sig
      );
      await refreshOnchainState();
    } catch (err) {
      pushToast(
        "Remove failed",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setTxBusy(false);
    }
  };

  const handleApproveDelegate = async () => {
    if (!publicKey || !vault) return;
    setTxBusy(true);
    try {
      const capUnits = BigInt(
        Math.max(1, Math.round((Number(delegateCapInput) || 1000) * divisor))
      );
      const tx = await buildApproveDelegateTx(connection, {
        owner: publicKey,
        stablecoinMint: vault.targetStablecoinMint,
        allowanceBaseUnits: capUnits,
      });
      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, "confirmed");
      pushToast(
        "SPL Delegate Allowance Updated",
        `Vault PDA approved up to ${delegateCapInput} ${activeCoin.symbol}.`,
        "success",
        sig
      );
      await refreshOnchainState();
    } catch (err) {
      pushToast(
        "Delegation failed",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setTxBusy(false);
    }
  };

  const handleRevokeDelegate = async () => {
    if (!publicKey || !vault) return;
    setTxBusy(true);
    try {
      const tx = await buildRevokeDelegateTx(
        connection,
        publicKey,
        vault.targetStablecoinMint
      );
      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, "confirmed");
      pushToast(
        "SPL Delegate Revoked",
        "Auto-sweep delegation has been revoked onchain.",
        "info",
        sig
      );
      await refreshOnchainState();
    } catch (err) {
      pushToast(
        "Revoke failed",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setTxBusy(false);
    }
  };

  const handleWithdraw = async (simulateOnly = false) => {
    if (!publicKey || !vault) return;
    if (simulateOnly) setSimBusy(true);
    else setTxBusy(true);
    try {
      const destPk = new PublicKey(withdrawDest.trim() || publicKey.toBase58());
      const amountUnits = BigInt(
        Math.round((Number(withdrawAmount) || 0) * divisor)
      );
      const tx = await buildWithdrawTx(connection, {
        owner: publicKey,
        destinationOwner: destPk,
        stablecoinMint: vault.targetStablecoinMint,
        amountBaseUnits: amountUnits,
      });

      const verdict = await simulateBuiltTx(tx);
      setWithdrawSim(verdict);
      if (simulateOnly) {
        pushToast(
          verdict.safeToSign
            ? "Withdrawal Simulation Passed"
            : "Withdrawal Blocked by Firewall",
          verdict.summary,
          verdict.safeToSign ? "info" : "error"
        );
        return;
      }

      if (!verdict.safeToSign) {
        pushToast("Withdrawal Blocked Before Signing", verdict.summary, "error");
        return;
      }

      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, "confirmed");
      pushToast(
        "Withdrawal Confirmed",
        `Withdrew $${withdrawAmount} ${activeCoin.symbol} to ${shortAddr(destPk.toBase58())}.`,
        "success",
        sig
      );
      await refreshOnchainState();
    } catch (err) {
      pushToast(
        "Withdrawal failed",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setSimBusy(false);
      setTxBusy(false);
    }
  };

  const handleAskCoach = async (promptText?: string) => {
    const q = (promptText ?? coachInput).trim();
    if (!q || coachLoading) return;
    setCoachInput("");
    setCoachMessages((prev) => [...prev, { role: "user", text: q }]);
    setCoachLoading(true);
    try {
      const res = await fetch("/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: q,
          walletAddress: publicKey?.toBase58(),
          previousInteractionId,
          savingsPercent: savingsPct,
          targetStablecoin: activeCoin.symbol,
          totalSaved: totalSavedUi,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.details || data.error);
      if (data.interactionId) setPreviousInteractionId(data.interactionId);
      setCoachMessages((prev) => [
        ...prev,
        { role: "assistant", text: data.reply, provider: data.provider },
      ]);
    } catch (err) {
      setCoachMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Coach error: ${err instanceof Error ? err.message : String(err)}`,
        },
      ]);
    } finally {
      setCoachLoading(false);
    }
  };

  const splitTotalNum = Number(sendAmount) || 0;
  const splitSavedNum = (splitTotalNum * savingsPct) / 100;
  const splitNetNum = Math.max(0, splitTotalNum - splitSavedNum);

  return (
    <div className="app-shell">
      {mobileOpen && (
        <div className="mobile-overlay" onClick={() => setMobileOpen(false)} />
      )}

      <aside
        className={`sidebar ${collapsed ? "collapsed" : ""} ${mobileOpen ? "mobile-open" : ""}`}
      >
        <div className="brand">
          <BrandMark />
          <b>ULYSSES</b>
        </div>

        <nav aria-label="Dashboard navigation">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.name}
              type="button"
              className={page === item.name ? "active" : ""}
              onClick={() => {
                setPage(item.name);
                setMobileOpen(false);
              }}
              title={item.name}
            >
              <Icon name={item.icon} />
              <span>{item.name}</span>
              {item.name === "Notifications" && unreadCount > 0 && (
                <em>{unreadCount}</em>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className={`monitor ${isPaused ? "paused" : ""}`}>
            <span>
              <i />
            </span>
            <div>
              <b>{isPaused ? "Firewall Paused" : "Auto-Save Active"}</b>
              <small>Solana Devnet</small>
            </div>
          </div>

          <button
            type="button"
            className="profile"
            onClick={() => setPage("Settings")}
          >
            <span>{publicKey ? publicKey.toBase58().slice(0, 2) : "SD"}</span>
            <div>
              <b>{wallet?.adapter.name ?? "SolDevs Wallet"}</b>
              <small>{shortAddr(publicKey?.toBase58())}</small>
            </div>
            <Icon name="chevron" size={14} />
          </button>

          <button
            type="button"
            className="collapse-btn"
            onClick={() => setCollapsed((c) => !c)}
          >
            <span>{collapsed ? "Expand" : "Collapse sidebar"}</span>
            <b>‹</b>
          </button>
        </div>
      </aside>

      <div className="main">
        <header>
          <div className="header-left">
            <button
              type="button"
              className="menu-btn"
              onClick={() => setMobileOpen(true)}
            >
              <Icon name="menu" />
            </button>
            <div>
              <span>Ulysses /</span>
              <b>{page}</b>
            </div>
          </div>

          <div className="header-actions">
            <Status tone={isPaused ? "red" : "green"}>
              {isPaused ? "Vault Paused" : "Solana Devnet"}
            </Status>
            <Button
              variant="secondary"
              onClick={refreshOnchainState}
              disabled={loadingState}
            >
              {loadingState ? "Syncing..." : "Refresh"}
            </Button>
            {connected && publicKey ? (
              <button
                type="button"
                className="wallet"
                onClick={() => setPage("Settings")}
              >
                <span className="phantom">
                  {(wallet?.adapter.name ?? "P").slice(0, 1)}
                </span>
                <b>{shortAddr(publicKey.toBase58())}</b>
              </button>
            ) : (
              <Button onClick={() => setVisible(true)}>Connect Wallet</Button>
            )}
          </div>
        </header>

        <main id="dashboard-workspace" tabIndex={-1}>
          {isPaused && (
            <div className="paused-banner">
              <div>
                <b>Emergency Firewall Pause Active:</b> Your onchain Rust
                program is blocking all <code>split_send</code>,{" "}
                <code>auto_sweep</code>, and <code>withdraw</code> calls.
              </div>
              <Button
                variant="danger"
                disabled={txBusy}
                onClick={handleTogglePause}
              >
                Resume Vault
              </Button>
            </div>
          )}

          {!vault && connected && (
            <div className="notice" style={{ marginTop: 0, marginBottom: 20 }}>
              <Icon name="info" />
              <div style={{ flex: 1 }}>
                <b>No Onchain Vault Initialized Yet</b>
                <p>
                  Complete the 1-click onboarding wizard to deploy your personal{" "}
                  <code>VaultConfig</code> PDA on Solana Devnet.
                </p>
              </div>
              <Button onClick={onOpenOnboarding}>Initialize Vault</Button>
            </div>
          )}

          {/* 1. OVERVIEW */}
          {page === "Overview" && (
            <>
              <div className="welcome">
                <div>
                  <p className="eyebrow">Solana Devnet · Live Vault</p>
                  <h1>Welcome back</h1>
                  <p>
                    Your onchain auto-savings, stablecoin vault, and firewall
                    guardrails in one place.
                  </p>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <Button
                    variant="secondary"
                    disabled={faucetBusy || !connected}
                    onClick={() => handleFaucet("USDC")}
                  >
                    +500 Test USDC
                  </Button>
                  <Button icon="send" onClick={() => setPage("Send & Save")}>
                    Send &amp; Auto-Save
                  </Button>
                </div>
              </div>

              <div className="metrics">
                <Metric
                  label="Vault balance"
                  value={`$${vaultBalanceUi.toFixed(2)}`}
                  meta={`${activeCoin.symbol} · Onchain PDA`}
                  icon="vault"
                />
                <Metric
                  label="Lifetime auto-saved"
                  value={`$${totalSavedUi.toFixed(2)}`}
                  meta={`${vault?.savedTxCount ?? 0} confirmed saves`}
                  icon="swap"
                />
                <Metric
                  label="Savings rate"
                  value={`${savingsPct}%`}
                  meta={`Target: ${activeCoin.symbol} · Wallet: $${ownerBalanceUi.toFixed(2)}`}
                  icon="sliders"
                />
                <Metric
                  label={
                    dailyLimitUi > 0 ? "Daily firewall cap" : "Delegated cap"
                  }
                  value={
                    dailyLimitUi > 0
                      ? `$${spentTodayUi.toFixed(0)} / $${dailyLimitUi.toFixed(0)}`
                      : `$${delegatedUi.toFixed(2)}`
                  }
                  meta={
                    dailyLimitUi > 0
                      ? "Spent today vs. onchain limit"
                      : "Approved auto-sweep allowance"
                  }
                  icon="shield"
                />
              </div>

              <div className="overview-grid">
                <Card>
                  <div className="card-head">
                    <div>
                      <h2>Savings growth</h2>
                      <p>Confirmed onchain {activeCoin.symbol} vault balance</p>
                    </div>
                    <Status tone={isPaused ? "red" : "green"}>
                      {isPaused ? "Paused" : "Protected"}
                    </Status>
                  </div>
                  <div className="chart-value">
                    <strong>${vaultBalanceUi.toFixed(2)}</strong>
                    <span>
                      +{savingsPct}% saved automatically per outgoing tx
                    </span>
                  </div>
                  <div className="chart">
                    <div className="ylabels">
                      <span>${Math.max(100, Math.round(vaultBalanceUi * 2))}</span>
                      <span>${Math.max(50, Math.round(vaultBalanceUi))}</span>
                      <span>$0</span>
                    </div>
                    <svg viewBox="0 0 700 220" preserveAspectRatio="none">
                      <defs>
                        <linearGradient
                          id="ulysses-fill"
                          x1="0"
                          y1="0"
                          x2="0"
                          y2="1"
                        >
                          <stop
                            offset="0"
                            stopColor="#f29a7e"
                            stopOpacity=".32"
                          />
                          <stop
                            offset="1"
                            stopColor="#f29a7e"
                            stopOpacity="0"
                          />
                        </linearGradient>
                      </defs>
                      <path
                        className="area"
                        d="M0 192 C70 184 92 164 145 170 S230 126 285 137 S375 104 420 110 S510 68 565 78 S650 34 700 38 V220H0Z"
                      />
                      <path
                        className="line"
                        d="M0 192 C70 184 92 164 145 170 S230 126 285 137 S375 104 420 110 S510 68 565 78 S650 34 700 38"
                      />
                    </svg>
                  </div>
                </Card>

                {mode === "Target" ? (
                  <Card className="goal-card">
                    <div className="card-head">
                      <div>
                        <h2>{goalName}</h2>
                        <p>Target savings goal</p>
                      </div>
                      <Status tone="purple">{goalPct}%</Status>
                    </div>
                    <div className="goal-ring">
                      <svg viewBox="0 0 120 120">
                        <circle cx="60" cy="60" r="50" />
                        <circle
                          className="ring"
                          cx="60"
                          cy="60"
                          r="50"
                          style={{
                            strokeDashoffset: 314 - (314 * goalPct) / 100,
                          }}
                        />
                      </svg>
                      <div>
                        <b>{goalPct}%</b>
                        <span>funded</span>
                      </div>
                    </div>
                    <dl>
                      <div>
                        <dt>Saved</dt>
                        <dd>${vaultBalanceUi.toFixed(2)}</dd>
                      </div>
                      <div>
                        <dt>Target</dt>
                        <dd>${targetAmount.toLocaleString()}</dd>
                      </div>
                      <div>
                        <dt>Remaining</dt>
                        <dd>
                          ${Math.max(0, targetAmount - vaultBalanceUi).toFixed(0)}
                        </dd>
                      </div>
                    </dl>
                  </Card>
                ) : (
                  <Card className="goal-card">
                    <div className="card-head">
                      <div>
                        <h2>Flexible Vault</h2>
                        <p>Available under firewall rules</p>
                      </div>
                      <Status tone="green">Open</Status>
                    </div>
                    <div style={{ textAlign: "center", padding: "34px 0" }}>
                      <small style={{ color: "#8b8f90" }}>
                        Withdrawable balance
                      </small>
                      <strong
                        style={{ display: "block", fontSize: 30, marginTop: 6 }}
                      >
                        ${vaultBalanceUi.toFixed(2)}
                      </strong>
                      <small style={{ color: "#8b8f90" }}>
                        {activeCoin.symbol}
                      </small>
                    </div>
                    <Button onClick={() => setPage("Withdrawals")}>
                      Withdraw funds
                    </Button>
                  </Card>
                )}
              </div>

              <div className="lower-grid">
                <Card>
                  <div className="card-head">
                    <div>
                      <h2>Recent Devnet Vault Activity</h2>
                      <p>Live transactions confirmed on your Vault PDA</p>
                    </div>
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => setPage("Transactions")}
                    >
                      View all →
                    </button>
                  </div>
                  <div className="activity">
                    {onchainActivity.length === 0 ? (
                      <p style={{ padding: "18px 0" }}>
                        No vault transactions yet. Try{" "}
                        <b>Send &amp; Save</b> to execute your first atomic{" "}
                        <code>split_send</code>.
                      </p>
                    ) : (
                      onchainActivity.slice(0, 4).map((t, i) => (
                        <div
                          className="activity-row"
                          key={t.signature}
                          onClick={() => setSelectedTx(t)}
                          style={{ cursor: "pointer" }}
                        >
                          <span className={`txicon t${i}`}>
                            <Icon name="swap" size={16} />
                          </span>
                          <div>
                            <b>{t.title}</b>
                            <small>{t.date}</small>
                          </div>
                          <div className="activity-amount">
                            <b>{t.amount}</b>
                            <small>{t.contribution}</small>
                          </div>
                          <Status tone={t.tone}>{t.status}</Status>
                        </div>
                      ))
                    )}
                  </div>
                </Card>

                <Card className="quick">
                  <div className="card-head">
                    <div>
                      <h2>Quick actions</h2>
                      <p>Live Solana Devnet workflows</p>
                    </div>
                  </div>
                  {[
                    ["Send & Auto-Save (split_send)", "send", "Send & Save"],
                    ["Firewall & Pause Switch", "shield", "Savings Rules"],
                    ["Ask Gemini AI Coach", "spark", "AI Coach"],
                    ["Withdraw Saved Stablecoins", "arrow", "Withdrawals"],
                  ].map(([label, icon, target]) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => setPage(target as Page)}
                    >
                      <span>
                        <Icon name={icon} />
                        {label}
                      </span>
                      <b>→</b>
                    </button>
                  ))}
                </Card>
              </div>
            </>
          )}

          {/* 2. MY SAVINGS */}
          {page === "My Savings" && (
            <>
              <div className="page-intro">
                <div>
                  <p className="eyebrow">Onchain PDA Vault</p>
                  <h1>My Savings</h1>
                  <p>
                    Verified stablecoin vault balance controlled by your Rust
                    program.
                  </p>
                </div>
                {vault && (
                  <a
                    href={explorerAddrUrl(vault.address.toBase58())}
                    target="_blank"
                    rel="noreferrer"
                    className="btn"
                  >
                    <Icon name="external" size={15} /> View Vault on Explorer
                  </a>
                )}
              </div>

              <Card className="balance-hero">
                <div>
                  <span className="hero-label">
                    Total vault balance{" "}
                    <Status tone={isPaused ? "red" : "green"}>
                      {isPaused ? "Paused" : "Active"}
                    </Status>
                  </span>
                  <strong>
                    ${vaultBalanceUi.toFixed(2)} <em>{activeCoin.symbol}</em>
                  </strong>
                  <p>
                    Wallet balance: ${ownerBalanceUi.toFixed(2)}{" "}
                    {activeCoin.symbol} · {savingsPct}% auto-save enabled
                  </p>
                </div>
                <div className="vault-address">
                  <span>Vault PDA</span>
                  <b>{shortAddr(vault?.address.toBase58())}</b>
                  {vault && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(vault.address.toBase58());
                        pushToast("Copied", "Vault PDA copied to clipboard.", "info");
                      }}
                    >
                      <Icon name="copy" size={15} />
                    </button>
                  )}
                </div>
              </Card>

              <div className="two-col">
                <Card>
                  <div className="card-head">
                    <div>
                      <h2>Devnet Test Stablecoin Faucet</h2>
                      <p>Mint free MockUSDC or MockUSDT to test live flows</p>
                    </div>
                    <Status tone="blue">Devnet Only</Status>
                  </div>
                  <p style={{ marginTop: 12 }}>
                    Mint 500 test tokens straight into your connected wallet so
                    you can immediately test <code>split_send</code>,{" "}
                    <code>auto_sweep</code>, and <code>withdraw</code>.
                  </p>
                  <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
                    <Button
                      disabled={faucetBusy || !connected}
                      onClick={() => handleFaucet("USDC")}
                    >
                      {faucetBusy ? "Minting..." : "Mint 500 MockUSDC"}
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={faucetBusy || !connected}
                      onClick={() => handleFaucet("USDT")}
                    >
                      Mint 500 MockUSDT
                    </Button>
                  </div>
                </Card>

                <Card>
                  <div className="card-head">
                    <div>
                      <h2>Onchain Vault Details</h2>
                      <p>Read directly from Solana Devnet</p>
                    </div>
                  </div>
                  <dl className="info-list">
                    <div>
                      <dt>Program ID</dt>
                      <dd>{shortAddr(AUTOSAVE_PROGRAM_ID.toBase58())}</dd>
                    </div>
                    <div>
                      <dt>Vault Token Account</dt>
                      <dd>{shortAddr(summary?.vaultTokenAccount?.toBase58())}</dd>
                    </div>
                    <div>
                      <dt>Target Stablecoin</dt>
                      <dd>{activeCoin.symbol}</dd>
                    </div>
                    <div>
                      <dt>Delegated Auto-Sweep Allowance</dt>
                      <dd>
                        ${delegatedUi.toFixed(2)} {activeCoin.symbol}
                      </dd>
                    </div>
                  </dl>
                </Card>
              </div>
            </>
          )}

          {/* 3. SEND & SAVE (CORE MVP FLOW) */}
          {page === "Send & Save" && (
            <>
              <div className="page-intro">
                <div>
                  <p className="eyebrow">Atomic Auto-Save &amp; Pre-Sign Guard</p>
                  <h1>Send &amp; Auto-Save</h1>
                  <p>
                    Simulate transfers through your onchain firewall before
                    signing, then atomically deduct {savingsPct}% into your{" "}
                    {activeCoin.symbol} vault.
                  </p>
                </div>
                <Status tone={isPaused ? "red" : "green"}>
                  {isPaused ? "Blocked: Vault Paused" : `${savingsPct}% Auto-Save`}
                </Status>
              </div>

              <div className="two-col">
                <Card>
                  <div className="card-head">
                    <div>
                      <h2>Atomic Split-Send ({activeCoin.symbol})</h2>
                      <p>
                        Calls <code>split_send</code> on Solana Devnet
                      </p>
                    </div>
                    <Status tone="blue">
                      Wallet: ${ownerBalanceUi.toFixed(2)}
                    </Status>
                  </div>

                  {allowlist.length > 0 && (
                    <div style={{ marginTop: 14 }}>
                      <span className="eyebrow">Trusted Allowlist Quick-Pick</span>
                      <div className="chips" style={{ marginTop: 8 }}>
                        {allowlist.map((entry) => (
                          <button
                            key={entry.address.toBase58()}
                            type="button"
                            className={
                              sendRecipient === entry.recipient.toBase58()
                                ? "active"
                                : ""
                            }
                            onClick={() =>
                              setSendRecipient(entry.recipient.toBase58())
                            }
                          >
                            <Icon name="shield" size={13} />
                            {entry.label} ({shortAddr(entry.recipient.toBase58())})
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <label className="ulysses-field">
                    Recipient Solana Address (defaults to self if blank)
                    <input
                      value={sendRecipient}
                      onChange={(e) => setSendRecipient(e.target.value)}
                      placeholder={publicKey?.toBase58() ?? "Enter Solana address"}
                    />
                  </label>

                  <label className="ulysses-field">
                    Total Transfer Amount ({activeCoin.symbol})
                    <div className="amount-input">
                      <span>$</span>
                      <input
                        type="number"
                        min="0"
                        value={sendAmount}
                        onChange={(e) => {
                          setSendAmount(e.target.value);
                          setSendSim(null);
                        }}
                      />
                      <b>{activeCoin.symbol}</b>
                    </div>
                  </label>

                  <div className="form-summary">
                    <span>
                      Sent to recipient <b>${splitNetNum.toFixed(2)}</b>
                    </span>
                    <span>
                      Auto-saved to Vault ({savingsPct}%){" "}
                      <b style={{ color: "#367a57" }}>
                        +${splitSavedNum.toFixed(2)} {activeCoin.symbol}
                      </b>
                    </span>
                    <span>
                      Daily firewall usage{" "}
                      <b>
                        ${spentTodayUi.toFixed(2)} /{" "}
                        {dailyLimitUi > 0 ? `$${dailyLimitUi.toFixed(2)}` : "∞"}
                      </b>
                    </span>
                  </div>

                  {sendSim && (
                    <div
                      className={`notice ${sendSim.safeToSign ? "success-notice" : "error-notice"}`}
                      style={{ marginBottom: 16 }}
                    >
                      <Icon name={sendSim.safeToSign ? "check" : "shield"} />
                      <div>
                        <b>
                          {sendSim.safeToSign
                            ? "Pre-Sign Simulation: Safe to Sign"
                            : "Blocked by Pre-Sign Firewall"}
                        </b>
                        <p>
                          {sendSim.summary} ({sendSim.unitsConsumed} CU)
                        </p>
                      </div>
                    </div>
                  )}

                  <div style={{ display: "flex", gap: 10 }}>
                    <Button
                      variant="secondary"
                      icon="shield"
                      disabled={simBusy || !vault}
                      onClick={handleSimulateSplitSend}
                    >
                      {simBusy ? "Simulating..." : "Pre-Sign Simulate"}
                    </Button>
                    <Button
                      icon="send"
                      disabled={txBusy || !vault}
                      onClick={handleSplitSend}
                    >
                      {txBusy ? "Confirming..." : "Sign & Split-Send"}
                    </Button>
                  </div>
                </Card>

                <Card>
                  <div className="card-head">
                    <div>
                      <h2>External Wallet Auto-Sweep Demo</h2>
                      <p>
                        Detects an outgoing tx via <code>/api/webhooks/helius</code>{" "}
                        &amp; executes delegated <code>auto_sweep</code>
                      </p>
                    </div>
                    <Status
                      tone={
                        webhookStatus?.connected && webhookStatus.watching
                          ? "green"
                          : "purple"
                      }
                    >
                      {webhookStatus?.connected && webhookStatus.watching
                        ? "Helius Webhook Watching"
                        : "Replay-Protected"}
                    </Status>
                  </div>

                  <p style={{ marginTop: 12 }}>
                    Demonstrates how external wallet activity triggers your{" "}
                    <b>{savingsPct}%</b> deduction using your capped SPL Token
                    delegate allowance (currently{" "}
                    <b>
                      ${delegatedUi.toFixed(2)} {activeCoin.symbol}
                    </b>
                    ).
                  </p>

                  <label className="ulysses-field">
                    Simulated External Outgoing Tx Amount ({activeCoin.symbol})
                    <div className="amount-input">
                      <span>$</span>
                      <input
                        type="number"
                        min="1"
                        value={sweepAmount}
                        onChange={(e) => setSweepAmount(e.target.value)}
                      />
                      <b>{activeCoin.symbol}</b>
                    </div>
                  </label>

                  <div className="form-summary">
                    <span>
                      Calculated savings deduction ({savingsPct}%){" "}
                      <b style={{ color: "#367a57" }}>
                        +${(((Number(sweepAmount) || 0) * savingsPct) / 100).toFixed(2)}{" "}
                        {activeCoin.symbol}
                      </b>
                    </span>
                    <span>
                      Replay protection <b>Unique ProcessedTx PDA</b>
                    </span>
                  </div>

                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    {webhookStatus?.connected && !webhookStatus.watching && (
                      <Button
                        variant="secondary"
                        disabled={webhookBusy || !publicKey}
                        onClick={handleRegisterWebhook}
                      >
                        {webhookBusy
                          ? "Enrolling..."
                          : "Watch Wallet on Helius"}
                      </Button>
                    )}
                    {delegatedUi <= 0 && (
                      <Button
                        variant="secondary"
                        disabled={txBusy || !vault}
                        onClick={handleApproveDelegate}
                      >
                        Approve Delegate First
                      </Button>
                    )}
                    <Button
                      icon="swap"
                      disabled={txBusy || !vault}
                      onClick={handleTestAutoSweep}
                    >
                      {txBusy ? "Sweeping..." : "Run Live Auto-Sweep"}
                    </Button>
                  </div>
                </Card>
              </div>
            </>
          )}

          {/* 4. TRANSACTIONS */}
          {page === "Transactions" && (
            <>
              <div className="page-intro">
                <div>
                  <p className="eyebrow">Solana Devnet Ledger</p>
                  <h1>Transactions</h1>
                  <p>
                    Live confirmed transactions on your{" "}
                    <code>autosave_vault</code> PDA fetched via Helius Devnet RPC.
                  </p>
                </div>
                <Button variant="secondary" onClick={refreshOnchainState}>
                  Sync Devnet Ledger
                </Button>
              </div>

              <Card className="table-card">
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Transaction</th>
                        <th>Type</th>
                        <th>Timestamp</th>
                        <th>Rule</th>
                        <th>Status</th>
                        <th>Explorer</th>
                      </tr>
                    </thead>
                    <tbody>
                      {onchainActivity.length === 0 ? (
                        <tr>
                          <td colSpan={6} style={{ textAlign: "center", padding: 28 }}>
                            No Devnet transactions recorded yet for this Vault PDA.
                          </td>
                        </tr>
                      ) : (
                        onchainActivity.map((t) => (
                          <tr
                            key={t.signature}
                            onClick={() => setSelectedTx(t)}
                          >
                            <td>
                              <b>{t.title}</b>
                              <small>{t.signature.slice(0, 22)}...</small>
                            </td>
                            <td>{t.type}</td>
                            <td>{t.date}</td>
                            <td>{t.contribution}</td>
                            <td>
                              <Status tone={t.tone}>{t.status}</Status>
                            </td>
                            <td>
                              <a
                                href={explorerTxUrl(t.signature)}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                style={{ textDecoration: "underline" }}
                              >
                                Open ↗
                              </a>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}

          {/* 5. SAVINGS RULES & FIREWALL */}
          {page === "Savings Rules" && (
            <>
              <div className="page-intro">
                <div>
                  <p className="eyebrow">Automation &amp; Onchain Firewall</p>
                  <h1>Savings Rules &amp; Security</h1>
                  <p>
                    Every rule below is enforced directly onchain by your Rust
                    program on Solana Devnet.
                  </p>
                </div>
                <Button
                  variant={isPaused ? "primary" : "danger"}
                  icon="shield"
                  disabled={txBusy || !vault}
                  onClick={handleTogglePause}
                >
                  {isPaused ? "Resume Vault" : "Emergency Pause"}
                </Button>
              </div>

              <Card className="rule-summary">
                <div>
                  <span>Active onchain savings rule</span>
                  <h2>
                    Save {savingsPct}% of every transaction into{" "}
                    {activeCoin.symbol}
                  </h2>
                  <p>
                    Daily firewall cap:{" "}
                    {dailyLimitUi > 0
                      ? `$${dailyLimitUi.toFixed(2)} ${activeCoin.symbol} ($${spentTodayUi.toFixed(2)} used today)`
                      : "Unlimited"}
                  </p>
                </div>
                <Button
                  disabled={!vault}
                  onClick={() => setRateModalOpen(true)}
                >
                  Edit Rate &amp; Cap
                </Button>
              </Card>

              <div className="two-col">
                <Card>
                  <div className="card-head">
                    <div>
                      <h2>Target Stablecoin</h2>
                      <p>Switch which stablecoin your vault saves in</p>
                    </div>
                    <Status tone="green">{activeCoin.symbol}</Status>
                  </div>
                  <div className="chips" style={{ marginTop: 18 }}>
                    {DEVNET_STABLECOINS.map((coin) => (
                      <button
                        key={coin.symbol}
                        type="button"
                        disabled={txBusy || !vault}
                        className={
                          activeCoin.symbol === coin.symbol ? "active" : ""
                        }
                        onClick={() => handleSaveRules(new PublicKey(coin.mint))}
                      >
                        <Icon name="check" size={13} />
                        {coin.symbol} ({coin.isToken2022 ? "Token-2022" : "SPL"})
                      </button>
                    ))}
                  </div>
                </Card>

                <Card>
                  <div className="card-head">
                    <div>
                      <h2>SPL Auto-Save Delegation Cap</h2>
                      <p>Maximum allowance your Vault PDA can auto-sweep</p>
                    </div>
                    <Status tone={delegatedUi > 0 ? "green" : "gray"}>
                      ${delegatedUi.toFixed(2)} remaining
                    </Status>
                  </div>
                  <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
                    <input
                      type="number"
                      min="1"
                      value={delegateCapInput}
                      onChange={(e) => setDelegateCapInput(e.target.value)}
                      style={{
                        flex: 1,
                        height: 39,
                        border: "1px solid #dcddda",
                        borderRadius: 10,
                        padding: "0 12px",
                      }}
                    />
                    <Button
                      disabled={txBusy || !vault}
                      onClick={handleApproveDelegate}
                    >
                      Approve Cap
                    </Button>
                    <Button
                      variant="danger"
                      disabled={txBusy || !vault || delegatedUi <= 0}
                      onClick={handleRevokeDelegate}
                    >
                      Revoke
                    </Button>
                  </div>
                </Card>
              </div>

              <Card>
                <div className="card-head">
                  <div>
                    <h2>Onchain Trusted Allowlist</h2>
                    <p>
                      Managed via <code>add_allowlist</code> and{" "}
                      <code>remove_allowlist</code> PDAs
                    </p>
                  </div>
                  <Status tone="blue">{allowlist.length} saved</Status>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 2fr auto",
                    gap: 10,
                    marginTop: 16,
                  }}
                >
                  <input
                    placeholder="Label (e.g. Landlord)"
                    value={newAllowlistLabel}
                    onChange={(e) => setNewAllowlistLabel(e.target.value)}
                    style={{
                      height: 39,
                      border: "1px solid #dcddda",
                      borderRadius: 10,
                      padding: "0 12px",
                    }}
                  />
                  <input
                    placeholder="Solana recipient address"
                    value={newAllowlistAddr}
                    onChange={(e) => setNewAllowlistAddr(e.target.value)}
                    style={{
                      height: 39,
                      border: "1px solid #dcddda",
                      borderRadius: 10,
                      padding: "0 12px",
                    }}
                  />
                  <Button
                    disabled={txBusy || !vault || !newAllowlistAddr.trim()}
                    onClick={handleAddAllowlist}
                  >
                    Add Allowlist
                  </Button>
                </div>

                <dl className="info-list" style={{ marginTop: 16 }}>
                  {allowlist.length === 0 ? (
                    <p style={{ padding: "12px 0" }}>
                      No allowlisted addresses yet.
                    </p>
                  ) : (
                    allowlist.map((item) => (
                      <div key={item.address.toBase58()}>
                        <dt>
                          <b style={{ color: "#15191c" }}>{item.label}</b> ·{" "}
                          {shortAddr(item.recipient.toBase58())}
                        </dt>
                        <dd>
                          <Button
                            variant="danger"
                            disabled={txBusy}
                            onClick={() => handleRemoveAllowlist(item.recipient)}
                          >
                            Remove
                          </Button>
                        </dd>
                      </div>
                    ))
                  )}
                </dl>
              </Card>
            </>
          )}

          {/* 6. WITHDRAWALS */}
          {page === "Withdrawals" && (
            <>
              <div className="page-intro">
                <div>
                  <p className="eyebrow">Vault Transfers</p>
                  <h1>Withdrawals</h1>
                  <p>
                    Withdraw saved {activeCoin.symbol} from your Vault PDA under
                    onchain firewall checks.
                  </p>
                </div>
              </div>

              <div className="two-col">
                <Card>
                  <span className="big-icon">
                    <Icon name="vault" size={22} />
                  </span>
                  <Status tone={isPaused ? "red" : "green"}>
                    {isPaused
                      ? "Paused · Withdrawals Blocked"
                      : `${mode} Savings · Live Balance`}
                  </Status>
                  <h2 style={{ fontSize: 24, marginTop: 14 }}>
                    ${vaultBalanceUi.toFixed(2)} {activeCoin.symbol}
                  </h2>
                  <p style={{ marginTop: 6 }}>
                    Remaining daily firewall limit:{" "}
                    <b>
                      {dailyLimitUi > 0
                        ? `$${Math.max(0, dailyLimitUi - spentTodayUi).toFixed(2)}`
                        : "Unlimited"}
                    </b>
                  </p>
                  <div style={{ marginTop: 18 }}>
                    <Progress
                      value={
                        dailyLimitUi > 0
                          ? Math.min(100, (spentTodayUi / dailyLimitUi) * 100)
                          : 0
                      }
                    />
                  </div>
                </Card>

                <Card>
                  <div className="card-head">
                    <div>
                      <h2>Withdraw from Vault</h2>
                      <p>Simulates firewall check before wallet signature</p>
                    </div>
                  </div>

                  <label className="ulysses-field">
                    Destination wallet (defaults to connected wallet)
                    <input
                      value={withdrawDest}
                      onChange={(e) => setWithdrawDest(e.target.value)}
                      placeholder={publicKey?.toBase58() ?? ""}
                    />
                  </label>

                  <label className="ulysses-field">
                    Amount ({activeCoin.symbol})
                    <div className="amount-input">
                      <span>$</span>
                      <input
                        type="number"
                        min="0"
                        value={withdrawAmount}
                        onChange={(e) => {
                          setWithdrawAmount(e.target.value);
                          setWithdrawSim(null);
                        }}
                      />
                      <b>{activeCoin.symbol}</b>
                    </div>
                  </label>

                  {withdrawSim && (
                    <div
                      className={`notice ${withdrawSim.safeToSign ? "success-notice" : "error-notice"}`}
                    >
                      <Icon name={withdrawSim.safeToSign ? "check" : "shield"} />
                      <div>
                        <b>
                          {withdrawSim.safeToSign
                            ? "Simulation Passed"
                            : "Blocked by Onchain Firewall"}
                        </b>
                        <p>{withdrawSim.summary}</p>
                      </div>
                    </div>
                  )}

                  <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
                    <Button
                      variant="secondary"
                      icon="shield"
                      disabled={simBusy || !vault}
                      onClick={() => handleWithdraw(true)}
                    >
                      {simBusy ? "Simulating..." : "Simulate First"}
                    </Button>
                    <Button
                      icon="arrow"
                      disabled={txBusy || !vault}
                      onClick={() => handleWithdraw(false)}
                    >
                      {txBusy ? "Confirming..." : "Sign & Withdraw"}
                    </Button>
                  </div>
                </Card>
              </div>
            </>
          )}

          {/* 7. AI MONEY COACH */}
          {page === "AI Coach" && (
            <>
              <div className="page-intro">
                <div>
                  <p className="eyebrow">Gemini-Powered Plain-English Advisor</p>
                  <h1>AI Money Coach</h1>
                  <p>
                    Reads your live Solana Devnet vault metrics and gives clear
                    guidance—never signs transactions without your approval.
                  </p>
                </div>
                <Status tone="purple">Gemini Live Sync</Status>
              </div>

              <div className="coach-layout">
                <Card>
                  <div className="card-head">
                    <div>
                      <h2>Ask Ulysses Coach</h2>
                      <p>
                        Context synced: ${vaultBalanceUi.toFixed(2)}{" "}
                        {activeCoin.symbol} · {savingsPct}% rate ·{" "}
                        {isPaused ? "Paused" : "Active"}
                      </p>
                    </div>
                  </div>

                  <div className="coach-messages">
                    {coachMessages.map((msg, idx) => (
                      <div
                        key={idx}
                        className={`coach-bubble ${msg.role}`}
                      >
                        <div>{msg.text}</div>
                        {msg.provider && (
                          <small
                            style={{
                              display: "block",
                              marginTop: 6,
                              opacity: 0.65,
                              fontSize: 10,
                            }}
                          >
                            Powered by {msg.provider} · Requires wallet approval
                          </small>
                        )}
                      </div>
                    ))}
                    {coachLoading && (
                      <div className="coach-bubble assistant">
                        Thinking with your live Devnet vault data...
                      </div>
                    )}
                  </div>

                  <form
                    className="coach-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleAskCoach();
                    }}
                  >
                    <input
                      value={coachInput}
                      onChange={(e) => setCoachInput(e.target.value)}
                      placeholder="Ask about your savings pace, goal, or firewall safety..."
                    />
                    <Button
                      type="submit"
                      icon="spark"
                      disabled={coachLoading || !coachInput.trim()}
                    >
                      Ask Coach
                    </Button>
                  </form>
                </Card>

                <Card>
                  <div className="card-head">
                    <div>
                      <h2>Quick Prompts</h2>
                      <p>Tap to ask with live vault context</p>
                    </div>
                  </div>
                  <div className="chips" style={{ flexDirection: "column", alignItems: "stretch" }}>
                    {[
                      "How is my savings vault doing right now?",
                      `How many transactions until I reach $${targetAmount} at ${savingsPct}%?`,
                      "Explain how my onchain firewall protects me from scams.",
                      "Should I raise my savings rate or adjust my daily cap?",
                    ].map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        style={{ textAlign: "left", borderRadius: 12, padding: "10px 12px" }}
                        onClick={() => handleAskCoach(prompt)}
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </Card>
              </div>
            </>
          )}

          {/* 8. NOTIFICATIONS */}
          {page === "Notifications" && (
            <>
              <div className="page-intro">
                <div>
                  <p className="eyebrow">Activity &amp; Firewall Alerts</p>
                  <h1>Notifications</h1>
                  <p>Live updates from your Solana Devnet transactions and firewall.</p>
                </div>
                <Button
                  variant="secondary"
                  onClick={() =>
                    setNotices((prev) => prev.map((n) => ({ ...n, unread: false })))
                  }
                >
                  Mark all as read
                </Button>
              </div>

              <Card className="notice-list">
                {notices.map((n) => (
                  <div
                    className={`notice-row ${n.unread ? "unread" : ""}`}
                    key={n.id}
                  >
                    <span className={`notice-icon ${n.tone}`}>
                      <Icon name={n.icon} size={16} />
                    </span>
                    <div>
                      <b>{n.title}</b>
                      <p>{n.body}</p>
                      <small>{n.time}</small>
                    </div>
                    {n.unread && <i className="unread-dot" />}
                  </div>
                ))}
              </Card>
            </>
          )}

          {/* 9. SETTINGS */}
          {page === "Settings" && (
            <>
              <div className="page-intro">
                <div>
                  <p className="eyebrow">Account &amp; Devnet Tools</p>
                  <h1>Settings</h1>
                  <p>Manage wallet connection, mode preview, and raw Devnet state.</p>
                </div>
              </div>

              <div className="settings-layout">
                <aside className="settings-nav">
                  {(
                    [
                      ["wallet", "Wallet", "wallet"],
                      ["security", "Security & Firewall", "shield"],
                      ["lab", "Mode & Demo Lab", "spark"],
                      ["inspector", "Onchain Inspector", "info"],
                    ] as const
                  ).map(([slug, label, icon]) => (
                    <button
                      key={slug}
                      type="button"
                      className={settingsTab === slug ? "active" : ""}
                      onClick={() => setSettingsTab(slug)}
                    >
                      <Icon name={icon} size={15} />
                      <span>{label}</span>
                    </button>
                  ))}
                </aside>

                <div>
                  {settingsTab === "wallet" && (
                    <Card>
                      <div className="card-head">
                        <div>
                          <h2>Connected Wallet</h2>
                          <p>Non-custodial Solana Devnet connection</p>
                        </div>
                        <Status tone={connected ? "green" : "gray"}>
                          {connected ? "Connected" : "Disconnected"}
                        </Status>
                      </div>
                      <dl className="info-list">
                        <div>
                          <dt>Public address</dt>
                          <dd>{publicKey?.toBase58() ?? "Not connected"}</dd>
                        </div>
                        <div>
                          <dt>Program ID</dt>
                          <dd>{AUTOSAVE_PROGRAM_ID.toBase58()}</dd>
                        </div>
                        <div>
                          <dt>Network</dt>
                          <dd>Solana Devnet (Helius RPC)</dd>
                        </div>
                      </dl>
                      <div className="danger-zone">
                        <div>
                          <b>Wallet Session</b>
                          <p>Disconnect or re-run the onboarding wizard.</p>
                        </div>
                        <div style={{ display: "flex", gap: 8 }}>
                          <Button variant="secondary" onClick={onOpenOnboarding}>
                            Onboarding Wizard
                          </Button>
                          {connected && (
                            <Button variant="danger" onClick={() => disconnect()}>
                              Disconnect
                            </Button>
                          )}
                        </div>
                      </div>
                    </Card>
                  )}

                  {settingsTab === "security" && (
                    <Card>
                      <div className="card-head">
                        <div>
                          <h2>Security &amp; Permissions</h2>
                          <p>Enforced by your Rust program onchain</p>
                        </div>
                        <Status tone={isPaused ? "red" : "green"}>
                          {isPaused ? "Paused" : "Protected"}
                        </Status>
                      </div>
                      <div className="permission">
                        <div>
                          <b>Emergency Pause Switch</b>
                          <p>Blocks all split-sends, sweeps, and withdrawals onchain.</p>
                        </div>
                        <Button
                          variant={isPaused ? "primary" : "danger"}
                          disabled={txBusy || !vault}
                          onClick={handleTogglePause}
                        >
                          {isPaused ? "Resume" : "Pause Vault"}
                        </Button>
                      </div>
                      <div className="permission">
                        <div>
                          <b>SPL Token Auto-Save Delegation</b>
                          <p>
                            Remaining allowance: ${delegatedUi.toFixed(2)}{" "}
                            {activeCoin.symbol}
                          </p>
                        </div>
                        <Button
                          variant="danger"
                          disabled={txBusy || delegatedUi <= 0}
                          onClick={handleRevokeDelegate}
                        >
                          Revoke Delegation
                        </Button>
                      </div>
                    </Card>
                  )}

                  {settingsTab === "lab" && (
                    <Card>
                      <div className="card-head">
                        <div>
                          <h2>Mode &amp; Hackathon Demo Lab</h2>
                          <p>Switch display mode or mint Devnet test stablecoins</p>
                        </div>
                        <Status tone="orange">Devnet</Status>
                      </div>
                      <div className="mode-grid" style={{ marginTop: 18 }}>
                        <button
                          type="button"
                          className={`mode-card ${mode === "Flexible" ? "selected" : ""}`}
                          onClick={() => setMode("Flexible")}
                        >
                          <b>Flexible Savings</b>
                          <p>Open withdrawals under daily spending cap.</p>
                        </button>
                        <button
                          type="button"
                          className={`mode-card ${mode === "Target" ? "selected" : ""}`}
                          onClick={() => setMode("Target")}
                        >
                          <b>Target Savings</b>
                          <p>Goal progress ring toward ${targetAmount}.</p>
                        </button>
                      </div>
                      <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
                        <Button
                          disabled={faucetBusy || !connected}
                          onClick={() => handleFaucet("USDC")}
                        >
                          Mint 500 Devnet USDC
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={faucetBusy || !connected}
                          onClick={() => handleFaucet("USDT")}
                        >
                          Mint 500 Devnet USDT
                        </Button>
                      </div>
                    </Card>
                  )}

                  {settingsTab === "inspector" && (
                    <Card>
                      <div className="card-head">
                        <div>
                          <h2>Raw Onchain VaultConfig Inspector</h2>
                          <p>Live decoded PDA state from Solana Devnet</p>
                        </div>
                      </div>
                      <pre
                        style={{
                          marginTop: 14,
                          padding: 14,
                          borderRadius: 12,
                          background: "#171d20",
                          color: "#e4e7e8",
                          fontSize: 11,
                          overflow: "auto",
                        }}
                      >
                        {JSON.stringify(
                          vault
                            ? {
                                address: vault.address.toBase58(),
                                owner: vault.owner.toBase58(),
                                targetStablecoinMint:
                                  vault.targetStablecoinMint.toBase58(),
                                savingsBps: vault.savingsBps,
                                dailyLimit: vault.dailyLimit.toString(),
                                spentToday: vault.spentToday.toString(),
                                totalSaved: vault.totalSaved.toString(),
                                savedTxCount: vault.savedTxCount,
                                isPaused: vault.isPaused,
                              }
                            : { status: "VaultConfig PDA not initialized" },
                          null,
                          2
                        )}
                      </pre>
                    </Card>
                  )}
                </div>
              </div>
            </>
          )}
        </main>
      </div>

      {/* Edit Rate & Daily Cap Modal */}
      {rateModalOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={() => setRateModalOpen(false)}
        >
          <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="modal-close"
              onClick={() => setRateModalOpen(false)}
            >
              <Icon name="close" size={15} />
            </button>
            <span className="big-icon">
              <Icon name="sliders" size={22} />
            </span>
            <h2>Edit Onchain Savings Rules</h2>
            <p>Updates your VaultConfig PDA on Solana Devnet.</p>

            <label className="ulysses-field">
              Savings Percentage ({editRatePct}%)
              <input
                type="range"
                min={1}
                max={50}
                value={editRatePct}
                onChange={(e) => setEditRatePct(Number(e.target.value))}
                style={{ padding: 0, accentColor: "#df826b" }}
              />
            </label>

            <label className="ulysses-field">
              Daily Firewall Spending Cap ({activeCoin.symbol}, 0 = unlimited)
              <input
                type="number"
                min="0"
                value={editDailyCap}
                onChange={(e) => setEditDailyCap(e.target.value)}
              />
            </label>

            <div className="modal-actions">
              <Button
                variant="secondary"
                onClick={() => setRateModalOpen(false)}
              >
                Cancel
              </Button>
              <Button disabled={txBusy} onClick={() => handleSaveRules()}>
                {txBusy ? "Saving..." : "Sign & Save Onchain"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Transaction Detail Slide-out Drawer */}
      {selectedTx && (
        <div
          className="drawer-backdrop"
          onMouseDown={() => setSelectedTx(null)}
        >
          <aside className="drawer" onMouseDown={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <div>
                <p className="eyebrow">Transaction details</p>
                <h2>{selectedTx.title}</h2>
              </div>
              <button type="button" onClick={() => setSelectedTx(null)}>
                <Icon name="close" size={16} />
              </button>
            </div>
            <Status tone={selectedTx.tone}>{selectedTx.status}</Status>

            <div className="stage-list">
              {[
                ["Transaction detected", selectedTx.date],
                ["Savings rule applied", selectedTx.contribution],
                ["Onchain firewall checked", "Daily cap & pause verified"],
                ["Settled on Solana Devnet", shortAddr(selectedTx.signature)],
              ].map(([label, meta]) => (
                <div key={label}>
                  <span>
                    <Icon name="check" size={13} />
                  </span>
                  <p>
                    <b style={{ display: "block", color: "#15191c" }}>{label}</b>
                    <small>{meta}</small>
                  </p>
                </div>
              ))}
            </div>

            <dl className="detail-list">
              <div>
                <dt>Signature</dt>
                <dd>{shortAddr(selectedTx.signature)}</dd>
              </div>
              <div>
                <dt>Network</dt>
                <dd>Solana Devnet</dd>
              </div>
              <div>
                <dt>Program</dt>
                <dd>{shortAddr(AUTOSAVE_PROGRAM_ID.toBase58())}</dd>
              </div>
            </dl>

            <a
              href={explorerTxUrl(selectedTx.signature)}
              target="_blank"
              rel="noreferrer"
              className="btn secondary"
              style={{ width: "100%" }}
            >
              <Icon name="external" size={15} /> View on Solana Explorer
            </a>
          </aside>
        </div>
      )}

      {/* Toasts */}
      <div className="toast-stack">
        {toasts.map((t) => (
          <div className={`toast ${t.tone}`} key={t.id}>
            <span>
              <Icon name={t.tone === "error" ? "info" : "check"} size={14} />
            </span>
            <div>
              <b>{t.title}</b>
              <p>
                {t.message}{" "}
                {t.tx && (
                  <a
                    href={explorerTxUrl(t.tx)}
                    target="_blank"
                    rel="noreferrer"
                    style={{ textDecoration: "underline", color: "#15191c" }}
                  >
                    Explorer ↗
                  </a>
                )}
              </p>
            </div>
            <button
              type="button"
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

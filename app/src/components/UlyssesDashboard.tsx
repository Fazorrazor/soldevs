"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import {
  PublicKey,
  VersionedTransaction,
  TransactionMessage,
} from "@solana/web3.js";
import {
  AUTOSAVE_PROGRAM_ID,
  DEFAULT_SWEEPER_PUBKEY,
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
  formatUsd,
  formatUsdWhole,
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
  tone: "green" | "orange" | "blue" | "accent" | "red";
  icon: string;
  unread: boolean;
}

const NAV_GROUPS: { label: string; items: { name: Page; icon: string }[] }[] = [
  {
    label: "Vault",
    items: [
      { name: "Overview", icon: "grid" },
      { name: "My Savings", icon: "vault" },
      { name: "Send & Save", icon: "send" },
      { name: "Transactions", icon: "swap" },
    ],
  },
  {
    label: "Controls",
    items: [
      { name: "Savings Rules", icon: "sliders" },
      { name: "Withdrawals", icon: "arrow" },
      { name: "AI Coach", icon: "spark" },
      { name: "Notifications", icon: "bell" },
      { name: "Settings", icon: "settings" },
    ],
  },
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

  // Overview chart & quick-start UI state
  const [chartMode, setChartMode] = useState<"live" | "projected">("live");
  const [weeklySpendPreset, setWeeklySpendPreset] = useState<number>(250);
  const [hoveredPointIdx, setHoveredPointIdx] = useState<number | null>(null);
  const [quickstartDismissed, setQuickstartDismissed] = useState(false);

  // Transactions filter & search state
  const [txQuery, setTxQuery] = useState("");
  const [txFilter, setTxFilter] = useState<"all" | "confirmed" | "failed">(
    "all"
  );
  const [copiedSig, setCopiedSig] = useState(false);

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
      text: "Hi! I’m your Ulysses AI Money Coach. I read your live Solana Devnet vault metrics and explain your savings progress and firewall safety in plain English—without ever moving funds without your signature.",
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
    {
      id: number;
      title: string;
      message: string;
      tone: "success" | "error" | "info";
      tx?: string;
    }[]
  >([]);

  // Settings tab
  const [settingsTab, setSettingsTab] = useState<
    "wallet" | "security" | "lab" | "inspector"
  >("wallet");

  // Close overlays cleanly with Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (rateModalOpen) setRateModalOpen(false);
        else if (selectedTx) setSelectedTx(null);
        else if (mobileOpen) setMobileOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [rateModalOpen, selectedTx, mobileOpen]);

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
        5200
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
          { limit: 20 }
        );
        const dateFmt = new Intl.DateTimeFormat(undefined, {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });
        setOnchainActivity(
          sigs.map((s) => ({
            signature: s.signature,
            title: s.err ? "Blocked / Failed Vault Tx" : "Confirmed Vault Tx",
            type: "Onchain Program",
            date: s.blockTime
              ? dateFmt.format(new Date(s.blockTime * 1000))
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

  const handleAuthorizeRelayer = async () => {
    if (!publicKey || !vault || !DEFAULT_SWEEPER_PUBKEY) return;
    setTxBusy(true);
    try {
      const tx = await buildUpdateRulesTx(connection, {
        owner: publicKey,
        sweeperAuthority: DEFAULT_SWEEPER_PUBKEY,
      });
      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, "confirmed");
      pushToast(
        "Relayer Auto-Sweep Authorized",
        `Helius relayer ${shortAddr(DEFAULT_SWEEPER_PUBKEY.toBase58())} can now execute replay-protected sweeps under your capped delegate allowance.`,
        "success",
        sig
      );
      await refreshOnchainState();
    } catch (err) {
      pushToast(
        "Relayer authorization failed",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setTxBusy(false);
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
  const dailyUtilizationPct =
    dailyLimitUi > 0 ? Math.min(100, (spentTodayUi / dailyLimitUi) * 100) : 0;
  const dailyBarTone: "success" | "warning" | "danger" = isPaused
    ? "danger"
    : dailyUtilizationPct >= 95
      ? "danger"
      : dailyUtilizationPct >= 75
        ? "warning"
        : "success";
  const goalPct =
    targetAmount > 0
      ? Math.min(100, Math.round((vaultBalanceUi / targetAmount) * 100))
      : 0;
  const unreadCount = notices.filter((n) => n.unread).length;
  const initialLoading = loadingState && !summary;

  // Honest chart series (Live Vault vs. 12-Week Projection)
  const chartData = useMemo(() => {
    if (chartMode === "projected") {
      const weeklySave = (weeklySpendPreset * savingsPct) / 100;
      const points = Array.from({ length: 7 }, (_, i) => {
        const wk = i * 2;
        return {
          label: wk === 0 ? "Now" : `Wk ${wk}`,
          value: vaultBalanceUi + weeklySave * wk,
        };
      });
      const maxVal = Math.max(
        50,
        Math.ceil((points[points.length - 1].value * 1.18) / 25) * 25
      );
      return {
        points,
        maxVal,
        isEmpty: false,
        headlineValue: points[points.length - 1].value,
        deltaLabel: `+${formatUsd(weeklySave)}/wk projected at ${savingsPct}% of ${formatUsdWhole(weeklySpendPreset)}/wk`,
      };
    }

    const saves = vault?.savedTxCount ?? 0;
    if (vaultBalanceUi <= 0 && saves === 0) {
      return {
        points: [
          { label: "Start", value: 0 },
          { label: "Now", value: 0 },
        ],
        maxVal: 100,
        isEmpty: true,
        headlineValue: 0,
        deltaLabel: `${savingsPct}% auto-save active · ready for first transaction`,
      };
    }

    const steps = Math.max(2, Math.min(7, saves + 1));
    const points = Array.from({ length: steps }, (_, i) => {
      const frac = i / (steps - 1);
      return {
        label: i === 0 ? "Init" : i === steps - 1 ? "Now" : `Save #${i}`,
        value: Number((vaultBalanceUi * frac).toFixed(2)),
      };
    });
    const maxVal = Math.max(
      25,
      Math.ceil((vaultBalanceUi * 1.25) / 10) * 10
    );
    return {
      points,
      maxVal,
      isEmpty: false,
      headlineValue: vaultBalanceUi,
      deltaLabel: `+${savingsPct}% saved automatically across ${saves} confirmed ${saves === 1 ? "save" : "saves"}`,
    };
  }, [chartMode, weeklySpendPreset, savingsPct, vaultBalanceUi, vault]);

  const svgGeometry = useMemo(() => {
    const W = 700;
    const H = 196;
    const padTop = 10;
    const usableH = H - padTop;
    const pts = chartData.points.map((p, idx) => {
      const x =
        chartData.points.length === 1
          ? W
          : (idx / (chartData.points.length - 1)) * W;
      const ratio = chartData.maxVal > 0 ? p.value / chartData.maxVal : 0;
      const y = H - Math.max(0, Math.min(1, ratio)) * usableH;
      return { ...p, x, y };
    });
    const linePath = pts
      .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(" ");
    const areaPath =
      pts.length > 0
        ? `${linePath} L${pts[pts.length - 1].x.toFixed(1)} ${H} L${pts[0].x.toFixed(1)} ${H} Z`
        : "";
    return { pts, linePath, areaPath, W, H };
  }, [chartData]);

  // Filtered transactions for ledger page
  const filteredActivity = useMemo(() => {
    const q = txQuery.trim().toLowerCase();
    return onchainActivity.filter((item) => {
      if (txFilter === "confirmed" && item.tone === "red") return false;
      if (txFilter === "failed" && item.tone !== "red") return false;
      if (!q) return true;
      return (
        item.signature.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.date.toLowerCase().includes(q)
      );
    });
  }, [onchainActivity, txFilter, txQuery]);

  const confirmedCount = onchainActivity.filter((t) => t.tone !== "red").length;
  const failedCount = onchainActivity.length - confirmedCount;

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
        "Faucet request failed",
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
        "Simulation failed",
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
        `Auto-saved +${formatUsd(saved)} ${activeCoin.symbol} into your Vault PDA.`,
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
        `Detected ${formatUsd(refNum)} external tx → saved +${formatUsd(saved)} ${activeCoin.symbol} (replay-protected).`,
        "success",
        sig
      );
      await refreshOnchainState();
    } catch (err) {
      pushToast(
        "Auto-Sweep failed",
        err instanceof Error
          ? `${err.message} — Approve an SPL delegate allowance in Savings Rules first.`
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
        "Pause update failed",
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
        `Saved ${editRatePct}% rate and ${Number(editDailyCap) > 0 ? formatUsd(Number(editDailyCap)) : "no"} daily cap on Devnet.`,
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
      const tx = await buildRemoveAllowlistTx(
        connection,
        publicKey,
        recipientPk
      );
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
        `Vault PDA approved up to ${formatUsd(Number(delegateCapInput) || 1000)} ${activeCoin.symbol}.`,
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
        `Withdrew ${formatUsd(Number(withdrawAmount) || 0)} ${activeCoin.symbol} to ${shortAddr(destPk.toBase58())}.`,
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
  const showQuickstart =
    connected && Boolean(vault) && totalSavedUi === 0 && !quickstartDismissed;

  const activePoint =
    hoveredPointIdx !== null
      ? svgGeometry.pts[hoveredPointIdx]
      : null;

  return (
    <div className="app-shell">
      <a href="#dashboard-workspace" className="skip-link">
        Skip to main content
      </a>

      {mobileOpen && (
        <div
          className="mobile-overlay"
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={`sidebar ${collapsed ? "collapsed" : ""} ${mobileOpen ? "mobile-open" : ""}`}
      >
        <div className="brand" translate="no">
          <BrandMark />
          <b>ULYSSES</b>
        </div>

        <nav aria-label="Dashboard navigation">
          {NAV_GROUPS.map((group) => (
            <div className="nav-group" key={group.label}>
              <div className="nav-group-label">{group.label}</div>
              {group.items.map((item) => (
                <button
                  key={item.name}
                  type="button"
                  className={page === item.name ? "active" : ""}
                  aria-current={page === item.name ? "page" : undefined}
                  onClick={() => {
                    setPage(item.name);
                    setMobileOpen(false);
                  }}
                  title={collapsed ? item.name : undefined}
                >
                  <Icon name={item.icon} />
                  <span>{item.name}</span>
                  {item.name === "Notifications" && unreadCount > 0 && (
                    <em aria-label={`${unreadCount} unread notifications`}>
                      {unreadCount}
                    </em>
                  )}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className={`monitor ${isPaused ? "paused" : ""}`}>
            <span aria-hidden="true">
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
            aria-label="Open wallet settings"
          >
            <span>{publicKey ? publicKey.toBase58().slice(0, 2) : "SD"}</span>
            <div>
              <b>{wallet?.adapter.name ?? "Solana Wallet"}</b>
              <small className="mono">{shortAddr(publicKey?.toBase58())}</small>
            </div>
            <Icon name="chevron" size={14} />
          </button>

          <button
            type="button"
            className="collapse-btn"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <span>{collapsed ? "Expand" : "Collapse sidebar"}</span>
            <b aria-hidden="true">‹</b>
          </button>
        </div>
      </aside>

      <div className="main">
        <header>
          <div className="header-left">
            <button
              type="button"
              className="menu-btn"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
            >
              <Icon name="menu" />
            </button>
            <div className="breadcrumb" aria-label="Current location">
              <span translate="no">Ulysses</span>
              <span aria-hidden="true">/</span>
              <b>{page}</b>
            </div>
          </div>

          <div className="header-actions">
            <Status tone={isPaused ? "red" : "green"}>
              {isPaused ? "Vault Paused" : "Solana Devnet"}
            </Status>
            <Button
              variant="secondary"
              size="sm"
              icon="refresh"
              onClick={refreshOnchainState}
              disabled={loadingState}
            >
              {loadingState ? "Syncing…" : "Refresh"}
            </Button>
            {connected && publicKey ? (
              <button
                type="button"
                className="wallet"
                onClick={() => setPage("Settings")}
                aria-label="Manage connected wallet"
              >
                <span className="phantom" aria-hidden="true">
                  {(wallet?.adapter.name ?? "W").slice(0, 1)}
                </span>
                <b>{shortAddr(publicKey.toBase58())}</b>
              </button>
            ) : (
              <Button size="sm" onClick={() => setVisible(true)}>
                Connect Wallet
              </Button>
            )}
          </div>
        </header>

        <main id="dashboard-workspace" tabIndex={-1}>
          {isPaused && (
            <div className="paused-banner" role="alert">
              <div>
                <b>Emergency Firewall Pause Active:</b> Your onchain Rust
                program is blocking all <code>split_send</code>,{" "}
                <code>auto_sweep</code>, and <code>withdraw</code> calls.
              </div>
              <Button
                variant="danger"
                size="sm"
                disabled={txBusy}
                onClick={handleTogglePause}
              >
                Resume Vault
              </Button>
            </div>
          )}

          {!vault && connected && !initialLoading && (
            <div className="notice" style={{ marginTop: 0, marginBottom: 18 }}>
              <Icon name="info" />
              <div style={{ flex: 1 }}>
                <b>No Onchain Vault Initialized Yet</b>
                <p>
                  Complete the guided setup to deploy your personal{" "}
                  <code>VaultConfig</code> PDA on Solana Devnet.
                </p>
              </div>
              <Button size="sm" onClick={onOpenOnboarding}>
                Initialize Vault
              </Button>
            </div>
          )}

          {/* 1. OVERVIEW */}
          {page === "Overview" && (
            <>
              <div className="welcome">
                <div>
                  <div className="welcome-title-row">
                    <h1>Vault Overview</h1>
                    <Status tone={isPaused ? "red" : "green"}>
                      {isPaused ? "Paused Onchain" : `${savingsPct}% Auto-Save`}
                    </Status>
                  </div>
                  <p>
                    Real-time {activeCoin.symbol} savings balance, onchain
                    firewall guardrails, and verified Devnet activity.
                  </p>
                </div>
                <div className="welcome-actions">
                  <Button
                    variant="secondary"
                    icon="plus"
                    disabled={faucetBusy || !connected}
                    onClick={() => handleFaucet("USDC")}
                  >
                    {faucetBusy ? "Minting…" : "+500 Test USDC"}
                  </Button>
                  <Button icon="send" onClick={() => setPage("Send & Save")}>
                    Send &amp; Auto-Save
                  </Button>
                </div>
              </div>

              {showQuickstart && (
                <section
                  className="quickstart"
                  aria-label="Quick start checklist"
                >
                  <div className="quickstart-head">
                    <div>
                      <b>Quick start on Solana Devnet</b>{" "}
                      <span>
                        — Test live auto-saving and onchain firewall protection
                        in 3 steps
                      </span>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setQuickstartDismissed(true)}
                    >
                      Dismiss
                    </Button>
                  </div>
                  <div className="quickstart-steps">
                    <button
                      type="button"
                      className={`quickstart-step ${ownerBalanceUi > 0 ? "done" : ""}`}
                      disabled={faucetBusy || ownerBalanceUi > 0}
                      onClick={() => handleFaucet("USDC")}
                    >
                      <span className="quickstart-step-badge" aria-hidden="true">
                        {ownerBalanceUi > 0 ? <Icon name="check" size={14} /> : "1"}
                      </span>
                      <div>
                        <strong>
                          {ownerBalanceUi > 0
                            ? "Test wallet funded"
                            : "Mint 500 Test USDC"}
                        </strong>
                        <small>
                          {ownerBalanceUi > 0
                            ? `${formatUsd(ownerBalanceUi)} ready in wallet`
                            : "1-click Devnet stablecoin faucet"}
                        </small>
                      </div>
                    </button>

                    <button
                      type="button"
                      className="quickstart-step"
                      onClick={() => setPage("Send & Save")}
                    >
                      <span className="quickstart-step-badge" aria-hidden="true">
                        2
                      </span>
                      <div>
                        <strong>Run atomic Split-Send</strong>
                        <small>
                          Auto-routes {savingsPct}% directly into your Vault PDA
                        </small>
                      </div>
                    </button>

                    <button
                      type="button"
                      className={`quickstart-step ${allowlist.length > 0 || delegatedUi > 0 ? "done" : ""}`}
                      onClick={() => setPage("Savings Rules")}
                    >
                      <span className="quickstart-step-badge" aria-hidden="true">
                        {allowlist.length > 0 || delegatedUi > 0 ? (
                          <Icon name="check" size={14} />
                        ) : (
                          "3"
                        )}
                      </span>
                      <div>
                        <strong>Configure firewall &amp; delegation</strong>
                        <small>
                          Daily caps, allowlist PDAs, and instant pause
                        </small>
                      </div>
                    </button>
                  </div>
                </section>
              )}

              <div className="metrics">
                <Metric
                  variant="hero"
                  label="Protected vault balance"
                  value={formatUsd(vaultBalanceUi)}
                  meta={
                    <>
                      {activeCoin.symbol} · Wallet:{" "}
                      <span className="tnum">{formatUsd(ownerBalanceUi)}</span>
                    </>
                  }
                  icon="vault"
                  loading={initialLoading}
                />
                <Metric
                  label="Lifetime auto-saved"
                  value={formatUsd(totalSavedUi)}
                  meta={`${vault?.savedTxCount ?? 0} confirmed ${(vault?.savedTxCount ?? 0) === 1 ? "save" : "saves"}`}
                  icon="swap"
                  loading={initialLoading}
                />
                <Metric
                  label="Active savings rate"
                  value={`${savingsPct}%`}
                  meta={`Target asset: ${activeCoin.symbol} (${activeCoin.isToken2022 ? "Token-2022" : "SPL"})`}
                  icon="sliders"
                  loading={initialLoading}
                  action={
                    vault ? (
                      <button
                        type="button"
                        className="metric-link-btn"
                        onClick={() => setRateModalOpen(true)}
                      >
                        Edit
                      </button>
                    ) : undefined
                  }
                />
                <Metric
                  label={
                    dailyLimitUi > 0 ? "Daily firewall cap" : "Delegated cap"
                  }
                  value={
                    dailyLimitUi > 0
                      ? `${formatUsdWhole(spentTodayUi)} / ${formatUsdWhole(dailyLimitUi)}`
                      : formatUsd(delegatedUi)
                  }
                  meta={
                    dailyLimitUi > 0
                      ? `${Math.round(dailyUtilizationPct)}% of 24h onchain limit used`
                      : "Approved auto-sweep allowance"
                  }
                  progress={dailyLimitUi > 0 ? dailyUtilizationPct : undefined}
                  progressTone={dailyBarTone}
                  icon="shield"
                  loading={initialLoading}
                />
              </div>

              <div className="overview-grid">
                <Card>
                  <div className="card-head">
                    <div>
                      <h2>
                        {chartMode === "live"
                          ? "Savings balance"
                          : "12-week savings projection"}
                      </h2>
                      <p>
                        {chartMode === "live"
                          ? `Confirmed onchain ${activeCoin.symbol} Vault PDA balance`
                          : "Estimated trajectory based on your current onchain savings rate"}
                      </p>
                    </div>
                    <div
                      className="tabs"
                      role="tablist"
                      aria-label="Chart mode"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={chartMode === "live"}
                        className={chartMode === "live" ? "active" : ""}
                        onClick={() => {
                          setChartMode("live");
                          setHoveredPointIdx(null);
                        }}
                      >
                        Live Vault
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={chartMode === "projected"}
                        className={chartMode === "projected" ? "active" : ""}
                        onClick={() => {
                          setChartMode("projected");
                          setHoveredPointIdx(null);
                        }}
                      >
                        12-Wk Projection
                      </button>
                    </div>
                  </div>

                  <div className="chart-toolbar">
                    <div className="chart-value">
                      <strong className="tnum">
                        {formatUsd(chartData.headlineValue)}
                      </strong>
                      <span
                        className={chartData.isEmpty ? "muted-delta" : ""}
                      >
                        {chartData.deltaLabel}
                      </span>
                    </div>

                    {chartMode === "projected" && (
                      <div
                        className="chart-presets"
                        aria-label="Weekly outgoing spend assumption"
                      >
                        {[100, 250, 500].map((amt) => (
                          <button
                            key={amt}
                            type="button"
                            className={
                              weeklySpendPreset === amt ? "active" : ""
                            }
                            onClick={() => setWeeklySpendPreset(amt)}
                          >
                            ${amt}/wk
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div
                    className="chart"
                    onMouseLeave={() => setHoveredPointIdx(null)}
                  >
                    <div className="ylabels" aria-hidden="true">
                      <span>{formatUsdWhole(chartData.maxVal)}</span>
                      <span>{formatUsdWhole(chartData.maxVal / 2)}</span>
                      <span>$0</span>
                    </div>

                    {activePoint && !chartData.isEmpty && (
                      <div className="chart-tooltip tnum">
                        <span>{activePoint.label}</span>
                        <b>{formatUsd(activePoint.value)}</b>
                      </div>
                    )}

                    <svg
                      viewBox={`0 0 ${svgGeometry.W} ${svgGeometry.H}`}
                      preserveAspectRatio="none"
                      aria-label={
                        chartMode === "live"
                          ? "Confirmed vault savings chart"
                          : "Projected 12-week savings chart"
                      }
                    >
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
                            stopColor="#c85a3f"
                            stopOpacity={chartMode === "projected" ? ".18" : ".24"}
                          />
                          <stop
                            offset="1"
                            stopColor="#c85a3f"
                            stopOpacity="0"
                          />
                        </linearGradient>
                      </defs>
                      {!chartData.isEmpty && (
                        <>
                          <path className="area" d={svgGeometry.areaPath} />
                          <path
                            className={`line ${chartMode === "projected" ? "line-projected" : ""}`}
                            d={svgGeometry.linePath}
                          />
                          {svgGeometry.pts.map((pt, idx) => (
                            <circle
                              key={pt.label}
                              className="chart-point"
                              cx={pt.x}
                              cy={pt.y}
                              r={hoveredPointIdx === idx ? 5.5 : 3.5}
                              onMouseEnter={() => setHoveredPointIdx(idx)}
                            />
                          ))}
                        </>
                      )}
                    </svg>

                    {chartData.isEmpty && (
                      <div className="chart-empty-overlay">
                        <b>No onchain saves recorded yet</b>
                        <p>
                          Your vault starts cleanly at $0.00. Run a Split-Send
                          to watch real confirmed balances build here—or preview
                          your 12-week projection.
                        </p>
                        <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                          {ownerBalanceUi <= 0 ? (
                            <Button
                              size="sm"
                              disabled={faucetBusy || !connected}
                              onClick={() => handleFaucet("USDC")}
                            >
                              {faucetBusy ? "Minting…" : "Mint 500 Test USDC"}
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              icon="send"
                              onClick={() => setPage("Send & Save")}
                            >
                              Send &amp; Auto-Save
                            </Button>
                          )}
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setChartMode("projected")}
                          >
                            Preview 12-Wk Projection
                          </Button>
                        </div>
                      </div>
                    )}

                    <div className="xlabels" aria-hidden="true">
                      {chartData.points.map((pt) => (
                        <span key={pt.label}>{pt.label}</span>
                      ))}
                    </div>
                  </div>
                </Card>

                {mode === "Target" ? (
                  <Card className="goal-card">
                    <div className="card-head">
                      <div>
                        <h2>{goalName}</h2>
                        <p>Target savings goal</p>
                      </div>
                      <Status tone={goalPct >= 100 ? "green" : "accent"}>
                        {goalPct}%
                      </Status>
                    </div>
                    <div className="goal-ring">
                      <svg
                        viewBox="0 0 120 120"
                        aria-label={`${goalPct}% of ${goalName} funded`}
                      >
                        <circle cx="60" cy="60" r="50" />
                        <circle
                          className="ring"
                          cx="60"
                          cy="60"
                          r="50"
                          style={{
                            strokeDashoffset: 314.16 - (314.16 * goalPct) / 100,
                            strokeOpacity: goalPct > 0 ? 1 : 0,
                          }}
                        />
                      </svg>
                      <div>
                        <b className="tnum">{goalPct}%</b>
                        <span>funded</span>
                      </div>
                    </div>
                    <dl>
                      <div>
                        <dt>Saved</dt>
                        <dd>{formatUsd(vaultBalanceUi)}</dd>
                      </div>
                      <div>
                        <dt>Target</dt>
                        <dd>{formatUsdWhole(targetAmount)}</dd>
                      </div>
                      <div>
                        <dt>Remaining</dt>
                        <dd>
                          {formatUsdWhole(
                            Math.max(0, targetAmount - vaultBalanceUi)
                          )}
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
                    <div style={{ textAlign: "center", padding: "32px 0" }}>
                      <small style={{ color: "var(--text-muted)" }}>
                        Withdrawable balance
                      </small>
                      <strong
                        className="tnum"
                        style={{
                          display: "block",
                          fontSize: "1.9rem",
                          marginTop: 6,
                        }}
                      >
                        {formatUsd(vaultBalanceUi)}
                      </strong>
                      <small style={{ color: "var(--text-muted)" }}>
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
                      View all
                    </button>
                  </div>
                  <div className="activity">
                    {onchainActivity.length === 0 ? (
                      <div className="activity-empty">
                        <p>
                          No vault transactions yet. Run an atomic{" "}
                          <code>split_send</code> or delegated{" "}
                          <code>auto_sweep</code> to record your first onchain
                          save.
                        </p>
                        <Button
                          variant="secondary"
                          size="sm"
                          icon="send"
                          onClick={() => setPage("Send & Save")}
                        >
                          Open Send &amp; Save
                        </Button>
                      </div>
                    ) : (
                      onchainActivity.slice(0, 4).map((t) => (
                        <button
                          type="button"
                          className="activity-row"
                          key={t.signature}
                          onClick={() => setSelectedTx(t)}
                        >
                          <span
                            className={`txicon ${t.tone === "red" ? "failed" : ""}`}
                            aria-hidden="true"
                          >
                            <Icon
                              name={t.tone === "red" ? "shield" : "swap"}
                              size={15}
                            />
                          </span>
                          <div>
                            <b>{t.title}</b>
                            <small>{t.date}</small>
                          </div>
                          <div className="activity-amount">
                            <b className="mono" style={{ fontSize: 12 }}>
                              {t.amount}
                            </b>
                            <small>{t.contribution}</small>
                          </div>
                          <Status tone={t.tone}>{t.status}</Status>
                        </button>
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
                      <b aria-hidden="true">›</b>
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
                  <h1>My Savings</h1>
                  <p>
                    Verified stablecoin vault balance controlled by your Rust
                    program on Solana Devnet.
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
                    {formatUsd(vaultBalanceUi)} <em>{activeCoin.symbol}</em>
                  </strong>
                  <p>
                    Wallet balance:{" "}
                    <span className="tnum">{formatUsd(ownerBalanceUi)}</span>{" "}
                    {activeCoin.symbol} · {savingsPct}% auto-save enabled
                  </p>
                </div>
                <div className="vault-address">
                  <span>Vault PDA</span>
                  <b>{shortAddr(vault?.address.toBase58())}</b>
                  {vault && (
                    <button
                      type="button"
                      aria-label="Copy Vault PDA address"
                      onClick={() => {
                        navigator.clipboard.writeText(vault.address.toBase58());
                        pushToast(
                          "Copied",
                          "Vault PDA copied to clipboard.",
                          "info"
                        );
                      }}
                    >
                      <Icon name="copy" size={14} />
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
                      {faucetBusy ? "Minting…" : "Mint 500 MockUSDC"}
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
                      <dd className="mono">
                        {shortAddr(AUTOSAVE_PROGRAM_ID.toBase58())}
                      </dd>
                    </div>
                    <div>
                      <dt>Vault Token Account</dt>
                      <dd className="mono">
                        {shortAddr(summary?.vaultTokenAccount?.toBase58())}
                      </dd>
                    </div>
                    <div>
                      <dt>Target Stablecoin</dt>
                      <dd>{activeCoin.symbol}</dd>
                    </div>
                    <div>
                      <dt>Delegated Auto-Sweep Allowance</dt>
                      <dd className="tnum">
                        {formatUsd(delegatedUi)} {activeCoin.symbol}
                      </dd>
                    </div>
                  </dl>
                </Card>
              </div>
            </>
          )}

          {/* 3. SEND & SAVE */}
          {page === "Send & Save" && (
            <>
              <div className="page-intro">
                <div>
                  <h1>Send &amp; Auto-Save</h1>
                  <p>
                    Simulate transfers through your onchain firewall before
                    signing, then atomically deduct {savingsPct}% into your{" "}
                    {activeCoin.symbol} vault.
                  </p>
                </div>
                <Status tone={isPaused ? "red" : "green"}>
                  {isPaused
                    ? "Blocked: Vault Paused"
                    : `${savingsPct}% Auto-Save`}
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
                      Wallet: {formatUsd(ownerBalanceUi)}
                    </Status>
                  </div>

                  {allowlist.length > 0 && (
                    <div style={{ marginTop: 14 }}>
                      <small
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          color: "var(--text-secondary)",
                        }}
                      >
                        Trusted Allowlist Quick-Pick
                      </small>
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
                            {entry.label} ({shortAddr(entry.recipient.toBase58())}
                            )
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <label className="ulysses-field">
                    Recipient Solana Address (defaults to self if blank)
                    <input
                      name="recipient"
                      autoComplete="off"
                      spellCheck={false}
                      value={sendRecipient}
                      onChange={(e) => setSendRecipient(e.target.value)}
                      placeholder={
                        publicKey?.toBase58() ?? "Enter Solana address…"
                      }
                    />
                  </label>

                  <label className="ulysses-field">
                    Total Transfer Amount ({activeCoin.symbol})
                    <div className="amount-input">
                      <span>$</span>
                      <input
                        name="sendAmount"
                        type="number"
                        inputMode="decimal"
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
                      Sent to recipient <b>{formatUsd(splitNetNum)}</b>
                    </span>
                    <span>
                      Auto-saved to Vault ({savingsPct}%){" "}
                      <b style={{ color: "var(--success)" }}>
                        +{formatUsd(splitSavedNum)} {activeCoin.symbol}
                      </b>
                    </span>
                    <span>
                      Daily firewall usage{" "}
                      <b>
                        {formatUsd(spentTodayUi)} /{" "}
                        {dailyLimitUi > 0 ? formatUsd(dailyLimitUi) : "∞"}
                      </b>
                    </span>
                  </div>

                  {sendSim && (
                    <div
                      role="status"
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
                          {sendSim.summary} (
                          <span className="mono">{sendSim.unitsConsumed}</span>{" "}
                          CU)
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
                      {simBusy ? "Simulating…" : "Pre-Sign Simulate"}
                    </Button>
                    <Button
                      icon="send"
                      disabled={txBusy || !vault}
                      onClick={handleSplitSend}
                    >
                      {txBusy ? "Confirming…" : "Sign & Split-Send"}
                    </Button>
                  </div>
                </Card>

                <Card>
                  <div className="card-head">
                    <div>
                      <h2>External Wallet Auto-Sweep Demo</h2>
                      <p>
                        Detects an outgoing tx via{" "}
                        <code>/api/webhooks/helius</code> &amp; executes
                        delegated <code>auto_sweep</code>
                      </p>
                    </div>
                    <Status
                      tone={
                        webhookStatus?.connected && webhookStatus.watching
                          ? "green"
                          : "accent"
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
                    <b className="tnum">
                      {formatUsd(delegatedUi)} {activeCoin.symbol}
                    </b>
                    ).
                  </p>

                  <label className="ulysses-field">
                    Simulated External Outgoing Tx Amount ({activeCoin.symbol})
                    <div className="amount-input">
                      <span>$</span>
                      <input
                        name="sweepAmount"
                        type="number"
                        inputMode="decimal"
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
                      <b style={{ color: "var(--success)" }}>
                        +
                        {formatUsd(
                          ((Number(sweepAmount) || 0) * savingsPct) / 100
                        )}{" "}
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
                          ? "Enrolling…"
                          : "Watch Wallet on Helius"}
                      </Button>
                    )}
                    {DEFAULT_SWEEPER_PUBKEY &&
                      vault &&
                      !vault.sweeperAuthority.equals(DEFAULT_SWEEPER_PUBKEY) && (
                        <Button
                          variant="secondary"
                          disabled={txBusy}
                          onClick={handleAuthorizeRelayer}
                        >
                          {txBusy
                            ? "Authorizing…"
                            : "Authorize Relayer Auto-Sweep"}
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
                      {txBusy ? "Sweeping…" : "Run Live Auto-Sweep"}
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
                  <h1>Transactions</h1>
                  <p>
                    Live confirmed transactions on your{" "}
                    <code>autosave_vault</code> PDA fetched via Helius Devnet
                    RPC.
                  </p>
                </div>
                <Button
                  variant="secondary"
                  icon="refresh"
                  onClick={refreshOnchainState}
                  disabled={loadingState}
                >
                  {loadingState ? "Syncing…" : "Sync Devnet Ledger"}
                </Button>
              </div>

              <Card className="table-card">
                <div className="table-tools">
                  <label className="search">
                    <Icon name="search" size={15} />
                    <input
                      type="search"
                      aria-label="Search transactions by signature or status"
                      spellCheck={false}
                      autoComplete="off"
                      placeholder="Filter by signature or date…"
                      value={txQuery}
                      onChange={(e) => setTxQuery(e.target.value)}
                    />
                  </label>
                  <div
                    className="filter-tabs"
                    role="tablist"
                    aria-label="Filter transactions"
                  >
                    {(
                      [
                        ["all", `All (${onchainActivity.length})`],
                        ["confirmed", `Confirmed (${confirmedCount})`],
                        ["failed", `Blocked / Failed (${failedCount})`],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={txFilter === id}
                        className={txFilter === id ? "active" : ""}
                        onClick={() => setTxFilter(id)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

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
                      {filteredActivity.length === 0 ? (
                        <tr>
                          <td
                            colSpan={6}
                            style={{
                              textAlign: "center",
                              padding: 32,
                              color: "var(--text-secondary)",
                            }}
                          >
                            {onchainActivity.length === 0
                              ? "No Devnet transactions recorded yet for this Vault PDA."
                              : "No transactions match your current filter."}
                          </td>
                        </tr>
                      ) : (
                        filteredActivity.map((t) => (
                          <tr
                            key={t.signature}
                            onClick={() => setSelectedTx(t)}
                          >
                            <td>
                              <b>{t.title}</b>
                              <small>{t.signature.slice(0, 24)}…</small>
                            </td>
                            <td>{t.type}</td>
                            <td className="tnum">{t.date}</td>
                            <td className="tnum">{t.contribution}</td>
                            <td>
                              <Status tone={t.tone}>{t.status}</Status>
                            </td>
                            <td>
                              <a
                                href={explorerTxUrl(t.signature)}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                style={{
                                  textDecoration: "underline",
                                  textUnderlineOffset: 3,
                                  color: "var(--text-primary)",
                                  fontWeight: 500,
                                }}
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
                  <h1>Savings Rules &amp; Firewall</h1>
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
                    <b className="tnum">
                      {dailyLimitUi > 0
                        ? `${formatUsd(dailyLimitUi)} ${activeCoin.symbol} (${formatUsd(spentTodayUi)} used today)`
                        : "Unlimited"}
                    </b>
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
                      {formatUsd(delegatedUi)} remaining
                    </Status>
                  </div>
                  <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
                    <input
                      aria-label="SPL delegate cap amount"
                      className="field-input tnum"
                      type="number"
                      inputMode="decimal"
                      min="1"
                      value={delegateCapInput}
                      onChange={(e) => setDelegateCapInput(e.target.value)}
                      style={{ flex: 1 }}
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
                    aria-label="Trusted recipient label"
                    className="field-input"
                    placeholder="Label (e.g. Landlord)…"
                    value={newAllowlistLabel}
                    onChange={(e) => setNewAllowlistLabel(e.target.value)}
                  />
                  <input
                    aria-label="Solana recipient address"
                    className="field-input mono"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="Solana recipient address…"
                    value={newAllowlistAddr}
                    onChange={(e) => setNewAllowlistAddr(e.target.value)}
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
                      No allowlisted addresses yet. Add a trusted recipient for
                      1-click selection on Send &amp; Save.
                    </p>
                  ) : (
                    allowlist.map((item) => (
                      <div key={item.address.toBase58()}>
                        <dt>
                          <b style={{ color: "var(--text-primary)" }}>
                            {item.label}
                          </b>{" "}
                          ·{" "}
                          <span className="mono">
                            {shortAddr(item.recipient.toBase58())}
                          </span>
                        </dt>
                        <dd>
                          <Button
                            variant="danger"
                            size="sm"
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
                  <h1>Withdrawals</h1>
                  <p>
                    Withdraw saved {activeCoin.symbol} from your Vault PDA under
                    onchain firewall checks.
                  </p>
                </div>
              </div>

              <div className="two-col">
                <Card>
                  <span className="big-icon" aria-hidden="true">
                    <Icon name="vault" size={20} />
                  </span>
                  <Status tone={isPaused ? "red" : "green"}>
                    {isPaused
                      ? "Paused · Withdrawals Blocked"
                      : `${mode} Savings · Live Balance`}
                  </Status>
                  <h2
                    className="tnum"
                    style={{ fontSize: "1.6rem", marginTop: 14 }}
                  >
                    {formatUsd(vaultBalanceUi)} {activeCoin.symbol}
                  </h2>
                  <p style={{ marginTop: 6 }}>
                    Remaining daily firewall limit:{" "}
                    <b className="tnum">
                      {dailyLimitUi > 0
                        ? formatUsd(Math.max(0, dailyLimitUi - spentTodayUi))
                        : "Unlimited"}
                    </b>
                  </p>
                  <div style={{ marginTop: 18 }}>
                    <Progress
                      value={dailyUtilizationPct}
                      tone={dailyBarTone}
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
                      name="withdrawDest"
                      autoComplete="off"
                      spellCheck={false}
                      value={withdrawDest}
                      onChange={(e) => setWithdrawDest(e.target.value)}
                      placeholder={publicKey?.toBase58() ?? "Solana wallet…"}
                    />
                  </label>

                  <label className="ulysses-field">
                    Amount ({activeCoin.symbol})
                    <div className="amount-input">
                      <span>$</span>
                      <input
                        name="withdrawAmount"
                        type="number"
                        inputMode="decimal"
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
                      role="status"
                      className={`notice ${withdrawSim.safeToSign ? "success-notice" : "error-notice"}`}
                    >
                      <Icon
                        name={withdrawSim.safeToSign ? "check" : "shield"}
                      />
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
                      {simBusy ? "Simulating…" : "Simulate First"}
                    </Button>
                    <Button
                      icon="arrow"
                      disabled={txBusy || !vault}
                      onClick={() => handleWithdraw(false)}
                    >
                      {txBusy ? "Confirming…" : "Sign & Withdraw"}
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
                  <h1>AI Money Coach</h1>
                  <p>
                    Reads your live Solana Devnet vault metrics and gives clear
                    guidance—never signs transactions without your approval.
                  </p>
                </div>
                <Status tone="accent">Gemini Live Sync</Status>
              </div>

              <div className="coach-layout">
                <Card>
                  <div className="card-head">
                    <div>
                      <h2>Ask Ulysses Coach</h2>
                      <p className="tnum">
                        Context synced: {formatUsd(vaultBalanceUi)}{" "}
                        {activeCoin.symbol} · {savingsPct}% rate ·{" "}
                        {isPaused ? "Paused" : "Active"}
                      </p>
                    </div>
                  </div>

                  <div className="coach-messages" aria-live="polite">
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
                              opacity: 0.72,
                              fontSize: 11,
                            }}
                          >
                            Powered by {msg.provider} · Requires wallet approval
                          </small>
                        )}
                      </div>
                    ))}
                    {coachLoading && (
                      <div className="coach-bubble assistant">
                        Analyzing your live Devnet vault data…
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
                      aria-label="Ask Ulysses AI Coach a question"
                      value={coachInput}
                      onChange={(e) => setCoachInput(e.target.value)}
                      placeholder="Ask about your savings pace, goal, or firewall safety…"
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
                  <div
                    className="chips"
                    style={{ flexDirection: "column", alignItems: "stretch" }}
                  >
                    {[
                      "How is my savings vault doing right now?",
                      `How many transactions until I reach ${formatUsdWhole(targetAmount)} at ${savingsPct}%?`,
                      "Explain how my onchain firewall protects me from scams.",
                      "Should I raise my savings rate or adjust my daily cap?",
                    ].map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        style={{
                          textAlign: "left",
                          borderRadius: 10,
                          padding: "10px 12px",
                        }}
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
                  <h1>Notifications</h1>
                  <p>
                    Live updates from your Solana Devnet transactions and
                    firewall.
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setNotices((prev) =>
                      prev.map((n) => ({ ...n, unread: false }))
                    )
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
                    <span className={`notice-icon ${n.tone}`} aria-hidden="true">
                      <Icon name={n.icon} size={16} />
                    </span>
                    <div>
                      <b>{n.title}</b>
                      <p>{n.body}</p>
                      <small>{n.time}</small>
                    </div>
                    {n.unread && (
                      <i className="unread-dot" aria-label="Unread" />
                    )}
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
                  <h1>Settings</h1>
                  <p>
                    Manage wallet connection, mode preview, and raw Devnet
                    state.
                  </p>
                </div>
              </div>

              <div className="settings-layout">
                <aside className="settings-nav" aria-label="Settings sections">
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
                          <dd className="mono">
                            {publicKey?.toBase58() ?? "Not connected"}
                          </dd>
                        </div>
                        <div>
                          <dt>Program ID</dt>
                          <dd className="mono">
                            {AUTOSAVE_PROGRAM_ID.toBase58()}
                          </dd>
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
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={onOpenOnboarding}
                          >
                            Onboarding Wizard
                          </Button>
                          {connected && (
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={() => disconnect()}
                            >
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
                          <p>
                            Blocks all split-sends, sweeps, and withdrawals
                            onchain.
                          </p>
                        </div>
                        <Button
                          variant={isPaused ? "primary" : "danger"}
                          size="sm"
                          disabled={txBusy || !vault}
                          onClick={handleTogglePause}
                        >
                          {isPaused ? "Resume" : "Pause Vault"}
                        </Button>
                      </div>
                      <div className="permission">
                        <div>
                          <b>SPL Token Auto-Save Delegation</b>
                          <p className="tnum">
                            Remaining allowance: {formatUsd(delegatedUi)}{" "}
                            {activeCoin.symbol}
                          </p>
                        </div>
                        <Button
                          variant="danger"
                          size="sm"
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
                          <p>
                            Switch display mode or mint Devnet test stablecoins
                          </p>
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
                          <p>
                            Goal progress ring toward{" "}
                            {formatUsdWhole(targetAmount)}.
                          </p>
                        </button>
                      </div>
                      <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
                        <Button
                          disabled={faucetBusy || !connected}
                          onClick={() => handleFaucet("USDC")}
                        >
                          {faucetBusy ? "Minting…" : "Mint 500 Devnet USDC"}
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
                          padding: 16,
                          borderRadius: 12,
                          background: "var(--bg-ink)",
                          color: "#e6eaec",
                          fontSize: 12,
                          lineHeight: 1.55,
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
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-rules-title"
          onMouseDown={() => setRateModalOpen(false)}
        >
          <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="modal-close"
              aria-label="Close dialog"
              onClick={() => setRateModalOpen(false)}
            >
              <Icon name="close" size={15} />
            </button>
            <span className="big-icon" aria-hidden="true">
              <Icon name="sliders" size={20} />
            </span>
            <h2 id="edit-rules-title">Edit Onchain Savings Rules</h2>
            <p style={{ marginTop: 4 }}>
              Updates your VaultConfig PDA on Solana Devnet.
            </p>

            <label className="ulysses-field">
              Savings Percentage (<span className="tnum">{editRatePct}%</span>)
              <input
                type="range"
                min={1}
                max={50}
                value={editRatePct}
                onChange={(e) => setEditRatePct(Number(e.target.value))}
                style={{ padding: 0, accentColor: "var(--accent)" }}
              />
            </label>

            <label className="ulysses-field">
              Daily Firewall Spending Cap ({activeCoin.symbol}, 0 = unlimited)
              <input
                type="number"
                inputMode="decimal"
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
                {txBusy ? "Saving…" : "Sign & Save Onchain"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Transaction Detail Slide-out Drawer */}
      {selectedTx && (
        <div
          className="drawer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tx-drawer-title"
          onMouseDown={() => {
            setSelectedTx(null);
            setCopiedSig(false);
          }}
        >
          <aside className="drawer" onMouseDown={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <div>
                <h2 id="tx-drawer-title">{selectedTx.title}</h2>
                <p style={{ marginTop: 2 }}>{selectedTx.date}</p>
              </div>
              <button
                type="button"
                aria-label="Close transaction details"
                onClick={() => {
                  setSelectedTx(null);
                  setCopiedSig(false);
                }}
              >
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
                  <span aria-hidden="true">
                    <Icon name="check" size={13} />
                  </span>
                  <p>
                    <b
                      style={{
                        display: "block",
                        color: "var(--text-primary)",
                      }}
                    >
                      {label}
                    </b>
                    <small>{meta}</small>
                  </p>
                </div>
              ))}
            </div>

            <dl className="detail-list">
              <div>
                <dt>Signature</dt>
                <dd className="mono">
                  {shortAddr(selectedTx.signature)}
                  <button
                    type="button"
                    className="metric-link-btn"
                    aria-label="Copy transaction signature"
                    onClick={() => {
                      navigator.clipboard.writeText(selectedTx.signature);
                      setCopiedSig(true);
                      window.setTimeout(() => setCopiedSig(false), 1800);
                    }}
                  >
                    {copiedSig ? "Copied" : "Copy"}
                  </button>
                </dd>
              </div>
              <div>
                <dt>Network</dt>
                <dd>Solana Devnet</dd>
              </div>
              <div>
                <dt>Program</dt>
                <dd className="mono">
                  {shortAddr(AUTOSAVE_PROGRAM_ID.toBase58())}
                </dd>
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
      <div className="toast-stack" aria-live="polite" aria-atomic="false">
        {toasts.map((t) => (
          <div className={`toast ${t.tone}`} key={t.id} role="status">
            <span aria-hidden="true">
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
                    style={{
                      textDecoration: "underline",
                      textUnderlineOffset: 2,
                      color: "var(--text-primary)",
                      fontWeight: 600,
                    }}
                  >
                    Explorer ↗
                  </a>
                )}
              </p>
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

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import {
  PublicKey,
  SystemProgram,
  Transaction,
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
  txSignature?: string;
}

interface SavingsPlan {
  id: string;
  title: string;
  mode: SavingsMode;
  savingsRatePct: number;
  targetAmountUsd: number;
  targetStablecoin: "USDC" | "USDT" | "PYUSD";
  status: string;
}

function sanitizeNoticeMessage(raw: string): string {
  const text = (raw || "").trim();
  if (!text) return "Something went wrong. Please try again.";
  const lower = text.toLowerCase();
  if (
    lower.includes("insufficient funds") ||
    lower.includes("insufficient lamports")
  ) {
    return "Not enough balance or auto-save allowance to complete this transfer.";
  }
  if (lower.includes("vaultpaused") || lower.includes("vault is paused")) {
    return "Your savings account is currently paused.";
  }
  if (lower.includes("dailylimit")) {
    return "This transfer exceeds your daily spending limit.";
  }
  if (lower.includes("user rejected")) {
    return "Request was cancelled in your wallet.";
  }
  if (
    lower.includes("simulation failed") ||
    lower.includes("sendtransactionerror") ||
    lower.includes("custom program error") ||
    lower.includes("program log:") ||
    lower.includes("compute units")
  ) {
    return "Transaction could not be completed. Check your balance and allowance and try again.";
  }
  return text.length > 180 ? `${text.slice(0, 177)}…` : text;
}

function buildMonotonePath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  if (pts.length === 2) {
    return `M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}`;
  }

  const n = pts.length;
  const dx: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const d = pts[i + 1].x - pts[i].x || 1;
    dx.push(d);
    slopes.push((pts[i + 1].y - pts[i].y) / d);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (slopes[i - 1] + slopes[i]) / 2;
    }
  }

  for (let i = 0; i < n - 1; i++) {
    if (slopes[i] === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / slopes[i];
      const b = tangents[i + 1] / slopes[i];
      const norm = Math.hypot(a, b);
      if (norm > 3) {
        const scale = 3 / norm;
        tangents[i] = scale * a * slopes[i];
        tangents[i + 1] = scale * b * slopes[i];
      }
    }
  }

  let d = `M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const seg = dx[i] / 3;
    const cp1x = pts[i].x + seg;
    const cp1y = pts[i].y + tangents[i] * seg;
    const cp2x = pts[i + 1].x - seg;
    const cp2y = pts[i + 1].y - tangents[i + 1] * seg;
    d += ` C${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${pts[i + 1].x.toFixed(1)} ${pts[i + 1].y.toFixed(1)}`;
  }
  return d;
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

export function UlyssesDashboard({
  initialMode,
  initialGoalName,
  initialTargetAmount,
  onOpenOnboarding,
  onDisconnectWallet,
}: {
  initialMode: SavingsMode;
  initialGoalName: string;
  initialTargetAmount: number;
  onOpenOnboarding: () => void;
  onDisconnectWallet: () => void | Promise<void>;
}) {
  const { connection } = useConnection();
  const { publicKey, connected, sendTransaction, wallet } = useWallet();
  const { setVisible } = useWalletModal();

  const [page, setPage] = useState<Page>("Overview");
  const pageHydratedRef = useRef(false);
  const workspaceRef = useRef<HTMLElement | null>(null);

  // Restore and persist active dashboard tab across refreshes
  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(
        "ulysses:active-page"
      ) as Page | null;
      if (
        saved &&
        NAV_GROUPS.some((g) => g.items.some((item) => item.name === saved))
      ) {
        setPage(saved);
      }
    } catch {
      // Ignore storage errors
    } finally {
      pageHydratedRef.current = true;
    }
  }, []);

  // Persist active tab & reset workspace scroll to top on every page switch
  useEffect(() => {
    workspaceRef.current?.scrollTo({ top: 0, behavior: "auto" });
    if (!pageHydratedRef.current) return;
    try {
      window.sessionStorage.setItem("ulysses:active-page", page);
    } catch {
      // Ignore storage errors
    }
  }, [page]);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mode, setMode] = useState<SavingsMode>(initialMode);
  const [goalName, setGoalName] = useState(initialGoalName);
  const [targetAmount, setTargetAmount] = useState(initialTargetAmount);

  // Overview chart & quick-start UI state
  const [chartMode, setChartMode] = useState<"live" | "projected">("live");
  const [weeklySpendPreset, setWeeklySpendPreset] = useState<number>(250);
  const [hoveredPointIdx, setHoveredPointIdx] = useState<number | null>(null);
  const [quickstartDismissed, setQuickstartDismissed] = useState(false);
  const [sweepHistory, setSweepHistory] = useState<
    { amount: number; label: string; ts: number }[]
  >([]);
  const chartBoxRef = useRef<HTMLDivElement | null>(null);
  const [chartSize, setChartSize] = useState({ width: 640, height: 204 });

  // Measure chart container dynamically so SVG curves & dots stay crisp at every viewport width
  useEffect(() => {
    const el = chartBoxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setChartSize({
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [page]);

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

  // Multi-savings plans state
  const [savingsPlans, setSavingsPlans] = useState<SavingsPlan[]>([]);
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [newPlanTitle, setNewPlanTitle] = useState("");
  const [newPlanMode, setNewPlanMode] = useState<SavingsMode>("Target");
  const [newPlanRate, setNewPlanRate] = useState<number>(10);
  const [newPlanTarget, setNewPlanTarget] = useState("");
  const [newPlanCoin, setNewPlanCoin] = useState<"USDC" | "USDT" | "PYUSD">(
    "USDC"
  );
  const [planBusy, setPlanBusy] = useState(false);

  // Action busy flags
  const [txBusy, setTxBusy] = useState(false);
  const [faucetBusy, setFaucetBusy] = useState(false);
  const [webhookBusy, setWebhookBusy] = useState(false);
  const [webhookStatus, setWebhookStatus] = useState<{
    connected: boolean;
    watching: boolean;
    watchedCount: number;
  } | null>(null);

  // Send & Save state
  const [sendAsset, setSendAsset] = useState<"STABLE" | "SOL">("STABLE");
  const [solBalance, setSolBalance] = useState(0);
  const [solPriceUsd, setSolPriceUsd] = useState<number | null>(null);
  const [solPriceSource, setSolPriceSource] = useState<string | null>(null);
  const [sendRecipient, setSendRecipient] = useState("");
  const [sendAmount, setSendAmount] = useState("");
  const [sendSim, setSendSim] = useState<SimVerdict | null>(null);

  // Withdraw state
  const [withdrawDest, setWithdrawDest] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [withdrawSim, setWithdrawSim] = useState<SimVerdict | null>(null);

  // Rules & Firewall state
  const [rateModalOpen, setRateModalOpen] = useState(false);
  const [editRatePct, setEditRatePct] = useState(5);
  const [editDailyCap, setEditDailyCap] = useState("");
  const [newAllowlistAddr, setNewAllowlistAddr] = useState("");
  const [newAllowlistLabel, setNewAllowlistLabel] = useState("");
  const [delegateCapInput, setDelegateCapInput] = useState("");

  // AI Coach state
  const [coachMessages, setCoachMessages] = useState<CoachMessage[]>([]);
  const [coachInput, setCoachInput] = useState("");
  const [coachLoading, setCoachLoading] = useState(false);
  const [previousInteractionId, setPreviousInteractionId] = useState<
    string | undefined
  >(undefined);

  // Notifications & Toasts
  const [notices, setNotices] = useState<NoticeItem[]>([]);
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
      const cleanMsg = sanitizeNoticeMessage(message);
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev, { id, title, message: cleanMsg, tone, tx }]);
      setNotices((prev) => {
        const filtered = tx
          ? prev.filter((n) => n.txSignature !== tx)
          : prev;
        return [
          {
            id: String(id),
            title,
            body: cleanMsg,
            time: "Just now",
            tone: tone === "error" ? "red" : tone === "info" ? "blue" : "green",
            icon: tone === "error" ? "shield" : "check",
            unread: true,
            txSignature: tx,
          },
          ...filtered,
        ];
      });
      window.setTimeout(
        () => setToasts((prev) => prev.filter((x) => x.id !== id)),
        5200
      );
    },
    []
  );

  // Optimistic in-flight activity cache & background sync timers
  const pendingOptimisticRef = useRef<
    Map<string, ActivityEntry & { ts: number; expiresAt: number }>
  >(new Map());
  const syncTimersRef = useRef<number[]>([]);
  const sweepSyncInFlightRef = useRef(false);

  const addOptimisticActivity = useCallback((entry: ActivityEntry) => {
    const now = Date.now();
    pendingOptimisticRef.current.set(entry.signature, {
      ...entry,
      ts: now,
      expiresAt: now + 30_000,
    });
    setOnchainActivity((prev) => [
      entry,
      ...prev.filter((item) => item.signature !== entry.signature),
    ]);
  }, []);

  const updateOptimisticActivity = useCallback(
    (signature: string, patch: Partial<ActivityEntry>) => {
      const existing = pendingOptimisticRef.current.get(signature);
      if (existing) {
        pendingOptimisticRef.current.set(signature, {
          ...existing,
          ...patch,
          expiresAt: Date.now() + 20_000,
        });
      }
      setOnchainActivity((prev) =>
        prev.map((item) =>
          item.signature === signature ? { ...item, ...patch } : item
        )
      );
    },
    []
  );

  const removeOptimisticActivity = useCallback((signature: string) => {
    pendingOptimisticRef.current.delete(signature);
    setOnchainActivity((prev) =>
      prev.filter((item) => item.signature !== signature)
    );
  }, []);

  const refreshOnchainState = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!publicKey) return;
      const silent = Boolean(opts?.silent);
      if (!silent) setLoadingState(true);
      try {
        const [
          vSummary,
          entries,
          lamports,
          walletSigs,
          backendData,
          priceData,
          goalsData,
        ] = await Promise.all([
          fetchVaultSummary(connection, publicKey),
          fetchAllowlistEntries(connection, publicKey).catch(() => []),
          connection.getBalance(publicKey).catch(() => 0),
          connection
            .getSignaturesForAddress(publicKey, { limit: 20 })
            .catch(() => []),
          fetch(
            `/api/transactions?wallet=${encodeURIComponent(publicKey.toBase58())}`
          )
            .then((r) => (r.ok ? r.json() : { sweeps: [], alerts: [] }))
            .catch(() => ({ sweeps: [], alerts: [] })),
          fetch("/api/price")
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
          fetch(`/api/goals?wallet=${encodeURIComponent(publicKey.toBase58())}`)
            .then((r) => (r.ok ? r.json() : { goals: [] }))
            .catch(() => ({ goals: [] })),
        ]);

        setSummary(vSummary);
        setAllowlist(entries);
        setSolBalance(lamports / 1e9);

        const rawGoals = Array.isArray(goalsData?.goals)
          ? (goalsData.goals as Array<{
              id: string;
              title?: string;
              mode?: string;
              savings_rate_pct?: number | string;
              target_amount_usd?: number | string;
              target_stablecoin?: string;
              status?: string;
            }>)
          : [];
        const mappedPlans: SavingsPlan[] = rawGoals
          .filter((g) => g.status !== "archived")
          .map((g) => ({
            id: g.id,
            title: String(g.title ?? "Savings Plan"),
            mode: g.mode === "Flexible" ? "Flexible" : "Target",
            savingsRatePct: Number(g.savings_rate_pct) || 10,
            targetAmountUsd: Number(g.target_amount_usd) || 0,
            targetStablecoin:
              g.target_stablecoin === "USDT" || g.target_stablecoin === "PYUSD"
                ? g.target_stablecoin
                : "USDC",
            status: String(g.status ?? "active"),
          }));
        setSavingsPlans(mappedPlans);

        const firstGoal = mappedPlans.find(
          (g) => g.mode === "Target" && g.targetAmountUsd >= 500
        );
        if (firstGoal) {
          setGoalName(firstGoal.title);
          setTargetAmount(firstGoal.targetAmountUsd);
          setMode("Target");
        }

        if (priceData && Number.isFinite(Number(priceData.priceUsd))) {
          setSolPriceUsd(Number(priceData.priceUsd));
          setSolPriceSource(String(priceData.source ?? "jupiter"));
        }

        if (vSummary.vault) {
          const div = 10 ** vSummary.decimals;
          setEditRatePct(vSummary.vault.savingsBps / 100);
          setEditDailyCap(String(Number(vSummary.vault.dailyLimit) / div));
        }

        const vaultSigs = vSummary.vault
          ? await connection
              .getSignaturesForAddress(vSummary.vault.address, { limit: 20 })
              .catch(() => [])
          : [];

        const dateFmt = new Intl.DateTimeFormat(undefined, {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });

        const seen = new Set<string>();
        const merged: Array<ActivityEntry & { ts: number }> = [];

        interface SweepRow {
          source_signature: string;
          sweep_signature?: string | null;
          source_asset: string;
          reference_amount: number | string;
          saved_amount: number | string;
          target_stablecoin: string;
          mode?: string;
          status: string;
          error_message?: string | null;
          created_at: string;
        }

        const sweeps: SweepRow[] = Array.isArray(backendData?.sweeps)
          ? backendData.sweeps
          : [];

        const shortTimeFmt = new Intl.DateTimeFormat(undefined, {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        });
        const realSaves = sweeps
          .filter((s) => s.status === "swept" && Number(s.saved_amount) > 0)
          .map((s) => {
            const ts = Date.parse(s.created_at) || Date.now();
            return {
              amount: Number(s.saved_amount),
              ts,
              label: shortTimeFmt.format(new Date(ts)),
            };
          })
          .sort((a, b) => a.ts - b.ts);
        setSweepHistory(realSaves);

        for (const s of sweeps) {
          const displaySig = s.sweep_signature || s.source_signature;
          if (!displaySig) continue;
          seen.add(s.source_signature);
          if (s.sweep_signature) seen.add(s.sweep_signature);
          // Clear any matching optimistic placeholder once persisted
          pendingOptimisticRef.current.delete(s.source_signature);
          if (s.sweep_signature) {
            pendingOptimisticRef.current.delete(s.sweep_signature);
          }

          const ts = Date.parse(s.created_at) || Date.now();
          const refAmt = Number(s.reference_amount) || 0;
          const savedAmt = Number(s.saved_amount) || 0;
          const isSol = s.source_asset === "SOL";
          const isSolSwap = s.mode === "sol_swap_save";

          const title = isSolSwap
            ? `Sent ${refAmt.toFixed(refAmt < 1 ? 3 : 2)} SOL & Saved`
            : isSol
              ? `Wallet SOL Transfer (${refAmt.toFixed(refAmt < 1 ? 3 : 2)} SOL)`
              : `External Transfer Auto-Save`;

          const contribution =
            s.status === "swept"
              ? `+${formatUsd(savedAmt)} ${s.target_stablecoin}`
              : "—";

          const statusLabel =
            s.status === "swept"
              ? "Completed"
              : s.status === "pending"
                ? "Pending"
                : "Failed";

          const tone: ActivityEntry["tone"] =
            s.status === "swept"
              ? "green"
              : s.status === "pending"
                ? "blue"
                : "red";

          merged.push({
            ts,
            signature: displaySig,
            title,
            type: isSolSwap ? "SOL Send & Save" : "Auto-Save",
            date: dateFmt.format(new Date(ts)),
            amount: shortAddr(displaySig),
            contribution,
            status: statusLabel,
            tone,
          });
        }

        for (const s of vaultSigs) {
          if (seen.has(s.signature)) continue;
          seen.add(s.signature);
          pendingOptimisticRef.current.delete(s.signature);
          const ts = s.blockTime ? s.blockTime * 1000 : 0;
          merged.push({
            ts,
            signature: s.signature,
            title: s.err ? "Savings Account Activity" : "Savings Account Activity",
            type: "Savings Vault",
            date: ts ? dateFmt.format(new Date(ts)) : "Recent",
            amount: shortAddr(s.signature),
            contribution: "—",
            status: s.err ? "Failed" : "Completed",
            tone: s.err ? "red" : "green",
          });
        }

        for (const s of walletSigs) {
          if (seen.has(s.signature)) continue;
          seen.add(s.signature);
          pendingOptimisticRef.current.delete(s.signature);
          const ts = s.blockTime ? s.blockTime * 1000 : 0;
          merged.push({
            ts,
            signature: s.signature,
            title: "Connected Wallet Transfer",
            type: "Wallet Activity",
            date: ts ? dateFmt.format(new Date(ts)) : "Recent",
            amount: shortAddr(s.signature),
            contribution: "—",
            status: s.err ? "Failed" : "Completed",
            tone: s.err ? "red" : "green",
          });
        }

        // Preserve still-in-flight optimistic items until confirmed/indexed
        const now = Date.now();
        for (const [sig, opt] of pendingOptimisticRef.current.entries()) {
          if (opt.expiresAt < now) {
            pendingOptimisticRef.current.delete(sig);
            continue;
          }
          if (!seen.has(sig)) {
            merged.push(opt);
          }
        }

        merged.sort((a, b) => b.ts - a.ts);
        setOnchainActivity(
          merged.slice(0, 30).map((entry) => ({
            signature: entry.signature,
            title: entry.title,
            type: entry.type,
            date: entry.date,
            amount: entry.amount,
            contribution: entry.contribution,
            status: entry.status,
            tone: entry.tone,
          }))
        );

        interface AlertRow {
          id: string;
          severity: string;
          title: string;
          message: string;
          tx_signature?: string | null;
          created_at: string;
        }

        const serverAlerts: AlertRow[] = Array.isArray(backendData?.alerts)
          ? backendData.alerts
          : [];
        if (serverAlerts.length > 0) {
          setNotices((prev) => {
            const existingIds = new Set(prev.map((n) => n.id));
            const existingTxs = new Set(
              prev.map((n) => n.txSignature).filter(Boolean)
            );
            const incoming: NoticeItem[] = serverAlerts
              .filter(
                (a) =>
                  !existingIds.has(`db-${a.id}`) &&
                  (!a.tx_signature || !existingTxs.has(a.tx_signature))
              )
              .map((a) => ({
                id: `db-${a.id}`,
                title:
                  a.title === "Auto-sweep failed"
                    ? "Auto-save could not complete"
                    : a.title,
                body: sanitizeNoticeMessage(a.message),
                time: dateFmt.format(new Date(a.created_at)),
                tone:
                  a.severity === "critical"
                    ? "red"
                    : a.severity === "warning"
                      ? "orange"
                      : "green",
                icon: a.severity === "critical" ? "shield" : "check",
                unread: false,
                txSignature: a.tx_signature ?? undefined,
              }));
            return incoming.length > 0 ? [...incoming, ...prev] : prev;
          });
        }
      } catch (err) {
        if (!silent) {
          pushToast(
            "Failed to sync account state",
            err instanceof Error ? err.message : String(err),
            "error"
          );
        }
      } finally {
        if (!silent) setLoadingState(false);
      }
    },
    [connection, publicKey, pushToast]
  );

  const scheduleBackgroundReconcile = useCallback(
    (delaysMs: number[] = [1500, 5000]) => {
      for (const delay of delaysMs) {
        const timerId = window.setTimeout(() => {
          void refreshOnchainState({ silent: true });
        }, delay);
        syncTimersRef.current.push(timerId);
      }
    },
    [refreshOnchainState]
  );

  useEffect(() => {
    const timers = syncTimersRef.current;
    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, []);

  const syncExternalSweeps = useCallback(async () => {
    if (!publicKey || sweepSyncInFlightRef.current) return;
    sweepSyncInFlightRef.current = true;
    try {
      const res = await fetch("/api/sweeps/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          walletAddress: publicKey.toBase58(),
          lookbackMinutes: 15,
        }),
      });
      if (!res.ok) return;
      const data = await res.json();
      const sweptItems = Array.isArray(data?.swept) ? data.swept : [];
      const successful = sweptItems.filter(
        (item: { status?: string }) => item.status === "swept"
      );
      if (successful.length > 0) {
        for (const item of successful) {
          pushToast(
            `Auto-Saved +${formatUsd(Number(item.savedAmount ?? 0))} ${item.targetStablecoin ?? "USDC"}`,
            `Detected ${Number(item.sourceAmount ?? 0).toFixed(item.asset === "SOL" ? 4 : 2)} ${item.asset ?? "SOL"} transfer and swept savings into your vault.`,
            "success",
            item.sweepSignature ?? item.sourceSignature
          );
        }
        await refreshOnchainState({ silent: true });
      }
    } catch {
      // Non-blocking background sync
    } finally {
      sweepSyncInFlightRef.current = false;
    }
  }, [publicKey, pushToast, refreshOnchainState]);

  useEffect(() => {
    void refreshOnchainState();
    void syncExternalSweeps();
  }, [refreshOnchainState, syncExternalSweeps]);

  // Real-time Solana WebSocket listeners + silent SWR polling for external wallet & webhook updates
  const vaultAddrKey = summary?.vault?.address.toBase58() ?? "";
  const vaultAtaKey = summary?.vaultTokenAccount?.toBase58() ?? "";

  useEffect(() => {
    if (!publicKey) return;

    let debounceTimer: number | null = null;
    const triggerLiveSync = () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        void refreshOnchainState({ silent: true });
        void syncExternalSweeps();
        scheduleBackgroundReconcile([3500]);
      }, 450);
    };

    const subIds: number[] = [];
    try {
      subIds.push(
        connection.onAccountChange(publicKey, triggerLiveSync, "confirmed")
      );
      if (vaultAddrKey) {
        subIds.push(
          connection.onAccountChange(
            new PublicKey(vaultAddrKey),
            triggerLiveSync,
            "confirmed"
          )
        );
      }
      if (vaultAtaKey) {
        subIds.push(
          connection.onAccountChange(
            new PublicKey(vaultAtaKey),
            triggerLiveSync,
            "confirmed"
          )
        );
      }
    } catch {
      // Ignore WebSocket subscription errors; polling fallback still runs
    }

    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshOnchainState({ silent: true });
        void syncExternalSweeps();
      }
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);

    const pollId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshOnchainState({ silent: true });
        void syncExternalSweeps();
      }
    }, 10_000);

    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
      window.clearInterval(pollId);
      for (const id of subIds) {
        connection.removeAccountChangeListener(id).catch(() => {});
      }
    };
  }, [
    connection,
    publicKey,
    vaultAddrKey,
    vaultAtaKey,
    refreshOnchainState,
    syncExternalSweeps,
    scheduleBackgroundReconcile,
  ]);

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
    const sweeperPk = DEFAULT_SWEEPER_PUBKEY;
    setTxBusy(true);
    try {
      const tx = await buildUpdateRulesTx(connection, {
        owner: publicKey,
        sweeperAuthority: sweeperPk,
      });
      const sig = await sendTransaction(tx, connection);

      // Instant optimistic update
      const prevSummary = summary;
      setSummary((prev) =>
        prev && prev.vault
          ? {
              ...prev,
              vault: {
                ...prev.vault,
                sweeperAuthority: sweeperPk,
              },
            }
          : prev
      );
      pushToast(
        "Auto-Save Relayer Authorized",
        "Automatic background savings are now enabled for your wallet.",
        "success",
        sig
      );
      setTxBusy(false);

      void (async () => {
        try {
          await connection.confirmTransaction(sig, "confirmed");
          scheduleBackgroundReconcile([500, 3000]);
        } catch (err) {
          setSummary(prevSummary);
          pushToast(
            "Authorization failed to confirm",
            err instanceof Error ? err.message : String(err),
            "error"
          );
          void refreshOnchainState({ silent: true });
        }
      })();
    } catch (err) {
      pushToast(
        "Authorization failed",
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

  // Real cumulative savings curve (Live Vault) vs. 12-Week Projection
  const chartData = useMemo(() => {
    if (chartMode === "projected") {
      const weeklySave = (weeklySpendPreset * savingsPct) / 100;
      const points = Array.from({ length: 7 }, (_, i) => {
        const wk = i * 2;
        const val = Number((vaultBalanceUi + weeklySave * wk).toFixed(2));
        return {
          label: wk === 0 ? "Now" : `Wk ${wk}`,
          detailLabel: wk === 0 ? "Current balance" : `Week ${wk} projection`,
          value: val,
          delta: wk === 0 ? 0 : Number((weeklySave * wk).toFixed(2)),
        };
      });
      const topVal = points[points.length - 1].value;
      const maxVal = Math.max(50, Math.ceil((topVal * 1.18) / 25) * 25);
      return {
        points,
        maxVal,
        isEmpty: false,
        headlineValue: topVal,
        deltaLabel: `+${formatUsd(weeklySave)}/wk at ${savingsPct}% of ${formatUsdWhole(weeklySpendPreset)}/wk`,
      };
    }

    const saves = vault?.savedTxCount ?? 0;
    if (vaultBalanceUi <= 0 && saves === 0) {
      return {
        points: [
          { label: "Start", detailLabel: "Account opened", value: 0, delta: 0 },
          { label: "Now", detailLabel: "Current balance", value: 0, delta: 0 },
        ],
        maxVal: 100,
        isEmpty: true,
        headlineValue: 0,
        deltaLabel: `${savingsPct}% auto-save active · ready for first transaction`,
      };
    }

    const pts: {
      label: string;
      detailLabel: string;
      value: number;
      delta: number;
    }[] = [{ label: "Start", detailLabel: "Account opened", value: 0, delta: 0 }];

    if (sweepHistory.length > 0) {
      const recent = sweepHistory.slice(-6);
      const recentSum = recent.reduce((acc, s) => acc + s.amount, 0);
      const priorBalance = Math.max(0, Number((vaultBalanceUi - recentSum).toFixed(2)));
      let running = priorBalance;

      if (priorBalance > 0.01) {
        pts.push({
          label: "Initial",
          detailLabel: "Earlier savings",
          value: priorBalance,
          delta: priorBalance,
        });
      }

      recent.forEach((s, idx) => {
        running = Number((running + s.amount).toFixed(2));
        const isLast = idx === recent.length - 1;
        pts.push({
          label: isLast ? "Now" : `Save #${pts.length}`,
          detailLabel: s.label,
          value: isLast ? Number(vaultBalanceUi.toFixed(2)) : running,
          delta: Number(s.amount.toFixed(2)),
        });
      });
    } else {
      const steps = Math.max(2, Math.min(6, saves + 1));
      let prevVal = 0;
      for (let i = 1; i < steps; i++) {
        const frac = i / (steps - 1);
        const val = Number((vaultBalanceUi * frac).toFixed(2));
        pts.push({
          label: i === steps - 1 ? "Now" : `Save #${i}`,
          detailLabel: i === steps - 1 ? "Current balance" : `Confirmed save #${i}`,
          value: val,
          delta: Number((val - prevVal).toFixed(2)),
        });
        prevVal = val;
      }
    }

    const maxPoint = Math.max(...pts.map((p) => p.value), vaultBalanceUi);
    const step = maxPoint > 200 ? 50 : maxPoint > 80 ? 20 : 10;
    const maxVal = Math.max(20, Math.ceil((maxPoint * 1.22) / step) * step);
    return {
      points: pts,
      maxVal,
      isEmpty: false,
      headlineValue: vaultBalanceUi,
      deltaLabel: `+${savingsPct}% saved automatically across ${Math.max(saves, sweepHistory.length)} confirmed ${Math.max(saves, sweepHistory.length) === 1 ? "save" : "saves"}`,
    };
  }, [chartMode, weeklySpendPreset, savingsPct, vaultBalanceUi, vault, sweepHistory]);

  const svgGeometry = useMemo(() => {
    const W = Math.max(220, chartSize.width);
    const H = Math.max(160, chartSize.height);
    const padX = 8;
    const padTop = 14;
    const padBottom = 6;
    const usableW = W - padX * 2;
    const usableH = H - padTop - padBottom;
    const baseY = H - padBottom;

    const pts = chartData.points.map((p, idx) => {
      const x =
        chartData.points.length === 1
          ? W - padX
          : padX + (idx / (chartData.points.length - 1)) * usableW;
      const ratio = chartData.maxVal > 0 ? p.value / chartData.maxVal : 0;
      const y = baseY - Math.max(0, Math.min(1, ratio)) * usableH;
      return { ...p, x, y };
    });

    const linePath = buildMonotonePath(pts);
    const areaPath =
      pts.length > 0
        ? `${linePath} L${pts[pts.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} L${pts[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`
        : "";
    const gridYs = [padTop, padTop + usableH / 2, baseY];
    return { pts, linePath, areaPath, W, H, baseY, padTop, gridYs };
  }, [chartData, chartSize]);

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
    const prevSummary = summary;
    setFaucetBusy(true);

    // Optimistic balance update for active coin
    if (symbol === activeCoin.symbol) {
      setSummary((prev) =>
        prev
          ? {
              ...prev,
              ownerTokenBalanceUi: prev.ownerTokenBalanceUi + 500,
              ownerTokenBalanceRaw:
                prev.ownerTokenBalanceRaw + BigInt(500 * 10 ** prev.decimals),
            }
          : prev
      );
    }
    pushToast(
      `Minting 500 ${symbol}…`,
      "Your balance has been updated and is confirming in the background.",
      "info"
    );
    setFaucetBusy(false);

    void (async () => {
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
          `Minted 500 ${symbol}`,
          "Test funds confirmed in your connected wallet.",
          "success",
          data.signature
        );
        scheduleBackgroundReconcile([500, 3000]);
      } catch (err) {
        setSummary(prevSummary);
        pushToast(
          "Faucet request failed",
          err instanceof Error ? err.message : String(err),
          "error"
        );
      }
    })();
  };

  const handleSplitSend = async () => {
    if (!publicKey || !vault) return;
    setTxBusy(true);
    try {
      const recipientPk = new PublicKey(
        sendRecipient.trim() || publicKey.toBase58()
      );
      const rawAmount = Number(sendAmount) || 0;
      if (rawAmount <= 0) {
        pushToast(
          "Enter a valid amount",
          "Amount must be greater than zero.",
          "error"
        );
        return;
      }

      if (sendAsset === "SOL") {
        if (vault.isPaused) {
          pushToast(
            "Savings Paused",
            "Resume your savings account in Savings Rules before sending.",
            "error"
          );
          return;
        }
        if (!DEFAULT_SWEEPER_PUBKEY) {
          pushToast(
            "SOL Conversion Unavailable",
            "Conversion pool address is not configured.",
            "error"
          );
          return;
        }
        if (rawAmount + 0.001 > solBalance) {
          pushToast(
            "Not Enough SOL",
            `Available balance is ${solBalance.toFixed(4)} SOL (leave a little SOL for network fees).`,
            "error"
          );
          return;
        }

        const totalLamports = Math.round(rawAmount * 1e9);
        const savedLamports = Math.floor(
          (totalLamports * vault.savingsBps) / 10_000
        );
        const netLamports = totalLamports - savedLamports;

        const tx = new Transaction();
        if (netLamports > 0) {
          tx.add(
            SystemProgram.transfer({
              fromPubkey: publicKey,
              toPubkey: recipientPk,
              lamports: netLamports,
            })
          );
        }
        if (savedLamports > 0) {
          tx.add(
            SystemProgram.transfer({
              fromPubkey: publicKey,
              toPubkey: DEFAULT_SWEEPER_PUBKEY,
              lamports: savedLamports,
            })
          );
        }

        const sig = await sendTransaction(tx, connection);

        // Snapshot before optimistic update for clean rollback if settlement fails
        const prevSolBalance = solBalance;
        const prevSummary = summary;
        const estSavedUsd =
          (savedLamports / 1e9) * (solPriceUsd ?? 70);
        const estSavedRaw = BigInt(Math.round(estSavedUsd * divisor));
        const isSelfSend = recipientPk.equals(publicKey);

        // Instant optimistic UI updates — no waiting on confirmation or backend swap
        setSolBalance((b) =>
          Math.max(0, b - (isSelfSend ? savedLamports / 1e9 : rawAmount))
        );
        setSummary((prev) =>
          prev && prev.vault
            ? {
                ...prev,
                vaultBalanceUi: prev.vaultBalanceUi + estSavedUsd,
                vaultBalanceRaw: prev.vaultBalanceRaw + estSavedRaw,
                vault: {
                  ...prev.vault,
                  totalSaved: prev.vault.totalSaved + estSavedRaw,
                  savedTxCount: prev.vault.savedTxCount + 1,
                },
              }
            : prev
        );
        setSendAmount("");
        addOptimisticActivity({
          signature: sig,
          title: `Sent ${rawAmount.toFixed(rawAmount < 1 ? 3 : 2)} SOL & Saved`,
          type: "SOL Send & Save",
          date: "Just now",
          amount: shortAddr(sig),
          contribution: `+${formatUsd(estSavedUsd)} ${activeCoin.symbol}`,
          status: "Pending",
          tone: "blue",
        });
        pushToast(
          "SOL Transfer Submitted",
          `Converting ${(savedLamports / 1e9).toFixed(4)} SOL (~${formatUsd(estSavedUsd)} ${activeCoin.symbol}) into savings in the background.`,
          "info",
          sig
        );
        setTxBusy(false);

        // Background confirmation + swap settlement (non-blocking)
        void (async () => {
          try {
            await connection.confirmTransaction(sig, "confirmed");
            const settleRes = await fetch("/api/swap", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                signature: sig,
                owner: publicKey.toBase58(),
                savedSolAmount: savedLamports / 1e9,
                totalSolAmount: rawAmount,
                targetSymbol: activeCoin.symbol,
              }),
            });
            const settleData = await settleRes.json();
            if (!settleRes.ok) {
              throw new Error(settleData.details || settleData.error);
            }
            const settledUsd = Number(settleData.savedUsd ?? estSavedUsd);
            const settledSym =
              settleData.targetStablecoin ?? activeCoin.symbol;
            updateOptimisticActivity(sig, {
              contribution: `+${formatUsd(settledUsd)} ${settledSym}`,
              status: "Completed",
              tone: "green",
            });
            pushToast(
              "SOL Sent & Savings Converted",
              `Saved +${formatUsd(settledUsd)} ${settledSym} into your savings.`,
              "success",
              settleData.settlementSignature ?? sig
            );
            scheduleBackgroundReconcile([500, 3500]);
          } catch (err) {
            setSolBalance(prevSolBalance);
            setSummary(prevSummary);
            removeOptimisticActivity(sig);
            pushToast(
              "SOL conversion failed",
              err instanceof Error ? err.message : String(err),
              "error"
            );
            void refreshOnchainState({ silent: true });
          }
        })();
        return;
      }

      const amountUnits = BigInt(Math.round(rawAmount * divisor));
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

      // Instant optimistic UI update as soon as wallet signs
      const prevSummary = summary;
      const saved = (rawAmount * savingsPct) / 100;
      const savedRaw = BigInt(Math.round(saved * divisor));
      const isSelfSend = recipientPk.equals(publicKey);
      const netOutflow = isSelfSend ? saved : rawAmount;
      const netOutflowRaw = isSelfSend ? savedRaw : amountUnits;

      setSummary((prev) =>
        prev && prev.vault
          ? {
              ...prev,
              vaultBalanceUi: prev.vaultBalanceUi + saved,
              vaultBalanceRaw: prev.vaultBalanceRaw + savedRaw,
              ownerTokenBalanceUi: Math.max(
                0,
                prev.ownerTokenBalanceUi - netOutflow
              ),
              ownerTokenBalanceRaw:
                prev.ownerTokenBalanceRaw > netOutflowRaw
                  ? prev.ownerTokenBalanceRaw - netOutflowRaw
                  : 0n,
              vault: {
                ...prev.vault,
                totalSaved: prev.vault.totalSaved + savedRaw,
                spentToday: prev.vault.spentToday + amountUnits,
                savedTxCount: prev.vault.savedTxCount + 1,
              },
            }
          : prev
      );
      setSendAmount("");
      setSendSim(null);
      addOptimisticActivity({
        signature: sig,
        title: `Send & Save (${formatUsd(rawAmount)})`,
        type: "Savings Vault",
        date: "Just now",
        amount: shortAddr(sig),
        contribution: `+${formatUsd(saved)} ${activeCoin.symbol}`,
        status: "Pending",
        tone: "blue",
      });
      pushToast(
        "Transfer Submitted",
        `Saving +${formatUsd(saved)} ${activeCoin.symbol} into your savings.`,
        "success",
        sig
      );
      setTxBusy(false);

      // Confirm & silently reconcile in background
      void (async () => {
        try {
          await connection.confirmTransaction(sig, "confirmed");
          updateOptimisticActivity(sig, { status: "Completed", tone: "green" });
          scheduleBackgroundReconcile([500, 3500]);
        } catch (err) {
          setSummary(prevSummary);
          removeOptimisticActivity(sig);
          pushToast(
            "Transfer failed to confirm",
            err instanceof Error ? err.message : String(err),
            "error"
          );
          void refreshOnchainState({ silent: true });
        }
      })();
    } catch (err) {
      pushToast(
        "Transfer could not complete",
        err instanceof Error ? err.message : String(err),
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

      // Instant optimistic toggle
      const prevSummary = summary;
      setSummary((prev) =>
        prev && prev.vault
          ? { ...prev, vault: { ...prev.vault, isPaused: nextPaused } }
          : prev
      );
      pushToast(
        nextPaused ? "Savings Paused" : "Savings Resumed",
        nextPaused
          ? "Outgoing transfers and withdrawals are paused."
          : "Auto-save and withdrawal rules are active again.",
        nextPaused ? "info" : "success",
        sig
      );
      setTxBusy(false);

      void (async () => {
        try {
          await connection.confirmTransaction(sig, "confirmed");
          scheduleBackgroundReconcile([500, 3000]);
        } catch (err) {
          setSummary(prevSummary);
          pushToast(
            "Pause update failed to confirm",
            err instanceof Error ? err.message : String(err),
            "error"
          );
          void refreshOnchainState({ silent: true });
        }
      })();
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

  const handleCreatePlan = async () => {
    if (!publicKey) return;
    const title = newPlanTitle.trim();
    const targetNum = Number(newPlanTarget) || 0;
    if (!title) {
      pushToast("Enter a plan name", "Give your savings plan a name.", "error");
      return;
    }
    if (newPlanMode === "Target" && targetNum < 500) {
      pushToast(
        "Minimum target is $500",
        "Target savings plans require a goal of at least $500.",
        "error"
      );
      return;
    }

    const tempId = `temp-${Date.now()}`;
    const optimisticPlan: SavingsPlan = {
      id: tempId,
      title,
      mode: newPlanMode,
      savingsRatePct: newPlanRate,
      targetAmountUsd: newPlanMode === "Target" ? targetNum : 0,
      targetStablecoin: newPlanCoin,
      status: "active",
    };

    const prevPlans = savingsPlans;
    setSavingsPlans((prev) => [optimisticPlan, ...prev]);
    if (newPlanMode === "Target") {
      setGoalName(title);
      setTargetAmount(targetNum);
      setMode("Target");
    }
    setPlanModalOpen(false);
    setNewPlanTitle("");
    setNewPlanTarget("");
    setPlanBusy(true);

    try {
      const res = await fetch("/api/goals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          walletAddress: publicKey.toBase58(),
          title,
          mode: newPlanMode,
          savingsRatePct: newPlanRate,
          targetAmountUsd: newPlanMode === "Target" ? targetNum : 0,
          targetStablecoin: newPlanCoin,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || data.details);
      if (data.goal?.id) {
        setSavingsPlans((prev) =>
          prev.map((p) => (p.id === tempId ? { ...p, id: data.goal.id } : p))
        );
      }
      pushToast(
        "Savings Plan Created",
        `${title} (${newPlanRate}% in ${newPlanCoin}) added to your savings.`,
        "success"
      );
    } catch (err) {
      setSavingsPlans(prevPlans);
      pushToast(
        "Could not save plan",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setPlanBusy(false);
    }
  };

  const handleDeletePlan = async (plan: SavingsPlan) => {
    if (!publicKey) return;
    const prevPlans = savingsPlans;
    setSavingsPlans((prev) => prev.filter((p) => p.id !== plan.id));
    try {
      const res = await fetch(
        `/api/goals?id=${encodeURIComponent(plan.id)}&wallet=${encodeURIComponent(publicKey.toBase58())}`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error("Failed to remove plan");
      pushToast("Plan Removed", `${plan.title} was removed.`, "info");
    } catch {
      setSavingsPlans(prevPlans);
      pushToast("Remove failed", "Could not remove savings plan.", "error");
    }
  };

  const handleApplyPlanRule = async (plan: SavingsPlan) => {
    const coin = DEVNET_STABLECOINS.find(
      (c) => c.symbol === plan.targetStablecoin
    );
    setEditRatePct(plan.savingsRatePct);
    if (plan.mode === "Target" && plan.targetAmountUsd >= 500) {
      setGoalName(plan.title);
      setTargetAmount(plan.targetAmountUsd);
      setMode("Target");
    } else {
      setMode("Flexible");
    }
    if (!vault || !publicKey) return;
    setTxBusy(true);
    try {
      const nextBps = Math.round(plan.savingsRatePct * 100);
      const nextMint = coin ? new PublicKey(coin.mint) : vault.targetStablecoinMint;
      const tx = await buildUpdateRulesTx(connection, {
        owner: publicKey,
        savingsBps: nextBps,
        targetStablecoinMint: nextMint,
      });
      const sig = await sendTransaction(tx, connection);
      const prevSummary = summary;
      setSummary((prev) =>
        prev && prev.vault
          ? {
              ...prev,
              vault: {
                ...prev.vault,
                savingsBps: nextBps,
                targetStablecoinMint: nextMint,
              },
            }
          : prev
      );
      pushToast(
        `Activated "${plan.title}"`,
        `Auto-save rate set to ${plan.savingsRatePct}% in ${plan.targetStablecoin}.`,
        "success",
        sig
      );
      setTxBusy(false);
      void (async () => {
        try {
          await connection.confirmTransaction(sig, "confirmed");
          scheduleBackgroundReconcile([500, 3000]);
        } catch (err) {
          setSummary(prevSummary);
          pushToast(
            "Rule activation failed to confirm",
            err instanceof Error ? err.message : String(err),
            "error"
          );
          void refreshOnchainState({ silent: true });
        }
      })();
    } catch (err) {
      pushToast(
        "Could not activate plan",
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
      const nextBps = Math.round(editRatePct * 100);
      const nextDailyLimitRaw = BigInt(
        Math.max(0, Math.round((Number(editDailyCap) || 0) * divisor))
      );
      const tx = await buildUpdateRulesTx(connection, {
        owner: publicKey,
        savingsBps: nextBps,
        dailyLimitBaseUnits: nextDailyLimitRaw,
        targetStablecoinMint: overrideMint ?? null,
      });
      const sig = await sendTransaction(tx, connection);

      // Instant optimistic rule update
      const prevSummary = summary;
      setSummary((prev) =>
        prev && prev.vault
          ? {
              ...prev,
              vault: {
                ...prev.vault,
                savingsBps: nextBps,
                dailyLimit: nextDailyLimitRaw,
                targetStablecoinMint:
                  overrideMint ?? prev.vault.targetStablecoinMint,
              },
            }
          : prev
      );
      setRateModalOpen(false);
      pushToast(
        "Savings Rules Updated",
        `Updated to ${editRatePct}% savings rate and ${Number(editDailyCap) > 0 ? formatUsd(Number(editDailyCap)) : "no"} daily limit.`,
        "success",
        sig
      );
      setTxBusy(false);

      void (async () => {
        try {
          await connection.confirmTransaction(sig, "confirmed");
          scheduleBackgroundReconcile([500, 3000]);
        } catch (err) {
          setSummary(prevSummary);
          pushToast(
            "Rule update failed to confirm",
            err instanceof Error ? err.message : String(err),
            "error"
          );
          void refreshOnchainState({ silent: true });
        }
      })();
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
    if (!publicKey || !vault || !newAllowlistAddr.trim()) return;
    setTxBusy(true);
    try {
      const recipientPk = new PublicKey(newAllowlistAddr.trim());
      const label = newAllowlistLabel.trim() || "Trusted Recipient";
      const tx = await buildAddAllowlistTx(
        connection,
        publicKey,
        recipientPk,
        label
      );
      const sig = await sendTransaction(tx, connection);

      // Instant optimistic append
      const prevAllowlist = allowlist;
      setAllowlist((prev) => [
        ...prev.filter((item) => !item.recipient.equals(recipientPk)),
        {
          address: recipientPk,
          vault: vault.address,
          recipient: recipientPk,
          label,
          isActive: true,
        },
      ]);
      setNewAllowlistAddr("");
      setNewAllowlistLabel("");
      pushToast(
        "Recipient Saved",
        `${label} (${shortAddr(recipientPk.toBase58())}) added to your trusted recipients.`,
        "success",
        sig
      );
      setTxBusy(false);

      void (async () => {
        try {
          await connection.confirmTransaction(sig, "confirmed");
          scheduleBackgroundReconcile([500, 3000]);
        } catch (err) {
          setAllowlist(prevAllowlist);
          pushToast(
            "Could not confirm saved recipient",
            err instanceof Error ? err.message : String(err),
            "error"
          );
          void refreshOnchainState({ silent: true });
        }
      })();
    } catch (err) {
      pushToast(
        "Add recipient failed",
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

      // Instant optimistic removal
      const prevAllowlist = allowlist;
      setAllowlist((prev) =>
        prev.filter((item) => !item.recipient.equals(recipientPk))
      );
      pushToast(
        "Recipient Removed",
        `Removed ${shortAddr(recipientPk.toBase58())} from saved recipients.`,
        "info",
        sig
      );
      setTxBusy(false);

      void (async () => {
        try {
          await connection.confirmTransaction(sig, "confirmed");
          scheduleBackgroundReconcile([500, 3000]);
        } catch (err) {
          setAllowlist(prevAllowlist);
          pushToast(
            "Remove recipient failed to confirm",
            err instanceof Error ? err.message : String(err),
            "error"
          );
          void refreshOnchainState({ silent: true });
        }
      })();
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
      const capNum = Number(delegateCapInput) || 0;
      if (capNum <= 0) return;
      const capUnits = BigInt(Math.max(1, Math.round(capNum * divisor)));
      const tx = await buildApproveDelegateTx(connection, {
        owner: publicKey,
        stablecoinMint: vault.targetStablecoinMint,
        allowanceBaseUnits: capUnits,
      });
      const sig = await sendTransaction(tx, connection);

      // Instant optimistic allowance update
      const prevSummary = summary;
      setSummary((prev) =>
        prev
          ? {
              ...prev,
              delegatedAllowanceUi: capNum,
              delegatedAllowanceRaw: capUnits,
            }
          : prev
      );
      setDelegateCapInput("");
      pushToast(
        "Auto-Save Allowance Approved",
        `Approved up to ${formatUsd(capNum)} ${activeCoin.symbol} for automatic savings.`,
        "success",
        sig
      );
      setTxBusy(false);

      void (async () => {
        try {
          await connection.confirmTransaction(sig, "confirmed");
          scheduleBackgroundReconcile([500, 3000]);
        } catch (err) {
          setSummary(prevSummary);
          pushToast(
            "Allowance approval failed to confirm",
            err instanceof Error ? err.message : String(err),
            "error"
          );
          void refreshOnchainState({ silent: true });
        }
      })();
    } catch (err) {
      pushToast(
        "Approval failed",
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

      // Instant optimistic revoke
      const prevSummary = summary;
      setSummary((prev) =>
        prev
          ? { ...prev, delegatedAllowanceUi: 0, delegatedAllowanceRaw: 0n }
          : prev
      );
      pushToast(
        "Auto-Save Allowance Revoked",
        "Automatic background savings allowance has been cleared.",
        "info",
        sig
      );
      setTxBusy(false);

      void (async () => {
        try {
          await connection.confirmTransaction(sig, "confirmed");
          scheduleBackgroundReconcile([500, 3000]);
        } catch (err) {
          setSummary(prevSummary);
          pushToast(
            "Revoke failed to confirm",
            err instanceof Error ? err.message : String(err),
            "error"
          );
          void refreshOnchainState({ silent: true });
        }
      })();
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

  const handleWithdraw = async () => {
    if (!publicKey || !vault) return;
    setTxBusy(true);
    try {
      const destPk = new PublicKey(withdrawDest.trim() || publicKey.toBase58());
      const amountNum = Number(withdrawAmount) || 0;
      const amountUnits = BigInt(Math.round(amountNum * divisor));
      const tx = await buildWithdrawTx(connection, {
        owner: publicKey,
        destinationOwner: destPk,
        stablecoinMint: vault.targetStablecoinMint,
        amountBaseUnits: amountUnits,
      });

      const verdict = await simulateBuiltTx(tx);
      setWithdrawSim(verdict);
      if (!verdict.safeToSign) {
        pushToast("Withdrawal Blocked Before Signing", verdict.summary, "error");
        return;
      }

      const sig = await sendTransaction(tx, connection);

      // Instant optimistic withdrawal update
      const prevSummary = summary;
      const isSelfWithdraw = destPk.equals(publicKey);
      setSummary((prev) =>
        prev && prev.vault
          ? {
              ...prev,
              vaultBalanceUi: Math.max(0, prev.vaultBalanceUi - amountNum),
              vaultBalanceRaw:
                prev.vaultBalanceRaw > amountUnits
                  ? prev.vaultBalanceRaw - amountUnits
                  : 0n,
              ownerTokenBalanceUi: isSelfWithdraw
                ? prev.ownerTokenBalanceUi + amountNum
                : prev.ownerTokenBalanceUi,
              ownerTokenBalanceRaw: isSelfWithdraw
                ? prev.ownerTokenBalanceRaw + amountUnits
                : prev.ownerTokenBalanceRaw,
              vault: {
                ...prev.vault,
                spentToday: prev.vault.spentToday + amountUnits,
              },
            }
          : prev
      );
      setWithdrawAmount("");
      setWithdrawSim(null);
      addOptimisticActivity({
        signature: sig,
        title: `Withdrawal (${formatUsd(amountNum)})`,
        type: "Savings Vault",
        date: "Just now",
        amount: shortAddr(sig),
        contribution: `-${formatUsd(amountNum)} ${activeCoin.symbol}`,
        status: "Pending",
        tone: "blue",
      });
      pushToast(
        "Withdrawal Submitted",
        `Moving ${formatUsd(amountNum)} ${activeCoin.symbol} to ${shortAddr(destPk.toBase58())}.`,
        "success",
        sig
      );
      setTxBusy(false);

      void (async () => {
        try {
          await connection.confirmTransaction(sig, "confirmed");
          updateOptimisticActivity(sig, { status: "Completed", tone: "green" });
          scheduleBackgroundReconcile([500, 3500]);
        } catch (err) {
          setSummary(prevSummary);
          removeOptimisticActivity(sig);
          pushToast(
            "Withdrawal failed to confirm",
            err instanceof Error ? err.message : String(err),
            "error"
          );
          void refreshOnchainState({ silent: true });
        }
      })();
    } catch (err) {
      pushToast(
        "Withdrawal failed",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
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
  const solTotalUsd = solPriceUsd ? splitTotalNum * solPriceUsd : 0;
  const solSavedUsd = solPriceUsd ? splitSavedNum * solPriceUsd : 0;
  const sendSymbol = sendAsset === "SOL" ? "SOL" : activeCoin.symbol;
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
          <div
            className="brand-identity"
            onClick={() => {
              if (collapsed) setCollapsed(false);
            }}
            style={collapsed ? { cursor: "pointer" } : undefined}
            title={collapsed ? "Expand sidebar" : undefined}
          >
            <BrandMark />
            <b>ULYSSES</b>
          </div>
          <button
            type="button"
            className="sidebar-toggle"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <Icon name="sidebar" size={16} />
          </button>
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

          <div key={page} className="header-actions">
            {(!connected || !publicKey) && (
              <Button size="sm" onClick={() => setVisible(true)}>
                Connect Wallet
              </Button>
            )}
            {page === "Overview" && (
              <Button
                size="sm"
                icon="send"
                onClick={() => setPage("Send & Save")}
              >
                Send &amp; Save
              </Button>
            )}
            {page === "My Savings" && (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  icon="wallet"
                  onClick={() => setVisible(true)}
                >
                  Switch Wallet
                </Button>
                <Button
                  size="sm"
                  icon="plus"
                  onClick={() => setPlanModalOpen(true)}
                >
                  New Savings Plan
                </Button>
              </>
            )}
            {page === "Transactions" && (
              <Button
                variant="secondary"
                size="sm"
                icon="refresh"
                onClick={() => refreshOnchainState()}
                disabled={loadingState}
              >
                {loadingState ? "Refreshing…" : "Refresh History"}
              </Button>
            )}
            {page === "Savings Rules" && (
              <Button
                variant={isPaused ? "primary" : "danger"}
                size="sm"
                icon="shield"
                disabled={txBusy || !vault}
                onClick={handleTogglePause}
              >
                {isPaused ? "Resume Savings" : "Pause Savings"}
              </Button>
            )}
            {page === "Notifications" && (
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
            )}
          </div>
        </header>

        <main id="dashboard-workspace" ref={workspaceRef} tabIndex={-1}>
          {isPaused && (
            <div className="paused-banner" role="alert">
              <div>
                <b>Savings Paused:</b> All outgoing transfers and withdrawals
                from your savings account are currently paused.
              </div>
              <Button
                variant="danger"
                size="sm"
                disabled={txBusy}
                onClick={handleTogglePause}
              >
                Resume Savings
              </Button>
            </div>
          )}

          {!vault && connected && !initialLoading && (
            <div className="notice" style={{ marginTop: 0, marginBottom: 18 }}>
              <Icon name="info" />
              <div style={{ flex: 1 }}>
                <b>Savings Account Not Set Up Yet</b>
                <p>
                  Complete the quick setup to create your savings account and
                  choose your auto-save percentage.
                </p>
              </div>
              <Button size="sm" onClick={onOpenOnboarding}>
                Set Up Savings
              </Button>
            </div>
          )}

          <div key={page} className="page-stage">
          {/* 1. OVERVIEW */}
          {page === "Overview" && (
            <>
              {showQuickstart && (
                <section
                  className="quickstart"
                  aria-label="Quick start checklist"
                >
                  <div className="quickstart-head">
                    <div>
                      <b>Getting started</b>{" "}
                      <span>
                        — Your savings account is active and ready in 2 steps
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
                      className="quickstart-step"
                      onClick={() => setPage("Send & Save")}
                    >
                      <span className="quickstart-step-badge" aria-hidden="true">
                        1
                      </span>
                      <div>
                        <strong>Make your first Send &amp; Save</strong>
                        <small>
                          Sets aside {savingsPct}% automatically into your
                          savings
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
                          "2"
                        )}
                      </span>
                      <div>
                        <strong>Review rules &amp; limits</strong>
                        <small>
                          Adjust your savings rate, daily limit, or saved
                          recipients
                        </small>
                      </div>
                    </button>
                  </div>
                </section>
              )}

              <div className="metrics">
                <Metric
                  variant="hero"
                  label="Total saved"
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
                  meta={`Saving in ${activeCoin.symbol}`}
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
                    dailyLimitUi > 0 ? "Daily spending limit" : "Auto-save allowance"
                  }
                  value={
                    dailyLimitUi > 0
                      ? `${formatUsdWhole(spentTodayUi)} / ${formatUsdWhole(dailyLimitUi)}`
                      : formatUsd(delegatedUi)
                  }
                  meta={
                    dailyLimitUi > 0
                      ? `${Math.round(dailyUtilizationPct)}% of 24h limit used`
                      : "Approved auto-save limit"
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
                          ? `Your confirmed ${activeCoin.symbol} savings balance`
                          : "Estimated balance based on your current savings rate"}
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
                        {formatUsd(
                          activePoint && !chartData.isEmpty
                            ? activePoint.value
                            : chartData.headlineValue
                        )}
                      </strong>
                      <span
                        className={chartData.isEmpty ? "muted-delta" : ""}
                      >
                        {activePoint && !chartData.isEmpty
                          ? activePoint.delta > 0
                            ? `${activePoint.detailLabel} · +${formatUsd(activePoint.delta)}`
                            : activePoint.detailLabel
                          : chartData.deltaLabel}
                      </span>
                    </div>

                    {chartMode === "projected" && (
                      <div
                        className="chart-presets"
                        aria-label="Weekly outgoing spend assumption"
                      >
                        {[100, 250, 500, 1000].map((amt) => (
                          <button
                            key={amt}
                            type="button"
                            className={
                              weeklySpendPreset === amt ? "active" : ""
                            }
                            onClick={() => setWeeklySpendPreset(amt)}
                          >
                            {amt >= 1000 ? "$1k/wk" : `$${amt}/wk`}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="chart-shell">
                    <div className="ylabels" aria-hidden="true">
                      <span>{formatUsdWhole(chartData.maxVal)}</span>
                      <span>{formatUsdWhole(chartData.maxVal / 2)}</span>
                      <span>$0</span>
                    </div>

                    <div className="chart-stage">
                      <div
                        ref={chartBoxRef}
                        className="chart-canvas"
                        onPointerMove={(e) => {
                          if (chartData.isEmpty || svgGeometry.pts.length === 0)
                            return;
                          const rect = e.currentTarget.getBoundingClientRect();
                          const relX = e.clientX - rect.left;
                          let nearestIdx = 0;
                          let minDist = Infinity;
                          svgGeometry.pts.forEach((pt, idx) => {
                            const dist = Math.abs(pt.x - relX);
                            if (dist < minDist) {
                              minDist = dist;
                              nearestIdx = idx;
                            }
                          });
                          setHoveredPointIdx(nearestIdx);
                        }}
                        onPointerLeave={() => setHoveredPointIdx(null)}
                      >
                        {activePoint && !chartData.isEmpty && (
                          <div
                            className="chart-floating-tip tnum"
                            style={{
                              left: `${Math.min(
                                Math.max(activePoint.x, 74),
                                Math.max(74, svgGeometry.W - 74)
                              )}px`,
                              top: `${Math.max(activePoint.y, 46)}px`,
                            }}
                          >
                            <div className="chart-floating-tip-row">
                              <b>{formatUsd(activePoint.value)}</b>
                              {activePoint.delta > 0 && (
                                <em>+{formatUsd(activePoint.delta)}</em>
                              )}
                            </div>
                            <span>{activePoint.detailLabel}</span>
                          </div>
                        )}

                        <svg
                          viewBox={`0 0 ${svgGeometry.W} ${svgGeometry.H}`}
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
                                offset="0%"
                                stopColor={
                                  chartMode === "projected"
                                    ? "#1a744b"
                                    : "#c85a3f"
                                }
                                stopOpacity={
                                  chartMode === "projected" ? "0.18" : "0.22"
                                }
                              />
                              <stop
                                offset="75%"
                                stopColor={
                                  chartMode === "projected"
                                    ? "#1a744b"
                                    : "#c85a3f"
                                }
                                stopOpacity="0.04"
                              />
                              <stop
                                offset="100%"
                                stopColor={
                                  chartMode === "projected"
                                    ? "#1a744b"
                                    : "#c85a3f"
                                }
                                stopOpacity="0"
                              />
                            </linearGradient>
                          </defs>

                          {svgGeometry.gridYs.map((y, idx) => (
                            <line
                              key={idx}
                              x1={0}
                              x2={svgGeometry.W}
                              y1={y}
                              y2={y}
                              className={
                                idx === svgGeometry.gridYs.length - 1
                                  ? "chart-baseline"
                                  : "chart-gridline"
                              }
                            />
                          ))}

                          {!chartData.isEmpty && (
                            <g key={chartMode} className="chart-series">
                              <path
                                className="chart-area"
                                d={svgGeometry.areaPath}
                              />
                              <path
                                className={`chart-line ${chartMode === "projected" ? "projected" : ""}`}
                                d={svgGeometry.linePath}
                              />

                              {activePoint && (
                                <line
                                  className="chart-crosshair"
                                  x1={activePoint.x}
                                  x2={activePoint.x}
                                  y1={svgGeometry.padTop}
                                  y2={svgGeometry.baseY}
                                />
                              )}

                              {svgGeometry.pts.map((pt, idx) => {
                                const isActive = hoveredPointIdx === idx;
                                const isLast =
                                  hoveredPointIdx === null &&
                                  idx === svgGeometry.pts.length - 1;
                                if (isActive || isLast) {
                                  return (
                                    <g key={`${pt.label}-${idx}`}>
                                      <circle
                                        className={`chart-dot-halo ${chartMode === "projected" ? "projected" : ""}`}
                                        cx={pt.x}
                                        cy={pt.y}
                                        r={isActive ? 10 : 8}
                                      />
                                      <circle
                                        className={`chart-dot-active ${chartMode === "projected" ? "projected" : ""}`}
                                        cx={pt.x}
                                        cy={pt.y}
                                        r={4.5}
                                      />
                                    </g>
                                  );
                                }
                                return (
                                  <circle
                                    key={`${pt.label}-${idx}`}
                                    className={`chart-dot ${chartMode === "projected" ? "projected" : ""}`}
                                    cx={pt.x}
                                    cy={pt.y}
                                    r={3}
                                  />
                                );
                              })}
                            </g>
                          )}
                        </svg>

                        {chartData.isEmpty && (
                          <div className="chart-empty-overlay">
                            <b>No saves recorded yet</b>
                            <p>
                              Your savings account starts at $0.00. Make a Send
                              &amp; Save transfer to watch your balance build
                              here—or preview your 12-week projection.
                            </p>
                            <div
                              style={{ display: "flex", gap: 8, marginTop: 4 }}
                            >
                              <Button
                                size="sm"
                                icon="send"
                                onClick={() => setPage("Send & Save")}
                              >
                                Send &amp; Save
                              </Button>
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
                      </div>

                      <div className="xlabels" aria-hidden="true">
                        {chartData.points.map((pt, idx) => (
                          <span
                            key={`${pt.label}-${idx}`}
                            style={{
                              color:
                                hoveredPointIdx === idx
                                  ? "var(--text-primary)"
                                  : undefined,
                              fontWeight:
                                hoveredPointIdx === idx ? 600 : undefined,
                            }}
                          >
                            {pt.label}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </Card>

                {mode === "Target" && targetAmount > 0 ? (
                  <Card className="goal-card">
                    <div className="card-head">
                      <div>
                        <h2>{goalName || "Savings Goal"}</h2>
                        <p>Target savings goal</p>
                      </div>
                      <span
                        className="tnum"
                        style={{
                          fontSize: 13,
                          fontWeight: 600,
                          color:
                            goalPct >= 100
                              ? "var(--success)"
                              : "var(--text-secondary)",
                        }}
                      >
                        {goalPct}%
                      </span>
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
                        <p>Available under your daily limit</p>
                      </div>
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
                      <h2>Recent Activity</h2>
                      <p>Latest confirmed savings and transfers</p>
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
                          No savings recorded yet. Make a Send &amp; Save
                          transfer to watch your balance grow automatically.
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
                      <p>Common savings tasks</p>
                    </div>
                  </div>
                  {[
                    ["Send & Save", "send", "Send & Save"],
                    ["Savings Rules & Limits", "shield", "Savings Rules"],
                    ["Ask AI Money Coach", "spark", "AI Coach"],
                    ["Withdraw Savings", "arrow", "Withdrawals"],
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
              <Card className="balance-hero">
                <div>
                  <span className="hero-label">
                    Total vault balance ·{" "}
                    <span
                      style={{
                        color: isPaused ? "#f29d93" : "#7dd9a8",
                        fontWeight: 600,
                      }}
                    >
                      {isPaused ? "Paused" : "Active"}
                    </span>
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
                <div className="balance-hero-aside">
                  <div className="vault-address">
                    <span>Savings Vault</span>
                    <b>{shortAddr(vault?.address.toBase58())}</b>
                    {vault && (
                      <button
                        type="button"
                        aria-label="Copy savings vault address"
                        onClick={() => {
                          navigator.clipboard.writeText(vault.address.toBase58());
                          pushToast(
                            "Copied",
                            "Savings vault address copied to clipboard.",
                            "info"
                          );
                        }}
                      >
                        <Icon name="copy" size={14} />
                      </button>
                    )}
                  </div>
                  {vault && (
                    <a
                      href={explorerAddrUrl(vault.address.toBase58())}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-hero"
                    >
                      <Icon name="external" size={14} /> View Vault on Explorer
                    </a>
                  )}
                </div>
              </Card>

              <Card className="plans-card">
                <div className="card-head">
                  <div>
                    <h2>Your Savings Plans</h2>
                    <p>
                      Create multiple flexible or target savings plans on this
                      wallet, or switch wallets anytime
                    </p>
                  </div>
                </div>

                {savingsPlans.length === 0 ? (
                  <div className="plans-empty">
                    <p>
                      No custom savings plans yet. Create a Flexible or Target
                      plan ($500 minimum) to organize your savings goals and
                      percentages.
                    </p>
                    <Button
                      size="sm"
                      icon="plus"
                      onClick={() => setPlanModalOpen(true)}
                    >
                      Create Savings Plan
                    </Button>
                  </div>
                ) : (
                  <div className="plans-grid">
                    {savingsPlans.map((plan) => {
                      const pct =
                        plan.mode === "Target" && plan.targetAmountUsd > 0
                          ? Math.min(
                              100,
                              Math.round(
                                (vaultBalanceUi / plan.targetAmountUsd) * 100
                              )
                            )
                          : 0;
                      const isCurrentRule =
                        Math.abs(savingsPct - plan.savingsRatePct) < 0.01 &&
                        activeCoin.symbol === plan.targetStablecoin;
                      return (
                        <div className="plan-tile" key={plan.id}>
                          <div className="plan-tile-top">
                            <div>
                              <b>{plan.title}</b>
                              <small>
                                {plan.mode} · {plan.savingsRatePct}% into{" "}
                                {plan.targetStablecoin}
                              </small>
                            </div>
                            <span className="plan-rate tnum">
                              {plan.savingsRatePct}%
                            </span>
                          </div>

                          {plan.mode === "Target" &&
                          plan.targetAmountUsd >= 500 ? (
                            <div className="plan-progress">
                              <div className="plan-progress-meta tnum">
                                <span>
                                  {formatUsd(vaultBalanceUi)} /{" "}
                                  {formatUsdWhole(plan.targetAmountUsd)}
                                </span>
                                <b>{pct}%</b>
                              </div>
                              <Progress value={pct} tone="success" />
                            </div>
                          ) : (
                            <p className="plan-flex-note">
                              Flexible withdrawals anytime under your daily
                              limit.
                            </p>
                          )}

                          <div className="plan-tile-actions">
                            <Button
                              variant={isCurrentRule ? "secondary" : "primary"}
                              size="sm"
                              disabled={txBusy || !vault || isCurrentRule}
                              onClick={() => void handleApplyPlanRule(plan)}
                            >
                              {isCurrentRule ? "Active Rule" : "Activate Rule"}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => void handleDeletePlan(plan)}
                            >
                              Remove
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>

              <Card>
                <div className="card-head">
                  <div>
                    <h2>Savings Account Details</h2>
                    <p>Live settings and limits for your savings account</p>
                  </div>
                </div>
                <dl className="info-list">
                  <div>
                    <dt>Savings currency</dt>
                    <dd>{activeCoin.symbol}</dd>
                  </div>
                  <div>
                    <dt>Auto-save allowance</dt>
                    <dd className="tnum">
                      {formatUsd(delegatedUi)} {activeCoin.symbol}
                    </dd>
                  </div>
                  <div>
                    <dt>Daily spending limit</dt>
                    <dd className="tnum">
                      {dailyLimitUi > 0
                        ? `${formatUsd(dailyLimitUi)} ${activeCoin.symbol}`
                        : "Unlimited"}
                    </dd>
                  </div>
                  <div>
                    <dt>Savings account address</dt>
                    <dd className="mono">
                      {shortAddr(summary?.vaultTokenAccount?.toBase58())}
                    </dd>
                  </div>
                </dl>
              </Card>
            </>
          )}

          {/* 3. SEND & SAVE */}
          {page === "Send & Save" && (
            <>
              <div className="send-layout">
                <Card>
                  <div className="card-head">
                    <div>
                      <h2>Send {sendSymbol}</h2>
                      <p>
                        {sendAsset === "SOL"
                          ? `Sends SOL and converts ${savingsPct}% into ${activeCoin.symbol} savings`
                          : "Automatically splits your transfer between recipient and savings"}
                      </p>
                    </div>
                    <div
                      className="tabs"
                      role="tablist"
                      aria-label="Choose currency to send"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={sendAsset === "STABLE"}
                        className={sendAsset === "STABLE" ? "active" : ""}
                        onClick={() => {
                          setSendAsset("STABLE");
                          setSendSim(null);
                        }}
                      >
                        {activeCoin.symbol}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={sendAsset === "SOL"}
                        className={sendAsset === "SOL" ? "active" : ""}
                        onClick={() => {
                          setSendAsset("SOL");
                          setSendSim(null);
                        }}
                      >
                        SOL
                      </button>
                    </div>
                  </div>

                  <div
                    className="tnum"
                    style={{
                      marginTop: 12,
                      fontSize: 12.5,
                      color: "var(--text-secondary)",
                    }}
                  >
                    Available balance:{" "}
                    <b style={{ color: "var(--text-primary)" }}>
                      {sendAsset === "SOL"
                        ? `${solBalance.toFixed(4)} SOL`
                        : `${formatUsd(ownerBalanceUi)} ${activeCoin.symbol}`}
                    </b>
                    {sendAsset === "SOL" && solPriceUsd
                      ? ` (~${formatUsd(solBalance * solPriceUsd)})`
                      : ""}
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
                        Saved Recipients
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
                    Recipient wallet address (leave blank to send to yourself)
                    <input
                      name="recipient"
                      autoComplete="off"
                      spellCheck={false}
                      value={sendRecipient}
                      onChange={(e) => setSendRecipient(e.target.value)}
                      placeholder={
                        publicKey?.toBase58() ?? "Enter wallet address…"
                      }
                    />
                  </label>

                  <label className="ulysses-field">
                    Amount to send ({sendSymbol})
                    <div className="amount-input">
                      {sendAsset === "STABLE" && <span>$</span>}
                      <input
                        name="sendAmount"
                        type="number"
                        inputMode="decimal"
                        step={sendAsset === "SOL" ? "0.1" : "1"}
                        min="0"
                        placeholder="0.00"
                        value={sendAmount}
                        onChange={(e) => {
                          setSendAmount(e.target.value);
                          setSendSim(null);
                        }}
                      />
                      <b>{sendSymbol}</b>
                    </div>
                  </label>

                  {sendSim && (
                    <div
                      role="status"
                      className={`notice ${sendSim.safeToSign ? "success-notice" : "error-notice"}`}
                      style={{ marginTop: 16 }}
                    >
                      <Icon name={sendSim.safeToSign ? "check" : "shield"} />
                      <div>
                        <b>
                          {sendSim.safeToSign
                            ? "Ready to Send"
                            : "Blocked by Your Limits"}
                        </b>
                        <p>{sendSim.summary}</p>
                      </div>
                    </div>
                  )}

                  <div className="card-actions-end">
                    <Button
                      icon="send"
                      disabled={txBusy || !vault || splitTotalNum <= 0}
                      onClick={handleSplitSend}
                    >
                      {txBusy
                        ? "Confirming…"
                        : sendAsset === "SOL"
                          ? "Send SOL & Save"
                          : "Send & Save"}
                    </Button>
                  </div>
                </Card>

                <Card>
                  <div className="card-head">
                    <div>
                      <h2>Transfer Summary</h2>
                      <p>Live breakdown of this payment</p>
                    </div>
                  </div>

                  <div className="split-bar" aria-hidden="true">
                    <div
                      className="split-bar-send"
                      style={{ width: `${Math.max(0, 100 - savingsPct)}%` }}
                    />
                    <div
                      className="split-bar-save"
                      style={{ width: `${Math.min(100, savingsPct)}%` }}
                    />
                  </div>
                  <div className="split-legend tnum">
                    <span>Recipient: {100 - savingsPct}%</span>
                    <span style={{ color: "var(--success)", fontWeight: 600 }}>
                      Your savings: {savingsPct}%
                    </span>
                  </div>

                  <dl className="info-list">
                    <div>
                      <dt>Total from wallet</dt>
                      <dd className="tnum">
                        {sendAsset === "SOL"
                          ? `${splitTotalNum.toFixed(4)} SOL${solPriceUsd ? ` (~${formatUsd(solTotalUsd)})` : ""}`
                          : `${formatUsd(splitTotalNum)} ${activeCoin.symbol}`}
                      </dd>
                    </div>
                    <div>
                      <dt>Recipient receives</dt>
                      <dd className="tnum">
                        {sendAsset === "SOL"
                          ? `${splitNetNum.toFixed(4)} SOL`
                          : `${formatUsd(splitNetNum)} ${activeCoin.symbol}`}
                      </dd>
                    </div>
                    <div>
                      <dt>
                        {sendAsset === "SOL"
                          ? `Converted & saved (${splitSavedNum.toFixed(4)} SOL)`
                          : "Added to savings"}
                      </dt>
                      <dd
                        className="tnum"
                        style={{ color: "var(--success)", fontWeight: 700 }}
                      >
                        {sendAsset === "SOL"
                          ? `+${formatUsd(solSavedUsd)} ${activeCoin.symbol}`
                          : `+${formatUsd(splitSavedNum)} ${activeCoin.symbol}`}
                      </dd>
                    </div>
                    {sendAsset === "SOL" ? (
                      <div>
                        <dt>Live conversion rate</dt>
                        <dd className="tnum">
                          {solPriceUsd
                            ? `1 SOL = ${formatUsd(solPriceUsd)}${solPriceSource?.startsWith("jupiter") ? " (Jupiter)" : ""}`
                            : "Loading rate…"}
                        </dd>
                      </div>
                    ) : (
                      <div>
                        <dt>Daily limit used</dt>
                        <dd className="tnum">
                          {formatUsd(spentTodayUi)} /{" "}
                          {dailyLimitUi > 0 ? formatUsd(dailyLimitUi) : "Unlimited"}
                        </dd>
                      </div>
                    )}
                  </dl>

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginTop: 14,
                      fontSize: 12,
                      color: "var(--text-secondary)",
                    }}
                  >
                    <span>Protected by your daily spending limit</span>
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => setPage("Savings Rules")}
                    >
                      Edit rules
                    </button>
                  </div>
                </Card>
              </div>
            </>
          )}

          {/* 4. TRANSACTIONS */}
          {page === "Transactions" && (
            <>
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
                        ["confirmed", `Completed (${confirmedCount})`],
                        ["failed", `Failed (${failedCount})`],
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
                        <th>Saved</th>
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
                              ? "No savings transactions recorded yet."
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
                            <td
                              className="tnum"
                              style={{
                                fontWeight: t.contribution.startsWith("+")
                                  ? 600
                                  : 500,
                                color: t.contribution.startsWith("+")
                                  ? "var(--success)"
                                  : t.contribution === "—"
                                    ? "var(--text-muted)"
                                    : "var(--text-primary)",
                              }}
                            >
                              {t.contribution}
                            </td>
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
              <Card className="rule-summary">
                <div>
                  <span>Active savings rule</span>
                  <h2>
                    Save {savingsPct}% of every transaction into{" "}
                    {activeCoin.symbol}
                  </h2>
                  <p>
                    Daily spending limit:{" "}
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
                  Edit Rate &amp; Limit
                </Button>
              </Card>

              <div className="two-col">
                <Card>
                  <div className="card-head">
                    <div>
                      <h2>Savings Currency</h2>
                      <p>Choose which stablecoin your savings are held in</p>
                    </div>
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
                        {coin.symbol}
                      </button>
                    ))}
                  </div>
                </Card>

                <Card>
                  <div className="card-head">
                    <div>
                      <h2>Auto-Save Allowance</h2>
                      <p>Maximum amount that can be auto-saved automatically</p>
                    </div>
                    <span
                      className="tnum"
                      style={{
                        fontSize: 12.5,
                        fontWeight: 600,
                        color:
                          delegatedUi > 0
                            ? "var(--success)"
                            : "var(--text-secondary)",
                      }}
                    >
                      {formatUsd(delegatedUi)} remaining
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
                    <input
                      aria-label="Auto-save allowance amount"
                      className="field-input tnum"
                      type="number"
                      inputMode="decimal"
                      min="1"
                      placeholder="Enter allowance…"
                      value={delegateCapInput}
                      onChange={(e) => setDelegateCapInput(e.target.value)}
                      style={{ flex: 1 }}
                    />
                    <Button
                      disabled={
                        txBusy || !vault || (Number(delegateCapInput) || 0) <= 0
                      }
                      onClick={handleApproveDelegate}
                    >
                      Approve Limit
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
                    <h2>Saved Recipients</h2>
                    <p>Trusted wallet addresses for quick transfers</p>
                  </div>
                  <span
                    className="tnum"
                    style={{
                      fontSize: 12.5,
                      fontWeight: 600,
                      color: "var(--text-secondary)",
                    }}
                  >
                    {allowlist.length} saved
                  </span>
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
                    placeholder="Recipient label"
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
              <div className="two-col">
                <Card>
                  <span className="big-icon" aria-hidden="true">
                    <Icon name="vault" size={20} />
                  </span>
                  <p
                    style={{
                      fontSize: 12.5,
                      fontWeight: 600,
                      color: isPaused ? "var(--danger)" : "var(--success)",
                    }}
                  >
                    {isPaused
                      ? "Paused · Withdrawals Blocked"
                      : `${mode} Savings · Available`}
                  </p>
                  <h2
                    className="tnum"
                    style={{ fontSize: "1.6rem", marginTop: 14 }}
                  >
                    {formatUsd(vaultBalanceUi)} {activeCoin.symbol}
                  </h2>
                  <p style={{ marginTop: 6 }}>
                    Remaining daily limit:{" "}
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
                      <h2>Withdraw Funds</h2>
                      <p>Checks your daily limit before asking to confirm</p>
                    </div>
                  </div>

                  <label className="ulysses-field">
                    Destination wallet (leave blank for your connected wallet)
                    <input
                      name="withdrawDest"
                      autoComplete="off"
                      spellCheck={false}
                      value={withdrawDest}
                      onChange={(e) => setWithdrawDest(e.target.value)}
                      placeholder={publicKey?.toBase58() ?? "Wallet address…"}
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
                        placeholder="0.00"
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
                            ? "Ready to Withdraw"
                            : "Blocked by Your Limits"}
                        </b>
                        <p>{withdrawSim.summary}</p>
                      </div>
                    </div>
                  )}

                  <div className="card-actions-end">
                    <Button
                      icon="arrow"
                      disabled={
                        txBusy || !vault || (Number(withdrawAmount) || 0) <= 0
                      }
                      onClick={() => handleWithdraw()}
                    >
                      {txBusy ? "Confirming…" : "Withdraw Funds"}
                    </Button>
                  </div>
                </Card>
              </div>
            </>
          )}

          {/* 7. AI MONEY COACH */}
          {page === "AI Coach" && (
            <>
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
                    {coachMessages.length === 0 && !coachLoading && (
                      <div
                        style={{
                          padding: "28px 16px",
                          textAlign: "center",
                          color: "var(--text-muted)",
                          fontSize: 13,
                        }}
                      >
                        Ask a question about your savings balance, rules, or
                        spending limits to get started.
                      </div>
                    )}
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
                              onClick={() => void onDisconnectWallet()}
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
                      <div className="permission">
                        <div>
                          <b>Helius Background Auto-Save</b>
                          <p>
                            {webhookStatus?.connected && webhookStatus.watching
                              ? "Webhook is watching your Devnet wallet for outgoing transfers."
                              : "Enroll your wallet so external transfers trigger auto-save."}
                          </p>
                        </div>
                        <div style={{ display: "flex", gap: 8 }}>
                          {webhookStatus?.connected && !webhookStatus.watching ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={webhookBusy || !publicKey}
                              onClick={handleRegisterWebhook}
                            >
                              {webhookBusy ? "Enrolling…" : "Watch Wallet"}
                            </Button>
                          ) : (
                            <Status tone="green">Watching</Status>
                          )}
                          {DEFAULT_SWEEPER_PUBKEY &&
                            vault &&
                            !vault.sweeperAuthority.equals(
                              DEFAULT_SWEEPER_PUBKEY
                            ) && (
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={txBusy}
                                onClick={handleAuthorizeRelayer}
                              >
                                {txBusy ? "Authorizing…" : "Authorize Relayer"}
                              </Button>
                            )}
                        </div>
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
          </div>
        </main>
      </div>

      {/* Create New Savings Plan Modal */}
      {planModalOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-plan-title"
          onMouseDown={() => setPlanModalOpen(false)}
        >
          <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="modal-close"
              aria-label="Close dialog"
              onClick={() => setPlanModalOpen(false)}
            >
              <Icon name="close" size={15} />
            </button>
            <div className="modal-header-row">
              <span className="iconbox" aria-hidden="true">
                <Icon name="target" size={17} />
              </span>
              <div>
                <h2 id="create-plan-title">New Savings Plan</h2>
                <p>
                  Add another savings goal or rate on this wallet, or switch to
                  a different wallet.
                </p>
              </div>
            </div>

            <div className="tabs" role="tablist" style={{ width: "100%" }}>
              <button
                type="button"
                role="tab"
                style={{ flex: 1 }}
                aria-selected={newPlanMode === "Target"}
                className={newPlanMode === "Target" ? "active" : ""}
                onClick={() => setNewPlanMode("Target")}
              >
                Target Savings
              </button>
              <button
                type="button"
                role="tab"
                style={{ flex: 1 }}
                aria-selected={newPlanMode === "Flexible"}
                className={newPlanMode === "Flexible" ? "active" : ""}
                onClick={() => setNewPlanMode("Flexible")}
              >
                Flexible Savings
              </button>
            </div>

            <label className="ulysses-field">
              Plan name
              <input
                placeholder="e.g. Travel Fund, Emergency Reserve"
                value={newPlanTitle}
                onChange={(e) => setNewPlanTitle(e.target.value)}
              />
            </label>

            {newPlanMode === "Target" && (
              <label className="ulysses-field">
                Target amount ({newPlanCoin})
                <div className="amount-input">
                  <span>$</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="500"
                    placeholder="500.00"
                    value={newPlanTarget}
                    onChange={(e) => setNewPlanTarget(e.target.value)}
                  />
                  <b>{newPlanCoin}</b>
                </div>
                <small
                  className="modal-hint"
                  style={
                    newPlanTarget !== "" && Number(newPlanTarget) < 500
                      ? { color: "var(--danger)" }
                      : undefined
                  }
                >
                  Minimum target is $500.
                </small>
              </label>
            )}

            <div className="modal-rate-box" style={{ marginTop: 14 }}>
              <div className="modal-rate-head">
                <span>Savings percentage</span>
                <strong className="tnum">{newPlanRate}%</strong>
              </div>
              <div className="modal-rate-presets">
                {[5, 10, 15, 20, 25].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    className={newPlanRate === pct ? "active" : ""}
                    onClick={() => setNewPlanRate(pct)}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
              <input
                aria-label="Plan savings percentage"
                className="modal-range"
                type="range"
                min={1}
                max={50}
                value={newPlanRate}
                onChange={(e) => setNewPlanRate(Number(e.target.value))}
              />
            </div>

            <div style={{ marginTop: 14 }}>
              <small
                style={{
                  display: "block",
                  fontSize: 12,
                  fontWeight: 600,
                  color: "var(--text-secondary)",
                  marginBottom: 8,
                }}
              >
                Savings currency
              </small>
              <div className="chips">
                {(["USDC", "USDT", "PYUSD"] as const).map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    className={newPlanCoin === sym ? "active" : ""}
                    onClick={() => setNewPlanCoin(sym)}
                  >
                    <Icon name="check" size={13} />
                    {sym}
                  </button>
                ))}
              </div>
            </div>

            <div
              className="modal-actions"
              style={{ justifyContent: "space-between", alignItems: "center" }}
            >
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  setPlanModalOpen(false);
                  setVisible(true);
                }}
              >
                Use another wallet
              </button>
              <div style={{ display: "flex", gap: 8 }}>
                <Button
                  variant="secondary"
                  onClick={() => setPlanModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  disabled={
                    planBusy ||
                    !newPlanTitle.trim() ||
                    (newPlanMode === "Target" &&
                      (Number(newPlanTarget) || 0) < 500)
                  }
                  onClick={() => void handleCreatePlan()}
                >
                  {planBusy ? "Saving…" : "Create Plan"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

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
            <div className="modal-header-row">
              <span className="iconbox" aria-hidden="true">
                <Icon name="sliders" size={17} />
              </span>
              <div>
                <h2 id="edit-rules-title">Savings Rate &amp; Daily Limit</h2>
                <p>Choose your auto-save percentage and daily spending cap.</p>
              </div>
            </div>

            <div className="modal-rate-box">
              <div className="modal-rate-head">
                <span>Savings percentage</span>
                <strong className="tnum">{editRatePct}%</strong>
              </div>
              <div className="modal-rate-presets" role="group" aria-label="Quick rate presets">
                {[5, 10, 15, 20, 25].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    className={editRatePct === pct ? "active" : ""}
                    onClick={() => setEditRatePct(pct)}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
              <input
                aria-label="Savings percentage"
                className="modal-range"
                type="range"
                min={1}
                max={50}
                value={editRatePct}
                onChange={(e) => setEditRatePct(Number(e.target.value))}
              />
              <div className="modal-range-bounds tnum">
                <span>1%</span>
                <span>50% max</span>
              </div>
            </div>

            <label className="ulysses-field">
              Daily spending limit ({activeCoin.symbol})
              <div className="amount-input">
                <span>$</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  placeholder="0 (Unlimited)"
                  value={editDailyCap}
                  onChange={(e) => setEditDailyCap(e.target.value)}
                />
                <b>{activeCoin.symbol}</b>
              </div>
              <small className="modal-hint">
                Leave at 0 or blank for no daily spending limit.
              </small>
            </label>

            <div className="modal-actions">
              <Button
                variant="secondary"
                onClick={() => setRateModalOpen(false)}
              >
                Cancel
              </Button>
              <Button disabled={txBusy} onClick={() => handleSaveRules()}>
                {txBusy ? "Saving…" : "Save Changes"}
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

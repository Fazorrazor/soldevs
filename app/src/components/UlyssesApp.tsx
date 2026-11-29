"use client";

import { useEffect, useRef, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { fetchVaultConfig } from "@/lib/solana/client";
import {
  UlyssesOnboarding,
  type OnboardingResult,
  type SavingsMode,
} from "./UlyssesOnboarding";
import { UlyssesDashboard } from "./UlyssesDashboard";

const VIEW_STORAGE_KEY = "ulysses:active-view";
const PAGE_STORAGE_KEY = "ulysses:active-page";

export function UlyssesApp() {
  const { connection } = useConnection();
  const { publicKey, connected, connecting, disconnect } = useWallet();

  // `null` while resolving initial client view so returning dashboard users never see an onboarding flash
  const [view, setView] = useState<"onboarding" | "dashboard" | null>(null);
  const [onboardingStep, setOnboardingStep] = useState<number>(0);
  const [mode, setMode] = useState<SavingsMode>("Flexible");
  const [goalName, setGoalName] = useState("");
  const [targetAmount, setTargetAmount] = useState(0);
  const wasConnectedRef = useRef(false);

  // Resolve initial view synchronously on client mount from persisted session
  useEffect(() => {
    try {
      const savedView = window.localStorage.getItem(VIEW_STORAGE_KEY);
      if (savedView === "dashboard") {
        setView("dashboard");
        return;
      }
      const hasRememberedWallet = Boolean(
        window.localStorage.getItem("walletName")
      );
      if (!hasRememberedWallet) {
        setView("onboarding");
      }
    } catch {
      setView("onboarding");
    }
  }, []);

  // Track active wallet state: auto-enter dashboard for returning vault owners,
  // and immediately return to Connect Wallet if the user disconnects externally
  useEffect(() => {
    let active = true;
    async function syncWalletSession() {
      if (connecting) return;

      if (connected && publicKey) {
        wasConnectedRef.current = true;
        const existing = await fetchVaultConfig(connection, publicKey).catch(
          () => null
        );
        if (!active) return;

        if (existing) {
          try {
            window.localStorage.setItem(VIEW_STORAGE_KEY, "dashboard");
          } catch {
            // Ignore storage errors
          }
          setView("dashboard");
        } else {
          setView((prev) => prev ?? "onboarding");
        }
        return;
      }

      // Wallet was connected and has now disconnected (e.g., from Phantom extension)
      if (wasConnectedRef.current) {
        wasConnectedRef.current = false;
        try {
          window.localStorage.removeItem(VIEW_STORAGE_KEY);
          window.sessionStorage.removeItem(PAGE_STORAGE_KEY);
        } catch {
          // Ignore storage errors
        }
        setOnboardingStep(0);
        setView("onboarding");
        return;
      }

      setView((prev) => prev ?? "onboarding");
    }
    void syncWalletSession();
    return () => {
      active = false;
    };
  }, [connection, connected, connecting, publicKey]);

  const handleOnboardingComplete = (result: OnboardingResult) => {
    setMode(result.mode);
    setGoalName(result.goalName);
    setTargetAmount(result.targetAmount);
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, "dashboard");
    } catch {
      // Ignore storage errors
    }
    setView("dashboard");
  };

  const handleOpenOnboarding = () => {
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, "onboarding");
    } catch {
      // Ignore storage errors
    }
    setOnboardingStep(0);
    setView("onboarding");
  };

  const handleDisconnectWallet = async () => {
    wasConnectedRef.current = false;
    try {
      window.localStorage.removeItem(VIEW_STORAGE_KEY);
      window.sessionStorage.removeItem(PAGE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    // Switch UI immediately back to the welcome screen (Get started / Connect Wallet)
    setOnboardingStep(0);
    setView("onboarding");
    try {
      await disconnect();
    } catch {
      // Wallet already disconnected
    }
  };

  if (view === null) {
    return (
      <div
        style={{
          minHeight: "100dvh",
          background: "var(--bg-canvas)",
        }}
        aria-busy="true"
      />
    );
  }

  if (view === "dashboard") {
    return (
      <UlyssesDashboard
        initialMode={mode}
        initialGoalName={goalName}
        initialTargetAmount={targetAmount}
        onOpenOnboarding={handleOpenOnboarding}
        onDisconnectWallet={handleDisconnectWallet}
      />
    );
  }

  return (
    <UlyssesOnboarding
      initialStep={onboardingStep}
      onComplete={handleOnboardingComplete}
    />
  );
}

"use client";

import { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { fetchVaultConfig } from "@/lib/solana/client";
import {
  UlyssesOnboarding,
  type OnboardingResult,
  type SavingsMode,
} from "./UlyssesOnboarding";
import { UlyssesDashboard } from "./UlyssesDashboard";

const VIEW_STORAGE_KEY = "ulysses:active-view";

export function UlyssesApp() {
  const { connection } = useConnection();
  const { publicKey, connected, connecting } = useWallet();

  // `null` while resolving initial client view so returning dashboard users never see an onboarding flash
  const [view, setView] = useState<"onboarding" | "dashboard" | null>(null);
  const [mode, setMode] = useState<SavingsMode>("Flexible");
  const [goalName, setGoalName] = useState("");
  const [targetAmount, setTargetAmount] = useState(0);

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

  // Once wallet adapter finishes auto-connecting, check for an existing live VaultConfig PDA
  useEffect(() => {
    let active = true;
    async function checkExistingVault() {
      if (connecting) return;

      if (!connected || !publicKey) {
        setView((prev) => prev ?? "onboarding");
        return;
      }

      const existing = await fetchVaultConfig(connection, publicKey).catch(
        () => null
      );
      if (!active) return;

      if (existing) {
        try {
          window.localStorage.setItem(VIEW_STORAGE_KEY, "dashboard");
        } catch {
          // Ignore storage quota errors
        }
        setView("dashboard");
      } else {
        setView((prev) => prev ?? "onboarding");
      }
    }
    void checkExistingVault();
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
    setView("onboarding");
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
      />
    );
  }

  return <UlyssesOnboarding onComplete={handleOnboardingComplete} />;
}

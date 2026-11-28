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

export function UlyssesApp() {
  const { connection } = useConnection();
  const { publicKey, connected } = useWallet();

  const [view, setView] = useState<"onboarding" | "dashboard">("onboarding");
  const [mode, setMode] = useState<SavingsMode>("Target");
  const [goalName, setGoalName] = useState("Emergency fund");
  const [targetAmount, setTargetAmount] = useState(5000);

  // If a returning user connects a wallet that already has a live VaultConfig PDA, open Dashboard
  useEffect(() => {
    let active = true;
    async function checkExistingVault() {
      if (!connected || !publicKey) return;
      const existing = await fetchVaultConfig(connection, publicKey);
      if (active && existing) {
        setView("dashboard");
      }
    }
    checkExistingVault();
    return () => {
      active = false;
    };
  }, [connection, connected, publicKey]);

  const handleOnboardingComplete = (result: OnboardingResult) => {
    setMode(result.mode);
    setGoalName(result.goalName);
    setTargetAmount(result.targetAmount);
    setView("dashboard");
  };

  if (view === "dashboard") {
    return (
      <UlyssesDashboard
        initialMode={mode}
        initialGoalName={goalName}
        initialTargetAmount={targetAmount}
        onOpenOnboarding={() => setView("onboarding")}
      />
    );
  }

  return <UlyssesOnboarding onComplete={handleOnboardingComplete} />;
}

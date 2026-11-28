import { Keypair } from "@solana/web3.js";
import fs from "fs";
import os from "os";
import path from "path";

/**
 * Loads the Devnet sweeper / mint-authority keypair from `SWEEPER_PRIVATE_KEY`
 * (JSON byte array or base64 64-byte secret) or local Solana CLI keypair paths.
 */
export function loadOptionalSweeperKeypair(): Keypair | null {
  const envKey = process.env.SWEEPER_PRIVATE_KEY?.trim();
  if (envKey) {
    try {
      if (envKey.startsWith("[")) {
        return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(envKey)));
      }
      const buf = Buffer.from(envKey, "base64");
      if (buf.length === 64) {
        return Keypair.fromSecretKey(Uint8Array.from(buf));
      }
    } catch {
      return null;
    }
  }

  const candidatePaths = [
    process.env.SOLANA_KEYPAIR_PATH,
    path.join(os.homedir(), ".config", "solana", "id.json"),
    "\\\\wsl.localhost\\Ubuntu\\home\\fazorrazor\\.config\\solana\\id.json",
  ].filter(Boolean) as string[];

  for (const filePath of candidatePaths) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = JSON.parse(fs.readFileSync(filePath, "utf-8")) as number[];
        return Keypair.fromSecretKey(Uint8Array.from(raw));
      }
    } catch {
      // Try next candidate
    }
  }

  return null;
}

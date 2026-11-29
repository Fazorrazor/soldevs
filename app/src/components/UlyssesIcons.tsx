"use client";

import type { ReactNode } from "react";

const ICON_PATHS: Record<string, string> = {
  grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  vault: "M4 7h16v13H4zM7 7V4h10v3M8 13h8M12 10v6",
  swap: "M7 7h12m0 0-3-3m3 3-3 3M17 17H5m0 0 3 3m-3-3 3-3",
  send: "M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z",
  sliders: "M4 7h5m4 0h7M9 4v6M4 17h9m4 0h3M17 14v6",
  arrow: "M12 4v13m0 0 5-5m-5 5-5-5M5 20h14",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 7h18s-3 0-3-7M10 19h4",
  settings:
    "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M19 13.5l2-1.5-2-1.5-.5-2.2.8-2.4-2.4-1.2-1.8 1.6L13 5.5 12 3l-1 2.5-2.1.8-1.8-1.6-2.4 1.2.8 2.4L5 10.5 3 12l2 1.5.5 2.2-.8 2.4 2.4 1.2 1.8-1.6 2.1.8 1 2.5 1-2.5 2.1-.8 1.8 1.6 2.4-1.2-.8-2.4z",
  shield: "M12 3l8 3v5c0 5-3.4 8.3-8 10-4.6-1.7-8-5-8-10V6z",
  spark: "M12 3l1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7z",
  search: "M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14m5-2 4 4",
  chevron: "m8 10 4 4 4-4",
  chevrons: "m8 9 4-4 4 4M16 15l-4 4-4-4",
  close: "M6 6l12 12M18 6 6 18",
  menu: "M4 6h16M4 12h16M4 18h16",
  check: "m5 12 4 4L19 6",
  copy: "M8 8h11v11H8zM5 16H4V5h11v1",
  external: "M14 5h5v5M19 5l-9 9M18 13v6H5V6h6",
  wallet: "M3 7h18v13H3zM3 7l3-3h12v3m-1 6h4",
  target:
    "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18m0-5a4 4 0 1 0 0-8 4 4 0 0 0 0 8m0-4h.01",
  back: "M19 12H5m5-5-5 5 5 5",
  forward: "M5 12h14m-5-5 5 5-5 5",
  user: "M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21a8 8 0 0 1 16 0",
  info: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20m0-11v6m0-10v.1",
  refresh: "M21 12a9 9 0 1 1-2.64-6.36L21 8M21 3v5h-5",
  plus: "M12 5v14M5 12h14",
  expand: "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7",
  sidebar:
    "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 3v18",
};

const usdFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const usdWholeFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

export function formatUsd(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return usdFormatter.format(safe);
}

export function formatUsdWhole(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return usdWholeFormatter.format(Math.round(safe));
}

export function Icon({
  name,
  size = 16,
  className,
}: {
  name: string;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={ICON_PATHS[name] || ICON_PATHS.info} />
    </svg>
  );
}

export function BrandMark() {
  return (
    <span className="brandmark" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

export function Button({
  children,
  variant = "primary",
  size = "md",
  onClick,
  icon,
  disabled = false,
  type = "button",
  ariaLabel,
  className = "",
}: {
  children?: ReactNode;
  variant?: "primary" | "secondary" | "danger" | "ghost" | "disabled";
  size?: "sm" | "md";
  onClick?: () => void;
  icon?: string;
  disabled?: boolean;
  type?: "button" | "submit";
  ariaLabel?: string;
  className?: string;
}) {
  const sizeClass = size === "sm" ? "btn-sm" : "";
  return (
    <button
      type={type}
      className={`btn ${disabled ? "disabled" : variant} ${sizeClass} ${className}`.trim()}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
    >
      {icon && <Icon name={icon} size={size === "sm" ? 14 : 15} />}
      {children}
    </button>
  );
}

export function Status({
  children,
  tone = "green",
}: {
  children: ReactNode;
  tone?: "green" | "accent" | "orange" | "blue" | "gray" | "red";
}) {
  return (
    <span className={`status ${tone}`}>
      <i aria-hidden="true" />
      {children}
    </span>
  );
}

export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <section className={`card ${className}`.trim()}>{children}</section>;
}

export function Metric({
  label,
  value,
  meta,
  icon,
  variant = "default",
  progress,
  progressTone = "accent",
  action,
  loading = false,
}: {
  label: string;
  value: string;
  meta: ReactNode;
  icon: string;
  variant?: "default" | "hero";
  progress?: number;
  progressTone?: "accent" | "warning" | "danger" | "success";
  action?: ReactNode;
  loading?: boolean;
}) {
  return (
    <Card className={`metric ${variant === "hero" ? "metric--hero" : ""}`}>
      <div className="metric-top">
        <span>{label}</span>
        {action ?? (
          <span className="iconbox" aria-hidden="true">
            <Icon name={icon} size={15} />
          </span>
        )}
      </div>
      {loading ? (
        <div className="skeleton skeleton-value" aria-hidden="true" />
      ) : (
        <strong className="tnum">{value}</strong>
      )}
      {typeof progress === "number" && (
        <div className="metric-bar">
          <Progress value={progress} tone={progressTone} compact />
        </div>
      )}
      <small>{meta}</small>
    </Card>
  );
}

export function Progress({
  value = 0,
  tone = "accent",
  compact = false,
}: {
  value?: number;
  tone?: "accent" | "warning" | "danger" | "success";
  compact?: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div
      className={`progress ${compact ? "progress--compact" : ""}`}
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <span className={`tone-${tone}`} style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function shortAddr(address: string | null | undefined): string {
  if (!address) return "—";
  if (address.length <= 12) return address;
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

export function explorerTxUrl(signature: string): string {
  return `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
}

export function explorerAddrUrl(address: string): string {
  return `https://explorer.solana.com/address/${address}?cluster=devnet`;
}

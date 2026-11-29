"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Icon, formatUsd, formatUsdWhole } from "./UlyssesIcons";

export interface SavingsChartPoint {
  label: string;
  detailLabel: string;
  value: number;
  delta: number;
}

interface ExpandedSavingsChartModalProps {
  open: boolean;
  onClose: () => void;
  chartMode: "live" | "projected";
  onChangeChartMode: (mode: "live" | "projected") => void;
  weeklySpendPreset: number;
  onChangeWeeklySpendPreset: (amount: number) => void;
  points: SavingsChartPoint[];
  maxVal: number;
  isEmpty: boolean;
  headlineValue: number;
  deltaLabel: string;
  coinSymbol: string;
  savingsPct: number;
  vaultBalanceUi: number;
  confirmedSaves: number;
  dailyLimitUi: number;
}

interface TangentSegment {
  x0: number;
  y0: number;
  cx1: number;
  cy1: number;
  cx2: number;
  cy2: number;
  x1: number;
  y1: number;
}

function buildMonotoneSegments(pts: { x: number; y: number }[]): {
  linePath: string;
  segments: TangentSegment[];
} {
  const n = pts.length;
  if (n === 0) return { linePath: "", segments: [] };
  if (n === 1) return { linePath: `M ${pts[0].x} ${pts[0].y}`, segments: [] };

  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const d = Math.max(1e-3, pts[i + 1].x - pts[i].x);
    dx.push(d);
    slope.push((pts[i + 1].y - pts[i].y) / d);
  }

  const m: number[] = new Array(n).fill(0);
  m[0] = slope[0];
  m[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) {
    m[i] =
      slope[i - 1] * slope[i] <= 0
        ? 0
        : (slope[i - 1] + slope[i]) / 2;
  }

  const segments: TangentSegment[] = [];
  let linePath = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const segDx = dx[i] / 3;
    const cx1 = pts[i].x + segDx;
    const cy1 = pts[i].y + m[i] * segDx;
    const cx2 = pts[i + 1].x - segDx;
    const cy2 = pts[i + 1].y - m[i + 1] * segDx;
    segments.push({
      x0: pts[i].x,
      y0: pts[i].y,
      cx1,
      cy1,
      cx2,
      cy2,
      x1: pts[i + 1].x,
      y1: pts[i + 1].y,
    });
    linePath += ` C ${cx1.toFixed(2)} ${cy1.toFixed(2)}, ${cx2.toFixed(2)} ${cy2.toFixed(2)}, ${pts[i + 1].x.toFixed(2)} ${pts[i + 1].y.toFixed(2)}`;
  }

  return { linePath, segments };
}

function evalCubicBezierYAtX(seg: TangentSegment, targetX: number): number {
  const span = Math.max(1e-3, seg.x1 - seg.x0);
  let t = Math.max(0, Math.min(1, (targetX - seg.x0) / span));
  // 4 Newton-Raphson iterations for exact X -> t mapping
  for (let k = 0; k < 4; k++) {
    const mt = 1 - t;
    const x =
      mt * mt * mt * seg.x0 +
      3 * mt * mt * t * seg.cx1 +
      3 * mt * t * t * seg.cx2 +
      t * t * t * seg.x1;
    const dxdt =
      3 * mt * mt * (seg.cx1 - seg.x0) +
      6 * mt * t * (seg.cx2 - seg.cx1) +
      3 * t * t * (seg.x1 - seg.cx2);
    if (Math.abs(dxdt) < 1e-4) break;
    t = Math.max(0, Math.min(1, t - (x - targetX) / dxdt));
  }
  const mt = 1 - t;
  return (
    mt * mt * mt * seg.y0 +
    3 * mt * mt * t * seg.cy1 +
    3 * mt * t * t * seg.cy2 +
    t * t * t * seg.y1
  );
}

export function ExpandedSavingsChartModal({
  open,
  onClose,
  chartMode,
  onChangeChartMode,
  weeklySpendPreset,
  onChangeWeeklySpendPreset,
  points,
  maxVal,
  isEmpty,
  headlineValue,
  deltaLabel,
  coinSymbol,
  savingsPct,
  vaultBalanceUi,
  confirmedSaves,
  dailyLimitUi,
}: ExpandedSavingsChartModalProps) {
  const [chartStyle, setChartStyle] = useState<"curve" | "bars">("curve");
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState({ width: 780, height: 320 });

  // High-frame-rate rAF spring state
  const [reveal, setReveal] = useState(1);
  const [scrubState, setScrubState] = useState<{
    active: boolean;
    x: number;
    y: number;
    value: number;
    nearestIdx: number;
  }>({
    active: false,
    x: 0,
    y: 0,
    value: headlineValue,
    nearestIdx: Math.max(0, points.length - 1),
  });

  const targetScrubRef = useRef<{
    active: boolean;
    x: number;
    y: number;
    value: number;
    nearestIdx: number;
  }>({
    active: false,
    x: 0,
    y: 0,
    value: headlineValue,
    nearestIdx: Math.max(0, points.length - 1),
  });

  // Measure modal chart canvas fluidly via ResizeObserver
  useEffect(() => {
    if (!open) return;
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);

  // Compute chart geometry
  const geom = useMemo(() => {
    const W = Math.max(260, stageSize.width);
    const H = Math.max(220, stageSize.height);
    const padX = 18;
    const padTop = 22;
    const padBottom = 14;
    const usableW = W - padX * 2;
    const usableH = H - padTop - padBottom;
    const baseY = H - padBottom;

    const pts = points.map((p, idx) => {
      const x =
        points.length <= 1
          ? W - padX
          : padX + (idx / (points.length - 1)) * usableW;
      const ratio = maxVal > 0 ? p.value / maxVal : 0;
      const y = baseY - Math.max(0, Math.min(1, ratio)) * usableH;
      return { ...p, x, y };
    });

    const { linePath, segments } = buildMonotoneSegments(pts);
    const areaPath =
      pts.length > 0
        ? `${linePath} L ${pts[pts.length - 1].x.toFixed(2)} ${baseY.toFixed(2)} L ${pts[0].x.toFixed(2)} ${baseY.toFixed(2)} Z`
        : "";

    const gridYs = [0, 0.25, 0.5, 0.75, 1].map((f) => padTop + usableH * f);
    const yTicks = [1, 0.75, 0.5, 0.25, 0].map((f) => maxVal * f);

    return { W, H, padX, padTop, padBottom, usableW, usableH, baseY, pts, linePath, areaPath, segments, gridYs, yTicks };
  }, [points, maxVal, stageSize]);

  // Fluid 60-120fps draw-in reveal animation whenever modal opens or chart mode/style/preset changes
  useEffect(() => {
    if (!open) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setReveal(1);
      return;
    }

    let rafId = 0;
    const start = performance.now();
    const duration = 560;
    setReveal(0);

    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / duration);
      // Smooth quintic ease-out for silky high-frame-rate arrival
      const eased = 1 - Math.pow(1 - t, 4);
      setReveal(eased);
      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [open, chartMode, chartStyle, weeklySpendPreset]);

  // Continuous spring-damped rAF loop for buttery crosshair & readout scrubbing
  useEffect(() => {
    if (!open) return;
    let rafId = 0;
    let currentX = geom.pts[geom.pts.length - 1]?.x ?? geom.W - geom.padX;
    let currentY = geom.pts[geom.pts.length - 1]?.y ?? geom.baseY;
    let currentVal = headlineValue;
    let lastTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;

      const target = targetScrubRef.current;
      // Frame-rate independent exponential smoothing (~120fps responsive spring)
      const alpha = 1 - Math.exp(-22 * dt);

      const destX = target.active
        ? target.x
        : (geom.pts[geom.pts.length - 1]?.x ?? geom.W - geom.padX);
      const destY = target.active
        ? target.y
        : (geom.pts[geom.pts.length - 1]?.y ?? geom.baseY);
      const destVal = target.active ? target.value : headlineValue;

      const dx = destX - currentX;
      const dy = destY - currentY;
      const dv = destVal - currentVal;

      if (
        Math.abs(dx) > 0.15 ||
        Math.abs(dy) > 0.15 ||
        Math.abs(dv) > 0.005 ||
        target.active
      ) {
        currentX += dx * alpha;
        currentY += dy * alpha;
        currentVal += dv * alpha;
        setScrubState({
          active: target.active,
          x: currentX,
          y: currentY,
          value: currentVal,
          nearestIdx: target.nearestIdx,
        });
      }

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [open, geom, headlineValue]);

  const handlePointerScrub = (clientX: number) => {
    if (isEmpty || geom.pts.length === 0 || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const minX = geom.pts[0].x;
    const maxX = geom.pts[geom.pts.length - 1].x;
    const clampedX = Math.max(minX, Math.min(maxX, clientX - rect.left));

    // Find nearest milestone point for label/delta context
    let nearestIdx = 0;
    let bestDist = Infinity;
    geom.pts.forEach((pt, idx) => {
      const d = Math.abs(pt.x - clampedX);
      if (d < bestDist) {
        bestDist = d;
        nearestIdx = idx;
      }
    });

    // Evaluate smooth curve Y and interpolated dollar value at exact pointer X
    let yAtX = geom.pts[nearestIdx].y;
    let valAtX = geom.pts[nearestIdx].value;

    if (chartStyle === "curve" && geom.segments.length > 0) {
      const seg =
        geom.segments.find((s) => clampedX >= s.x0 && clampedX <= s.x1) ??
        geom.segments[geom.segments.length - 1];
      yAtX = evalCubicBezierYAtX(seg, clampedX);
      const normY = Math.max(
        0,
        Math.min(1, (geom.baseY - yAtX) / Math.max(1, geom.usableH))
      );
      valAtX = normY * maxVal;
    } else {
      yAtX = geom.pts[nearestIdx].y;
      valAtX = geom.pts[nearestIdx].value;
    }

    targetScrubRef.current = {
      active: true,
      x: chartStyle === "bars" ? geom.pts[nearestIdx].x : clampedX,
      y: yAtX,
      value: valAtX,
      nearestIdx,
    };
  };

  const handlePointerLeave = () => {
    targetScrubRef.current = {
      active: false,
      x: geom.pts[geom.pts.length - 1]?.x ?? 0,
      y: geom.pts[geom.pts.length - 1]?.y ?? geom.baseY,
      value: headlineValue,
      nearestIdx: Math.max(0, geom.pts.length - 1),
    };
    setScrubState((prev) => ({ ...prev, active: false }));
  };

  if (!open) return null;

  const isProjected = chartMode === "projected";
  const accentStroke = isProjected ? "var(--success)" : "var(--accent)";
  const activeMilestone =
    geom.pts[Math.min(scrubState.nearestIdx, geom.pts.length - 1)] ?? null;
  const displayedValue = scrubState.active
    ? Math.max(0, scrubState.value)
    : headlineValue;

  const avgPerSave =
    confirmedSaves > 0 ? vaultBalanceUi / confirmedSaves : 0;
  const weeklyAutoSave = (weeklySpendPreset * savingsPct) / 100;
  const projectedGain12w = weeklyAutoSave * 12;

  const clipWidth = Math.max(0, geom.W * reveal);

  return (
    <div
      className="modal-backdrop chart-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expanded-chart-title"
      onMouseDown={onClose}
    >
      <div
        className="modal chart-modal"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="modal-close"
          aria-label="Close expanded chart"
          onClick={onClose}
        >
          <Icon name="close" size={15} />
        </button>

        {/* Modal Top Header */}
        <div className="chart-modal-head">
          <div>
            <span className="chart-modal-eyebrow">
              {isProjected
                ? "Interactive Growth Projection"
                : `Confirmed ${coinSymbol} Savings Vault`}
            </span>
            <h2 id="expanded-chart-title">
              {isProjected ? "12-Week Savings Trajectory" : "Savings Balance"}
            </h2>
          </div>

          <div className="chart-modal-controls">
            <div className="tabs" role="tablist" aria-label="Chart mode">
              <button
                type="button"
                role="tab"
                aria-selected={!isProjected}
                className={!isProjected ? "active" : ""}
                onClick={() => onChangeChartMode("live")}
              >
                Live Vault
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={isProjected}
                className={isProjected ? "active" : ""}
                onClick={() => onChangeChartMode("projected")}
              >
                12-Wk Projection
              </button>
            </div>

            <div className="tabs" role="tablist" aria-label="Chart display style">
              <button
                type="button"
                role="tab"
                aria-selected={chartStyle === "curve"}
                className={chartStyle === "curve" ? "active" : ""}
                onClick={() => setChartStyle("curve")}
              >
                Curve
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={chartStyle === "bars"}
                className={chartStyle === "bars" ? "active" : ""}
                onClick={() => setChartStyle("bars")}
              >
                Bars
              </button>
            </div>
          </div>
        </div>

        {/* Live Animated Numeric Readout + Weekly Spend Presets */}
        <div className="chart-modal-readout-row">
          <div className="chart-modal-readout">
            <strong className="tnum">
              {formatUsd(displayedValue)} <em>{coinSymbol}</em>
            </strong>
            <span className={isEmpty ? "muted-delta" : ""}>
              {scrubState.active && activeMilestone && !isEmpty
                ? activeMilestone.delta > 0
                  ? `${activeMilestone.detailLabel} · +${formatUsd(activeMilestone.delta)}`
                  : activeMilestone.detailLabel
                : deltaLabel}
            </span>
          </div>

          {isProjected && (
            <div
              className="chart-presets"
              aria-label="Weekly outgoing spend assumption"
            >
              {[100, 250, 500, 1000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  className={weeklySpendPreset === amt ? "active" : ""}
                  onClick={() => onChangeWeeklySpendPreset(amt)}
                >
                  {amt >= 1000 ? "$1k/wk" : `$${amt}/wk`}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* High-Frame-Rate Fluid Interactive Chart Canvas */}
        <div className="chart-modal-surface">
          <div className="chart-modal-shell">
            <div className="chart-modal-ylabels tnum" aria-hidden="true">
              {geom.yTicks.map((tick, idx) => (
                <span key={idx}>{formatUsdWhole(tick)}</span>
              ))}
            </div>

            <div className="chart-modal-stage">
              <div
                ref={stageRef}
                className="chart-modal-canvas"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  handlePointerScrub(e.clientX);
                }}
                onPointerMove={(e) => handlePointerScrub(e.clientX)}
                onPointerUp={handlePointerLeave}
                onPointerLeave={handlePointerLeave}
              >
                {/* Floating spring-gliding tooltip */}
                {scrubState.active && activeMilestone && !isEmpty && (
                  <div
                    className="chart-modal-tip tnum"
                    style={{
                      transform: `translate3d(${Math.min(
                        Math.max(scrubState.x, 86),
                        Math.max(86, geom.W - 86)
                      )}px, ${Math.max(scrubState.y - 16, 48)}px, 0) translate(-50%, -100%)`,
                    }}
                  >
                    <div className="chart-floating-tip-row">
                      <b>{formatUsd(displayedValue)}</b>
                      {activeMilestone.delta > 0 && (
                        <em>+{formatUsd(activeMilestone.delta)}</em>
                      )}
                    </div>
                    <span>{activeMilestone.detailLabel}</span>
                  </div>
                )}

                <svg
                  viewBox={`0 0 ${geom.W} ${geom.H}`}
                  aria-label={
                    isProjected
                      ? "Expanded 12-week savings projection chart"
                      : "Expanded live vault savings chart"
                  }
                >
                  <defs>
                    <linearGradient
                      id="modalAreaGrad"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="0%"
                        stopColor={isProjected ? "#1a744b" : "#c85a3f"}
                        stopOpacity="0.28"
                      />
                      <stop
                        offset="72%"
                        stopColor={isProjected ? "#1a744b" : "#c85a3f"}
                        stopOpacity="0.06"
                      />
                      <stop
                        offset="100%"
                        stopColor={isProjected ? "#1a744b" : "#c85a3f"}
                        stopOpacity="0"
                      />
                    </linearGradient>
                    <linearGradient
                      id="modalBarGrad"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="0%"
                        stopColor={isProjected ? "#1a744b" : "#c85a3f"}
                        stopOpacity="0.92"
                      />
                      <stop
                        offset="100%"
                        stopColor={isProjected ? "#1a744b" : "#c85a3f"}
                        stopOpacity="0.48"
                      />
                    </linearGradient>
                    <clipPath id="modalRevealClip">
                      <rect
                        x="0"
                        y="0"
                        width={clipWidth}
                        height={geom.H}
                      />
                    </clipPath>
                  </defs>

                  {/* Horizontal Gridlines */}
                  {geom.gridYs.map((y, idx) => (
                    <line
                      key={idx}
                      x1={0}
                      x2={geom.W}
                      y1={y}
                      y2={y}
                      className={
                        idx === geom.gridYs.length - 1
                          ? "chart-baseline"
                          : "chart-gridline"
                      }
                    />
                  ))}

                  {!isEmpty && chartStyle === "curve" && (
                    <g clipPath="url(#modalRevealClip)">
                      <path d={geom.areaPath} fill="url(#modalAreaGrad)" />
                      <path
                        d={geom.linePath}
                        fill="none"
                        stroke={accentStroke}
                        strokeWidth={2.75}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </g>
                  )}

                  {!isEmpty && chartStyle === "bars" && (
                    <g>
                      {geom.pts.map((pt, idx) => {
                        const barW = Math.min(
                          44,
                          Math.max(14, geom.usableW / (geom.pts.length * 1.85))
                        );
                        const rawH = Math.max(2, geom.baseY - pt.y);
                        const stagger = Math.max(
                          0,
                          Math.min(1, (reveal - idx * 0.06) / 0.65)
                        );
                        const animH = rawH * stagger;
                        const isFocused =
                          scrubState.active && scrubState.nearestIdx === idx;
                        return (
                          <rect
                            key={`${pt.label}-${idx}`}
                            x={pt.x - barW / 2}
                            y={geom.baseY - animH}
                            width={barW}
                            height={animH}
                            rx={8}
                            fill="url(#modalBarGrad)"
                            opacity={
                              scrubState.active
                                ? isFocused
                                  ? 1
                                  : 0.35
                                : 0.88
                            }
                            style={{ transition: "opacity 140ms ease" }}
                          />
                        );
                      })}
                    </g>
                  )}

                  {/* Fluid Spring Crosshair & Active Orb */}
                  {!isEmpty && scrubState.active && (
                    <g>
                      <line
                        x1={scrubState.x}
                        x2={scrubState.x}
                        y1={geom.padTop}
                        y2={geom.baseY}
                        stroke={accentStroke}
                        strokeOpacity={0.35}
                        strokeWidth={1.25}
                        strokeDasharray="4 4"
                      />
                      <line
                        x1={0}
                        x2={geom.W}
                        y1={scrubState.y}
                        y2={scrubState.y}
                        stroke={accentStroke}
                        strokeOpacity={0.18}
                        strokeWidth={1}
                        strokeDasharray="3 4"
                      />
                      <circle
                        cx={scrubState.x}
                        cy={scrubState.y}
                        r={13}
                        fill={accentStroke}
                        fillOpacity={0.16}
                      />
                      <circle
                        cx={scrubState.x}
                        cy={scrubState.y}
                        r={5.5}
                        fill={accentStroke}
                        stroke="#ffffff"
                        strokeWidth={2.5}
                      />
                    </g>
                  )}

                  {/* Resting Milestone Nodes */}
                  {!isEmpty &&
                    chartStyle === "curve" &&
                    geom.pts.map((pt, idx) => {
                      const isLast = idx === geom.pts.length - 1;
                      const show = pt.x <= clipWidth + 2;
                      if (!show) return null;
                      if (isLast && !scrubState.active) {
                        return (
                          <g key={`${pt.label}-${idx}`}>
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r={11}
                              fill={accentStroke}
                              fillOpacity={0.16}
                            />
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r={5}
                              fill={accentStroke}
                              stroke="#ffffff"
                              strokeWidth={2.25}
                            />
                          </g>
                        );
                      }
                      return (
                        <circle
                          key={`${pt.label}-${idx}`}
                          cx={pt.x}
                          cy={pt.y}
                          r={
                            scrubState.active && scrubState.nearestIdx === idx
                              ? 4.2
                              : 3
                          }
                          fill="#ffffff"
                          stroke={accentStroke}
                          strokeWidth={2}
                          opacity={scrubState.active ? 0.65 : 0.9}
                        />
                      );
                    })}
                </svg>

                {isEmpty && (
                  <div className="chart-empty-overlay">
                    <b>No confirmed saves yet</b>
                    <p>
                      Switch to 12-Wk Projection above to explore your growth
                      curve, or make a Send &amp; Save transfer to see live
                      vault progress.
                    </p>
                  </div>
                )}
              </div>

              <div className="chart-modal-xlabels" aria-hidden="true">
                {geom.pts.map((pt, idx) => (
                  <span
                    key={`${pt.label}-${idx}`}
                    className={
                      scrubState.active && scrubState.nearestIdx === idx
                        ? "active"
                        : ""
                    }
                  >
                    {pt.label}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Analytical Summary Footer Strip */}
        <div className="chart-modal-stats">
          <div>
            <span>Current Vault</span>
            <b className="tnum">
              {formatUsd(vaultBalanceUi)} {coinSymbol}
            </b>
          </div>
          <div>
            <span>{isProjected ? "Weekly Auto-Save" : "Avg per Save"}</span>
            <b className="tnum">
              {isProjected
                ? `+${formatUsd(weeklyAutoSave)}/wk`
                : confirmedSaves > 0
                  ? formatUsd(avgPerSave)
                  : "—"}
            </b>
          </div>
          <div>
            <span>{isProjected ? "12-Week Growth" : "Confirmed Saves"}</span>
            <b
              className="tnum"
              style={isProjected ? { color: "var(--success)" } : undefined}
            >
              {isProjected
                ? `+${formatUsd(projectedGain12w)}`
                : String(confirmedSaves)}
            </b>
          </div>
          <div>
            <span>Active Rule</span>
            <b className="tnum">
              {savingsPct}% ·{" "}
              {dailyLimitUi > 0 ? `${formatUsdWhole(dailyLimitUi)}/day` : "No cap"}
            </b>
          </div>
        </div>
      </div>
    </div>
  );
}

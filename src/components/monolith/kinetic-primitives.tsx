'use client';

import React, { useRef, useState } from 'react';
import { motion } from 'framer-motion';

function triggerHaptic() {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(7);
    } catch {}
  }
}

export interface SegmentedTabItem<T extends string> {
  id: T;
  label: string;
  badge?: string | number;
  icon?: React.ReactNode;
}

interface SegmentedPillTabsProps<T extends string> {
  items: SegmentedTabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  layoutId: string;
  ariaLabel?: string;
  className?: string;
}

/**
 * Spring-animated segmented capsule track with zero line-wrapping on narrow viewports.
 */
export function SegmentedPillTabs<T extends string>({
  items,
  value,
  onChange,
  layoutId,
  ariaLabel = 'View options',
  className = '',
  fullWidth = false,
}: SegmentedPillTabsProps<T> & { fullWidth?: boolean }) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`${fullWidth ? 'flex w-full' : 'inline-flex max-w-full'} items-center gap-1 rounded-2xl border border-[var(--hairline)] bg-black/[0.03] dark:bg-white/[0.04] p-1 overflow-x-auto no-scrollbar ${className}`}
    >
      {items.map((item) => {
        const active = value === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => {
              triggerHaptic();
              onChange(item.id);
            }}
            className={`relative inline-flex items-center justify-center gap-1.5 ${
              fullWidth ? 'flex-1 min-w-0' : 'shrink-0'
            } whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer touch-manipulation ${
              active
                ? 'text-[var(--volt-fg)]'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                style={{
                  background: 'linear-gradient(135deg, var(--volt) 0%, color-mix(in srgb, var(--volt) 74%, var(--volt-2)) 100%)',
                  boxShadow: '0 6px 20px -6px var(--volt), inset 0 1px 0 rgba(255,255,255,0.35)',
                }}
                className="absolute inset-0 rounded-xl pointer-events-none"
              />
            )}
            {item.icon && <span className="relative z-10 shrink-0">{item.icon}</span>}
            <span className="relative z-10">{item.label}</span>
            {item.badge !== undefined && item.badge !== null && item.badge !== '' && (
              <span
                className={`relative z-10 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                  active
                    ? 'bg-black/15 dark:bg-black/20 text-[var(--volt-fg)]'
                    : 'bg-black/[0.06] dark:bg-white/[0.08] text-muted-foreground'
                }`}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

interface SpotlightSurfaceProps {
  children: React.ReactNode;
  className?: string;
  accentColor?: string;
}

/**
 * Refined satin hero surface with subtle pointer-reactive ambient spotlight & edge highlight.
 */
export function SpotlightSurface({
  children,
  className = '',
  accentColor = 'var(--surface-spotlight)',
}: SpotlightSurfaceProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [spot, setSpot] = useState<{ x: number; y: number; active: boolean }>({
    x: 82,
    y: 12,
    active: false,
  });

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 100);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 100);
    setSpot({ x, y, active: true });
  };

  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: 12, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
      onPointerMove={handlePointerMove}
      onPointerLeave={() => setSpot((s) => ({ ...s, active: false }))}
      className={`atelier-hero-surface ${className}`}
    >
      {/* Drifting chromatic aurora orb inside hero surface */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-16 -right-12 h-52 w-52 rounded-full blur-3xl opacity-30 dark:opacity-35 animate-aurora-float"
        style={{ background: 'linear-gradient(135deg, var(--volt), var(--volt-2))' }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-16 -left-10 h-44 w-44 rounded-full blur-3xl opacity-20 dark:opacity-25 animate-aurora-float"
        style={{ background: 'linear-gradient(135deg, var(--volt-2), var(--volt-3))', animationDelay: '-5s' }}
      />
      {/* Top prismatic luminous rim */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-4 top-0 h-[1.5px] opacity-80"
        style={{
          background:
            'linear-gradient(90deg, transparent 0%, var(--volt) 35%, var(--volt-2) 65%, transparent 100%)',
        }}
      />
      {/* Bottom subtle ambient edge reflection */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-10 bottom-0 h-px opacity-45"
        style={{
          background:
            'linear-gradient(90deg, transparent 0%, var(--volt-2) 50%, transparent 100%)',
        }}
      />
      {/* Periodic diagonal glory sheen */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/[0.11] dark:via-white/[0.08] to-transparent animate-glory-sheen"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-500"
        style={{
          opacity: spot.active ? 1 : 0.78,
          background: `radial-gradient(400px circle at ${spot.x}% ${spot.y}%, ${accentColor}, transparent 72%)`,
        }}
      />
      <div className="relative z-10">{children}</div>
    </motion.div>
  );
}

interface KineticProgressTrackProps {
  percent: number;
  tone?: 'volt' | 'amber' | 'coral' | 'emerald';
  heightClass?: string;
  customColor?: string;
}

/**
 * Spring-animated progress track with luminous dual-stop gradient fill and specular sweep.
 */
export function KineticProgressTrack({
  percent,
  tone = 'volt',
  heightClass = 'h-2',
  customColor,
}: KineticProgressTrackProps) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const fillColor =
    customColor ||
    (tone === 'coral'
      ? 'var(--coral)'
      : tone === 'amber'
        ? 'var(--amber)'
        : tone === 'emerald'
          ? '#10B981'
          : 'var(--volt)');
  const fillGradient = customColor
    ? `linear-gradient(90deg, ${customColor}B8 0%, ${customColor} 100%)`
    : tone === 'volt'
      ? 'linear-gradient(90deg, var(--volt) 0%, var(--volt-2) 100%)'
      : tone === 'emerald'
        ? 'linear-gradient(90deg, #10B981 0%, #38BDF8 100%)'
        : tone === 'amber'
          ? 'linear-gradient(90deg, var(--amber) 0%, #FB7185 100%)'
          : 'linear-gradient(90deg, var(--coral) 0%, #F97316 100%)';

  return (
    <div className={`relative w-full ${heightClass} rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden`}>
      <motion.div
        initial={{ width: 0 }}
        animate={{ width: `${clamped}%` }}
        transition={{ type: 'spring', stiffness: 160, damping: 24, mass: 0.8 }}
        className="relative h-full rounded-full overflow-hidden"
        style={{
          background: fillGradient,
          boxShadow: clamped > 2 ? `0 0 16px ${fillColor}66` : undefined,
        }}
      >
        {clamped > 8 && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/45 to-transparent animate-glory-shimmer"
          />
        )}
        {clamped > 4 && (
          <span
            aria-hidden="true"
            className="absolute right-0 top-0 bottom-0 w-2.5 rounded-full bg-white/60 dark:bg-white/75 blur-[1px]"
          />
        )}
      </motion.div>
    </div>
  );
}

interface RadialGaugeProps {
  percent: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
  centerLabel?: React.ReactNode;
}

/**
 * Smooth SVG circular gauge with spring path reveal.
 */
export function RadialGauge({
  percent,
  size = 64,
  strokeWidth = 6,
  color = 'var(--volt)',
  centerLabel,
}: RadialGaugeProps) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-2 rounded-full blur-md opacity-25 dark:opacity-35"
        style={{ background: color }}
      />
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90 relative">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className="text-black/[0.07] dark:text-white/[0.09]"
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: targetOffset }}
          transition={{ type: 'spring', stiffness: 120, damping: 22 }}
          style={{ filter: `drop-shadow(0 0 8px ${color}66)` }}
        />
      </svg>
      {centerLabel !== undefined && (
        <div className="absolute inset-0 flex items-center justify-center">{centerLabel}</div>
      )}
    </div>
  );
}

interface KineticSparklineProps {
  values: number[];
  color?: string;
  height?: number;
}

/**
 * Minimal animated SVG path-draw sparkline with soft translucent area fill and glowing end beacon.
 */
export function KineticSparkline({
  values,
  color = 'var(--volt)',
  height = 52,
}: KineticSparklineProps) {
  if (!values || values.length < 2) {
    return (
      <div
        style={{ height }}
        className="w-full rounded-xl bg-black/[0.025] dark:bg-white/[0.03] border border-dashed border-[var(--hairline)] flex items-center justify-center text-[11px] text-muted-foreground"
      >
        Trend populates as entries build
      </div>
    );
  }

  const width = 320;
  const padY = 8;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(1, max - min);

  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * width;
    const y = padY + (1 - (v - min) / range) * (height - padY * 2);
    return { x, y };
  });

  // Smooth cubic bezier segments
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const cx = ((prev.x + curr.x) / 2).toFixed(1);
    d += ` C ${cx} ${prev.y.toFixed(1)}, ${cx} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }

  const areaD = `${d} L ${pts[pts.length - 1].x.toFixed(1)} ${height} L ${pts[0].x.toFixed(1)} ${height} Z`;
  const lastPt = pts[pts.length - 1];
  const gradId = `spark-grad-${values.length}`;

  return (
    <div className="relative w-full overflow-hidden" style={{ height }}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="h-full w-full overflow-visible"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.26} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <motion.path
          d={areaD}
          fill={`url(#${gradId})`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.45, delay: 0.15 }}
        />
        <motion.path
          d={d}
          fill="none"
          stroke={color}
          strokeWidth={2.25}
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
        />
        <motion.circle
          cx={lastPt.x}
          cy={lastPt.y}
          r={3.8}
          fill={color}
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 0.65, type: 'spring', stiffness: 320, damping: 18 }}
          style={{ filter: `drop-shadow(0 0 6px ${color})` }}
        />
      </svg>
    </div>
  );
}

'use client';

import React from 'react';
import { motion } from 'framer-motion';

export interface ProportionalSegment {
  id: string;
  label: string;
  value: number;
  color: string;
}

interface ProportionalBarProps {
  segments: ProportionalSegment[];
  total: number;
  onSelectSegment?: (segment: ProportionalSegment) => void;
}

export function ProportionalBar({ segments, total, onSelectSegment }: ProportionalBarProps) {
  if (total <= 0 || segments.length === 0) {
    return <div className="h-3.5 w-full rounded-full bg-black/[0.06] dark:bg-white/[0.07]" />;
  }

  return (
    <div className="space-y-3">
      <div className="h-3.5 w-full rounded-full overflow-hidden flex gap-[2.5px] p-[2px] bg-black/[0.04] dark:bg-white/[0.05] border border-[var(--hairline)]">
        {segments.slice(0, 7).map((seg, index) => {
          const pct = Math.max(2.5, (seg.value / total) * 100);
          return (
            <motion.button
              key={seg.id}
              type="button"
              onClick={() => onSelectSegment?.(seg)}
              aria-label={`${seg.label} (${((seg.value / total) * 100).toFixed(0)}%)`}
              initial={{ width: 0, opacity: 0.4 }}
              animate={{ width: `${pct}%`, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 180, damping: 24, delay: index * 0.03 }}
              style={{ backgroundColor: seg.color }}
              className="h-full rounded-full transition-opacity active:opacity-75 cursor-pointer"
            />
          );
        })}
      </div>

      <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-0.5">
        {segments.slice(0, 5).map((seg) => (
          <button
            key={seg.id}
            type="button"
            onClick={() => onSelectSegment?.(seg)}
            className="inline-flex items-center gap-1.5 shrink-0 rounded-full border border-[var(--hairline)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground active:scale-95 transition-all cursor-pointer"
          >
            <span
              className="h-2 w-2 rounded-full shrink-0"
              style={{ backgroundColor: seg.color, boxShadow: `0 0 8px ${seg.color}66` }}
            />
            <span>{seg.label}</span>
            <span className="num-hero text-[10px] font-semibold opacity-75">
              {((seg.value / total) * 100).toFixed(0)}%
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

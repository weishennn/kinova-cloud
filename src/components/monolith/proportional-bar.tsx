'use client';

import React from 'react';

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
    return <div className="h-3.5 w-full rounded-full bg-[var(--hairline)]" />;
  }

  return (
    <div className="space-y-3">
      <div className="h-4 w-full rounded-full overflow-hidden flex gap-[2px] bg-transparent">
        {segments.slice(0, 7).map((seg) => {
          const pct = Math.max(2, (seg.value / total) * 100);
          return (
            <button
              key={seg.id}
              type="button"
              onClick={() => onSelectSegment?.(seg)}
              aria-label={`${seg.label} (${((seg.value / total) * 100).toFixed(0)}%)`}
              style={{ width: `${pct}%`, backgroundColor: seg.color }}
              className="h-full first:rounded-l-full last:rounded-r-full transition-opacity active:opacity-70 cursor-pointer"
            />
          );
        })}
      </div>

      <div className="flex items-center gap-3 overflow-x-auto no-scrollbar">
        {segments.slice(0, 5).map((seg) => (
          <button
            key={seg.id}
            type="button"
            onClick={() => onSelectSegment?.(seg)}
            className="inline-flex items-center gap-1.5 shrink-0 text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: seg.color }} />
            <span>{seg.label}</span>
            <span className="font-mono text-[10px] opacity-70">
              {((seg.value / total) * 100).toFixed(0)}%
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

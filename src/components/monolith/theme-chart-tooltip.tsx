'use client';

import React from 'react';

export function ThemeChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number }>;
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--card)] px-3.5 py-2 shadow-xl">
      {label && <p className="text-[10px] font-mono uppercase text-muted-foreground">{label}</p>}
      <p className="font-mono text-sm font-bold text-foreground kinova-money">
        RM{'\u00A0'}
        {Number(payload[0]?.value || 0).toLocaleString('en-MY', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}
      </p>
    </div>
  );
}

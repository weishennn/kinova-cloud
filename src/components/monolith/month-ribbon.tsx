'use client';

import React, { useMemo, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import { buildPeriodCatalog, formatPeriodDisplay } from '@/lib/period-helper';
import type { Transaction } from '@/hooks/useTransactions';

interface MonthRibbonProps {
  selectedMonth: string;
  onSelectMonth: (month: string) => void;
  sheetMonths: string[];
  transactions: Array<Pick<Transaction, 'date'>>;
}

export function MonthRibbon({
  selectedMonth,
  onSelectMonth,
  sheetMonths,
  transactions,
}: MonthRibbonProps) {
  const { months, orderedYears } = useMemo(
    () => buildPeriodCatalog(sheetMonths, selectedMonth, transactions),
    [sheetMonths, selectedMonth, transactions]
  );

  const items = useMemo(() => {
    return [
      { id: 'all', label: 'All Time' },
      ...orderedYears.map((y) => ({ id: `year-${y}`, label: y })),
      ...months.slice(0, 14).map((m) => ({
        id: m,
        label: formatPeriodDisplay(m),
      })),
    ];
  }, [months, orderedYears]);

  const activeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({
      inline: 'center',
      block: 'nearest',
      behavior: 'smooth',
    });
  }, [selectedMonth]);

  const haptic = () => {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(8);
      } catch {}
    }
  };

  return (
    <div
      role="tablist"
      aria-label="Select period"
      className="flex items-center gap-1.5 overflow-x-auto no-scrollbar atelier-hairline-edge px-5 sm:px-1 py-2"
    >
      {items.map((item) => {
        const active = selectedMonth === item.id;
        return (
          <button
            key={item.id}
            ref={active ? activeRef : undefined}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => {
              haptic();
              onSelectMonth(item.id);
            }}
            className={`relative shrink-0 min-h-[36px] px-3.5 rounded-full text-xs font-semibold tracking-tight transition-all active:scale-95 cursor-pointer touch-manipulation ${
              active
                ? 'text-[var(--volt-fg)] shadow-sm'
                : 'text-muted-foreground hover:text-foreground border border-[var(--hairline)] bg-[var(--surface-elevated)]'
            }`}
          >
            {active && (
              <motion.div
                layoutId="monolith-month-pill"
                className="absolute inset-0 rounded-full bg-[var(--volt)] shadow-[0_4px_14px_-4px_var(--volt)] pointer-events-none"
                transition={{ type: 'spring', stiffness: 480, damping: 34 }}
              />
            )}
            <span className="relative z-10">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

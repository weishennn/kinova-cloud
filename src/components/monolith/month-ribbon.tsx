'use client';

import React, { useMemo, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import { buildPeriodCatalog, formatPeriodDisplay, getCurrentYearMonth } from '@/lib/period-helper';
import type { Transaction } from '@/hooks/useTransactions';

interface MonthRibbonProps {
  selectedMonth: string;
  onSelectMonth: (month: string) => void;
  sheetMonths: string[];
  transactions: Array<Pick<Transaction, 'date'>>;
}

function formatShortMonth(monthStr: string): string {
  if (!/^\d{4}-\d{2}$/.test(monthStr)) return formatPeriodDisplay(monthStr);
  const [y, m] = monthStr.split('-').map(Number);
  const d = new Date(y, m - 1, 1);
  if (Number.isNaN(d.getTime())) return monthStr;
  return new Intl.DateTimeFormat('en-MY', { month: 'short', year: '2-digit' }).format(d);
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

  // Build chronological LEFT-TO-RIGHT ascending order anchored on recent past + current + next 2 upcoming months,
  // so Oct/Nov sit cleanly to the left of Dec without future-year months pushing past months off the ribbon.
  const items = useMemo(() => {
    const currentMonth = getCurrentYearMonth();
    const [curY, curM] = currentMonth.split('-').map(Number);
    const maxFutureDate = new Date(curY, (curM || 1) - 1 + 2, 1);
    const maxFutureYm = `${maxFutureDate.getFullYear()}-${String(maxFutureDate.getMonth() + 1).padStart(2, '0')}`;
    const minPastDate = new Date(curY, (curM || 1) - 1 - 12, 1);
    const minPastYm = `${minPastDate.getFullYear()}-${String(minPastDate.getMonth() + 1).padStart(2, '0')}`;

    const txMonthSet = new Set(
      transactions
        .map((t) => (t.date || '').slice(0, 7))
        .filter((v) => /^\d{4}-\d{2}$/.test(v))
    );

    const ascYears = [...orderedYears].sort((a, b) => a.localeCompare(b));
    const ascMonths = [...months]
      .filter((m) => (m >= minPastYm && m <= maxFutureYm) || m === selectedMonth || txMonthSet.has(m))
      .sort((a, b) => a.localeCompare(b));
    return [
      { id: 'all', label: 'All Time' },
      ...ascYears.map((y) => ({ id: `year-${y}`, label: y })),
      ...ascMonths.map((m) => ({
        id: m,
        label: formatShortMonth(m),
      })),
    ];
  }, [months, orderedYears, selectedMonth, transactions]);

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

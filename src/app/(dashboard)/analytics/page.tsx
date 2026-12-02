'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { ChevronRight, ExternalLink } from 'lucide-react';
import { useTransactions } from '@/hooks/useTransactions';
import { useAppStore } from '@/stores/app-store';
import { useMonthList } from '@/hooks/useSheets';
import { AnimatedNumber } from '@/components/shared/animated-number';
import { MonthRibbon } from '@/components/monolith/month-ribbon';
import { ProportionalBar } from '@/components/monolith/proportional-bar';
import { InspectorDrawer } from '@/components/monolith/inspector-drawer';
import { ThemeChartTooltip } from '@/components/monolith/theme-chart-tooltip';
import {
  SegmentedPillTabs,
  SpotlightSurface,
  KineticProgressTrack,
} from '@/components/monolith/kinetic-primitives';
import { CATEGORY_COLORS } from '@/lib/design-tokens';
import { getAmountInBaseCurrency } from '@/lib/currency';
import { parseLocalDate } from '@/lib/date-helper';
import { buildPeriodCatalog, formatPeriodDisplay } from '@/lib/period-helper';

const AreaChart = dynamic(() => import('recharts').then((m) => m.AreaChart), { ssr: false });
const Area = dynamic(() => import('recharts').then((m) => m.Area), { ssr: false });
const BarChart = dynamic(() => import('recharts').then((m) => m.BarChart), { ssr: false });
const Bar = dynamic(() => import('recharts').then((m) => m.Bar), { ssr: false });
const XAxis = dynamic(() => import('recharts').then((m) => m.XAxis), { ssr: false });
const Tooltip = dynamic(() => import('recharts').then((m) => m.Tooltip), { ssr: false });
const ResponsiveContainer = dynamic(() => import('recharts').then((m) => m.ResponsiveContainer), { ssr: false });

export default function AnalyticsPage() {
  const { selectedMonth, setSelectedMonth } = useAppStore();
  const { data: sheetMonths = [] } = useMonthList();
  const { transactions = [], isLoading } = useTransactions(selectedMonth ? { period: selectedMonth } : undefined);
  const { transactions: allLedgerTransactions = [] } = useTransactions({ period: 'all' });

  const [chartMode, setChartMode] = useState<'velocity' | 'weekday' | 'monthly'>('velocity');
  const [savingsYearFilter, setSavingsYearFilter] = useState<string>('all');
  const [inspectedCat, setInspectedCat] = useState<string | null>(null);

  const fullTransactions = useMemo(
    () => (allLedgerTransactions.length > 0 ? allLedgerTransactions : transactions),
    [allLedgerTransactions, transactions]
  );

  const { currentMonth: currentMonthStr, orderedYears: availableYears } = useMemo(
    () => buildPeriodCatalog(sheetMonths, selectedMonth, fullTransactions),
    [sheetMonths, selectedMonth, fullTransactions]
  );

  const scopedTransactions = useMemo(() => {
    if (selectedMonth === 'all') return transactions.filter((t) => t.id !== 'tx_sample' && !!t.date);
    if (selectedMonth.startsWith('year-')) {
      const y = selectedMonth.replace('year-', '');
      return transactions.filter((t) => t.id !== 'tx_sample' && !!t.date && t.date.startsWith(y));
    }
    return transactions.filter((t) => t.id !== 'tx_sample' && !!t.date && t.date.startsWith(selectedMonth));
  }, [transactions, selectedMonth]);

  const scopedExpenses = useMemo(() => scopedTransactions.filter((t) => t.type === 'expense'), [scopedTransactions]);

  const scopedIncome = useMemo(
    () =>
      scopedTransactions
        .filter((t) => t.type === 'income' && !String(t.id || '').startsWith('tx_trade_') && t.category !== 'Stocks & Crypto')
        .reduce((sum, t) => sum + getAmountInBaseCurrency(t.amount, t.currency, t.baseAmount), 0),
    [scopedTransactions]
  );

  const totalExpense = useMemo(
    () => scopedExpenses.reduce((sum, t) => sum + getAmountInBaseCurrency(t.amount, t.currency, t.baseAmount), 0),
    [scopedExpenses]
  );

  const stats = useMemo(() => {
    const uniqueDays = new Set(scopedExpenses.map((t) => t.date)).size;
    const avgDaily = uniqueDays > 0 ? totalExpense / uniqueDays : 0;
    const maxExpense = scopedExpenses.reduce(
      (max, t) => {
        const amt = getAmountInBaseCurrency(t.amount, t.currency, t.baseAmount);
        return amt > max.amount ? { amount: amt, label: t.description || t.category } : max;
      },
      { amount: 0, label: 'None' }
    );
    return { count: scopedExpenses.length, avgDaily, maxExpense };
  }, [scopedExpenses, totalExpense]);

  const netSaved = scopedIncome - totalExpense;
  const savingsRate = scopedIncome > 0 ? (netSaved / scopedIncome) * 100 : 0;

  const velocityData = useMemo(() => {
    const byDate: Record<string, number> = {};
    scopedExpenses.forEach((t) => {
      if (!t.date) return;
      const k = t.date.substring(0, 10);
      byDate[k] = (byDate[k] || 0) + getAmountInBaseCurrency(t.amount, t.currency, t.baseAmount);
    });
    return Object.keys(byDate)
      .sort()
      .reduce<Array<{ name: string; value: number }>>((acc, dKey) => {
        const prev = acc.length > 0 ? acc[acc.length - 1].value : 0;
        const d = parseLocalDate(dKey);
        acc.push({
          name: !isNaN(d.getTime()) ? d.toLocaleString('en-US', { day: 'numeric', month: 'short' }) : dKey,
          value: Number((prev + byDate[dKey]).toFixed(2)),
        });
        return acc;
      }, []);
  }, [scopedExpenses]);

  const weekdayData = useMemo(() => {
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const totals = [0, 0, 0, 0, 0, 0, 0];
    scopedExpenses.forEach((t) => {
      if (!t.date) return;
      const d = parseLocalDate(t.date);
      if (!isNaN(d.getTime())) {
        totals[d.getDay()] += getAmountInBaseCurrency(t.amount, t.currency, t.baseAmount);
      }
    });
    return days.map((name, idx) => ({ name, value: Number(totals[idx].toFixed(2)) }));
  }, [scopedExpenses]);

  const monthlyTrendData = useMemo(() => {
    const map: Record<string, number> = {};
    fullTransactions
      .filter((t) => t.id !== 'tx_sample' && t.type === 'expense' && !!t.date)
      .forEach((t) => {
        const mKey = t.date.substring(0, 7);
        map[mKey] = (map[mKey] || 0) + getAmountInBaseCurrency(t.amount, t.currency, t.baseAmount);
      });
    return Object.keys(map)
      .sort()
      .slice(-12)
      .map((key) => ({
        name: formatPeriodDisplay(key, 'en-US').slice(0, 6),
        value: Number(map[key].toFixed(2)),
      }));
  }, [fullTransactions]);

  const breakdown = useMemo(() => {
    const map: Record<string, number> = {};
    scopedExpenses.forEach((t) => {
      const c = t.category || 'Other';
      map[c] = (map[c] || 0) + getAmountInBaseCurrency(t.amount, t.currency, t.baseAmount);
    });
    return Object.entries(map)
      .map(([name, value]) => ({
        id: name,
        label: name,
        value,
        color: CATEGORY_COLORS[name] || '#D2FF28',
      }))
      .sort((a, b) => b.value - a.value);
  }, [scopedExpenses]);

  const monthlyHistory = useMemo(() => {
    const map: Record<string, { income: number; expense: number }> = {};
    fullTransactions.forEach((t) => {
      if (t.id === 'tx_sample' || !t.date || t.date.length < 7) return;
      const m = t.date.substring(0, 7);
      if (!map[m]) map[m] = { income: 0, expense: 0 };
      const amt = getAmountInBaseCurrency(t.amount, t.currency, t.baseAmount);
      const isTrade =
        String(t.id || '').startsWith('tx_trade_') ||
        t.category === 'Stocks & Crypto' ||
        t.subCategory?.toUpperCase() === 'SELL' ||
        t.subCategory?.toUpperCase() === 'BUY';
      if (t.type === 'income' && !isTrade) map[m].income += amt;
      if (t.type === 'expense') map[m].expense += amt;
    });
    if (!map[currentMonthStr]) map[currentMonthStr] = { income: 0, expense: 0 };
    return Object.entries(map)
      .map(([key, v]) => ({ key, saved: v.income - v.expense, ...v }))
      .sort((a, b) => b.key.localeCompare(a.key));
  }, [fullTransactions, currentMonthStr]);

  const displayedSavingsMonths = useMemo(() => {
    if (savingsYearFilter === 'all') return monthlyHistory;
    return monthlyHistory.filter((m) => m.key.startsWith(savingsYearFilter));
  }, [monthlyHistory, savingsYearFilter]);

  const inspectedTxs = useMemo(() => {
    if (!inspectedCat) return [];
    return scopedExpenses
      .filter((t) => (t.category || 'Other') === inspectedCat)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [inspectedCat, scopedExpenses]);

  const activeChartSeries =
    chartMode === 'velocity' ? velocityData : chartMode === 'weekday' ? weekdayData : monthlyTrendData;

  return (
    <div className="monolith-page">
      <MonthRibbon
        selectedMonth={selectedMonth}
        onSelectMonth={setSelectedMonth}
        sheetMonths={sheetMonths}
        transactions={fullTransactions}
      />

      {/* ZERO-CARD FULL-BLEED EDITORIAL HERO */}
      {/* KINETIC OUTFLOW SPOTLIGHT HERO */}
      <section className="px-4 sm:px-0 pt-2 pb-5">
        <SpotlightSurface className="p-5 sm:p-7 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              Outflow · {formatPeriodDisplay(selectedMonth)}
            </span>
            <span
              className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: netSaved >= 0 ? 'var(--surface-spotlight)' : 'rgba(225,29,72,0.12)',
                color: netSaved >= 0 ? 'var(--volt)' : 'var(--coral)',
              }}
            >
              {scopedIncome > 0
                ? netSaved >= 0
                  ? `${savingsRate.toFixed(0)}% Saved`
                  : 'Deficit'
                : `${stats.count} Entries`}
            </span>
          </div>

          {isLoading && transactions.length === 0 ? (
            <div className="h-14 w-56 rounded-2xl bg-black/[0.06] dark:bg-white/[0.08] animate-pulse" />
          ) : (
            <div className="text-[40px] sm:text-[58px] leading-[1.02] font-bold num-hero text-foreground kinova-money">
              <AnimatedNumber value={totalExpense} animateOnMount />
            </div>
          )}

          {/* Compact Telemetry Strip */}
          <div className="flex flex-wrap items-center gap-2 text-xs kinova-money">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-black/[0.025] dark:bg-white/[0.04] px-3 py-1 text-muted-foreground">
              Avg/day <strong className="font-semibold text-foreground num-hero">RM{'\u00A0'}{stats.avgDaily.toFixed(0)}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-black/[0.025] dark:bg-white/[0.04] px-3 py-1 text-muted-foreground">
              Peak <strong className="font-semibold text-foreground num-hero">RM{'\u00A0'}{stats.maxExpense.amount.toFixed(0)}</strong> ({stats.maxExpense.label})
            </span>
          </div>

          {/* Chart Mode Segmented Pills */}
          <SegmentedPillTabs
            layoutId="monolith-analytics-mode"
            value={chartMode}
            onChange={setChartMode}
            ariaLabel="Chart mode"
            items={[
              { id: 'velocity', label: 'Velocity' },
              { id: 'weekday', label: 'Weekdays' },
              { id: 'monthly', label: '12M Trend' },
            ]}
          />

          {/* Interactive Chart */}
          {activeChartSeries.length > 0 && (
            <div className="h-[168px] w-full pt-1">
              <ResponsiveContainer width="100%" height="100%">
                {chartMode === 'velocity' ? (
                  <AreaChart data={velocityData} margin={{ top: 6, right: 0, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="monolithVoltFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--volt)" stopOpacity={0.32} />
                        <stop offset="100%" stopColor="var(--volt)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="name" hide />
                    <Tooltip content={<ThemeChartTooltip />} />
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke="var(--volt)"
                      strokeWidth={2.5}
                      fill="url(#monolithVoltFill)"
                    />
                  </AreaChart>
                ) : (
                  <BarChart data={activeChartSeries} margin={{ top: 6, right: 0, left: 0, bottom: 0 }}>
                    <XAxis
                      dataKey="name"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
                    />
                    <Tooltip content={<ThemeChartTooltip />} cursor={{ fill: 'var(--hairline)' }} />
                    <Bar dataKey="value" fill="var(--volt)" radius={[7, 7, 2, 2]} />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          )}
        </SpotlightSurface>
      </section>

      {/* INTERACTIVE PROPORTIONAL SPECTRUM */}
      <section className="px-4 sm:px-0 py-5 border-b border-[var(--hairline)] space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold text-muted-foreground">
            Category Spectrum
          </h2>
          <span className="text-xs text-muted-foreground">Tap any block</span>
        </div>
        <ProportionalBar
          segments={breakdown}
          total={totalExpense}
          onSelectSegment={(seg) => setInspectedCat(seg.id)}
        />
      </section>

      {/* EDGE-TO-EDGE HAIRLINE CATEGORY LEDGER */}
      <section className="divide-y divide-[var(--hairline)] border-b border-[var(--hairline)]">
        {breakdown.length === 0 ? (
          <p className="px-4 sm:px-0 py-10 text-center text-xs text-muted-foreground">
            No expenses recorded for this period.
          </p>
        ) : (
          breakdown.map((item) => {
            const pct = totalExpense > 0 ? (item.value / totalExpense) * 100 : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setInspectedCat(item.id)}
                className="w-full text-left px-4 sm:px-1 py-4 flex items-center justify-between gap-4 active:scale-[0.99] active:bg-foreground/[0.03] transition-all cursor-pointer"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.color, boxShadow: `0 0 8px ${item.color}55` }}
                    />
                    <span className="text-sm font-semibold text-foreground truncate">{item.label}</span>
                    <span className="text-[11px] font-medium text-muted-foreground num-hero shrink-0">
                      {pct.toFixed(0)}%
                    </span>
                  </div>
                  <div className="max-w-[240px]">
                    <KineticProgressTrack percent={pct} customColor={item.color} heightClass="h-1.5" />
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-semibold num-hero text-foreground kinova-money">
                    RM{'\u00A0'}{item.value.toFixed(0)}
                  </span>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </div>
              </button>
            );
          })
        )}
      </section>

      {/* MONTHLY SAVINGS LEDGER */}
      <section className="pt-6">
        <div className="px-4 sm:px-0 pb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-muted-foreground">
            Monthly Net Savings
          </h2>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {['all', ...availableYears.slice(0, 4)].map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => setSavingsYearFilter(yr)}
                className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer active:scale-95 transition-all ${
                  savingsYearFilter === yr
                    ? 'bg-[var(--volt)] text-[var(--volt-fg)]'
                    : 'border border-[var(--hairline)] bg-[var(--surface-elevated)] text-muted-foreground hover:text-foreground'
                }`}
              >
                {yr === 'all' ? 'All' : yr}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-[var(--hairline)]">
          {displayedSavingsMonths.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => {
                setSelectedMonth(m.key);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="w-full text-left px-4 sm:px-1 py-4 flex items-center justify-between gap-3 active:scale-[0.99] active:bg-foreground/[0.03] transition-all cursor-pointer"
            >
              <div>
                <p className="text-sm font-semibold text-foreground">{formatPeriodDisplay(m.key)}</p>
                <p className="text-xs text-muted-foreground kinova-money">
                  In RM{'\u00A0'}{m.income.toFixed(0)} · Out RM{'\u00A0'}{m.expense.toFixed(0)}
                </p>
              </div>
              <span
                className="text-sm font-semibold num-hero kinova-money"
                style={{ color: m.saved >= 0 ? 'var(--volt)' : 'var(--coral)' }}
              >
                {m.saved >= 0 ? '+' : '−'}RM{'\u00A0'}{Math.abs(m.saved).toFixed(0)}
              </span>
            </button>
          ))}
        </div>
      </section>

      <InspectorDrawer
        open={Boolean(inspectedCat)}
        onClose={() => setInspectedCat(null)}
        placement="center"
        title={inspectedCat || ''}
        subtitle={`${inspectedTxs.length} expenses · ${formatPeriodDisplay(selectedMonth)}`}
        footer={
          inspectedCat ? (
            <Link
              href={`/transactions?category=${encodeURIComponent(inspectedCat)}`}
              className="monolith-btn-primary w-full"
            >
              <span>Full Ledger</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          ) : undefined
        }
      >
        <div className="divide-y divide-[var(--hairline)]">
          {inspectedTxs.map((tx) => (
            <div key={tx.id} className="py-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground truncate">{tx.description || tx.category}</p>
                <p className="text-[11px] font-mono text-muted-foreground">{tx.date}</p>
              </div>
              <span className="text-sm font-mono font-bold text-foreground shrink-0 kinova-money">
                RM{'\u00A0'}{getAmountInBaseCurrency(tx.amount, tx.currency, tx.baseAmount).toFixed(2)}
              </span>
            </div>
          ))}
        </div>
      </InspectorDrawer>
    </div>
  );
}

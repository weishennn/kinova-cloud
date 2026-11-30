'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  CloudAlert,
  Plus,
  Search,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { useAppStore } from '@/stores/app-store';
import { Transaction, useTransactions } from '@/hooks/useTransactions';
import { useMonthList } from '@/hooks/useSheets';
import { getAmountInBaseCurrency, ACCOUNTING_BASE_CURRENCY } from '@/lib/currency';
import { getLocalDateString, getTransactionRecordedInfo, parseLocalDate } from '@/lib/date-helper';
import { formatPeriodDisplay } from '@/lib/period-helper';
import { generateProactiveAlerts, type ProactiveAlert } from '@/lib/proactive-alerts';
import { SETTINGS_UPDATED_EVENT } from '@/lib/cloud-settings-sync';
import { CATEGORY_COLORS } from '@/lib/design-tokens';
import {
  calculateDailySafeSpend,
  countActiveBudgetMonths,
  getMonthDaysInfo,
  isTripQuarantinedExpense,
  predictMonthlySavingsAndInvestments,
} from '@/lib/category-budget-helper';
import { MonthRibbon } from '@/components/monolith/month-ribbon';
import { ProportionalBar } from '@/components/monolith/proportional-bar';
import { ThemeChartTooltip } from '@/components/monolith/theme-chart-tooltip';
import { AnimatedNumber } from '@/components/shared/animated-number';
import { SmartQuickInput } from '@/components/shared/smart-quick-input';
import { TransactionDetailModal } from '@/components/shared/transaction-detail-modal';
import { RecurringCommitments } from '@/components/dashboard/recurring-commitments';
import { AiIntelligenceHub } from '@/components/dashboard/ai-intelligence-hub';
import { InstallmentDashboard } from '@/components/dashboard/installment-dashboard';
import { IncomeAdvisor } from '@/components/dashboard/income-advisor';
import { ClaimsCalendar } from '@/components/invoices/claims-calendar';
import { useSyncAndRefresh } from '@/hooks/useSyncAndRefresh';
import { toast } from 'sonner';

const moneyFormat = new Intl.NumberFormat('en-MY', {
  style: 'currency',
  currency: ACCOUNTING_BASE_CURRENCY,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatMoney(amount: number) {
  return moneyFormat.format(amount).replace(/ /g, '\u00A0');
}

const AreaChart = dynamic(() => import('recharts').then((mod) => mod.AreaChart), { ssr: false });
const Area = dynamic(() => import('recharts').then((mod) => mod.Area), { ssr: false });
const XAxis = dynamic(() => import('recharts').then((mod) => mod.XAxis), { ssr: false });
const Tooltip = dynamic(() => import('recharts').then((mod) => mod.Tooltip), { ssr: false });
const ResponsiveContainer = dynamic(() => import('recharts').then((mod) => mod.ResponsiveContainer), { ssr: false });

function currentMonthValue() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function monthName(monthValue: string) {
  return formatPeriodDisplay(monthValue, 'en-MY');
}

function dateGroupLabel(value: string) {
  if (value === getLocalDateString()) return 'Today';
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (value === getLocalDateString(yesterday)) return 'Yesterday';
  const date = parseLocalDate(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('en-MY', { weekday: 'short', day: 'numeric', month: 'short' }).format(date);
}

function signedAmount(transaction: Transaction) {
  const amount = getAmountInBaseCurrency(transaction.amount, transaction.currency, transaction.baseAmount);
  const isSell =
    transaction.type === 'investment' &&
    (transaction.subCategory?.toUpperCase() === 'SELL' || /^(SELL)\b/i.test(transaction.description || ''));
  const sign = transaction.type === 'income' || isSell ? '+' : '−';
  return `${sign}${formatMoney(amount)}`;
}

export function CashflowCockpit() {
  const router = useRouter();
  const { selectedMonth, setSelectedMonth, setQuickAddOpen, setAiPrefill } = useAppStore();
  const { data: sheetMonths = [] } = useMonthList();
  const { transactions = [], isLoading, error } = useTransactions(selectedMonth ? { period: selectedMonth } : undefined);
  const { transactions: allLedgerTransactions = [] } = useTransactions({ period: 'all' });
  const { syncAndRefresh } = useSyncAndRefresh();

  const [selectedTransaction, setSelectedTransaction] = useState<Transaction | null>(null);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [activeAlertFilter, setActiveAlertFilter] = useState<{
    label: string;
    txIds: string[];
    category?: string;
  } | null>(null);
  const [homeTab, setHomeTab] = useState<'recent' | 'calendar' | 'intelligence'>('recent');
  const [userBudgetCap, setUserBudgetCap] = useState<number | undefined>(undefined);
  const [currentAlertIndex, setCurrentAlertIndex] = useState(0);

  useEffect(() => {
    const loadBudget = () => {
      try {
        const saved = localStorage.getItem('cashflow_monthly_budget');
        if (saved && parseFloat(saved) > 0) {
          setUserBudgetCap(parseFloat(saved));
        } else {
          setUserBudgetCap(undefined);
        }
      } catch {}
    };
    loadBudget();
    window.addEventListener(SETTINGS_UPDATED_EVENT, loadBudget);
    return () => window.removeEventListener(SETTINGS_UPDATED_EVENT, loadBudget);
  }, []);

  const fullLedgerTransactions = useMemo(
    () => (allLedgerTransactions.length > 0 ? allLedgerTransactions : transactions),
    [allLedgerTransactions, transactions]
  );

  const proactiveAlerts = useMemo(
    () => generateProactiveAlerts(fullLedgerTransactions, userBudgetCap),
    [fullLedgerTransactions, userBudgetCap]
  );

  const activeAlert =
    proactiveAlerts.length > 0 ? proactiveAlerts[currentAlertIndex % proactiveAlerts.length] : null;

  const handleAlertAction = (alert: ProactiveAlert) => {
    if (alert.type === 'habit_anticipation') {
      const now = new Date();
      const isDinner = now.getHours() >= 17;
      setAiPrefill({
        kind: 'transaction',
        data: {
          description: '',
          amount: 0,
          category: 'Food & Dining',
          currency: 'MYR',
          date: getLocalDateString(),
          type: 'Expense',
        },
      });
      setQuickAddOpen(true);
      toast.info(isDinner ? '记录今晚的晚餐 🍲' : '记录今天的午餐 🍱');
      return;
    }

    if (alert.type === 'habit_discovery') {
      router.push('/settings#kinova-knows');
      return;
    }

    setActiveCategory(null);
    setActiveAlertFilter({
      label: alert.title,
      txIds: alert.matchingTransactionIds,
      category: alert.actionCategory,
    });
    setHomeTab('recent');
    const streamEl = document.getElementById('stream-title');
    if (streamEl) streamEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const currentMonth = currentMonthValue();

  const visibleTransactions = useMemo(() => {
    if (selectedMonth === 'all') return transactions.filter((t) => t.date && t.id !== 'tx_sample');
    if (selectedMonth.startsWith('year-')) {
      const year = selectedMonth.slice(5);
      return transactions.filter((t) => t.date?.startsWith(year) && t.id !== 'tx_sample');
    }
    return transactions.filter((t) => t.date?.startsWith(selectedMonth) && t.id !== 'tx_sample');
  }, [selectedMonth, transactions]);

  const totals = useMemo(
    () =>
      visibleTransactions.reduce(
        (result, transaction) => {
          const amount = getAmountInBaseCurrency(transaction.amount, transaction.currency, transaction.baseAmount);
          const isTrade =
            String(transaction.id || '').startsWith('tx_trade_') ||
            transaction.category === 'Stocks & Crypto' ||
            transaction.subCategory?.toUpperCase() === 'SELL' ||
            transaction.subCategory?.toUpperCase() === 'BUY' ||
            /^(SELL|BUY)\s+[0-9]/i.test(transaction.description || '');

          if (transaction.type === 'income') {
            if (!isTrade) result.income += amount;
          } else if (transaction.type === 'expense') {
            result.spending += amount;
            if (!isTripQuarantinedExpense(transaction)) result.livingSpending += amount;
          } else if (transaction.type === 'investment' || isTrade) {
            const isCashSavings =
              transaction.category === 'Emergency Savings' ||
              transaction.category === 'Fixed Deposit' ||
              transaction.category === 'Other Savings';
            if (!isCashSavings) {
              const isSell =
                transaction.subCategory?.toUpperCase() === 'SELL' ||
                /^(SELL)\b/i.test(transaction.description || '');
              if (isSell) result.invested -= amount;
              else result.invested += amount;
            }
          }
          return result;
        },
        { income: 0, spending: 0, livingSpending: 0, invested: 0 }
      ),
    [visibleTransactions]
  );

  const netCashflow = totals.income - totals.spending;

  const effectiveBudgetCap = useMemo(() => {
    const base = typeof userBudgetCap === 'number' && userBudgetCap > 0 ? userBudgetCap : 3000;
    if (selectedMonth.startsWith('year-')) return base * 12;
    if (selectedMonth === 'all') return base * countActiveBudgetMonths(fullLedgerTransactions);
    return base;
  }, [userBudgetCap, selectedMonth, fullLedgerTransactions]);

  const unpaidCommittedReserve = useMemo(() => {
    if (selectedMonth === 'all' || selectedMonth.startsWith('year-')) return 0;
    try {
      const daysInfo = getMonthDaysInfo(selectedMonth);
      if (daysInfo.isPastMonth) return 0;
      const pred = predictMonthlySavingsAndInvestments(fullLedgerTransactions, { selectedMonth });
      return pred.unpaidCommittedReserve || 0;
    } catch {
      return 0;
    }
  }, [fullLedgerTransactions, selectedMonth]);

  const dailySafeInfo = useMemo(
    () =>
      selectedMonth === 'all'
        ? null
        : calculateDailySafeSpend(effectiveBudgetCap, totals.livingSpending, selectedMonth, undefined, {
            unpaidReserve: unpaidCommittedReserve,
          }),
    [effectiveBudgetCap, totals.livingSpending, selectedMonth, unpaidCommittedReserve]
  );

  const categoryTotals = useMemo(() => {
    const byCategory = new Map<string, number>();
    visibleTransactions
      .filter((t) => t.type === 'expense')
      .forEach((t) => {
        byCategory.set(
          t.category,
          (byCategory.get(t.category) || 0) + getAmountInBaseCurrency(t.amount, t.currency, t.baseAmount)
        );
      });
    return Array.from(byCategory.entries())
      .map(([name, amount]) => ({
        id: name,
        label: name,
        value: amount,
        color: CATEGORY_COLORS[name] || '#D2FF28',
      }))
      .sort((a, b) => b.value - a.value);
  }, [visibleTransactions]);

  const savingsThisPeriod = useMemo(() => {
    let total = 0;
    for (const t of visibleTransactions) {
      if (!t.notes) continue;
      const match = t.notes.match(/\[优惠抵扣:\s*-[A-Z]{3}\s*([0-9]+(?:\.[0-9]+)?)/i);
      if (match) {
        const val = parseFloat(match[1]);
        if (Number.isFinite(val)) total += val;
      }
    }
    return Number(total.toFixed(2));
  }, [visibleTransactions]);

  const filteredRecent = useMemo(() => {
    let list = visibleTransactions;
    if (activeAlertFilter) {
      if (activeAlertFilter.txIds && activeAlertFilter.txIds.length > 0) {
        const idSet = new Set(activeAlertFilter.txIds);
        const matched = fullLedgerTransactions.filter((t) => idSet.has(t.id));
        if (matched.length > 0) list = matched;
      } else if (activeAlertFilter.category) {
        list = visibleTransactions.filter(
          (t) => t.type === 'expense' && t.category.toLowerCase().includes(activeAlertFilter.category!.toLowerCase())
        );
      }
    } else if (activeCategory) {
      list = visibleTransactions.filter((t) => t.type === 'expense' && t.category === activeCategory);
    }
    return (Array.isArray(list) ? list.slice() : [])
      .sort((a, b) => {
        const dateCmp = (b.date || '').localeCompare(a.date || '');
        if (dateCmp !== 0) return dateCmp;
        const rowA = typeof a._rowIndex === 'number' ? a._rowIndex : Number.MAX_SAFE_INTEGER;
        const rowB = typeof b._rowIndex === 'number' ? b._rowIndex : Number.MAX_SAFE_INTEGER;
        return rowB - rowA;
      })
      .slice(0, activeAlertFilter ? 20 : 12);
  }, [activeAlertFilter, activeCategory, fullLedgerTransactions, visibleTransactions]);

  const recentGroups = useMemo(() => {
    const groups = new Map<string, Transaction[]>();
    filteredRecent.forEach((transaction) => {
      const txDate = transaction.date || getLocalDateString();
      const group = groups.get(txDate) || [];
      group.push(transaction);
      groups.set(txDate, group);
    });
    return Array.from(groups.entries()).map(([date, items]) => ({ date, label: dateGroupLabel(date), items }));
  }, [filteredRecent]);

  const periodKind = selectedMonth === 'all' ? 'all' : selectedMonth.startsWith('year-') ? 'year' : 'month';
  const trendData = useMemo(() => {
    const byPeriod = new Map<string, { income: number; expense: number }>();
    const monthKeys =
      periodKind === 'year'
        ? Array.from({ length: 12 }, (_, idx) => `${selectedMonth.slice(5)}-${String(idx + 1).padStart(2, '0')}`)
        : periodKind === 'all'
        ? Array.from(
            new Set(
              visibleTransactions
                .map((t) => (t.date || '').slice(0, 7))
                .filter((v) => /^\d{4}-\d{2}$/.test(v))
            )
          )
            .sort()
            .slice(-12)
        : [];

    if (periodKind === 'month') {
      const [year, month] = selectedMonth.split('-').map(Number);
      const daysInMonth = year && month ? new Date(year, month, 0).getDate() : 31;
      const lastVisibleDay = selectedMonth === currentMonth ? new Date().getDate() : daysInMonth;
      for (let day = 1; day <= lastVisibleDay; day += 1) {
        byPeriod.set(`${selectedMonth}-${String(day).padStart(2, '0')}`, { income: 0, expense: 0 });
      }
      visibleTransactions.forEach((t) => {
        const key = (t.date || '').slice(0, 10);
        const bucket = byPeriod.get(key);
        if (!bucket) return;
        const amt = getAmountInBaseCurrency(t.amount, t.currency, t.baseAmount);
        if (t.type === 'income') bucket.income += amt;
        if (t.type === 'expense') bucket.expense += amt;
      });
      return Array.from(byPeriod.entries()).map(([date, values]) => ({
        label: String(Number(date.slice(8, 10))),
        ...values,
      }));
    }

    monthKeys.forEach((key) => byPeriod.set(key, { income: 0, expense: 0 }));
    visibleTransactions.forEach((t) => {
      const key = (t.date || '').slice(0, 7);
      const bucket = byPeriod.get(key);
      if (!bucket) return;
      const amt = getAmountInBaseCurrency(t.amount, t.currency, t.baseAmount);
      if (t.type === 'income') bucket.income += amt;
      if (t.type === 'expense') bucket.expense += amt;
    });
    return Array.from(byPeriod.entries()).map(([key, values]) => ({
      label: new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1).toLocaleString('en-MY', {
        month: 'short',
      }),
      ...values,
    }));
  }, [currentMonth, periodKind, selectedMonth, visibleTransactions]);

  const hasTrendData = trendData.some((p) => p.income > 0 || p.expense > 0);

  return (
    <div className="monolith-page">
      {/* 1. Thumb-Swipeable Month Ribbon */}
      <MonthRibbon
        selectedMonth={selectedMonth}
        onSelectMonth={setSelectedMonth}
        sheetMonths={sheetMonths}
        transactions={fullLedgerTransactions}
      />

      {/* 2. AI Smart Quick Entry Bar */}
      <section className="px-4 sm:px-0 pt-2 pb-4 border-b border-[var(--hairline)]" aria-label="Gemini quick entry">
        <SmartQuickInput />
      </section>

      {/* 3. ZERO-CARD FULL-BLEED EDITORIAL HERO */}
      <section className="px-4 sm:px-0 pt-5 pb-6 border-b border-[var(--hairline)] space-y-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-mono uppercase tracking-[0.16em] text-muted-foreground">
            NET CASHFLOW · {monthName(selectedMonth).toUpperCase()}
          </span>
          <button
            type="button"
            onClick={() => setQuickAddOpen(true)}
            className="monolith-btn-primary !min-h-[34px] !px-3.5 text-xs"
            aria-label="Add expense"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Record</span>
          </button>
        </div>

        <div>
          {isLoading && transactions.length === 0 ? (
            <div className="h-14 w-60 rounded-2xl bg-[var(--hairline)] animate-pulse" />
          ) : (
            <div
              className={`text-[44px] sm:text-[64px] leading-none font-bold font-mono tracking-[-0.04em] tabular-nums kinova-money ${
                netCashflow < 0 ? 'text-[var(--coral)]' : 'text-foreground'
              }`}
            >
              <AnimatedNumber value={netCashflow} showPlus animateOnMount />
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs font-mono text-muted-foreground kinova-money">
            <span>
              In <strong className="text-foreground">+{formatMoney(totals.income)}</strong>
            </span>
            <span>
              Out <strong className="text-[var(--coral)]">−{formatMoney(totals.spending)}</strong>
            </span>
            {totals.invested !== 0 && (
              <span>
                Invest <strong style={{ color: 'var(--volt)' }}>{formatMoney(totals.invested)}</strong>
              </span>
            )}
          </div>
        </div>

        {/* Full-Bleed Cashflow Curve */}
        {hasTrendData && (
          <div className="h-[145px] w-full pt-1">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendData} margin={{ top: 6, right: 0, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="cockpitVoltFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--volt)" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="var(--volt)" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="cockpitCoralFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--coral)" stopOpacity={0.2} />
                    <stop offset="100%" stopColor="var(--coral)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="label" hide />
                <Tooltip content={<ThemeChartTooltip />} />
                <Area type="monotone" dataKey="income" name="Income" stroke="var(--volt)" strokeWidth={2.2} fill="url(#cockpitVoltFill)" />
                <Area type="monotone" dataKey="expense" name="Expenses" stroke="var(--coral)" strokeWidth={2} fill="url(#cockpitCoralFill)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* 4. HORIZONTAL THUMB-SWIPE TELEMETRY DECK */}
      <section className="py-5 border-b border-[var(--hairline)]">
        <div className="flex gap-3 overflow-x-auto no-scrollbar snap-x snap-mandatory px-4 sm:px-0">
          {/* Card 1: Safe Daily Runway */}
          <Link
            href="/budget"
            className="snap-start shrink-0 w-[78vw] sm:w-[270px] rounded-[24px] border border-[var(--hairline)] bg-[var(--card)] p-5 space-y-2.5 active:scale-[0.98] transition-transform"
          >
            <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              <span>Safe Daily</span>
              <span>{dailySafeInfo ? `${dailySafeInfo.daysRemaining}D Left` : 'All'}</span>
            </div>
            <div
              className={`text-3xl font-bold font-mono tabular-nums tracking-tight kinova-money ${
                dailySafeInfo?.isOverBudget ? 'text-[var(--coral)]' : 'text-foreground'
              }`}
            >
              {dailySafeInfo ? formatMoney(dailySafeInfo.dailyAllowance) : formatMoney(totals.livingSpending)}
            </div>
            <p className="text-[11px] font-mono text-muted-foreground truncate kinova-money">
              Cap {formatMoney(effectiveBudgetCap)} · Tap for envelopes
            </p>
          </Link>

          {/* Card 2: Financial Radar / Proactive Alert */}
          <div className="snap-start shrink-0 w-[82vw] sm:w-[320px] rounded-[24px] border border-[var(--hairline)] bg-[var(--card)] p-5 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                {activeAlert && (activeAlert.severity === 'critical' || activeAlert.severity === 'warning') ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-[var(--coral)]" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--volt)' }} />
                )}
                <span>{activeAlert ? 'Radar Alert' : 'Radar'}</span>
              </span>
              {proactiveAlerts.length > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setCurrentAlertIndex((p) => (p - 1 + proactiveAlerts.length) % proactiveAlerts.length)}
                    aria-label="Previous alert"
                    className="h-6 w-6 rounded-full border border-[var(--hairline)] flex items-center justify-center cursor-pointer"
                  >
                    <ChevronLeft className="h-3 w-3" />
                  </button>
                  <span className="text-[10px] font-mono text-muted-foreground">
                    {(currentAlertIndex % proactiveAlerts.length) + 1}/{proactiveAlerts.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCurrentAlertIndex((p) => (p + 1) % proactiveAlerts.length)}
                    aria-label="Next alert"
                    className="h-6 w-6 rounded-full border border-[var(--hairline)] flex items-center justify-center cursor-pointer"
                  >
                    <ChevronRight className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>
            <p className="text-sm font-bold text-foreground line-clamp-1">
              {activeAlert
                ? activeAlert.title
                : savingsThisPeriod > 0
                ? `Saved ${formatMoney(savingsThisPeriod)} in deals`
                : categoryTotals[0]
                ? `${categoryTotals[0].label} leads spend`
                : 'Radar ready'}
            </p>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] text-muted-foreground line-clamp-1 flex-1">
                {activeAlert ? activeAlert.message : 'Live pacing & habit intelligence active.'}
              </p>
              {activeAlert && (
                <button
                  type="button"
                  onClick={() => handleAlertAction(activeAlert)}
                  className="text-[11px] font-mono font-bold underline underline-offset-4 shrink-0 cursor-pointer"
                  style={{ color: 'var(--volt)' }}
                >
                  {activeAlert.actionLabel}
                </button>
              )}
            </div>
          </div>

          {/* Card 3: Capital Deployed */}
          <Link
            href="/investments"
            className="snap-start shrink-0 w-[78vw] sm:w-[270px] rounded-[24px] border border-[var(--hairline)] bg-[var(--card)] p-5 space-y-2.5 active:scale-[0.98] transition-transform"
          >
            <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              <span>Invested</span>
              <TrendingUp className="h-3.5 w-3.5" style={{ color: 'var(--volt)' }} />
            </div>
            <div className="text-3xl font-bold font-mono tabular-nums tracking-tight text-foreground kinova-money">
              {formatMoney(totals.invested)}
            </div>
            <p className="text-[11px] font-mono text-muted-foreground truncate">
              Open Wealth Terminal →
            </p>
          </Link>
        </div>
      </section>

      {/* 5. INTERACTIVE CATEGORY SPECTRUM */}
      {categoryTotals.length > 0 && (
        <section className="px-4 sm:px-0 py-5 border-b border-[var(--hairline)] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-mono uppercase tracking-widest text-muted-foreground">
              Spending Spectrum
            </h2>
            <Link href="/analytics" className="text-[11px] font-mono text-muted-foreground hover:text-foreground">
              Analytics →
            </Link>
          </div>
          <ProportionalBar
            segments={categoryTotals}
            total={totals.spending}
            onSelectSegment={(seg) => {
              setActiveAlertFilter(null);
              setActiveCategory((prev) => (prev === seg.id ? null : seg.id));
              setHomeTab('recent');
            }}
          />
        </section>
      )}

      {/* 6. UNDERLINE SWITCHER: Activity | Calendar | Plans & AI */}
      <div className="px-4 sm:px-0 flex items-center justify-between border-b border-[var(--hairline)]">
        <div className="flex items-center gap-6">
          {(
            [
              { id: 'recent', label: 'Activity' },
              { id: 'calendar', label: 'Calendar' },
              { id: 'intelligence', label: 'Plans & AI' },
            ] as const
          ).map((tab) => {
            const active = homeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setHomeTab(tab.id)}
                className={`relative py-4 text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                  active ? 'text-foreground' : 'text-muted-foreground'
                }`}
              >
                {tab.label}
                {active && (
                  <motion.div
                    layoutId="monolith-home-tab"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[var(--volt)]"
                  />
                )}
              </button>
            );
          })}
        </div>

        <Link
          href="/transactions"
          className="inline-flex items-center gap-1 text-xs font-mono text-muted-foreground hover:text-foreground"
        >
          <span>Ledger</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* 7. STREAM / CALENDAR / PLANS */}
      <section id="stream-title">
        {homeTab === 'calendar' ? (
          <div className="px-4 sm:px-0 py-5">
            <ClaimsCalendar transactions={transactions} />
          </div>
        ) : homeTab === 'intelligence' ? (
          <div className="px-4 sm:px-0 py-5 space-y-6">
            <AiIntelligenceHub
              userBudgetCap={userBudgetCap}
              allTransactions={fullLedgerTransactions}
              selectedMonthTransactions={visibleTransactions}
              selectedMonth={selectedMonth}
              liveIncome={totals.income}
              liveExpense={totals.spending}
              liveInvested={totals.invested}
            />
            <InstallmentDashboard />
            <RecurringCommitments />
            <IncomeAdvisor
              liveIncome={totals.income}
              liveExpense={totals.spending}
              liveInvested={totals.invested}
              monthTransactions={visibleTransactions}
              allTransactions={fullLedgerTransactions}
              monthLabel={monthName(selectedMonth)}
            />
          </div>
        ) : (
          <div>
            {(activeAlertFilter || activeCategory) && (
              <div className="px-4 sm:px-0 py-3 border-b border-[var(--hairline)] flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    setActiveAlertFilter(null);
                    setActiveCategory(null);
                  }}
                  className="inline-flex items-center gap-2 rounded-full bg-[var(--volt)] text-[var(--volt-fg)] px-3 py-1 text-xs font-bold cursor-pointer"
                >
                  <span>
                    {activeAlertFilter
                      ? `${activeAlertFilter.label} (${filteredRecent.length})`
                      : activeCategory}
                  </span>
                  <span aria-hidden="true">×</span>
                </button>
              </div>
            )}

            {isLoading && filteredRecent.length === 0 ? (
              <div className="px-4 sm:px-0 py-8 space-y-3">
                <div className="h-12 rounded-xl bg-[var(--hairline)] animate-pulse" />
                <div className="h-12 rounded-xl bg-[var(--hairline)] animate-pulse" />
                <div className="h-12 rounded-xl bg-[var(--hairline)] animate-pulse" />
              </div>
            ) : error ? (
              <div className="px-4 sm:px-0 py-10 text-center space-y-3">
                <CloudAlert className="h-6 w-6 mx-auto text-[var(--coral)]" />
                <p className="text-xs text-muted-foreground">Cash flow could not be loaded.</p>
                <button type="button" onClick={() => void syncAndRefresh()} className="monolith-btn-primary text-xs">
                  Retry Sync
                </button>
              </div>
            ) : filteredRecent.length === 0 ? (
              <div className="px-4 sm:px-0 py-12 text-center space-y-3">
                <Search className="h-6 w-6 mx-auto text-muted-foreground" />
                <p className="text-sm font-medium text-foreground">
                  {activeCategory ? `No ${activeCategory} entries in this period.` : 'No transactions in this period yet.'}
                </p>
                <button type="button" onClick={() => setQuickAddOpen(true)} className="monolith-btn-primary text-xs">
                  <Wallet className="h-3.5 w-3.5" />
                  <span>Add first entry</span>
                </button>
              </div>
            ) : (
              <div>
                <AnimatePresence initial={false}>
                  {recentGroups.map((group) => (
                    <div key={group.date}>
                      <div className="px-4 sm:px-0 py-2 text-[10px] font-mono uppercase tracking-widest text-muted-foreground border-b border-[var(--hairline)]">
                        {group.label}
                      </div>
                      <div className="divide-y divide-[var(--hairline)]">
                        {group.items.map((transaction) => {
                          const rec = getTransactionRecordedInfo(transaction);
                          return (
                            <button
                              type="button"
                              key={transaction.id}
                              onClick={() => setSelectedTransaction(transaction)}
                              className="w-full min-h-[60px] text-left px-4 sm:px-0 py-3.5 flex items-center justify-between gap-3 active:bg-foreground/[0.04] cursor-pointer transition-colors"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <span
                                  className="h-9 w-9 rounded-full border border-[var(--hairline)] flex items-center justify-center shrink-0"
                                  style={{
                                    color:
                                      transaction.type === 'income' || transaction.type === 'investment'
                                        ? 'var(--volt)'
                                        : 'var(--coral)',
                                  }}
                                >
                                  {transaction.type === 'income' ? (
                                    <ArrowDownLeft className="h-4 w-4" />
                                  ) : transaction.type === 'investment' ? (
                                    <TrendingUp className="h-4 w-4" />
                                  ) : (
                                    <ArrowUpRight className="h-4 w-4" />
                                  )}
                                </span>

                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-foreground truncate">
                                    {transaction.description || transaction.category}
                                  </p>
                                  <p className="text-[11px] font-mono text-muted-foreground truncate">
                                    {transaction.category}
                                    {transaction.subCategory && transaction.subCategory !== transaction.category
                                      ? ` · ${transaction.subCategory}`
                                      : ''}
                                    {rec ? ` · ${rec.compactLabel}` : ''}
                                    {transaction.receiptUrl ? ' · Receipt' : ''}
                                  </p>
                                </div>
                              </div>

                              <span
                                className="text-sm font-mono font-bold tabular-nums shrink-0 kinova-money"
                                style={{
                                  color:
                                    transaction.type === 'income'
                                      ? 'var(--volt)'
                                      : transaction.type === 'investment'
                                      ? 'var(--foreground)'
                                      : 'var(--coral)',
                                }}
                              >
                                {signedAmount(transaction)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </AnimatePresence>
              </div>
            )}
          </div>
        )}
      </section>

      <TransactionDetailModal transaction={selectedTransaction} onClose={() => setSelectedTransaction(null)} />
    </div>
  );
}

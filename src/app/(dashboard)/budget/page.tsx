'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Check,
  X,
  Lock,
  Unlock,
  ChevronRight,
  SlidersHorizontal,
  Sparkles,
  ExternalLink,
  Plane,
  RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { addUnifiedRow, applyOptimisticAddToQueryCache, useMonthList } from '@/hooks/useSheets';
import { useTransactions } from '@/hooks/useTransactions';
import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';
import { AnimatedNumber } from '@/components/shared/animated-number';
import { MonthRibbon } from '@/components/monolith/month-ribbon';
import { InspectorDrawer } from '@/components/monolith/inspector-drawer';
import { getAmountInBaseCurrency } from '@/lib/currency';
import { getLocalDateString } from '@/lib/date-helper';
import { buildPeriodCatalog, formatPeriodDisplay } from '@/lib/period-helper';
import { useAppStore } from '@/stores/app-store';
import { RecurringCommitments } from '@/components/dashboard/recurring-commitments';
import { InstallmentDashboard } from '@/components/dashboard/installment-dashboard';
import {
  getSavedCategoryCaps,
  getLockedCategoryCaps,
  saveLockedCategoryCaps,
  getAllBudgetCategoryRows,
  getTripEnvelopeSummaries,
  saveCategoryCaps,
  calculateDailySafeSpend,
  getMonthDaysInfo,
  isTripQuarantinedExpense,
  countActiveBudgetMonths,
  resolveCategoryCapValue,
  DEFAULT_CATEGORY_CAPS,
  generateIntelligentCategoryCaps,
  getPaydayCycleIntelligence,
  predictMonthlySavingsAndInvestments,
  fitCapsToLivingBudget,
  getCategoryRealtimeBudgetStatus,
  type CategoryRebalanceSuggestion,
} from '@/lib/category-budget-helper';
import { CANONICAL_EXPENSE_CATEGORIES, normalizeToCanonicalCategory } from '@/lib/canonical-categories';
import { saveSettingWithCloudSync, SETTINGS_UPDATED_EVENT } from '@/lib/cloud-settings-sync';

export default function BudgetPage() {
  const queryClient = useQueryClient();
  const { selectedMonth, setSelectedMonth } = useAppStore();
  const { data: sheetMonths = [] } = useMonthList();
  const { transactions = [], isLoading } = useTransactions(selectedMonth ? { period: selectedMonth } : undefined);
  const { transactions: allTransactions = [] } = useTransactions({ period: 'all' });

  const [section, setSection] = useState<'envelopes' | 'whatif' | 'bills'>('envelopes');
  const [simDailyTrim, setSimDailyTrim] = useState(0);
  const [simYield, setSimYield] = useState(6);
  const [inspectedCategory, setInspectedCategory] = useState<string | null>(null);
  const [isEditingBudget, setIsEditingBudget] = useState(false);
  const [monthlyBudget, setMonthlyBudget] = useState(3000);
  const [budgetValue, setBudgetValue] = useState('3000');
  const [categoryCaps, setCategoryCaps] = useState<Record<string, number>>(DEFAULT_CATEGORY_CAPS);
  const [lockedCategories, setLockedCategories] = useState<Record<string, boolean>>({});
  const [isAutoTuneOpen, setIsAutoTuneOpen] = useState(false);
  const [customCapsDraft, setCustomCapsDraft] = useState<Record<string, number>>({});

  useLockBodyScroll(isAutoTuneOpen);

  const { currentMonth: currentMonthStr } = useMemo(
    () => buildPeriodCatalog(sheetMonths, selectedMonth, transactions),
    [sheetMonths, selectedMonth, transactions]
  );

  const fullLedgerTransactions = useMemo(
    () => (allTransactions.length > 0 ? allTransactions : transactions),
    [allTransactions, transactions]
  );

  const monthlyTransactions = useMemo(() => {
    if (selectedMonth === 'all') return transactions.filter((t) => t.id !== 'tx_sample' && !!t.date);
    if (selectedMonth.startsWith('year-')) {
      const y = selectedMonth.replace('year-', '');
      return transactions.filter((t) => t.id !== 'tx_sample' && !!t.date && t.date.startsWith(y));
    }
    return transactions.filter((t) => t.id !== 'tx_sample' && !!t.date && t.date.startsWith(selectedMonth));
  }, [transactions, selectedMonth]);

  const monthlyExpenses = useMemo(
    () => monthlyTransactions.filter((t) => String(t.type || '').toLowerCase() === 'expense'),
    [monthlyTransactions]
  );

  const monthlyLivingExpenses = useMemo(
    () => monthlyExpenses.filter((t) => !isTripQuarantinedExpense(t)),
    [monthlyExpenses]
  );

  const tripQuarantinedSpent = useMemo(
    () =>
      monthlyExpenses
        .filter((t) => isTripQuarantinedExpense(t))
        .reduce((sum, t) => sum + getAmountInBaseCurrency(t.amount, t.currency, t.baseAmount), 0),
    [monthlyExpenses]
  );

  const tripEnvelopes = useMemo(
    () => getTripEnvelopeSummaries(fullLedgerTransactions),
    [fullLedgerTransactions]
  );

  const totalSpent = useMemo(
    () =>
      monthlyLivingExpenses.reduce(
        (sum, t) => sum + getAmountInBaseCurrency(t.amount, t.currency, t.baseAmount),
        0
      ),
    [monthlyLivingExpenses]
  );

  useEffect(() => {
    const load = () => {
      const saved = localStorage.getItem('cashflow_monthly_budget');
      if (saved) {
        const parsed = parseFloat(saved);
        if (!isNaN(parsed) && parsed > 0) {
          setMonthlyBudget(parsed);
          setBudgetValue(saved);
        }
      }
      setCategoryCaps(getSavedCategoryCaps());
      setLockedCategories(getLockedCategoryCaps());
    };
    load();
    window.addEventListener(SETTINGS_UPDATED_EVENT, load);
    return () => window.removeEventListener(SETTINGS_UPDATED_EVENT, load);
  }, []);

  const budgetCategoryRows = useMemo(
    () =>
      getAllBudgetCategoryRows(fullLedgerTransactions, {
        caps: categoryCaps,
        lockedCaps: lockedCategories,
        targetMonth: selectedMonth,
      }),
    [fullLedgerTransactions, categoryCaps, lockedCategories, selectedMonth]
  );

  const isYearMode = selectedMonth.startsWith('year-');
  const isAllTimeMode = selectedMonth === 'all';
  const allTimeActiveMonths = useMemo(() => countActiveBudgetMonths(fullLedgerTransactions), [fullLedgerTransactions]);
  const effectiveBudget = isYearMode
    ? monthlyBudget * 12
    : isAllTimeMode
    ? monthlyBudget * allTimeActiveMonths
    : monthlyBudget;

  const intelligentPlan = useMemo(
    () =>
      generateIntelligentCategoryCaps(fullLedgerTransactions, {
        configuredCaps: categoryCaps,
        lockedCaps: lockedCategories,
      }),
    [fullLedgerTransactions, categoryCaps, lockedCategories]
  );

  const savingsPrediction = useMemo(
    () =>
      predictMonthlySavingsAndInvestments(fullLedgerTransactions, {
        selectedMonth: isYearMode || isAllTimeMode ? currentMonthStr : selectedMonth,
        baselineIncome: intelligentPlan.baselineIncome,
        savingsTargetPct: intelligentPlan.savingsTargetPct,
        investmentTargetPct: intelligentPlan.investmentTargetPct,
      }),
    [fullLedgerTransactions, selectedMonth, isYearMode, isAllTimeMode, currentMonthStr, intelligentPlan]
  );

  const heroDaysInfo = useMemo(() => (isAllTimeMode ? null : getMonthDaysInfo(selectedMonth)), [isAllTimeMode, selectedMonth]);
  const heroUnpaidReserve =
    isAllTimeMode || isYearMode || heroDaysInfo?.isPastMonth ? 0 : savingsPrediction?.unpaidCommittedReserve || 0;

  const dailyInfo = useMemo(() => {
    if (isAllTimeMode) {
      return {
        dailyAllowance: 0,
        daysRemaining: 0,
        remainingBudget: Math.max(0, effectiveBudget - totalSpent),
        safeRemainingBudget: Math.max(0, effectiveBudget - totalSpent),
        isOverBudget: totalSpent > effectiveBudget,
        isAllTime: true,
        isPastMonth: false,
      };
    }
    return {
      ...calculateDailySafeSpend(effectiveBudget, totalSpent, selectedMonth, undefined, {
        unpaidReserve: heroUnpaidReserve,
      }),
      isAllTime: false,
    };
  }, [isAllTimeMode, effectiveBudget, totalSpent, selectedMonth, heroUnpaidReserve]);

  const paydayInfo = useMemo(() => {
    const curMonthTxs = fullLedgerTransactions.filter((t) => t.date && t.date.startsWith(currentMonthStr));
    return getPaydayCycleIntelligence(curMonthTxs);
  }, [fullLedgerTransactions, currentMonthStr]);

  const foodRow = useMemo(() => budgetCategoryRows.find((r) => r.category === 'Food & Dining'), [budgetCategoryRows]);

  const configuredCapsSum = useMemo(
    () => CANONICAL_EXPENSE_CATEGORIES.reduce((sum, cat) => sum + resolveCategoryCapValue(cat, categoryCaps, 0), 0),
    [categoryCaps]
  );
  const maxLivingBudget = intelligentPlan.targetLivingBudget;
  const isCapsSumExceeded = configuredCapsSum > maxLivingBudget;

  const topRebalanceSuggestion = useMemo<CategoryRebalanceSuggestion | null>(() => {
    for (const row of budgetCategoryRows) {
      if (row.isOverCap || row.unreservedRemaining < 0) {
        const status = getCategoryRealtimeBudgetStatus(row.category, fullLedgerTransactions, categoryCaps, 0, {
          targetMonth: selectedMonth,
          lockedCaps: lockedCategories,
          maxLivingBudget,
        });
        if (status.rebalanceSuggestion?.canAutoRebalance) return status.rebalanceSuggestion;
      }
    }
    return null;
  }, [budgetCategoryRows, fullLedgerTransactions, categoryCaps, selectedMonth, lockedCategories, maxLivingBudget]);

  useEffect(() => {
    if (isAutoTuneOpen && intelligentPlan?.suggestions) {
      const draft: Record<string, number> = {};
      intelligentPlan.suggestions.forEach((s) => {
        draft[s.category] = s.suggestedCap;
      });
      setCustomCapsDraft(draft);
    }
  }, [isAutoTuneOpen, intelligentPlan]);

  const handleSaveBudget = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseFloat(budgetValue);
    if (!isNaN(parsed) && parsed > 0) {
      setMonthlyBudget(parsed);
      saveSettingWithCloudSync('cashflow_monthly_budget', budgetValue);
      setIsEditingBudget(false);
      toast.success(`Limit set to RM ${parsed.toLocaleString()}`);
    }
  };

  const toggleLockCategory = (categoryName: string) => {
    setLockedCategories((prev) => {
      const canonical = normalizeToCanonicalCategory(categoryName, 'Expense');
      const next = { ...prev, [canonical]: !prev[canonical] };
      saveLockedCategoryCaps(next);
      toast.info(next[canonical] ? `Locked ${canonical}` : `Unlocked ${canonical}`);
      return next;
    });
  };

  const updateCap = (categoryName: string, nextVal: number) => {
    const canonical = normalizeToCanonicalCategory(categoryName, 'Expense');
    const updated = { ...categoryCaps, [canonical]: Math.max(0, Math.round(nextVal)) };
    setCategoryCaps(updated);
    saveCategoryCaps(updated);
  };

  const handleZeroUnusedCategories = () => {
    const updated = { ...categoryCaps };
    let zeroedCount = 0;
    if (intelligentPlan?.suggestions) {
      intelligentPlan.suggestions.forEach((s) => {
        if (s.historicalAvg === 0 && (s.committedFloor || 0) === 0 && !lockedCategories[s.category]) {
          if (updated[s.category] !== 0) {
            updated[s.category] = 0;
            zeroedCount++;
          }
        }
      });
    }
    setCategoryCaps(updated);
    saveCategoryCaps(updated);
    toast.success(`Zeroed ${zeroedCount} unused categories to RM 0.`);
  };

  const handleSyncMonthlyBudgetToCapsSum = () => {
    if (configuredCapsSum > 0) {
      setMonthlyBudget(configuredCapsSum);
      setBudgetValue(String(configuredCapsSum));
      saveSettingWithCloudSync('cashflow_monthly_budget', String(configuredCapsSum));
      toast.success(`Monthly limit synced to RM ${configuredCapsSum.toLocaleString()}`);
    }
  };

  const handleAllocatePayday = async () => {
    const transfers = paydayInfo.envelopePlan?.proposedTransfers || [];
    const fallbackDate = getLocalDateString();
    for (const tr of transfers) {
      const tempId = tr.id || `tx_env_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const txDate = tr.date || fallbackDate;
      const txMonth = txDate.slice(0, 7) || currentMonthStr;
      const rowData = {
        Id: tempId,
        id: tempId,
        Date: txDate,
        date: txDate,
        Type: 'investment',
        type: 'investment',
        Category: tr.category,
        category: tr.category,
        SubCategory: tr.subCategory,
        subCategory: tr.subCategory,
        Description: tr.description,
        description: tr.description,
        Amount: tr.amount,
        amount: tr.amount,
        Currency: 'MYR',
        currency: 'MYR',
        TripTag: '',
        tripTag: '',
        ReceiptUrl: '',
        receiptUrl: '',
        Notes: tr.notes,
        notes: tr.notes,
        _month: txMonth,
        _rowIndex: 2,
      };
      applyOptimisticAddToQueryCache(queryClient, txMonth, rowData);
      void addUnifiedRow(txMonth, rowData);
    }
    queryClient.invalidateQueries({ queryKey: ['sheet'] });
    queryClient.invalidateQueries({ queryKey: ['overview'] });
    queryClient.invalidateQueries({ queryKey: ['budget'] });
    toast.success('Payday envelopes allocated.');
  };

  const simProjection = useMemo(() => {
    const remDays = Math.max(1, savingsPrediction.daysRemaining || 15);
    const monthSave = savingsPrediction.predictedSavingsAmount + simDailyTrim * remDays;
    const monthlyContrib = Math.max(0, monthSave + savingsPrediction.predictedInvestmentAmount);
    const r = simYield / 100 / 12;
    const fv5y = r > 0 ? monthlyContrib * ((Math.pow(1 + r, 60) - 1) / r) : monthlyContrib * 60;
    const baseContrib = Math.max(
      0,
      savingsPrediction.predictedSavingsAmount + savingsPrediction.predictedInvestmentAmount
    );
    const base5y = r > 0 ? baseContrib * ((Math.pow(1 + r, 60) - 1) / r) : baseContrib * 60;
    return { monthSave, fv5y, delta5y: Math.max(0, fv5y - base5y) };
  }, [simDailyTrim, simYield, savingsPrediction]);

  const inspectedRow = useMemo(
    () => budgetCategoryRows.find((r) => r.category === inspectedCategory) || null,
    [budgetCategoryRows, inspectedCategory]
  );

  const inspectedTxs = useMemo(() => {
    if (!inspectedCategory) return [];
    return monthlyLivingExpenses
      .filter((t) => normalizeToCanonicalCategory(t.category || 'Other', 'Expense', t.description) === inspectedCategory)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [inspectedCategory, monthlyLivingExpenses]);

  const spentPct = Math.min(100, (totalSpent / (effectiveBudget || 1)) * 100);
  const reservePct = Math.min(Math.max(0, 100 - spentPct), (heroUnpaidReserve / (effectiveBudget || 1)) * 100);

  return (
    <div className="monolith-page">
      <MonthRibbon
        selectedMonth={selectedMonth}
        onSelectMonth={setSelectedMonth}
        sheetMonths={sheetMonths}
        transactions={transactions}
      />

      {/* ZERO-CARD FULL-BLEED TYPOGRAPHIC HERO */}
      <section className="px-4 sm:px-0 pt-5 pb-6 border-b border-[var(--hairline)] space-y-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-mono uppercase tracking-[0.16em] text-muted-foreground">
            SAFE DAILY RUNWAY · {dailyInfo.isAllTime ? 'ALL' : `${dailyInfo.daysRemaining}D LEFT`}
          </span>
          {!isEditingBudget ? (
            <button
              type="button"
              onClick={() => setIsEditingBudget(true)}
              className="text-xs font-mono font-semibold text-foreground underline underline-offset-4 cursor-pointer kinova-money"
            >
              Cap RM{'\u00A0'}{effectiveBudget.toLocaleString()}
            </button>
          ) : (
            <form onSubmit={handleSaveBudget} className="flex items-center gap-1.5">
              <input
                type="number"
                value={budgetValue}
                onChange={(e) => setBudgetValue(e.target.value)}
                autoFocus
                className="w-24 rounded-full border border-[var(--hairline)] bg-[var(--card)] px-3 py-1 text-xs font-mono text-foreground outline-none"
              />
              <button
                type="submit"
                aria-label="Save monthly limit"
                className="h-7 w-7 rounded-full bg-[var(--volt)] text-[var(--volt-fg)] flex items-center justify-center cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Cancel edit"
                onClick={() => setIsEditingBudget(false)}
                className="h-7 w-7 rounded-full border border-[var(--hairline)] flex items-center justify-center cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </form>
          )}
        </div>

        <div>
          {isLoading && transactions.length === 0 ? (
            <div className="h-14 w-56 rounded-2xl bg-[var(--hairline)] animate-pulse" />
          ) : (
            <div
              className={`text-[48px] sm:text-[64px] leading-none font-bold font-mono tracking-[-0.04em] tabular-nums kinova-money ${
                dailyInfo.isOverBudget ? 'text-[var(--coral)]' : 'text-foreground'
              }`}
            >
              {dailyInfo.isAllTime ? (
                <span>RM{'\u00A0'}{dailyInfo.remainingBudget.toFixed(0)}</span>
              ) : (
                <AnimatedNumber value={dailyInfo.dailyAllowance} animateOnMount />
              )}
            </div>
          )}
          <p className="mt-2 text-xs text-muted-foreground font-mono kinova-money">
            Spent RM{'\u00A0'}{totalSpent.toLocaleString('en-MY', { maximumFractionDigits: 0 })}
            {heroUnpaidReserve > 0 ? ` · Reserved RM\u00A0${heroUnpaidReserve.toFixed(0)}` : ''}
            {' '}· Free RM{'\u00A0'}{(heroUnpaidReserve > 0 ? dailyInfo.safeRemainingBudget : dailyInfo.remainingBudget).toFixed(0)}
          </p>
        </div>

        {/* 3-Segment Runway Bar (Spent / Reserved Bills / Free) */}
        <div className="h-2.5 w-full rounded-full bg-[var(--hairline)] overflow-hidden flex">
          <div
            className="h-full transition-all duration-700"
            style={{
              width: `${spentPct}%`,
              backgroundColor: dailyInfo.isOverBudget ? 'var(--coral)' : 'var(--volt)',
            }}
          />
          {heroUnpaidReserve > 0 && (
            <div
              className="h-full transition-all duration-700"
              style={{ width: `${reservePct}%`, backgroundColor: 'var(--amber)' }}
            />
          )}
        </div>

        {tripQuarantinedSpent > 0 && (
          <Link
            href="/trips"
            className="inline-flex items-center gap-1.5 text-[11px] font-mono text-muted-foreground hover:text-foreground kinova-money"
          >
            <Plane className="h-3.5 w-3.5" />
            <span>RM{'\u00A0'}{tripQuarantinedSpent.toFixed(0)} quarantined in Trip Envelopes</span>
          </Link>
        )}
      </section>

      {/* HORIZONTAL THUMB-SWIPE TELEMETRY DECK */}
      <section className="py-5 border-b border-[var(--hairline)]">
        <div className="flex gap-3 overflow-x-auto no-scrollbar snap-x snap-mandatory px-4 sm:px-0">
          {/* Card 1: Food Daily Pace */}
          <button
            type="button"
            onClick={() => setInspectedCategory('Food & Dining')}
            className="snap-start shrink-0 w-[78vw] sm:w-[280px] text-left rounded-[24px] border border-[var(--hairline)] bg-[var(--card)] p-5 space-y-3 active:scale-[0.98] transition-transform cursor-pointer"
          >
            <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              <span>Food & Dining</span>
              <span>{foodRow ? `${foodRow.spentPercent.toFixed(0)}%` : '0%'}</span>
            </div>
            <div className="text-3xl font-bold font-mono tabular-nums tracking-tight text-foreground kinova-money">
              RM{'\u00A0'}{(foodRow?.dailyAllowance || 0).toFixed(2)}
              <span className="text-xs font-normal text-muted-foreground">/d</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[var(--hairline)] overflow-hidden">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${Math.min(100, foodRow?.spentPercent || 0)}%`,
                  backgroundColor: foodRow?.isOverCap ? 'var(--coral)' : 'var(--volt)',
                }}
              />
            </div>
          </button>

          {/* Card 2: Month-End Savings Forecast */}
          <button
            type="button"
            onClick={() => setSection('whatif')}
            className="snap-start shrink-0 w-[78vw] sm:w-[280px] text-left rounded-[24px] border border-[var(--hairline)] bg-[var(--card)] p-5 space-y-3 active:scale-[0.98] transition-transform cursor-pointer"
          >
            <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              <span>Month-End Save</span>
              <span>{savingsPrediction.predictedSavingsPct}%</span>
            </div>
            <div className="text-3xl font-bold font-mono tabular-nums tracking-tight text-foreground kinova-money">
              RM{'\u00A0'}{savingsPrediction.predictedSavingsAmount.toLocaleString()}
            </div>
            <p className="text-[11px] text-muted-foreground truncate kinova-money">
              Goal RM{'\u00A0'}{savingsPrediction.targetSavingsAmount.toLocaleString()} · Tap to simulate
            </p>
          </button>

          {/* Card 3: Payday Shield */}
          <div className="snap-start shrink-0 w-[78vw] sm:w-[280px] rounded-[24px] border border-[var(--hairline)] bg-[var(--card)] p-5 space-y-3">
            <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              <span>Payday Shield</span>
              <span>Day {paydayInfo.paydayDay}</span>
            </div>
            <div className="text-3xl font-bold font-mono tabular-nums tracking-tight text-foreground kinova-money">
              {paydayInfo.savingsProgressPct}%
            </div>
            <p className="text-[11px] text-muted-foreground truncate kinova-money">
              Saved RM{'\u00A0'}{paydayInfo.actualSavedThisMonth.toLocaleString()} this month
            </p>
          </div>

          {/* Card 4: Trip Envelopes (when present) */}
          {tripEnvelopes.length > 0 && (
            <Link
              href="/trips"
              className="snap-start shrink-0 w-[78vw] sm:w-[280px] rounded-[24px] border border-[var(--hairline)] bg-[var(--card)] p-5 space-y-3 active:scale-[0.98] transition-transform"
            >
              <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                <span>Trip Envelopes</span>
                <span>{tripEnvelopes.length} Active</span>
              </div>
              <div className="text-3xl font-bold font-mono tabular-nums tracking-tight text-foreground kinova-money">
                RM{'\u00A0'}{tripQuarantinedSpent.toFixed(0)}
              </div>
              <p className="text-[11px] text-muted-foreground truncate">
                {tripEnvelopes[0]?.tripTag} · Tap for trips
              </p>
            </Link>
          )}
        </div>
      </section>

      {/* Inline Smart Action Banner (only when needed) */}
      {(paydayInfo.envelopePlan?.shouldPrompt || isCapsSumExceeded || topRebalanceSuggestion) && (
        <div className="px-4 sm:px-0 py-4 border-b border-[var(--hairline)] space-y-2.5">
          {paydayInfo.envelopePlan?.shouldPrompt && (
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-foreground">{paydayInfo.envelopePlan.headline}</p>
              <button
                type="button"
                onClick={handleAllocatePayday}
                className="monolith-btn-primary !min-h-[36px] !px-4 text-xs shrink-0"
              >
                Allocate
              </button>
            </div>
          )}
          {isCapsSumExceeded && (
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-[var(--coral)] font-medium kinova-money">
                Caps exceed pool by RM{'\u00A0'}{(configuredCapsSum - maxLivingBudget).toLocaleString()}
              </p>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleSyncMonthlyBudgetToCapsSum}
                  className="min-h-[34px] px-3 rounded-full border border-[var(--hairline)] text-xs font-semibold cursor-pointer"
                >
                  Sync Limit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const fitted = fitCapsToLivingBudget(
                      categoryCaps,
                      maxLivingBudget,
                      lockedCategories,
                      fullLedgerTransactions
                    );
                    setCategoryCaps(fitted);
                    saveCategoryCaps(fitted);
                    toast.success('Caps auto-fitted.');
                  }}
                  className="min-h-[34px] px-3.5 rounded-full bg-[var(--coral)] text-white text-xs font-bold cursor-pointer"
                >
                  Auto-Fit
                </button>
              </div>
            </div>
          )}
          {topRebalanceSuggestion && (
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-foreground">{topRebalanceSuggestion.summaryText}</p>
              <button
                type="button"
                onClick={() => {
                  saveCategoryCaps(topRebalanceSuggestion.updatedCaps);
                  setCategoryCaps(topRebalanceSuggestion.updatedCaps);
                  toast.success('Caps rebalanced.');
                }}
                className="monolith-btn-primary !min-h-[34px] !px-3.5 text-xs shrink-0"
              >
                Balance
              </button>
            </div>
          )}
        </div>
      )}

      {/* Minimalist Text-Underline Section Switcher */}
      <div className="px-4 sm:px-0 flex items-center justify-between border-b border-[var(--hairline)]">
        <div className="flex items-center gap-6">
          {(
            [
              { id: 'envelopes', label: 'Envelopes' },
              { id: 'whatif', label: 'What-If' },
              { id: 'bills', label: 'Bills & Debt' },
            ] as const
          ).map((tab) => {
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`relative py-4 text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                  active ? 'text-foreground' : 'text-muted-foreground'
                }`}
              >
                {tab.label}
                {active && (
                  <motion.div
                    layoutId="monolith-budget-tab"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[var(--volt)]"
                  />
                )}
              </button>
            );
          })}
        </div>

        {section === 'envelopes' && (
          <button
            type="button"
            onClick={() => setIsAutoTuneOpen(true)}
            className="inline-flex items-center gap-1 text-xs font-mono font-bold text-foreground cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--volt)' }} />
            <span>AI Tune</span>
          </button>
        )}
      </div>

      {/* SECTION CONTENT */}
      <AnimatePresence mode="wait">
        {section === 'envelopes' && (
          <motion.div
            key="sec-env"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="divide-y divide-[var(--hairline)]"
          >
            {budgetCategoryRows.map((row) => {
              const isLocked = Boolean(row.isLocked || lockedCategories[row.category]);
              return (
                <button
                  key={row.category}
                  type="button"
                  onClick={() => setInspectedCategory(row.category)}
                  className="w-full text-left px-4 sm:px-0 py-4 flex items-center justify-between gap-4 active:bg-foreground/[0.04] transition-colors cursor-pointer touch-manipulation"
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-foreground truncate">{row.category}</span>
                      {isLocked && <Lock className="h-3 w-3 text-muted-foreground shrink-0" />}
                      {row.unpaidBillReserve > 0 && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--amber)]/15 text-[var(--amber)] shrink-0 kinova-money">
                          RM{'\u00A0'}{row.unpaidBillReserve.toFixed(0)} due
                        </span>
                      )}
                    </div>
                    <div className="h-1 w-full max-w-[220px] rounded-full bg-[var(--hairline)] overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, row.spentPercent)}%`,
                          backgroundColor: row.isOverCap ? 'var(--coral)' : 'var(--volt)',
                        }}
                      />
                    </div>
                  </div>

                  <div className="text-right shrink-0 flex items-center gap-2">
                    <div>
                      <div
                        className={`text-sm font-mono font-bold tabular-nums kinova-money ${
                          row.isOverCap ? 'text-[var(--coral)]' : 'text-foreground'
                        }`}
                      >
                        RM{'\u00A0'}{row.spent.toFixed(0)}
                      </div>
                      <div className="text-[11px] font-mono text-muted-foreground kinova-money">
                        of {row.cap.toFixed(0)}
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </div>
                </button>
              );
            })}
          </motion.div>
        )}

        {section === 'whatif' && (
          <motion.div
            key="sec-sim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="px-4 sm:px-0 py-6 space-y-8"
          >
            <div className="space-y-6">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                    Trim Daily Spend
                  </span>
                  <span className="text-lg font-mono font-bold text-foreground kinova-money">
                    −RM{'\u00A0'}{simDailyTrim}/day
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={simDailyTrim}
                  onChange={(e) => setSimDailyTrim(Number(e.target.value))}
                  className="monolith-slider"
                />
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                    Annual Yield
                  </span>
                  <span className="text-lg font-mono font-bold text-foreground">
                    {simYield}% APY
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={12}
                  step={1}
                  value={simYield}
                  onChange={(e) => setSimYield(Number(e.target.value))}
                  className="monolith-slider"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-[var(--hairline)] space-y-2">
              <span className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground">
                5-Year Compounded Wealth
              </span>
              <div className="text-5xl font-bold font-mono tracking-[-0.04em] text-foreground kinova-money">
                RM{'\u00A0'}{Math.round(simProjection.fv5y).toLocaleString()}
              </div>
              {simProjection.delta5y > 0 && (
                <p className="text-xs font-mono font-bold kinova-money" style={{ color: 'var(--volt)' }}>
                  +RM{'\u00A0'}{Math.round(simProjection.delta5y).toLocaleString()} extra wealth unlocked
                </p>
              )}
            </div>
          </motion.div>
        )}

        {section === 'bills' && (
          <motion.div
            key="sec-bills"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="px-4 sm:px-0 py-6 space-y-6"
          >
            <InstallmentDashboard />
            <RecurringCommitments />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Drag-to-Dismiss Envelope Cap Studio */}
      <InspectorDrawer
        open={Boolean(inspectedRow)}
        onClose={() => setInspectedCategory(null)}
        title={inspectedRow?.category || ''}
        subtitle={`${inspectedTxs.length} entries · ${formatPeriodDisplay(selectedMonth)}`}
        footer={
          inspectedRow ? (
            <Link
              href={`/transactions?category=${encodeURIComponent(inspectedRow.category)}`}
              className="monolith-btn-primary w-full"
            >
              <span>Open Full Ledger</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          ) : undefined
        }
      >
        {inspectedRow && (
          <>
            <div className="space-y-4 pb-4 border-b border-[var(--hairline)]">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground block">
                    Envelope Cap
                  </span>
                  <span className="text-3xl font-bold font-mono text-foreground kinova-money">
                    RM{'\u00A0'}{inspectedRow.cap.toLocaleString()}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => toggleLockCategory(inspectedRow.category)}
                  className="min-h-[38px] px-3.5 rounded-full border border-[var(--hairline)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {lockedCategories[inspectedRow.category] ? (
                    <Lock className="h-3.5 w-3.5" />
                  ) : (
                    <Unlock className="h-3.5 w-3.5" />
                  )}
                  <span>{lockedCategories[inspectedRow.category] ? 'Locked' : 'Unlock'}</span>
                </button>
              </div>

              <input
                type="range"
                min={0}
                max={Math.max(2500, Math.round(inspectedRow.spent * 2), inspectedRow.cap + 500)}
                step={25}
                value={inspectedRow.cap}
                onChange={(e) => updateCap(inspectedRow.category, Number(e.target.value))}
                className="monolith-slider"
              />

              {inspectedRow.unpaidBills.length > 0 && (
                <div className="rounded-2xl border border-[var(--hairline)] p-3 space-y-1.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--amber)] block">
                    Reserved Upcoming Bills
                  </span>
                  {inspectedRow.unpaidBills.map((bill, idx) => (
                    <div key={`${bill.name}_${idx}`} className="flex items-center justify-between text-xs">
                      <span className="text-foreground truncate">{bill.name}</span>
                      <span className="font-mono font-semibold text-muted-foreground kinova-money">
                        RM{'\u00A0'}{bill.amount.toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="divide-y divide-[var(--hairline)]">
              {inspectedTxs.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted-foreground">No expenses logged.</p>
              ) : (
                inspectedTxs.map((tx) => (
                  <div key={tx.id} className="py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground truncate">{tx.description || tx.category}</p>
                      <p className="text-[11px] font-mono text-muted-foreground">{tx.date}</p>
                    </div>
                    <span className="text-sm font-mono font-bold text-foreground shrink-0 kinova-money">
                      RM{'\u00A0'}{getAmountInBaseCurrency(tx.amount, tx.currency, tx.baseAmount).toFixed(2)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </InspectorDrawer>

      {/* AI Auto-Tune Sheet */}
      <InspectorDrawer
        open={isAutoTuneOpen}
        onClose={() => setIsAutoTuneOpen(false)}
        title="AI Smart Caps"
        subtitle={`Living Pool: RM ${maxLivingBudget.toLocaleString()}`}
        footer={
          <div className="space-y-2">
            <button
              type="button"
              onClick={handleZeroUnusedCategories}
              className="w-full min-h-[40px] rounded-full border border-[var(--hairline)] flex items-center justify-center gap-1.5 text-xs font-semibold text-foreground cursor-pointer active:scale-95"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Zero Unused Categories</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const safe = fitCapsToLivingBudget(
                  customCapsDraft,
                  maxLivingBudget,
                  lockedCategories,
                  fullLedgerTransactions
                );
                setCategoryCaps(safe);
                saveCategoryCaps(safe);
                toast.success('AI Smart Caps applied.');
                setIsAutoTuneOpen(false);
              }}
              className="monolith-btn-primary w-full"
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span>Apply Smart Caps</span>
            </button>
          </div>
        }
      >
        <div className="divide-y divide-[var(--hairline)]">
          {intelligentPlan.suggestions.map((s) => (
            <div key={s.category} className="py-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground truncate">{s.category}</p>
                <p className="text-[11px] text-muted-foreground line-clamp-1">{s.reasoning}</p>
              </div>
              <input
                type="number"
                value={customCapsDraft[s.category] ?? s.suggestedCap}
                onChange={(e) =>
                  setCustomCapsDraft((prev) => ({
                    ...prev,
                    [s.category]: parseFloat(e.target.value) || 0,
                  }))
                }
                className="w-24 rounded-full border border-[var(--hairline)] bg-transparent px-3 py-1.5 text-xs font-mono font-bold text-right"
              />
            </div>
          ))}
        </div>
      </InspectorDrawer>
    </div>
  );
}

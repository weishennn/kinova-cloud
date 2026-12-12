'use client';

import { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search,
  ArrowDownRight,
  ArrowUpRight,
  TrendingUp,
  Receipt,
  Trash2,
  Edit2,
  Inbox,
  ChevronRight,
  CreditCard,
  X,
} from 'lucide-react';
import { useTransactions, useDeleteTransaction, type Transaction } from '@/hooks/useTransactions';
import { useMonthList } from '@/hooks/useSheets';
import { useAppStore } from '@/stores/app-store';
import { TransactionDetailModal } from '@/components/shared/transaction-detail-modal';
import { SmartQuickInput } from '@/components/shared/smart-quick-input';
import { MonthRibbon } from '@/components/monolith/month-ribbon';
import { SpotlightSurface } from '@/components/monolith/kinetic-primitives';
import { AnimatedNumber } from '@/components/shared/animated-number';
import { CATEGORY_COLORS } from '@/lib/design-tokens';
import { toast } from 'sonner';
import { confirmAction } from '@/stores/confirm-dialog-store';
import { getAmountInBaseCurrency } from '@/lib/currency';
import { getLocalDateString, getRelativeDateString, getTransactionRecordedInfo, parseLocalDate } from '@/lib/date-helper';
import { getTransactionTaxRelief } from '@/lib/lhdn-tax-helper';
import { formatPeriodDisplay } from '@/lib/period-helper';
import { normalizeToCanonicalCategory } from '@/lib/canonical-categories';

interface DayGroup {
  date: string;
  title: string;
  formattedDate: string;
  isToday: boolean;
  totalExpense: number;
  totalIncome: number;
  totalInvested: number;
  transactions: Transaction[];
}

export default function TransactionsPage() {
  const { setQuickAddOpen, setEditTransaction, selectedMonth, setSelectedMonth } = useAppStore();
  const [filterType, setFilterType] = useState<'all' | 'expense' | 'income' | 'investment' | 'tax'>('all');
  const [filterCategory, setFilterCategory] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);

  useEffect(() => {
    const syncParamsFromUrl = () => {
      if (typeof window === 'undefined') return;
      const params = new URLSearchParams(window.location.search);
      const typeParam = params.get('type')?.toLowerCase();
      if (typeParam === 'investment' || typeParam === 'expense' || typeParam === 'income' || typeParam === 'tax') {
        setFilterType(typeParam);
      }
      const categoryParam = params.get('category');
      if (categoryParam && categoryParam.trim()) {
        setFilterCategory(categoryParam.trim());
        if (!typeParam) setFilterType('expense');
      } else {
        setFilterCategory(null);
      }
    };
    syncParamsFromUrl();
    window.addEventListener('popstate', syncParamsFromUrl);
    return () => window.removeEventListener('popstate', syncParamsFromUrl);
  }, []);

  const { data: months = [] } = useMonthList();
  const { transactions = [], isLoading } = useTransactions(selectedMonth ? { period: selectedMonth } : undefined);
  const deleteMutation = useDeleteTransaction();

  const filteredTransactions = useMemo(() => {
    return transactions.filter((t) => {
      if (t.id === 'tx_sample') return false;

      if (filterType === 'tax') {
        if (!getTransactionTaxRelief(t)) return false;
      } else if (filterType !== 'all' && t.type !== filterType) {
        return false;
      }

      if (filterCategory) {
        const canonical = normalizeToCanonicalCategory(
          t.category || 'Other',
          t.type === 'income' ? 'Income' : 'Expense',
          t.description
        );
        const targetLower = filterCategory.toLowerCase();
        if (
          canonical.toLowerCase() !== targetLower &&
          String(t.category || '').toLowerCase() !== targetLower
        ) {
          return false;
        }
      }

      if (selectedMonth && selectedMonth !== 'all') {
        if (selectedMonth.startsWith('year-')) {
          const y = selectedMonth.replace('year-', '');
          if (!t.date || !t.date.startsWith(y)) return false;
        } else if (!t.date || !t.date.startsWith(selectedMonth)) {
          return false;
        }
      }

      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const desc = (t.description || '').toLowerCase();
        const cat = (t.category || '').toLowerCase();
        const acc = (t.account || '').toLowerCase();
        const notes = (t.notes || '').toLowerCase();
        return desc.includes(query) || cat.includes(query) || acc.includes(query) || notes.includes(query);
      }

      return true;
    });
  }, [transactions, filterType, filterCategory, selectedMonth, searchQuery]);

  const dayGroups = useMemo<DayGroup[]>(() => {
    const todayStr = getLocalDateString();
    const yesterdayStr = getRelativeDateString(-1);
    const map = new Map<string, Transaction[]>();

    filteredTransactions.forEach((t) => {
      const d = t.date || 'Unknown';
      if (!map.has(d)) map.set(d, []);
      map.get(d)!.push(t);
    });

    const groups: DayGroup[] = [];
    const sortedDates = Array.from(map.keys()).sort((a, b) => b.localeCompare(a));

    sortedDates.forEach((dateKey) => {
      const txs = map.get(dateKey)!;
      let totalExpense = 0;
      let totalIncome = 0;
      let totalInvested = 0;

      txs.forEach((t) => {
        const baseAmount = getAmountInBaseCurrency(t.amount, t.currency, t.baseAmount);
        if (t.type === 'expense') totalExpense += baseAmount;
        if (t.type === 'income') totalIncome += baseAmount;
        if (t.type === 'investment') totalInvested += baseAmount;
      });

      const isToday = dateKey === todayStr;
      const isYesterday = dateKey === yesterdayStr;

      let title = dateKey;
      let formattedDate = dateKey;

      if (dateKey !== 'Unknown') {
        const parsed = parseLocalDate(dateKey);
        formattedDate = parsed.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
        if (isToday) title = 'Today';
        else if (isYesterday) title = 'Yesterday';
        else {
          title = `${parsed.toLocaleDateString('en-US', { weekday: 'short' })}, ${parsed.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}`;
        }
      }

      groups.push({
        date: dateKey,
        title,
        formattedDate,
        isToday,
        totalExpense,
        totalIncome,
        totalInvested,
        transactions: txs,
      });
    });

    return groups;
  }, [filteredTransactions]);

  const displaySummary = useMemo(() => {
    let income = 0;
    let expense = 0;
    let investedBuys = 0;
    let investedSells = 0;
    let savingsDeposits = 0;

    filteredTransactions.forEach((t) => {
      const baseAmount = getAmountInBaseCurrency(t.amount, t.currency, t.baseAmount);
      const isTrade =
        String(t.id || '').startsWith('tx_trade_') ||
        t.category === 'Stocks & Crypto' ||
        t.subCategory?.toUpperCase() === 'SELL' ||
        t.subCategory?.toUpperCase() === 'BUY' ||
        /^(SELL|BUY)\s+[0-9]/i.test(t.description || '');
      if (t.type === 'income' && !isTrade) income += baseAmount;
      if (t.type === 'expense') expense += baseAmount;
      if (t.type === 'investment' || isTrade) {
        const isCashSavings =
          t.category === 'Emergency Savings' ||
          t.category === 'Fixed Deposit' ||
          t.category === 'Other Savings';
        if (isCashSavings) {
          savingsDeposits += baseAmount;
        } else {
          const isSell = t.subCategory?.toUpperCase() === 'SELL' || /^(SELL)\b/i.test(t.description || '');
          if (isSell) investedSells += baseAmount;
          else investedBuys += baseAmount;
        }
      }
    });

    return {
      totalIncome: income,
      totalExpense: expense,
      totalInvested: investedBuys - investedSells,
      investedBuys,
      investedSells,
      savingsDeposits,
      balance: income - expense,
    };
  }, [filteredTransactions]);

  const handleDelete = async (t: Transaction, index?: number) => {
    const ok = await confirmAction({
      title: 'Delete Transaction?',
      description: `Are you sure you want to delete "${t.description || t.category}" (${t.currency || 'MYR'} ${t.amount.toFixed(2)})? This action cannot be undone.`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      variant: 'danger',
      icon: 'trash',
    });
    if (!ok) return;

    const targetSheet = t._month || (t.date ? t.date.substring(0, 7) : 'Transactions');
    if (selectedTx?.id === t.id) setSelectedTx(null);
    toast.success('Transaction deleted');
    deleteMutation.mutate(
      {
        id: t.id,
        sheetName: targetSheet,
        rowIndex: t._rowIndex || (index !== undefined ? index + 2 : 2),
      },
      {
        onError: () => toast.error('Failed to delete transaction'),
      }
    );
  };

  const openEdit = (t: Transaction) => {
    setSelectedTx(null);
    setEditTransaction(t as unknown as Record<string, unknown>);
    setQuickAddOpen(true);
  };

  const renderTransactionRow = (t: Transaction, keyId: string | number) => {
    const isIncome = t.type === 'income';
    const isInvestment = t.type === 'investment';
    const isSell = isInvestment && (t.subCategory?.toUpperCase() === 'SELL' || /^(SELL)\b/i.test(t.description || ''));
    const isTrixpense = String(t.id || '').startsWith('trixpense_');
    const isInst = Boolean(t.description?.includes('(Installment') || t.notes?.includes('[Installment Plan'));
    const instMatch = t.description?.match(/Installment\s*(\d+\/\d+)/i) || t.notes?.match(/Installment\s*Plan\s*(\d+\/\d+)/i);
    const taxCat = getTransactionTaxRelief(t);
    const rec = getTransactionRecordedInfo(t);
    const currPrefix =
      t.currency === 'USD'
        ? '$'
        : t.currency === 'CNY'
        ? '¥'
        : t.currency === 'SGD'
        ? 'S$'
        : t.currency === 'MYR' || !t.currency
        ? 'RM\u00A0'
        : `${t.currency}\u00A0`;

    const catColor =
      CATEGORY_COLORS[t.category as keyof typeof CATEGORY_COLORS] || 'var(--coral)';
    const iconColor =
      isIncome || isSell
        ? 'var(--volt)'
        : isInvestment || isInst
        ? 'var(--amber)'
        : catColor;

    return (
      <div
        key={keyId}
        role="button"
        tabIndex={0}
        aria-label={`View transaction ${t.description || t.category}, ${t.type} RM ${t.amount.toFixed(2)}`}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setSelectedTx(t);
          }
        }}
        onClick={() => setSelectedTx(t)}
        className="w-full min-h-[64px] px-4 sm:px-1 py-3.5 flex cursor-pointer items-center justify-between gap-3 active:scale-[0.99] active:bg-foreground/[0.03] transition-all focus-visible:ring-2 focus-visible:ring-[var(--volt)]"
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[var(--hairline)]"
            style={{
              color: iconColor,
              backgroundColor:
                isIncome || isSell
                  ? 'var(--surface-spotlight)'
                  : isInvestment || isInst
                  ? 'rgba(217, 119, 6, 0.12)'
                  : `${catColor}18`,
            }}
          >
            {isIncome || isSell ? (
              <ArrowDownRight className="h-4 w-4" />
            ) : isInvestment ? (
              <TrendingUp className="h-4 w-4" />
            ) : isInst ? (
              <CreditCard className="h-4 w-4" />
            ) : (
              <ArrowUpRight className="h-4 w-4" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="font-semibold text-sm text-foreground truncate">
                {t.description || t.category}
              </p>
              {isTrixpense && (
                <span className="shrink-0 text-[10px] px-2 py-0.5 rounded-full border border-[var(--hairline)] font-medium text-muted-foreground">
                  Trixpense
                </span>
              )}
              {t.receiptUrl ? (
                <Receipt className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--volt)' }} aria-label="Receipt attached" />
              ) : taxCat ? (
                <span className="shrink-0 text-[10px] font-medium text-[var(--amber)]">No Receipt</span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-xs text-muted-foreground">
              <span>{t.category}</span>
              {rec && <span>· {rec.compactLabel}</span>}
              {taxCat && <span style={{ color: 'var(--volt)' }}>· LHDN {taxCat.shortName}</span>}
              {isInst && (
                <span className="text-[var(--amber)] font-medium">
                  · {instMatch ? `Inst ${instMatch[1]}` : 'Installment'}
                </span>
              )}
              {t.tripTag && <span>· {t.tripTag}</span>}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="text-right">
            <div
              className="text-sm font-semibold num-hero whitespace-nowrap kinova-money"
              style={{
                color: isIncome || isSell ? 'var(--volt)' : isInvestment ? 'var(--amber)' : 'var(--foreground)',
              }}
            >
              {isIncome || isSell ? '+' : '−'}
              {currPrefix}
              {t.amount.toFixed(2)}
            </div>
            {t.currency && t.currency !== 'MYR' && t.baseAmount && t.baseAmount > 0 && (
              <div className="text-[11px] text-muted-foreground num-hero kinova-money">
                ≈ RM{'\u00A0'}{t.baseAmount.toFixed(2)}
              </div>
            )}
          </div>

          {!isTrixpense && (
            <div className="hidden sm:flex items-center gap-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openEdit(t);
                }}
                className="h-9 w-9 flex items-center justify-center rounded-full border border-[var(--hairline)] text-muted-foreground hover:text-foreground cursor-pointer active:scale-90"
                title="Edit transaction"
                aria-label={`Edit transaction ${t.description || t.category}`}
              >
                <Edit2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleDelete(t);
                }}
                className="h-9 w-9 flex items-center justify-center rounded-full border border-[var(--hairline)] text-muted-foreground hover:text-[var(--coral)] cursor-pointer active:scale-90"
                title="Delete transaction"
                aria-label={`Delete transaction ${t.description || t.category}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <ChevronRight className="h-4 w-4 text-muted-foreground sm:hidden" />
        </div>
      </div>
    );
  };

  return (
    <div className="monolith-page">
      <MonthRibbon
        selectedMonth={selectedMonth}
        onSelectMonth={setSelectedMonth}
        sheetMonths={months}
        transactions={transactions}
      />

      {/* Quick AI Entry */}
      <section className="px-4 sm:px-0 pt-2 pb-4">
        <SmartQuickInput />
      </section>

      {/* KINETIC LEDGER SPOTLIGHT HERO */}
      <section className="px-4 sm:px-0 pb-5">
        <SpotlightSurface className="p-5 sm:p-7 space-y-4">
          <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
            <span>Ledger · {formatPeriodDisplay(selectedMonth)}</span>
            <span className="rounded-full bg-black/[0.05] dark:bg-white/[0.08] px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
              {filteredTransactions.length} entries
            </span>
          </div>

          {filterType === 'investment' ? (
            <div>
              <div className="text-[40px] sm:text-[54px] leading-[1.02] font-bold num-hero text-foreground kinova-money">
                <AnimatedNumber value={displaySummary.totalInvested} animateOnMount />
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs kinova-money">
                <span className="rounded-full border border-[var(--hairline)] bg-black/[0.025] dark:bg-white/[0.04] px-3 py-1 text-muted-foreground">
                  Buys <strong className="font-semibold text-foreground num-hero">RM{'\u00A0'}{displaySummary.investedBuys.toFixed(0)}</strong>
                </span>
                <span className="rounded-full border border-[var(--hairline)] bg-black/[0.025] dark:bg-white/[0.04] px-3 py-1 text-muted-foreground">
                  Sells <strong className="font-semibold num-hero" style={{ color: 'var(--volt)' }}>RM{'\u00A0'}{displaySummary.investedSells.toFixed(0)}</strong>
                </span>
                {displaySummary.savingsDeposits > 0 && (
                  <span className="rounded-full border border-[var(--hairline)] bg-black/[0.025] dark:bg-white/[0.04] px-3 py-1 text-muted-foreground">
                    Cash Savings <strong className="font-semibold text-foreground num-hero">RM{'\u00A0'}{displaySummary.savingsDeposits.toFixed(0)}</strong>
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div>
              <div
                className={`text-[40px] sm:text-[54px] leading-[1.02] font-bold num-hero kinova-money ${
                  displaySummary.balance < 0 ? 'text-[var(--coral)]' : 'text-foreground'
                }`}
              >
                <AnimatedNumber value={displaySummary.balance} showPlus animateOnMount />
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs kinova-money">
                <span className="rounded-full border border-[var(--hairline)] bg-black/[0.025] dark:bg-white/[0.04] px-3 py-1 text-muted-foreground">
                  In <strong className="font-semibold num-hero" style={{ color: 'var(--volt)' }}>+RM{'\u00A0'}{displaySummary.totalIncome.toFixed(0)}</strong>
                </span>
                <span className="rounded-full border border-[var(--hairline)] bg-black/[0.025] dark:bg-white/[0.04] px-3 py-1 text-muted-foreground">
                  Out <strong className="font-semibold text-[var(--coral)] num-hero">−RM{'\u00A0'}{displaySummary.totalExpense.toFixed(0)}</strong>
                </span>
                <span className="rounded-full border border-[var(--hairline)] bg-black/[0.025] dark:bg-white/[0.04] px-3 py-1 text-muted-foreground">
                  Invest <strong className="font-semibold text-foreground num-hero">RM{'\u00A0'}{displaySummary.totalInvested.toFixed(0)}</strong>
                </span>
              </div>
            </div>
          )}
        </SpotlightSurface>
      </section>

      {/* Filters & Search */}
      <section className="px-4 sm:px-0 py-4 border-b border-[var(--hairline)] space-y-3">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(['all', 'expense', 'income', 'investment', 'tax'] as const).map((t) => {
            const active = filterType === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => setFilterType(t)}
                className={`relative shrink-0 min-h-[34px] px-3.5 rounded-full text-xs font-semibold capitalize cursor-pointer transition-colors ${
                  active
                    ? 'text-[var(--volt-fg)]'
                    : 'border border-[var(--hairline)] text-muted-foreground hover:text-foreground'
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="monolith-tx-filter"
                    className="absolute inset-0 rounded-full bg-[var(--volt)] pointer-events-none"
                    transition={{ type: 'spring', stiffness: 500, damping: 36 }}
                  />
                )}
                <span className="relative z-10">{t === 'tax' ? 'LHDN Tax' : t}</span>
              </button>
            );
          })}

          {filterCategory && (
            <button
              type="button"
              onClick={() => {
                setFilterCategory(null);
                if (typeof window !== 'undefined') {
                  const url = new URL(window.location.href);
                  url.searchParams.delete('category');
                  window.history.replaceState({}, '', url.toString());
                }
              }}
              className="shrink-0 inline-flex items-center gap-1 min-h-[34px] px-3 rounded-full bg-[var(--coral)]/15 text-[var(--coral)] text-xs font-semibold cursor-pointer"
            >
              <span>{filterCategory}</span>
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input
            type="search"
            inputMode="search"
            enterKeyHint="search"
            placeholder="Search merchant, category, notes..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-11 rounded-full border border-[var(--hairline)] bg-[var(--surface-elevated)] py-2 pl-10 pr-10 text-base sm:text-xs font-sans text-foreground outline-none placeholder:text-muted-foreground focus:border-[var(--volt)] transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search query"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 h-7 w-7 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </section>

      {/* Edge-to-Edge Hairline Day Groups */}
      <section>
        {isLoading ? (
          <div className="px-4 sm:px-0 py-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 rounded-2xl bg-[var(--hairline)] animate-pulse" />
            ))}
          </div>
        ) : filteredTransactions.length === 0 ? (
          <div className="px-4 sm:px-0 py-16 text-center space-y-3">
            <Inbox className="h-7 w-7 mx-auto text-muted-foreground" />
            <p className="text-sm font-semibold text-foreground">No transactions found</p>
            <p className="text-xs text-muted-foreground max-w-xs mx-auto">
              {transactions.length === 0
                ? 'Tap + below to add your first entry.'
                : 'No entries match your active period or search.'}
            </p>
          </div>
        ) : (
          <div>
            {dayGroups.map((group) => (
              <div key={group.date}>
                <div className="px-4 sm:px-0 py-2.5 border-b border-[var(--hairline)] flex items-center justify-between text-[11px] font-mono">
                  <span className="uppercase tracking-wider font-bold text-muted-foreground">
                    {group.title} · {group.transactions.length}
                  </span>
                  <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 kinova-money">
                    {group.totalIncome > 0 && (
                      <span className="whitespace-nowrap" style={{ color: 'var(--volt)' }}>Income +RM{'\u00A0'}{group.totalIncome.toFixed(2)}</span>
                    )}
                    {group.totalInvested > 0 && (
                      <span className="whitespace-nowrap text-[var(--amber)]">Invest RM{'\u00A0'}{group.totalInvested.toFixed(2)}</span>
                    )}
                    {group.totalExpense > 0 && (
                      <span className="whitespace-nowrap text-[var(--coral)]">Spent RM{'\u00A0'}{group.totalExpense.toFixed(2)}</span>
                    )}
                  </div>
                </div>

                <div className="divide-y divide-[var(--hairline)] border-b border-[var(--hairline)]">
                  <AnimatePresence initial={false}>
                    {group.transactions.map((t, idx) => renderTransactionRow(t, `${group.date}_${t.id || idx}`))}
                  </AnimatePresence>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <TransactionDetailModal transaction={selectedTx} onClose={() => setSelectedTx(null)} />
    </div>
  );
}

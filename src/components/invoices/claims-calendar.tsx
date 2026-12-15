'use client';

import React, { useState, useMemo, useEffect } from 'react';
import ReactDOM from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  Receipt,
  Download,
  ExternalLink,
  X,
  Eye,
  FileText,
  CheckCircle2,
  ArrowDownRight,
  ArrowUpRight,
  TrendingUp,
  Plus,
  Loader2,
  Bell,
  Clock,
  SlidersHorizontal,
  LayoutGrid,
  List,
} from 'lucide-react';
import { Transaction } from '@/hooks/useTransactions';
import {
  formatClaimFileName,
  downloadReceiptFile,
  downloadReceiptBatch,
  getReceiptThumbnailUrl,
} from '@/lib/claim-helper';
import { toast } from 'sonner';
import { TransactionDetailModal } from '@/components/shared/transaction-detail-modal';
import { DateRangeDownloadModal, type InvoiceItem } from '@/components/invoices/date-range-download-modal';
import { InspectorDrawer } from '@/components/monolith/inspector-drawer';
import { useAppStore } from '@/stores/app-store';
import { getLocalDateString, parseLocalDate } from '@/lib/date-helper';
import { getAmountInBaseCurrency } from '@/lib/currency';
import {
  isTransactionMatchingCommitment,
  getCommitmentRateForMonth,
  getCommitmentDueDatesInMonth,
  getSavedCommitments,
  isCommitmentActiveInMonth,
  type RecurringCommitment,
} from '@/lib/recurring-helper';
import { SETTINGS_UPDATED_EVENT } from '@/lib/cloud-settings-sync';
import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';

export interface CalendarInvoiceEntry {
  id: string;
  title: string;
  vendor: string;
  date: string;
  amount: number;
  currency?: string;
  baseAmount?: number;
  url: string;
  source?: 'invoice' | 'transaction';
  rowIndex?: number;
  _month?: string;
  txId?: string;
}

interface ClaimsCalendarProps {
  transactions: Transaction[];
  invoices?: CalendarInvoiceEntry[];
  onOpenRangeDownload?: (from?: string, to?: string) => void;
}

type CalendarLens = 'all' | 'expense' | 'income' | 'investment' | 'receipts' | 'bills';
type CalendarViewMode = 'grid' | 'feed';

interface DayRecurringEntry {
  commitment: RecurringCommitment;
  dueDate: string;
  amount: number;
  isPaid: boolean;
}

interface DaySummary {
  transactions: Transaction[];
  standaloneInvoices: CalendarInvoiceEntry[];
  recurringBills: DayRecurringEntry[];
  totalExpense: number;
  totalIncome: number;
  totalInvested: number;
  receiptCount: number;
  claimableTotal: number;
}

function resolveMonthKey(monthValue: string | undefined): string {
  const now = new Date();
  const fallback = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  if (!monthValue || monthValue === 'all') return fallback;
  if (monthValue.startsWith('year-')) {
    const yearPart = monthValue.replace('year-', '').trim();
    if (/^\d{4}$/.test(yearPart)) {
      const m = now.getFullYear() === Number(yearPart) ? String(now.getMonth() + 1).padStart(2, '0') : '01';
      return `${yearPart}-${m}`;
    }
    return fallback;
  }
  return /^\d{4}-\d{2}$/.test(monthValue) ? monthValue : fallback;
}

function formatCompactMobileAmount(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 100000) return `${(abs / 1000).toFixed(0)}k`;
  if (abs >= 1000) return `${(abs / 1000).toFixed(1)}k`;
  if (abs >= 100) return `${Math.round(abs)}`;
  if (abs > 0 && abs < 1) return abs.toFixed(1);
  return `${Math.round(abs)}`;
}

function formatGridCurrencyAmount(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 10000) return `RM\u00A0${(abs / 1000).toFixed(1)}k`;
  if (abs >= 1000) {
    return `RM\u00A0${abs.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
  }
  return `RM\u00A0${abs.toFixed(2)}`;
}

function toMonthKey(dateStr: string | undefined): string {
  if (!dateStr || typeof dateStr !== 'string') return '';
  return dateStr.length >= 7 ? dateStr.slice(0, 7) : '';
}

function dayMatchesLens(dayData: DaySummary | undefined, lens: CalendarLens): boolean {
  if (lens === 'all') return true;
  if (!dayData) return false;
  if (lens === 'expense') return dayData.totalExpense > 0;
  if (lens === 'income') return dayData.totalIncome > 0;
  if (lens === 'investment') return dayData.totalInvested > 0;
  if (lens === 'receipts') return dayData.receiptCount > 0;
  if (lens === 'bills') return dayData.recurringBills.length > 0;
  return true;
}

export function ClaimsCalendar({ transactions, invoices = [], onOpenRangeDownload }: ClaimsCalendarProps) {
  const {
    setQuickAddOpen,
    setEditTransaction,
    selectedMonth: globalMonth,
    setSelectedMonth: setGlobalMonth,
  } = useAppStore();

  const [previewItem, setPreviewItem] = useState<{ url: string; title: string; filename: string } | null>(null);
  const [isDownloadingAll, setIsDownloadingAll] = useState(false);
  const [downloadAllProgress, setDownloadAllProgress] = useState<{ current: number; total: number } | null>(null);
  const [activeLens, setActiveLens] = useState<CalendarLens>('all');
  const [viewMode, setViewMode] = useState<CalendarViewMode>('grid');
  const [isDayDrawerOpen, setIsDayDrawerOpen] = useState(false);
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [localRangeModal, setLocalRangeModal] = useState<{ isOpen: boolean; from?: string; to?: string }>({
    isOpen: false,
  });
  const [commitmentsTick, setCommitmentsTick] = useState(0);

  const [localMonthKey, setLocalMonthKey] = useState<string>(() => resolveMonthKey(globalMonth));
  const [selectedDateStr, setSelectedDateStr] = useState<string>(() => {
    const initialMonth = resolveMonthKey(globalMonth);
    const todayStr = getLocalDateString();
    return todayStr.startsWith(initialMonth) ? todayStr : `${initialMonth}-01`;
  });

  useLockBodyScroll(Boolean(previewItem));

  useEffect(() => {
    const onSettingsUpdated = () => setCommitmentsTick((t) => t + 1);
    window.addEventListener(SETTINGS_UPDATED_EVENT, onSettingsUpdated);
    return () => window.removeEventListener(SETTINGS_UPDATED_EVENT, onSettingsUpdated);
  }, []);

  const currentMonthKey = useMemo(() => {
    if (globalMonth && /^\d{4}-\d{2}$/.test(globalMonth)) {
      return globalMonth;
    }
    return localMonthKey;
  }, [globalMonth, localMonthKey]);

  const [year, monthNum] = useMemo(() => {
    const [y, m] = currentMonthKey.split('-').map(Number);
    const now = new Date();
    return [
      Number.isFinite(y) ? y : now.getFullYear(),
      Number.isFinite(m) ? m : now.getMonth() + 1,
    ];
  }, [currentMonthKey]);

  const month = monthNum - 1;
  const currentDate = useMemo(() => new Date(year, month, 1), [year, month]);
  const daysInMonth = useMemo(() => new Date(year, month + 1, 0).getDate(), [year, month]);
  const firstDayOfWeek = useMemo(() => new Date(year, month, 1).getDay(), [year, month]);
  const startDayOffset = firstDayOfWeek === 0 ? 6 : firstDayOfWeek - 1;

  const effectiveSelectedDateStr = useMemo(() => {
    if (selectedDateStr && selectedDateStr.startsWith(`${currentMonthKey}-`)) {
      return selectedDateStr;
    }
    const todayStr = getLocalDateString();
    if (todayStr.startsWith(`${currentMonthKey}-`)) {
      return todayStr;
    }
    return `${currentMonthKey}-01`;
  }, [selectedDateStr, currentMonthKey]);

  const changeMonth = (targetYear: number, targetMonthZeroBased: number) => {
    const nextDate = new Date(targetYear, targetMonthZeroBased, 1);
    const newMonthStr = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}`;
    setLocalMonthKey(newMonthStr);
    setGlobalMonth(newMonthStr);
    setIsDayDrawerOpen(false);

    const todayStr = getLocalDateString();
    if (todayStr.startsWith(`${newMonthStr}-`)) {
      setSelectedDateStr(todayStr);
    } else {
      setSelectedDateStr(`${newMonthStr}-01`);
    }
  };

  const prevMonth = () => changeMonth(year, month - 1);
  const nextMonth = () => changeMonth(year, month + 1);
  const goToToday = () => {
    const today = new Date();
    changeMonth(today.getFullYear(), today.getMonth());
    const todayStr = getLocalDateString(today);
    setSelectedDateStr(todayStr);
  };

  const availableMonths = useMemo(() => {
    const list = new Set<string>();
    const currentYear = new Date().getFullYear();
    for (let m = 12; m >= 1; m--) {
      list.add(`${currentYear}-${String(m).padStart(2, '0')}`);
    }
    for (let m = 12; m >= 1; m--) {
      list.add(`${currentYear - 1}-${String(m).padStart(2, '0')}`);
    }
    transactions.forEach((t) => {
      if (t.date && /^\d{4}-\d{2}/.test(t.date)) list.add(t.date.substring(0, 7));
    });
    invoices.forEach((inv) => {
      if (inv.date && /^\d{4}-\d{2}/.test(inv.date)) list.add(inv.date.substring(0, 7));
    });
    list.add(currentMonthKey);
    return Array.from(list).sort().reverse();
  }, [transactions, invoices, currentMonthKey]);

  const monthTransactions = useMemo(
    () => transactions.filter((t) => toMonthKey(t.date) === currentMonthKey),
    [transactions, currentMonthKey]
  );

  const recurringByDay = useMemo(() => {
    const map = new Map<number, DayRecurringEntry[]>();
    if (typeof window === 'undefined') return map;
    void commitmentsTick;
    const saved = getSavedCommitments();
    saved.forEach((item) => {
      if (!isCommitmentActiveInMonth(item, currentMonthKey)) return;
      const dueDates = getCommitmentDueDatesInMonth(item, currentMonthKey);
      const amount = getCommitmentRateForMonth(item, currentMonthKey);
      dueDates.forEach((dueDate) => {
        const dueDay = Number(dueDate.slice(8, 10));
        if (!Number.isFinite(dueDay) || dueDay < 1 || dueDay > daysInMonth) return;
        const isPaid = monthTransactions.some((tx) =>
          isTransactionMatchingCommitment(tx, item, currentMonthKey, dueDate)
        );
        const existing = map.get(dueDay) || [];
        existing.push({ commitment: item, dueDate, amount, isPaid });
        map.set(dueDay, existing);
      });
    });
    return map;
  }, [currentMonthKey, daysInMonth, monthTransactions, commitmentsTick]);

  const standaloneInvoices = useMemo(() => {
    const txIds = new Set(transactions.map((t) => String(t.id || '')).filter(Boolean));
    const txUrls = new Set(transactions.map((t) => String(t.receiptUrl || '').trim()).filter(Boolean));
    return invoices.filter((inv) => {
      if (inv.source === 'transaction') return false;
      if (inv.txId && txIds.has(inv.txId)) return false;
      if (inv.url && txUrls.has(inv.url.trim())) return false;
      return Boolean(inv.date);
    });
  }, [invoices, transactions]);

  const fallbackDownloadInvoices = useMemo<InvoiceItem[]>(() => {
    const txClaims: InvoiceItem[] = transactions
      .filter((t) => Boolean(t.receiptUrl && t.date))
      .map((t) => ({
        id: String(t.id),
        title: t.description || t.category || 'Receipt',
        vendor: t.category || 'Other',
        date: t.date,
        amount: Number(t.amount || 0),
        currency: t.currency || 'MYR',
        url: t.receiptUrl!,
        source: 'transaction',
        rowIndex: t._rowIndex,
        _month: t._month,
        txId: String(t.id),
      }));
    const invClaims: InvoiceItem[] = standaloneInvoices.map((inv) => ({
      id: inv.id,
      title: inv.title,
      vendor: inv.vendor,
      date: inv.date,
      amount: Number(inv.amount || 0),
      currency: inv.currency || 'MYR',
      url: inv.url,
      source: 'invoice',
      rowIndex: inv.rowIndex,
      _month: inv._month,
      txId: inv.txId,
    }));
    return [...invClaims, ...txClaims].sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, standaloneInvoices]);

  const openRangeModal = (from?: string, to?: string) => {
    if (onOpenRangeDownload) {
      onOpenRangeDownload(from, to);
      return;
    }
    setLocalRangeModal({ isOpen: true, from, to });
  };

  const dailyData = useMemo(() => {
    const map: Record<string, DaySummary> = {};
    const ensureDay = (d: string): DaySummary => {
      if (!map[d]) {
        map[d] = {
          transactions: [],
          standaloneInvoices: [],
          recurringBills: [],
          totalExpense: 0,
          totalIncome: 0,
          totalInvested: 0,
          receiptCount: 0,
          claimableTotal: 0,
        };
      }
      return map[d];
    };

    transactions.forEach((t) => {
      if (!t.date) return;
      const entry = ensureDay(t.date);
      entry.transactions.push(t);
      const baseVal = getAmountInBaseCurrency(t.amount, t.currency, t.baseAmount);
      if (t.type === 'expense') {
        entry.totalExpense += baseVal;
        if (t.receiptUrl) {
          entry.receiptCount += 1;
          entry.claimableTotal += baseVal;
        }
      } else if (t.type === 'income') {
        entry.totalIncome += baseVal;
        if (t.receiptUrl) {
          entry.receiptCount += 1;
        }
      } else if (t.type === 'investment') {
        entry.totalInvested += baseVal;
        if (t.receiptUrl) {
          entry.receiptCount += 1;
        }
      }
    });

    standaloneInvoices.forEach((inv) => {
      if (!inv.date) return;
      const entry = ensureDay(inv.date);
      entry.standaloneInvoices.push(inv);
      const baseVal = getAmountInBaseCurrency(inv.amount, inv.currency, inv.baseAmount);
      entry.receiptCount += 1;
      entry.claimableTotal += baseVal;
    });

    for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
      const dateStr = `${currentMonthKey}-${String(dayNum).padStart(2, '0')}`;
      const bills = recurringByDay.get(dayNum);
      if (bills && bills.length > 0) {
        ensureDay(dateStr).recurringBills = bills;
      }
    }

    return map;
  }, [transactions, standaloneInvoices, daysInMonth, currentMonthKey, recurringByDay]);

  const monthlyMetrics = useMemo(() => {
    let totalExpense = 0;
    let totalIncome = 0;
    let totalInvested = 0;
    let receiptCount = 0;
    let claimableTotal = 0;
    let activeSpendDays = 0;
    let maxDailyExpense = 0;
    let dueBillsCount = 0;
    let unpaidBillsCount = 0;
    const allClaimItems: Array<{ url: string; filename: string; date: string }> = [];

    Object.entries(dailyData).forEach(([dKey, data]) => {
      if (!dKey.startsWith(`${currentMonthKey}-`)) return;
      totalExpense += data.totalExpense;
      totalIncome += data.totalIncome;
      totalInvested += data.totalInvested;
      receiptCount += data.receiptCount;
      claimableTotal += data.claimableTotal;
      if (data.totalExpense > 0) {
        activeSpendDays += 1;
        if (data.totalExpense > maxDailyExpense) maxDailyExpense = data.totalExpense;
      }
      data.recurringBills.forEach((b) => {
        dueBillsCount += 1;
        if (!b.isPaid) unpaidBillsCount += 1;
      });
      data.transactions.forEach((t) => {
        if (t.receiptUrl) {
          allClaimItems.push({
            url: t.receiptUrl,
            filename: formatClaimFileName(t.date, t.category, t.amount, t.description),
            date: t.date,
          });
        }
      });
      data.standaloneInvoices.forEach((inv) => {
        if (inv.url) {
          allClaimItems.push({
            url: inv.url,
            filename: formatClaimFileName(inv.date, inv.vendor || 'Claim', inv.amount, inv.title),
            date: inv.date,
          });
        }
      });
    });

    const netCashflow = totalIncome - totalExpense - totalInvested;
    const avgDailySpend = activeSpendDays > 0 ? totalExpense / activeSpendDays : 0;

    return {
      totalExpense,
      totalIncome,
      totalInvested,
      netCashflow,
      avgDailySpend,
      activeSpendDays,
      maxDailyExpense,
      receiptCount,
      claimableTotal,
      dueBillsCount,
      unpaidBillsCount,
      allClaimItems,
    };
  }, [dailyData, currentMonthKey]);

  const handleAddOnDate = (targetDateStr: string) => {
    setIsDayDrawerOpen(false);
    setEditTransaction({
      date: targetDateStr,
      Date: targetDateStr,
    });
    setQuickAddOpen(true);
  };

  const handleSelectDay = (dateStr: string) => {
    setSelectedDateStr(dateStr);
    setIsDayDrawerOpen(true);
  };

  const selectedDayInfo: DaySummary = dailyData[effectiveSelectedDateStr] || {
    transactions: [],
    standaloneInvoices: [],
    recurringBills: [],
    totalExpense: 0,
    totalIncome: 0,
    totalInvested: 0,
    receiptCount: 0,
    claimableTotal: 0,
  };

  const selectedDateObj = useMemo(() => parseLocalDate(effectiveSelectedDateStr), [effectiveSelectedDateStr]);
  const monthLabel = currentDate.toLocaleString('en-US', { month: 'long', year: 'numeric' });
  const todayStr = getLocalDateString();

  const handleDownloadAllMonthClaims = async () => {
    if (isDownloadingAll) return;
    if (monthlyMetrics.allClaimItems.length === 0) {
      toast.info('No receipt attachments in this month to download');
      return;
    }

    setIsDownloadingAll(true);
    setDownloadAllProgress({ current: 0, total: monthlyMetrics.allClaimItems.length });
    try {
      const result = await downloadReceiptBatch(
        monthlyMetrics.allClaimItems,
        (current, total) => setDownloadAllProgress({ current, total }),
        { zipFilename: `Kinova_Claims_${currentMonthKey}.zip` }
      );

      if (result.failedCount > 0) {
        toast.warning(
          `Downloaded ${result.succeededCount} of ${result.total} receipts (${result.failedCount} failed).`
        );
      } else {
        toast.success(
          result.mode === 'zip'
            ? `Downloaded ${result.succeededCount} monthly receipts in one ZIP!`
            : 'Downloaded monthly claim receipt!'
        );
      }
    } catch (err: unknown) {
      console.error('Monthly batch download error:', err);
      const msg = err instanceof Error ? err.message : 'Unknown error';
      toast.error('Failed to download receipts: ' + msg);
    } finally {
      setIsDownloadingAll(false);
      setDownloadAllProgress(null);
    }
  };

  // Active days sorted most-recent-first (for instant zero-tap Daily Breakdown / List view)
  const activeMonthDays = useMemo(() => {
    return Object.entries(dailyData)
      .filter(([dateStr, summary]) => {
        if (!dateStr.startsWith(`${currentMonthKey}-`)) return false;
        const hasAnyActivity =
          summary.transactions.length > 0 ||
          summary.standaloneInvoices.length > 0 ||
          summary.recurringBills.length > 0;
        if (!hasAnyActivity) return false;
        return dayMatchesLens(summary, activeLens);
      })
      .sort(([a], [b]) => b.localeCompare(a));
  }, [dailyData, currentMonthKey, activeLens]);

  const lensTabs: Array<{ id: CalendarLens; label: string; count?: number }> = [
    { id: 'all', label: 'All Activity' },
    { id: 'expense', label: 'Spent' },
    { id: 'income', label: 'Income' },
    { id: 'investment', label: 'Invested' },
    { id: 'receipts', label: 'Receipts', count: monthlyMetrics.receiptCount },
    { id: 'bills', label: 'Bills Due', count: monthlyMetrics.dueBillsCount },
  ];

  // Shared Day Detail Content (reused cleanly inside slide-over InspectorDrawer)
  const renderDayDetailContent = (dateStr: string, dayInfo: DaySummary, dateObj: Date) => (
    <div className="space-y-4">
      {/* Daily Totals Micro-Bar */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-elevated)] px-3 py-2.5">
          <span className="text-[10px] font-medium text-muted-foreground block">Spent</span>
          <span className="text-sm font-bold text-[var(--coral)] font-mono kinova-money">
            RM{'\u00A0'}{dayInfo.totalExpense.toFixed(2)}
          </span>
        </div>
        <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-elevated)] px-3 py-2.5">
          <span className="text-[10px] font-medium text-muted-foreground block">Income</span>
          <span
            className="text-sm font-bold font-mono kinova-money"
            style={{ color: 'var(--volt)' }}
          >
            +RM{'\u00A0'}{dayInfo.totalIncome.toFixed(2)}
          </span>
        </div>
        <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-elevated)] px-3 py-2.5">
          <span className="text-[10px] font-medium text-muted-foreground block">Invested</span>
          <span className="text-sm font-bold text-[var(--amber)] font-mono kinova-money">
            RM{'\u00A0'}{dayInfo.totalInvested.toFixed(2)}
          </span>
        </div>
      </div>

      {/* Scheduled Recurring Commitments Due */}
      {dayInfo.recurringBills.length > 0 && (
        <div className="rounded-2xl border border-[var(--amber)]/30 bg-[var(--amber)]/[0.06] p-3 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--amber)]">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              Recurring Commitments Due
            </span>
            <span>Day {dateObj.getDate()}</span>
          </div>
          <div className="space-y-1.5">
            {dayInfo.recurringBills.map(({ commitment, dueDate, amount, isPaid }) => (
              <div
                key={commitment.id + '-' + dueDate}
                className="flex items-center justify-between gap-2 rounded-xl bg-[var(--card)]/90 border border-[var(--hairline)] px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-foreground truncate">{commitment.name}</p>
                  <p className="text-[10px] text-muted-foreground">{commitment.category}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs font-mono font-bold text-foreground kinova-money">
                    RM{'\u00A0'}{amount.toFixed(2)}
                  </span>
                  {isPaid ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold">
                      <CheckCircle2 className="h-3 w-3" />
                      Paid
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setIsDayDrawerOpen(false);
                        setEditTransaction({
                          Date: dateStr,
                          date: dateStr,
                          Type: 'Expense',
                          type: 'Expense',
                          Category: commitment.category,
                          category: commitment.category,
                          Description: commitment.name,
                          description: commitment.name,
                          Amount: amount,
                          amount,
                          Notes: '[Recurring:' + commitment.id + '] [Due:' + dueDate + ']',
                          notes: '[Recurring:' + commitment.id + '] [Due:' + dueDate + ']',
                        });
                        setQuickAddOpen(true);
                      }}
                      className="px-2.5 py-1 rounded-full bg-[var(--amber)]/20 hover:bg-[var(--amber)]/30 text-[var(--amber)] text-[10px] font-bold transition-colors cursor-pointer"
                    >
                      Record
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Standalone Invoices */}
      {dayInfo.standaloneInvoices.map((inv) => {
        const claimFileName = formatClaimFileName(inv.date, inv.vendor || 'Claim', inv.amount, inv.title);
        return (
          <div
            key={`inv-${inv.id}`}
            className="p-3.5 rounded-2xl border border-emerald-500/35 bg-emerald-500/[0.05] space-y-2.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                  <FileText className="h-3 w-3" />
                  Standalone Vault Invoice
                </span>
                <p className="text-sm font-bold text-foreground mt-0.5 break-words">{inv.title}</p>
                <p className="text-xs text-muted-foreground">{inv.vendor}</p>
              </div>
              <span className="text-sm font-bold font-mono text-foreground shrink-0 kinova-money">
                {inv.currency || 'MYR'} {Number(inv.amount || 0).toFixed(2)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPreviewItem({ url: inv.url, title: inv.title, filename: claimFileName })}
                className="min-h-[34px] px-3 rounded-xl border border-[var(--hairline)] bg-[var(--card)] hover:bg-[var(--surface-elevated)] text-xs font-semibold text-foreground inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>View</span>
              </button>
              <button
                type="button"
                onClick={() => downloadReceiptFile(inv.url, claimFileName)}
                className="min-h-[34px] px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Claim</span>
              </button>
            </div>
          </div>
        );
      })}

      {/* Empty State */}
      {dayInfo.transactions.length === 0 && dayInfo.standaloneInvoices.length === 0 && (
        <div className="py-8 text-center space-y-3 rounded-2xl border border-dashed border-[var(--hairline)]">
          <CalendarIcon className="h-7 w-7 mx-auto text-muted-foreground/70" />
          <div>
            <p className="text-sm font-semibold text-foreground">No entries recorded</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {dayInfo.recurringBills.length > 0
                ? 'Review scheduled dues above or log a new entry.'
                : `Log spending, income, or a receipt for ${dateStr}.`}
            </p>
          </div>
        </div>
      )}

      {/* Day Transactions */}
      <div className="space-y-2.5">
        {dayInfo.transactions.map((t, idx) => {
          const isIncome = t.type === 'income';
          const isInvestment = t.type === 'investment';
          const hasReceipt = Boolean(t.receiptUrl);
          const claimFileName = formatClaimFileName(t.date, t.category, t.amount, t.description);
          const receiptThumb = hasReceipt ? getReceiptThumbnailUrl(t.receiptUrl!, 240) : '';
          const baseVal = getAmountInBaseCurrency(t.amount, t.currency, t.baseAmount);
          const showConverted = Boolean(t.currency && t.currency.toUpperCase() !== 'MYR');

          return (
            <div
              key={t.id || idx}
              onClick={() => setSelectedTx(t)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedTx(t);
                }
              }}
              className={`p-3.5 rounded-2xl border transition-all cursor-pointer group ${
                hasReceipt
                  ? 'border-emerald-500/35 bg-emerald-500/[0.04] hover:border-emerald-500/55'
                  : 'border-[var(--hairline)] bg-[var(--surface-elevated)] hover:border-foreground/25'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <div
                    className={`h-8 w-8 rounded-xl flex items-center justify-center shrink-0 border mt-0.5 ${
                      isIncome
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                        : isInvestment
                        ? 'bg-[var(--amber)]/15 text-[var(--amber)] border-[var(--amber)]/30'
                        : 'bg-rose-500/15 text-[var(--coral)] border-rose-500/25'
                    }`}
                  >
                    {isIncome ? (
                      <ArrowDownRight className="h-4 w-4" />
                    ) : isInvestment ? (
                      <TrendingUp className="h-4 w-4" />
                    ) : (
                      <ArrowUpRight className="h-4 w-4" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground leading-snug line-clamp-2 group-hover:text-[var(--volt)] transition-colors">
                      {t.description || t.category}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span className="text-[11px] text-muted-foreground">
                        {t.category}
                        {t.account && t.account !== 'Cash' && t.account !== 'Default' ? ` · ${t.account}` : ''}
                      </span>
                      {hasReceipt && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/25 text-[10px] font-bold">
                          <CheckCircle2 className="h-2.5 w-2.5" />
                          Receipt
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="flex items-center justify-end gap-1">
                    <span
                      className={`text-sm font-bold font-mono tabular-nums kinova-money ${
                        isIncome ? '' : isInvestment ? 'text-[var(--amber)]' : 'text-foreground'
                      }`}
                      style={isIncome ? { color: 'var(--volt)' } : undefined}
                    >
                      {isIncome ? '+' : '−'}
                      {t.currency || 'MYR'} {Number(t.amount || 0).toFixed(2)}
                    </span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground/60 group-hover:text-foreground transition-colors" />
                  </div>
                  {showConverted && (
                    <span className="text-[10px] font-mono text-muted-foreground block mt-0.5">
                      ≈ RM{'\u00A0'}{baseVal.toFixed(2)}
                    </span>
                  )}
                </div>
              </div>

              {hasReceipt && (
                <div
                  className="mt-3 p-2.5 rounded-xl bg-[var(--card)] border border-[var(--hairline)] flex items-center justify-between gap-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                    onClick={() =>
                      setPreviewItem({
                        url: t.receiptUrl!,
                        title: t.description || t.category,
                        filename: claimFileName,
                      })
                    }
                  >
                    <div className="relative h-10 w-10 rounded-lg overflow-hidden bg-slate-100 dark:bg-zinc-900 border border-[var(--hairline)] shrink-0 flex items-center justify-center">
                      <img
                        src={receiptThumb}
                        alt="Receipt thumbnail"
                        className="h-full w-full object-cover relative z-10"
                        onError={(e) => {
                          (e.target as HTMLElement).style.display = 'none';
                        }}
                      />
                      <Receipt className="absolute h-4 w-4 text-emerald-700 dark:text-emerald-400 pointer-events-none" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-foreground truncate">Claim Receipt</p>
                      <p className="text-[10px] text-emerald-700 dark:text-emerald-300 font-mono truncate">
                        Tap to view
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewItem({
                          url: t.receiptUrl!,
                          title: t.description || t.category,
                          filename: claimFileName,
                        })
                      }
                      className="min-h-[34px] px-2.5 rounded-xl border border-[var(--hairline)] bg-[var(--surface-elevated)] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] text-xs font-semibold text-foreground inline-flex items-center gap-1 cursor-pointer"
                      title="Preview receipt"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>View</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadReceiptFile(t.receiptUrl!, claimFileName)}
                      className="min-h-[34px] px-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      title="Download receipt for claim"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Claim</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Month Header, View Mode Toggle & 4-Pillar Cashflow Telemetry */}
      <div className="atelier-card rounded-3xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="h-10 w-10 rounded-2xl flex items-center justify-center shrink-0 border border-[var(--hairline)]"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--volt) 14%, transparent)',
                color: 'var(--volt)',
              }}
            >
              <CalendarIcon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg sm:text-xl font-bold tracking-tight text-foreground">
                  {monthLabel}
                </h2>
                <select
                  aria-label="Jump to month"
                  value={currentMonthKey}
                  onChange={(e) => {
                    const [y, m] = e.target.value.split('-').map(Number);
                    changeMonth(y, m - 1);
                  }}
                  className="rounded-xl border border-[var(--hairline)] bg-[var(--surface-elevated)] px-2.5 py-1 text-xs font-semibold text-foreground outline-none focus:border-[var(--volt)] cursor-pointer transition-colors"
                >
                  {availableMonths.map((mKey) => {
                    const [y, m] = mKey.split('-').map(Number);
                    const label = new Date(y, m - 1, 1).toLocaleString('en-US', { month: 'short', year: 'numeric' });
                    return (
                      <option key={mKey} value={mKey}>
                        {label}
                      </option>
                    );
                  })}
                </select>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Every day shows exact spending directly — tap any day only when you want to edit or claim
              </p>
            </div>
          </div>

          {/* Navigation, View Mode & Export Action Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Segmented Grid vs Daily List View Switcher */}
            <div className="inline-flex rounded-xl border border-[var(--hairline)] bg-[var(--surface-elevated)] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`min-h-[32px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-[var(--volt)] text-[var(--volt-fg)] shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>Calendar</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('feed')}
                className={`min-h-[32px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  viewMode === 'feed'
                    ? 'bg-[var(--volt)] text-[var(--volt-fg)] shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                <span>Daily List</span>
              </button>
            </div>

            <button
              type="button"
              onClick={goToToday}
              className="min-h-[36px] px-3 rounded-xl border border-[var(--hairline)] bg-[var(--surface-elevated)] hover:border-[var(--volt)]/50 text-xs font-semibold text-foreground transition-colors cursor-pointer"
            >
              Today
            </button>

            <div className="inline-flex rounded-xl border border-[var(--hairline)] bg-[var(--surface-elevated)] p-0.5">
              <button
                type="button"
                onClick={prevMonth}
                className="min-h-[32px] px-2.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-black/[0.04] dark:hover:bg-white/[0.06] flex items-center gap-1 text-xs font-semibold transition-colors cursor-pointer"
                title="Previous month"
                aria-label="Previous month"
              >
                <ChevronLeft className="h-4 w-4" />
                <span className="hidden sm:inline">Prev</span>
              </button>
              <button
                type="button"
                onClick={nextMonth}
                className="min-h-[32px] px-2.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-black/[0.04] dark:hover:bg-white/[0.06] flex items-center gap-1 text-xs font-semibold transition-colors cursor-pointer"
                title="Next month"
                aria-label="Next month"
              >
                <span className="hidden sm:inline">Next</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                const firstDay = `${currentMonthKey}-01`;
                const lastDay = `${currentMonthKey}-${String(daysInMonth).padStart(2, '0')}`;
                openRangeModal(firstDay, lastDay);
              }}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-xl border border-[var(--hairline)] bg-[var(--surface-elevated)] hover:border-[var(--volt)]/50 text-xs font-semibold text-foreground transition-colors cursor-pointer"
              title="Download receipts for a custom date range"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Date Range</span>
            </button>

            {monthlyMetrics.receiptCount > 0 && (
              <button
                type="button"
                onClick={handleDownloadAllMonthClaims}
                disabled={isDownloadingAll}
                className="monolith-btn-primary !min-h-[36px] !h-9 !rounded-xl !px-3.5 text-xs disabled:opacity-60"
                title="Download all claim receipts for this month as a ZIP"
              >
                {isDownloadingAll ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>
                      {downloadAllProgress
                        ? `${downloadAllProgress.current}/${downloadAllProgress.total}`
                        : 'Packing...'}
                    </span>
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    <span>Download All ({monthlyMetrics.receiptCount})</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* 4 Summary Telemetry Pillars */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 pt-3 border-t border-[var(--hairline)]">
          <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-elevated)] p-3 sm:p-3.5">
            <span className="text-[11px] font-semibold text-muted-foreground block">Month Spent</span>
            <span className="text-lg sm:text-xl font-bold text-[var(--coral)] num-hero kinova-money mt-1 block">
              RM{'\u00A0'}{monthlyMetrics.totalExpense.toFixed(2)}
            </span>
            <span className="text-[11px] text-muted-foreground font-mono mt-0.5 block">
              {monthlyMetrics.activeSpendDays > 0
                ? `Avg RM\u00A0${monthlyMetrics.avgDailySpend.toFixed(0)} / active day`
                : 'No expenses logged'}
            </span>
          </div>

          <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-elevated)] p-3 sm:p-3.5">
            <span className="text-[11px] font-semibold text-muted-foreground block">Month Income</span>
            <span
              className="text-lg sm:text-xl font-bold num-hero kinova-money mt-1 block"
              style={{ color: 'var(--volt)' }}
            >
              +RM{'\u00A0'}{monthlyMetrics.totalIncome.toFixed(2)}
            </span>
            <span className="text-[11px] text-muted-foreground font-mono mt-0.5 block">
              Net {monthlyMetrics.netCashflow >= 0 ? '+' : '−'}RM{'\u00A0'}
              {Math.abs(monthlyMetrics.netCashflow).toFixed(0)}
            </span>
          </div>

          <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-elevated)] p-3 sm:p-3.5">
            <span className="text-[11px] font-semibold text-muted-foreground block">Invested</span>
            <span className="text-lg sm:text-xl font-bold text-[var(--amber)] num-hero kinova-money mt-1 block">
              RM{'\u00A0'}{monthlyMetrics.totalInvested.toFixed(2)}
            </span>
            <span className="text-[11px] text-muted-foreground font-mono mt-0.5 block">
              {monthlyMetrics.dueBillsCount > 0
                ? `${monthlyMetrics.unpaidBillsCount}/${monthlyMetrics.dueBillsCount} recurring due`
                : 'Wealth transfers'}
            </span>
          </div>

          <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] dark:bg-emerald-500/[0.08] p-3 sm:p-3.5">
            <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 block">
              Claimable Receipts
            </span>
            <span className="text-lg sm:text-xl font-bold text-emerald-900 dark:text-emerald-200 num-hero kinova-money mt-1 block">
              RM{'\u00A0'}{monthlyMetrics.claimableTotal.toFixed(2)}
            </span>
            <span className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 font-mono mt-0.5 block">
              {monthlyMetrics.receiptCount} {monthlyMetrics.receiptCount === 1 ? 'receipt' : 'receipts'} attached
            </span>
          </div>
        </div>

        {/* Filter Lens + Legend */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
            {lensTabs.map((tab) => {
              const isActive = activeLens === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveLens(tab.id)}
                  className={`min-h-[32px] px-3 rounded-full text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[var(--volt)] text-[var(--volt-fg)] border-transparent shadow-sm'
                      : 'bg-[var(--surface-elevated)] text-muted-foreground hover:text-foreground border-[var(--hairline)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' && tab.count > 0 && (
                    <span
                      className={`text-[10px] font-mono px-1.5 rounded-full ${
                        isActive ? 'bg-black/15 text-current' : 'bg-black/[0.06] dark:bg-white/[0.08]'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="hidden sm:flex items-center gap-3 text-[11px] text-muted-foreground shrink-0">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[var(--coral)]" />
              Spent
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[var(--volt)]" />
              Income
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[var(--amber)]" />
              Invest / Due
            </span>
            <span className="inline-flex items-center gap-1">
              <Receipt className="h-3 w-3 text-emerald-700 dark:text-emerald-400" />
              Receipt
            </span>
          </div>
        </div>
      </div>

      {/* FULL-WIDTH APPLE CALENDAR GRID */}
      {viewMode === 'grid' && (
        <div className="atelier-card rounded-3xl p-3 sm:p-5 space-y-3">
          {/* Weekday Headers */}
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2 text-center text-[11px] font-semibold text-muted-foreground tracking-wide pb-2 border-b border-[var(--hairline)]">
            <span>Mon</span>
            <span>Tue</span>
            <span>Wed</span>
            <span>Thu</span>
            <span>Fri</span>
            <span>Sat</span>
            <span>Sun</span>
          </div>

          {/* Spacious Full-Width Days Matrix */}
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {Array.from({ length: startDayOffset }).map((_, i) => (
              <div
                key={`empty-${i}`}
                aria-hidden="true"
                className="min-h-[68px] sm:min-h-[112px] lg:min-h-[128px] rounded-2xl border border-dashed border-[var(--hairline)] opacity-30"
              />
            ))}

            {Array.from({ length: daysInMonth }).map((_, i) => {
              const dayNum = i + 1;
              const dateStr = `${currentMonthKey}-${String(dayNum).padStart(2, '0')}`;
              const dayData = dailyData[dateStr];
              const isSelected = effectiveSelectedDateStr === dateStr && isDayDrawerOpen;
              const isToday = todayStr === dateStr;
              const hasSpend = Boolean(dayData && dayData.totalExpense > 0);
              const hasIncome = Boolean(dayData && dayData.totalIncome > 0);
              const hasInvest = Boolean(dayData && dayData.totalInvested > 0);
              const hasReceipt = Boolean(dayData && dayData.receiptCount > 0);
              const hasBills = Boolean(dayData && dayData.recurringBills.length > 0);
              const hasUnpaidBills = Boolean(dayData && dayData.recurringBills.some((b) => !b.isPaid));
              const matchesLens = dayMatchesLens(dayData, activeLens);
              const txCount = dayData?.transactions.length || 0;
              const previewItems = dayData?.transactions.slice(0, 2) || [];
              const extraCount = Math.max(0, txCount - 2);

              const heatRatio =
                hasSpend && monthlyMetrics.maxDailyExpense > 0
                  ? Math.min(1, Math.max(0.14, dayData.totalExpense / monthlyMetrics.maxDailyExpense))
                  : 0;

              return (
                <button
                  key={dateStr}
                  type="button"
                  onClick={() => handleSelectDay(dateStr)}
                  aria-label={`${dateStr}${hasSpend ? `, spent RM ${dayData.totalExpense.toFixed(2)}` : ''}${hasIncome ? `, income RM ${dayData.totalIncome.toFixed(2)}` : ''}${hasReceipt ? `, ${dayData.receiptCount} receipts` : ''}`}
                  aria-pressed={isSelected}
                  className={`relative min-h-[68px] sm:min-h-[112px] lg:min-h-[128px] p-1 sm:p-2.5 rounded-2xl border text-left flex flex-col justify-between transition-all cursor-pointer select-none overflow-hidden group ${
                    isSelected
                      ? 'border-[var(--volt)] ring-2 ring-[var(--volt)]/40 bg-[var(--volt)]/[0.08] dark:bg-[var(--volt)]/[0.11] shadow-sm z-10'
                      : hasSpend && matchesLens
                      ? 'border-[var(--hairline)] bg-[var(--surface-elevated)] hover:border-foreground/30 hover:shadow-xs'
                      : hasReceipt && matchesLens
                      ? 'border-emerald-500/35 bg-emerald-500/[0.04] hover:border-emerald-500/55'
                      : 'border-[var(--hairline)] bg-[var(--surface-elevated)]/80 hover:border-foreground/25 hover:bg-[var(--surface-elevated)]'
                  } ${!matchesLens ? 'opacity-25' : ''}`}
                >
                  {/* Top Header Row: Day Circle + Subtle Badges */}
                  <div className="flex items-center justify-between gap-1 w-full">
                    <span
                      className={`inline-flex items-center justify-center h-5 min-w-[20px] sm:h-6 sm:min-w-[24px] px-1 rounded-full text-[11px] sm:text-xs font-bold tabular-nums leading-none ${
                        isToday
                          ? 'bg-[var(--volt)] text-[var(--volt-fg)] shadow-xs'
                          : isSelected
                          ? 'text-[var(--volt)] font-extrabold'
                          : 'text-foreground/85'
                      }`}
                    >
                      {dayNum}
                    </span>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {hasBills && (
                        <span
                          title={dayData.recurringBills
                            .map((b) => `${b.commitment.name}: RM ${b.amount.toFixed(0)} (${b.isPaid ? 'Paid' : 'Due'})`)
                            .join(', ')}
                          className={`inline-flex items-center justify-center h-3.5 w-3.5 sm:h-4 sm:w-4 rounded-full ${
                            hasUnpaidBills
                              ? 'bg-[var(--amber)]/20 text-[var(--amber)]'
                              : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          <Bell className="h-2 w-2 sm:h-2.5 sm:w-2.5" />
                        </span>
                      )}
                      {hasReceipt && (
                        <span
                          title={`${dayData.receiptCount} receipt${dayData.receiptCount > 1 ? 's' : ''}`}
                          className="inline-flex items-center justify-center h-3.5 w-3.5 sm:h-4 sm:w-auto sm:min-w-[16px] sm:px-1 rounded-full bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 text-[9px] font-bold font-mono"
                        >
                          <Receipt className="h-2 w-2 sm:h-2.5 sm:w-2.5" />
                          {dayData.receiptCount > 1 && (
                            <span className="ml-0.5 hidden sm:inline">{dayData.receiptCount}</span>
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Middle: Exact Daily Totals + Inline Entry Snippets on Desktop */}
                  <div className="mt-1 sm:mt-1.5 space-y-1 w-full flex-1 flex flex-col justify-end">
                    {hasSpend && (activeLens === 'all' || activeLens === 'expense' || activeLens === 'receipts') && (
                      <div>
                        {/* Mobile compact number; Desktop/Tablet full RM X.XX */}
                        <span className="sm:hidden block text-[10px] font-bold text-[var(--coral)] font-mono tabular-nums tracking-tight truncate">
                          {formatCompactMobileAmount(dayData.totalExpense)}
                        </span>
                        <span className="hidden sm:block text-xs lg:text-[13px] font-bold text-[var(--coral)] font-mono tabular-nums tracking-tight leading-tight truncate">
                          {formatGridCurrencyAmount(dayData.totalExpense)}
                        </span>
                      </div>
                    )}

                    {hasIncome && (activeLens === 'all' || activeLens === 'income') && (
                      <div>
                        <span
                          className="sm:hidden block text-[9.5px] font-bold font-mono tabular-nums truncate"
                          style={{ color: 'var(--volt)' }}
                        >
                          +{formatCompactMobileAmount(dayData.totalIncome)}
                        </span>
                        <span
                          className="hidden sm:block text-[11px] font-bold font-mono tabular-nums leading-tight truncate"
                          style={{ color: 'var(--volt)' }}
                        >
                          +{formatGridCurrencyAmount(dayData.totalIncome)}
                        </span>
                      </div>
                    )}

                    {hasInvest && (activeLens === 'investment' || (!hasSpend && !hasIncome)) && (
                      <div>
                        <span className="sm:hidden block text-[9.5px] font-semibold text-[var(--amber)] font-mono tabular-nums truncate">
                          ↗{formatCompactMobileAmount(dayData.totalInvested)}
                        </span>
                        <span className="hidden sm:block text-[11px] font-semibold text-[var(--amber)] font-mono tabular-nums leading-tight truncate">
                          Inv {formatGridCurrencyAmount(dayData.totalInvested)}
                        </span>
                      </div>
                    )}

                    {!hasSpend && !hasIncome && !hasInvest && hasBills && (
                      <div>
                        <span className="sm:hidden block text-[9.5px] font-medium text-[var(--amber)] font-mono tabular-nums truncate">
                          {formatCompactMobileAmount(dayData.recurringBills.reduce((s, b) => s + b.amount, 0))}
                        </span>
                        <span className="hidden sm:block text-[11px] font-medium text-[var(--amber)] font-mono tabular-nums leading-tight truncate">
                          Due {formatGridCurrencyAmount(dayData.recurringBills.reduce((s, b) => s + b.amount, 0))}
                        </span>
                      </div>
                    )}

                    {/* Inline Apple Calendar-style Entry Previews (visible cleanly on lg+ desktop without tapping!) */}
                    {previewItems.length > 0 && (
                      <div className="hidden lg:flex flex-col gap-0.5 pt-0.5 w-full">
                        {previewItems.map((tx, txIdx) => (
                          <div
                            key={tx.id || txIdx}
                            className="flex items-center justify-between gap-1 px-1.5 py-0.5 rounded-md bg-black/[0.035] dark:bg-white/[0.05] text-[10px] leading-tight text-muted-foreground"
                          >
                            <span className="truncate font-medium text-foreground/80">
                              {tx.description || tx.category}
                            </span>
                            <span className="shrink-0 font-mono tabular-nums text-[9.5px] text-foreground/70">
                              {Math.round(getAmountInBaseCurrency(tx.amount, tx.currency, tx.baseAmount))}
                            </span>
                          </div>
                        ))}
                        {extraCount > 0 && (
                          <span className="text-[9.5px] font-semibold text-muted-foreground px-1">
                            +{extraCount} more
                          </span>
                        )}
                      </div>
                    )}

                    {/* Proportional Daily Spend Heat Bar */}
                    {heatRatio > 0 && (
                      <div className="w-full h-[3px] rounded-full bg-black/[0.06] dark:bg-white/[0.07] overflow-hidden mt-0.5">
                        <div
                          className="h-full rounded-full bg-[var(--coral)] transition-all"
                          style={{ width: `${Math.round(heatRatio * 100)}%` }}
                        />
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ZERO-TAP ACTIVE DAYS DAILY BREAKDOWN (Always visible cleanly below Grid on Mobile & shown as primary feed in Daily List mode!) */}
      <div className={`${viewMode === 'grid' ? 'space-y-3 sm:hidden' : 'space-y-3'}`}>
        <div className="flex items-center justify-between px-1">
          <div>
            <h3 className="text-sm font-bold text-foreground">
              {viewMode === 'feed' ? `${monthLabel} · Daily Spend Breakdown` : 'Daily Spend Breakdown'}
            </h3>
            <p className="text-xs text-muted-foreground">
              Exact daily spending &amp; entries at a glance — tap any day card to inspect receipts or add an entry
            </p>
          </div>
          <span className="text-[11px] font-mono text-muted-foreground shrink-0">
            {activeMonthDays.length} {activeMonthDays.length === 1 ? 'day' : 'days'}
          </span>
        </div>

        {activeMonthDays.length === 0 ? (
          <div className="atelier-card rounded-3xl p-8 text-center space-y-3">
            <CalendarIcon className="h-8 w-8 mx-auto text-muted-foreground/70" />
            <div>
              <p className="text-sm font-semibold text-foreground">No matching activity in {monthLabel}</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Switch filter lenses above or record an entry for this month.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleAddOnDate(effectiveSelectedDateStr)}
              className="monolith-btn-primary !min-h-[38px] !rounded-xl !px-4 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Entry</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {activeMonthDays.map(([dateStr, summary]) => {
              const dObj = parseLocalDate(dateStr);
              const isDayToday = dateStr === todayStr;
              const unpaidDueTotal = summary.recurringBills
                .filter((b) => !b.isPaid)
                .reduce((s, b) => s + b.amount, 0);

              return (
                <div
                  key={dateStr}
                  className="atelier-card rounded-2xl p-3.5 sm:p-4 space-y-2.5 transition-colors hover:border-foreground/25"
                >
                  {/* Day Header: Explicit Date + BIG Crystal-Clear Exact Daily Spend */}
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--hairline)]">
                    <button
                      type="button"
                      onClick={() => handleSelectDay(dateStr)}
                      className="flex items-center gap-2 text-left min-w-0 cursor-pointer group"
                    >
                      <span
                        className={`inline-flex items-center justify-center h-7 min-w-[28px] px-1.5 rounded-full text-xs font-bold tabular-nums shrink-0 ${
                          isDayToday
                            ? 'bg-[var(--volt)] text-[var(--volt-fg)]'
                            : 'bg-[var(--surface-elevated)] border border-[var(--hairline)] text-foreground'
                        }`}
                      >
                        {dObj.getDate()}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-sm font-bold text-foreground group-hover:text-[var(--volt)] transition-colors">
                            {dObj.toLocaleDateString('en-MY', { weekday: 'short', day: 'numeric', month: 'short' })}
                          </p>
                          {isDayToday && (
                            <span className="px-1.5 py-0.2 rounded-full bg-[var(--volt)]/15 text-[10px] font-bold" style={{ color: 'var(--volt)' }}>
                              Today
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          {summary.transactions.length} {summary.transactions.length === 1 ? 'entry' : 'entries'}
                          {summary.receiptCount > 0 ? ` · ${summary.receiptCount} ${summary.receiptCount === 1 ? 'receipt' : 'receipts'}` : ''}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="text-right">
                        {summary.totalExpense > 0 && (
                          <span className="block text-sm sm:text-base font-bold text-[var(--coral)] font-mono tabular-nums kinova-money">
                            −RM{'\u00A0'}{summary.totalExpense.toFixed(2)}
                          </span>
                        )}
                        {summary.totalIncome > 0 && (
                          <span
                            className="block text-xs sm:text-sm font-bold font-mono tabular-nums kinova-money"
                            style={{ color: 'var(--volt)' }}
                          >
                            +RM{'\u00A0'}{summary.totalIncome.toFixed(2)}
                          </span>
                        )}
                        {summary.totalInvested > 0 && (
                          <span className="block text-xs font-semibold text-[var(--amber)] font-mono tabular-nums kinova-money">
                            Inv RM{'\u00A0'}{summary.totalInvested.toFixed(2)}
                          </span>
                        )}
                        {summary.totalExpense === 0 &&
                          summary.totalIncome === 0 &&
                          summary.totalInvested === 0 &&
                          unpaidDueTotal > 0 && (
                            <span className="block text-xs font-semibold text-[var(--amber)] font-mono tabular-nums kinova-money">
                              Due RM{'\u00A0'}{unpaidDueTotal.toFixed(2)}
                            </span>
                          )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSelectDay(dateStr)}
                        aria-label={`Manage ${dateStr}`}
                        className="min-h-[32px] px-2.5 rounded-xl border border-[var(--hairline)] bg-[var(--surface-elevated)] hover:border-[var(--volt)]/50 text-xs font-semibold text-foreground inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>Details</span>
                        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                      </button>
                    </div>
                  </div>

                  {/* Inline Transactions & Dues Summary (Readable immediately without tapping!) */}
                  <div className="space-y-1.5">
                    {summary.recurringBills.map((bill) => (
                      <div
                        key={bill.commitment.id + '-' + bill.dueDate}
                        className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-xl bg-[var(--amber)]/[0.07] border border-[var(--amber)]/25"
                      >
                        <span className="inline-flex items-center gap-1.5 font-medium text-foreground truncate">
                          <Bell className="h-3 w-3 text-[var(--amber)] shrink-0" />
                          <span className="truncate">{bill.commitment.name}</span>
                        </span>
                        <span className="font-mono font-semibold text-[var(--amber)] shrink-0">
                          {bill.isPaid ? 'Paid' : `Due RM ${bill.amount.toFixed(2)}`}
                        </span>
                      </div>
                    ))}

                    {summary.transactions.map((t, tIdx) => {
                      const isInc = t.type === 'income';
                      const isInv = t.type === 'investment';
                      return (
                        <button
                          key={t.id || tIdx}
                          type="button"
                          onClick={() => setSelectedTx(t)}
                          className="w-full flex items-center justify-between gap-3 text-left py-1 px-1.5 rounded-xl hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span
                              className={`h-2 w-2 rounded-full shrink-0 ${
                                isInc
                                  ? 'bg-[var(--volt)]'
                                  : isInv
                                  ? 'bg-[var(--amber)]'
                                  : 'bg-[var(--coral)]'
                              }`}
                            />
                            <span className="text-xs sm:text-sm font-medium text-foreground truncate">
                              {t.description || t.category}
                            </span>
                            {t.receiptUrl && (
                              <Receipt className="h-3 w-3 text-emerald-700 dark:text-emerald-400 shrink-0" />
                            )}
                          </div>
                          <span
                            className={`text-xs sm:text-sm font-mono font-semibold tabular-nums shrink-0 kinova-money ${
                              isInc ? '' : isInv ? 'text-[var(--amber)]' : 'text-foreground'
                            }`}
                            style={isInc ? { color: 'var(--volt)' } : undefined}
                          >
                            {isInc ? '+' : isInv ? '↗' : '−'}
                            {t.currency || 'MYR'} {Number(t.amount || 0).toFixed(2)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Also render Compact Active Days Feed on Desktop Grid mode when toggled? Actually desktop Grid already shows inline Spend + items inside every cell, AND clicking any cell opens the clean slide-over Day Inspector! */}

      {/* Apple-Style Slide-Over / Bottom-Sheet Day Inspector */}
      <InspectorDrawer
        open={isDayDrawerOpen}
        onClose={() => setIsDayDrawerOpen(false)}
        title={selectedDateObj.toLocaleDateString('en-MY', {
          weekday: 'long',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })}
        subtitle={
          effectiveSelectedDateStr === todayStr
            ? `Today · ${effectiveSelectedDateStr}`
            : effectiveSelectedDateStr
        }
        footer={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleAddOnDate(effectiveSelectedDateStr)}
              className="monolith-btn-primary flex-1"
            >
              <Plus className="h-4 w-4" />
              <span>Add Entry</span>
            </button>
            {selectedDayInfo.receiptCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setIsDayDrawerOpen(false);
                  openRangeModal(effectiveSelectedDateStr, effectiveSelectedDateStr);
                }}
                className="min-h-[42px] px-4 rounded-full border border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-800 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Day ({selectedDayInfo.receiptCount})</span>
              </button>
            )}
          </div>
        }
      >
        {renderDayDetailContent(effectiveSelectedDateStr, selectedDayInfo, selectedDateObj)}
      </InspectorDrawer>

      {/* Built-in Date Range Download Modal fallback */}
      {!onOpenRangeDownload && (
        <DateRangeDownloadModal
          isOpen={localRangeModal.isOpen}
          onClose={() => setLocalRangeModal({ isOpen: false })}
          invoices={fallbackDownloadInvoices}
          initialFrom={localRangeModal.from}
          initialTo={localRangeModal.to}
        />
      )}

      {/* Lightbox Receipt Preview */}
      {typeof document !== 'undefined' &&
        ReactDOM.createPortal(
          <AnimatePresence>
            {previewItem && (
              <div className="fixed inset-0 z-[500] flex items-center justify-center p-4">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setPreviewItem(null)}
                  className="fixed inset-0 bg-black/80 backdrop-blur-md"
                />

                <motion.div
                  role="dialog"
                  aria-modal="true"
                  aria-label={`Receipt preview: ${previewItem.title}`}
                  initial={{ scale: 0.95, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.95, opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  className="relative w-full max-w-2xl max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain touch-pan-y [-webkit-overflow-scrolling:touch] custom-scrollbar rounded-3xl border border-slate-200 dark:border-white/[0.12] bg-white/95 dark:bg-[#090d16]/95 backdrop-blur-3xl p-5 shadow-2xl z-10 flex flex-col space-y-4"
                >
                  <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-zinc-800">
                    <div className="min-w-0 pr-3">
                      <h3 className="text-sm sm:text-base font-bold text-slate-950 dark:text-white truncate">
                        {previewItem.title}
                      </h3>
                      <p className="text-[11px] font-mono text-slate-600 dark:text-zinc-400 mt-0.5 truncate max-w-xs">
                        {previewItem.filename}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => downloadReceiptFile(previewItem.url, previewItem.filename)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0D6E52] hover:bg-[#0A5740] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download</span>
                      </button>
                      <a
                        href={previewItem.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-2 rounded-xl text-slate-600 dark:text-zinc-400 hover:text-slate-950 dark:hover:text-white bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-white/5 transition-colors"
                        title="Open in Google Drive"
                      >
                        <ExternalLink className="h-4 w-4" />
                      </a>
                      <button
                        type="button"
                        onClick={() => setPreviewItem(null)}
                        aria-label="Close preview"
                        className="p-2 rounded-xl text-slate-600 dark:text-zinc-400 hover:text-slate-950 dark:hover:text-white bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-white/5 transition-colors cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-center min-h-[260px] max-h-[70vh] overflow-hidden rounded-2xl bg-slate-100 dark:bg-black/60 p-2 border border-slate-200 dark:border-white/5 relative">
                    <img
                      src={getReceiptThumbnailUrl(previewItem.url, 1200)}
                      alt={previewItem.title}
                      className="max-h-[65vh] max-w-full object-contain rounded-xl"
                      onError={(e) => {
                        const target = e.target as HTMLElement;
                        target.style.display = 'none';
                        const fallback = target.nextElementSibling as HTMLElement;
                        if (fallback) fallback.style.display = 'flex';
                      }}
                    />
                    <div className="hidden flex-col items-center justify-center p-8 text-center space-y-3">
                      <FileText className="h-12 w-12 text-emerald-700 dark:text-emerald-400" />
                      <div>
                        <p className="text-sm font-semibold text-slate-950 dark:text-white">Receipt Document</p>
                        <p className="text-xs text-slate-600 dark:text-zinc-400 mt-1">
                          Direct preview not supported for this format.
                        </p>
                      </div>
                      <a
                        href={previewItem.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-4 py-2 rounded-xl bg-[#0D6E52] dark:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Open in Google Drive</span>
                      </a>
                    </div>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* Transaction Details Modal */}
      <TransactionDetailModal transaction={selectedTx} onClose={() => setSelectedTx(null)} />
    </div>
  );
}

'use client';

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles, Mic, MicOff, Check, CornerDownLeft, Loader2, Camera, X, Pencil, Paperclip } from 'lucide-react';
import { parseNaturalExpense, ParsedExpense } from '@/lib/natural-expense-parser';
import {
  addUnifiedRow,
  applyOptimisticAddToQueryCache,
  updateUnifiedRow,
  applyOptimisticUpdateToQueryCache,
  deleteUnifiedRow,
  applyOptimisticDeleteToQueryCache,
} from '@/hooks/useSheets';
import {
  runKinovaTurn,
  computeDeterministicLedgerFacts,
  updateAssistantConversation,
  type AssistantApiResponse,
  type AssistantPendingContext,
  type AssistantTurnMessage,
} from '@/lib/kinova-assistant';
import { routeLocalIntent, type LocalRouteResult } from '@/lib/intent-router';
import { getSavedCategoryCaps, saveCategoryCaps } from '@/lib/category-budget-helper';
import { broadcastCrossTabEvent } from '@/lib/cache-manager';
import {
  getUserMoneyProfile,
  updateUserMoneyProfile,
  recordRecentAction,
  rejectHabitChip,
  isChipRejected,
  type UserMoneyProfile,
} from '@/lib/user-money-profile';
import { FirstRunGuidance } from '@/components/shared/first-run-guidance';
import type { HabitSuggestionItem } from '@/lib/habit-suggestions';
import { useTransactions } from '@/hooks/useTransactions';
import { useQueryClient } from '@tanstack/react-query';
import { getLocalDateString, normalizeDateString } from '@/lib/date-helper';
import { ACCOUNTING_BASE_CURRENCY, getAmountInBaseCurrency, getCachedRatesToMyr } from '@/lib/currency';
import { isSafeTransactionAmount } from '@/lib/money-validation';
import { useAppStore } from '@/stores/app-store';
import type { AiCommand, AiReceiptItem, AiTransactionData } from '@/types/ai-command';
import { compressImageFile } from '@/lib/image-compressor';
import { formatClaimFileName } from '@/lib/claim-helper';
import { getActiveUserCacheScope } from '@/lib/sheets-api';
import {
  enqueueReceiptUpload,
  notifyReceiptUploadQueueChanged,
} from '@/lib/receipt-upload-queue';
import {
  analyzePurchaseForTaxRelief,
  calculateYearlyTaxReliefSummary,
  applyTaxReliefTag,
} from '@/lib/lhdn-tax-helper';
import { MoneyCalculator } from '@/components/shared/money-calculator';
import { toast } from 'sonner';
import { withReceiptItemsInNotes } from '@/lib/receipt-items';
import { confirmAction } from '@/stores/confirm-dialog-store';
import { findSuspectedDuplicates } from '@/lib/duplicate-detector';
import { mineUserHabitSuggestions } from '@/lib/habit-suggestions';
import {
  learnOrStrengthenHabit,
  matchHabitMemory,
  observeHabitCandidate,
} from '@/lib/habit-memory-engine';
import { normalizeToCanonicalCategory } from '@/lib/canonical-categories';
import { useExperienceTheme } from '@/hooks/useExperienceTheme';

const CATEGORY_EMOJIS: Record<string, string> = {
  'Food & Dining': '🍔',
  'Transport': '🚗',
  'Shopping': '🛍️',
  'Housing & Bills': '🏠',
  'Parents': '👨‍👩‍👧',
  'Insurance': '🛡️',
  'Entertainment': '🎬',
  'Health': '🏥',
  'Education': '📚',
  'Sport': '🏸',
  'Gift': '🎁',
  'Salary': '💰',
  'Claim Allowance': '🧾',
  'Freelance': '💻',
  'Investment Return': '📈',
  'Gift & Bonus': '🎁',
  'Other': '📦',
};

const EXPENSE_CATEGORIES = [
  'Food & Dining',
  'Transport',
  'Shopping',
  'Housing & Bills',
  'Parents',
  'Insurance',
  'Entertainment',
  'Health',
  'Education',
  'Sport',
  'Gift',
  'Other',
];

export function SmartQuickInput() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { themeId, meta: themeMeta } = useExperienceTheme();
  const { setAiPrefill, setQuickAddOpen, selectedMonth, setSelectedMonth } = useAppStore();
  const { transactions = [] } = useTransactions();
  const [input, setInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [aiParsed, setAiParsed] = useState<AiCommand | null>(null);
  const [isAiParsing, setIsAiParsing] = useState(false);
  const [isAiEnhanced, setIsAiEnhanced] = useState(false);
  const [isScanningReceipt, setIsScanningReceipt] = useState(false);
  const [scanError, setScanError] = useState('');
  const [receiptAttachment, setReceiptAttachment] = useState<{
    dataUrl: string;
    base64: string;
    fileName: string;
    mimeType: string;
  } | null>(null);
  const [saveReceiptPhoto, setSaveReceiptPhoto] = useState(true);
  const [isEditingDetails, setIsEditingDetails] = useState(false);
  const [receiptItems, setReceiptItems] = useState<AiReceiptItem[]>([]);
  const [hasScannedReceiptLineItems, setHasScannedReceiptLineItems] = useState(false);
  const [selectedReceiptItems, setSelectedReceiptItems] = useState<number[]>([]);
  const [originalReceiptData, setOriginalReceiptData] = useState<{
    totalAmount: number;
    subtotal: number;
    taxAmount: number;
    taxRate: number | null;
    description: string;
    hasExplicitSubtotal?: boolean;
  } | null>(null);
  const [receiptRawText, setReceiptRawText] = useState('');
  const [receiptAssistantNote, setReceiptAssistantNote] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const receiptInputRef = useRef<HTMLInputElement>(null);

  // Assistant states
  const [sessionTurns, setSessionTurns] = useState<AssistantTurnMessage[]>([]);
  const sessionTurnsRef = useRef<AssistantTurnMessage[]>([]);
  const pendingAssistantContextRef = useRef<AssistantPendingContext | null>(null);
  const [assistantResult, setAssistantResult] = useState<AssistantApiResponse | null>(null);
  const [isAssistantThinking, setIsAssistantThinking] = useState(false);
  const assistantRequestInFlightRef = useRef(false);
  const [assistantError, setAssistantError] = useState<string | null>(null);
  const [dismissedChipTexts, setDismissedChipTexts] = useState<string[]>([]);

  useEffect(() => {
    sessionTurnsRef.current = sessionTurns;
  }, [sessionTurns]);

  // User Money Profile
  const profile = useMemo<UserMoneyProfile>(() => {
    return getUserMoneyProfile(transactions);
  }, [transactions]);

  // Habit-driven personalized contextual suggestions (excluding 30-day rejected or dismissed chips)
  const timeOfDaySuggestions = useMemo(() => {
    return mineUserHabitSuggestions(transactions).filter(
      (item) => !dismissedChipTexts.includes(item.text) && !isChipRejected(item.text, profile.rejectedChips)
    );
  }, [transactions, dismissedChipTexts, profile.rejectedChips]);

  // Parse in real-time as user types or dictates (0ms instant local preview)
  const localParsed: ParsedExpense | null = useMemo(() => {
    return parseNaturalExpense(input);
  }, [input]);

  // 0ms Fast Local Intent Router
  const localRoute = useMemo<LocalRouteResult | null>(() => {
    if (!input.trim()) return null;
    return routeLocalIntent(input, profile, getLocalDateString());
  }, [input, profile]);

  const localCommand = useMemo<AiCommand | null>(() => {
    if (!localParsed) return null;
    if (localParsed.isInstallment) {
      return {
        intent: 'installment',
        data: {
          name: localParsed.description,
          totalPrincipal: localParsed.amount,
          currency: localParsed.currency || 'MYR',
          category: localParsed.category,
          tenureMonths: localParsed.installmentMonths || 12,
          annualInterestRate: localParsed.interestRate ?? 0,
          startDate: localParsed.date,
        },
      };
    }
    return { intent: 'transaction', data: localParsed };
  }, [localParsed]);

  const activeCommand = useMemo<AiCommand | null>(() => {
    if (aiParsed) return aiParsed;
    if (assistantResult?.command && !['clarify', 'unknown'].includes(assistantResult.mode)) {
      return assistantResult.command;
    }
    if (localRoute?.mode === 'quick_parse') return localRoute.command;
    if (localParsed?.hasUnparsedTemporalContext) return null;
    return localCommand;
  }, [aiParsed, assistantResult, localRoute, localCommand, localParsed]);

  // Real-time Malaysia LHDN Tax Relief preview for SmartQuickInput
  const taxPreviewInfo = useMemo(() => {
    if (!activeCommand || activeCommand.intent !== 'transaction' || !activeCommand.data) return null;
    const txData = activeCommand.data as AiTransactionData;
    if (txData.type && txData.type.toLowerCase() === 'income') return null;
    const analysis = analyzePurchaseForTaxRelief({
      description: txData.description || '',
      category: txData.category || '',
      notes: txData.notes || '',
    });
    if (!analysis.isEligible && !analysis.warningMessage) return null;
    const yearStr = txData.date && /^\d{4}/.test(txData.date) ? txData.date.substring(0, 4) : String(new Date().getFullYear());
    const summary = calculateYearlyTaxReliefSummary(transactions, yearStr);
    const catStatus = analysis.category
      ? summary.categories.find((c) => c.category.id === analysis.category!.id) || null
      : null;
    return {
      ...analysis,
      catStatus,
      yearStr,
    };
  }, [activeCommand, transactions]);

  const clearReceiptState = () => {
    setReceiptAttachment(null);
    setReceiptItems([]);
    setHasScannedReceiptLineItems(false);
    setSelectedReceiptItems([]);
    setOriginalReceiptData(null);
    setReceiptRawText('');
    setReceiptAssistantNote(null);
    setScanError('');
    setSaveReceiptPhoto(true);
    setIsEditingDetails(false);
    pendingAssistantContextRef.current = null;
  };

  const updateTransactionData = (patch: Partial<AiTransactionData>) => {
    setAiParsed((current) => {
      const base = current || activeCommand;
      if (base?.intent === 'transaction' && base.data) {
        return {
          ...base,
          data: { ...base.data, ...patch },
        };
      }
      return current;
    });
  };

  const isDiscreteMultiQty = (it: AiReceiptItem) => {
    const qty = Number(it.quantity) || 1;
    if (!Number.isInteger(qty) || qty <= 1 || qty > 20) return false;
    if (/litre|liter|\bltr\b|\bl\b|kg|gram|\bg\b|ml/i.test(`${it.name} ${it.unitPrice ?? ''}`)) return false;
    return true;
  };

  const toggleReceiptItem = (index: number) => {
    if (receiptItems.length <= 1 || !aiParsed || aiParsed.intent !== 'transaction' || !originalReceiptData) return;
    const nextSelected = selectedReceiptItems.includes(index)
      ? selectedReceiptItems.filter((i) => i !== index)
      : [...selectedReceiptItems, index].sort((a, b) => a - b);

    if (nextSelected.length === 0) return; // Keep at least one item selected

    setSelectedReceiptItems(nextSelected);

    const currentTx = aiParsed.data as AiTransactionData;
    const activeTaxRate = currentTx.taxRate ?? originalReceiptData.taxRate;
    const allSelected = nextSelected.length === receiptItems.length;

    if (allSelected) {
      if (activeTaxRate != null && originalReceiptData.taxRate != null && Math.abs(activeTaxRate - originalReceiptData.taxRate) > 0.01) {
        const recomputedTax = Number(((originalReceiptData.subtotal * activeTaxRate) / 100).toFixed(2));
        updateTransactionData({
          subtotal: originalReceiptData.subtotal,
          taxRate: activeTaxRate,
          taxAmount: recomputedTax,
          amount: originalReceiptData.totalAmount,
          description: originalReceiptData.description,
        });
      } else {
        updateTransactionData({
          amount: originalReceiptData.totalAmount,
          subtotal: originalReceiptData.subtotal,
          taxAmount: originalReceiptData.taxAmount,
          taxRate: activeTaxRate,
          description: originalReceiptData.description,
        });
      }
      return;
    }

    // A subset of items is selected
    const selectedSubtotal = Number(nextSelected.reduce((sum, i) => sum + receiptItems[i].amount, 0).toFixed(2));
    const fullItemsTotal = Number(receiptItems.reduce((sum, item) => sum + item.amount, 0).toFixed(2));
    const impliedFullTax = Math.max(
      originalReceiptData.taxAmount || 0,
      fullItemsTotal > 0 && originalReceiptData.totalAmount > fullItemsTotal
        ? Number((originalReceiptData.totalAmount - fullItemsTotal).toFixed(2))
        : 0
    );

    let allocatedTax = 0;
    if (activeTaxRate != null && activeTaxRate > 0) {
      allocatedTax = Number(((selectedSubtotal * activeTaxRate) / 100).toFixed(2));
    } else if (impliedFullTax > 0 && fullItemsTotal > 0) {
      allocatedTax = Number(((selectedSubtotal / fullItemsTotal) * impliedFullTax).toFixed(2));
    }

    const discountAmount = currentTx.discountAmount && currentTx.discountAmount > 0 ? currentTx.discountAmount : 0;
    const allocatedDiscount = discountAmount > 0 && fullItemsTotal > 0
      ? Number(((selectedSubtotal / fullItemsTotal) * discountAmount).toFixed(2))
      : 0;

    const nextAmount = Math.max(0, Number((selectedSubtotal + allocatedTax - allocatedDiscount).toFixed(2)));
    const chosenFoods = nextSelected.map((i) => receiptItems[i].name).join(', ');
    const baseMerchant = originalReceiptData.description.split(' (')[0].trim();
    const updatedDesc = `${baseMerchant} (${chosenFoods})`;

    updateTransactionData({
      subtotal: selectedSubtotal,
      amount: nextAmount,
      taxAmount: allocatedTax,
      taxRate: activeTaxRate,
      description: updatedDesc,
    });
  };

  const splitMultiQuantityReceiptItem = (targetIndex?: number) => {
    const nextItems: AiReceiptItem[] = [];
    const nextSelected: number[] = [];

    receiptItems.forEach((item, idx) => {
      const wasSelected = selectedReceiptItems.includes(idx);
      const shouldSplit = (targetIndex === undefined || targetIndex === idx) && isDiscreteMultiQty(item);

      if (!shouldSplit) {
        const newIdx = nextItems.length;
        nextItems.push(item);
        if (wasSelected) nextSelected.push(newIdx);
        return;
      }

      const qty = Math.round(Number(item.quantity) || 1);
      const totalCents = Math.round(item.amount * 100);
      const baseUnitCents = Math.floor(totalCents / qty);
      const remainderCents = totalCents - baseUnitCents * qty;
      const cleanName = item.name.replace(/\s*\(\d+\/\d+\)\s*$/, '').trim();

      for (let i = 0; i < qty; i++) {
        const cents = i === qty - 1 ? baseUnitCents + remainderCents : baseUnitCents;
        const unitAmt = Number((cents / 100).toFixed(2));
        const newIdx = nextItems.length;
        nextItems.push({
          ...item,
          name: `${cleanName} (${i + 1}/${qty})`,
          quantity: 1,
          unitPrice: unitAmt,
          amount: unitAmt,
        });
        if (wasSelected) nextSelected.push(newIdx);
      }
    });

    setReceiptItems(nextItems);
    setSelectedReceiptItems(nextSelected);
    toast.success('✂️ Split multi-quantity item into individual plates — tap any plate to unselect!');
  };

  // Voice Recognition setup
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = 'en-MY'; // Malaysian English

      recognition.onresult = (event: any) => {
        const transcript = Array.from(event.results)
          .map((res: any) => res[0].transcript)
          .join('');
        setInput(transcript);
      };

      recognition.onerror = () => {
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
    }
  }, []);



  const triggerAssistantTurn = useCallback(
    async (textToRun: string, options?: { silentOnError?: boolean }) => {
      const trimmed = textToRun.trim();
      if (!trimmed || assistantRequestInFlightRef.current) return null;

      assistantRequestInFlightRef.current = true;
      setIsAssistantThinking(true);
      if (!options?.silentOnError) {
        setAssistantError(null);
      }
      try {
        const turnResult = await runKinovaTurn({
          text: trimmed,
          today: getLocalDateString(),
          profile,
          transactions,
          sessionTurns: sessionTurnsRef.current,
          pendingContext: pendingAssistantContextRef.current,
          forceAssistant: true,
        });

        if (turnResult.source === 'assistant') {
          const result = turnResult.assistantResult;
          const conversation = updateAssistantConversation(sessionTurnsRef.current, trimmed, result);
          pendingAssistantContextRef.current = conversation.pendingContext;
          sessionTurnsRef.current = conversation.turns;
          setSessionTurns(conversation.turns);
          setAssistantResult(result);
          if (result.command && !['clarify', 'unknown'].includes(result.mode)) {
            setAiParsed(result.command);
            setIsAiEnhanced(true);
            return { command: result.command, mode: result.mode, hadError: false };
          }
          return { command: null, mode: result.mode, hadError: false };
        }
        return { command: null, mode: 'unknown', hadError: false };
      } catch (err) {
        const msg = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
          ? 'Kinova took too long to respond. Please try again.'
          : err instanceof Error
            ? err.message
            : 'Kinova Assistant request failed';
        if (!options?.silentOnError) {
          setAssistantError(msg);
        }
        return { command: null, mode: 'error', hadError: true };
      } finally {
        assistantRequestInFlightRef.current = false;
        setIsAssistantThinking(false);
      }
    },
    [profile, transactions]
  );

  const handleUndoAction = async (transactionId?: string, sheetName?: string) => {
    let targetId = transactionId;
    let targetMonth = sheetName;

    if (!targetId || !targetMonth) {
      const recent = profile.recentActions.find((a) => a.targetType === 'transaction');
      if (!recent || !recent.payload?.monthStr) {
        toast.info('No recent action in this session to undo');
        return;
      }
      targetId = String(recent.payload.id || recent.id);
      targetMonth = String(recent.payload.monthStr);
    }

    applyOptimisticDeleteToQueryCache(queryClient, targetMonth, undefined, targetId);
    try {
      await deleteUnifiedRow(targetMonth, undefined, targetId);
      const filtered = profile.recentActions.filter((a) => String(a.payload?.id || a.id) !== targetId);
      updateUserMoneyProfile({ recentActions: filtered });
      toast.success('↩️ Action undone / 已撤销');
      void queryClient.invalidateQueries({ queryKey: ['sheet'] });
      void queryClient.invalidateQueries({ queryKey: ['months'] });
      void queryClient.invalidateQueries({ queryKey: ['overview'] });
    } catch (err) {
      console.warn('Undo error:', err);
      toast.error('Failed to undo transaction from Google Sheets');
    }
  };

  const handleRepeatAction = async (baseAction: any, targetDate: string) => {
    if (!baseAction?.payload) {
      toast.info('No recent record to repeat');
      return;
    }
    const payload = baseAction.payload as {
      amount?: number;
      category?: string;
      description?: string;
      currency?: string;
    };
    const amount = Number(payload.amount) || 0;
    const category = String(payload.category || 'Other');
    const description = String(payload.description || 'Repeat expense');
    const currency = String(payload.currency || 'MYR');

    if (amount <= 0) {
      toast.error('Invalid amount for repeat');
      return;
    }

    const tempId = `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const monthStr = targetDate.slice(0, 7);
    const rowData: Record<string, any> = {
      Id: tempId,
      id: tempId,
      Date: targetDate,
      date: targetDate,
      Type: 'expense',
      type: 'expense',
      Category: category,
      category: category,
      Description: description,
      description: description,
      Amount: amount,
      amount: amount,
      Currency: currency,
      currency: currency,
      Notes: '',
      notes: '',
      _month: monthStr,
      _rowIndex: 2,
    };

    applyOptimisticAddToQueryCache(queryClient, monthStr, rowData);

    try {
      const ledgerWrite = addUnifiedRow(monthStr, {
        Id: tempId,
        id: tempId,
        Date: targetDate,
        Type: 'expense',
        Category: category,
        Description: description,
        Amount: amount,
        Currency: currency,
        Notes: '',
      });

      recordRecentAction({
        actionType: 'record',
        targetType: 'transaction',
        summary: `Repeat: ${currency} ${amount.toFixed(2)} for ${description}`,
        payload: {
          id: tempId,
          amount,
          category,
          description,
          date: targetDate,
          monthStr,
        },
      });

      setInput('');
      toast.success(`🔁 Repeated: ${currency} ${amount.toFixed(2)} for ${description}`, {
        duration: 15000,
        action: {
          label: 'Undo / 撤销',
          onClick: () => void handleUndoAction(tempId, monthStr),
        },
      });

      void (async () => {
        try {
          await ledgerWrite;
          queryClient.invalidateQueries({ queryKey: ['sheet'] });
          queryClient.invalidateQueries({ queryKey: ['months'] });
          queryClient.invalidateQueries({ queryKey: ['overview'] });
        } catch (err) {
          console.warn('Background repeat sync failed:', err);
        }
      })();
    } catch (err) {
      console.error('Failed to repeat transaction:', err);
      toast.error('Failed to repeat transaction');
    }
  };

  const handleCorrectAction = async (baseAction: any, patch: Record<string, unknown>) => {
    if (!baseAction?.payload) {
      toast.info('No recent action in this session to correct');
      return;
    }
    const targetId = String(baseAction.payload.id || baseAction.id);
    const monthStr = String(baseAction.payload.monthStr || getLocalDateString().slice(0, 7));

    const existingTx = transactions.find((t) => t.id === targetId);
    const rowIndex = (existingTx as any)?._rowIndex || 2;

    const newAmount = typeof patch.amount === 'number'
      ? patch.amount
      : Number(baseAction.payload.amount || existingTx?.amount || 0);
    const newCategory = typeof patch.category === 'string'
      ? patch.category
      : String(baseAction.payload.category || existingTx?.category || 'Other');
    const description = String(baseAction.payload.description || existingTx?.description || '');
    const date = String(baseAction.payload.date || existingTx?.date || getLocalDateString());
    const currency = String(baseAction.payload.currency || existingTx?.currency || 'MYR');
    const txType = String(existingTx?.type || 'expense');
    const subCategory = String(existingTx?.subCategory || '');
    const tripTag = String(existingTx?.tripTag || '');
    const receiptUrl = String(existingTx?.receiptUrl || '');
    const notes = String(existingTx?.notes || '');
    const amountChanged =
      typeof patch.amount === 'number' &&
      Math.abs(patch.amount - Number(existingTx?.amount ?? baseAction.payload.amount ?? 0)) > 1e-6;
    const preservedBaseAmount =
      !amountChanged && Number.isFinite(existingTx?.baseAmount)
        ? Number(existingTx!.baseAmount)
        : undefined;
    const baseAmount = getAmountInBaseCurrency(newAmount, currency, preservedBaseAmount, getCachedRatesToMyr());
    const baseRate = newAmount > 0 ? baseAmount / newAmount : 1;

    const updatedRow = {
      Id: targetId,
      id: targetId,
      Date: date,
      date: date,
      Type: txType,
      type: txType.toLowerCase(),
      Category: newCategory,
      category: newCategory,
      SubCategory: subCategory,
      subCategory: subCategory,
      Description: description,
      description: description,
      Amount: newAmount,
      amount: newAmount,
      Currency: currency,
      currency: currency,
      BaseAmount: Number(baseAmount.toFixed(2)),
      baseAmount: Number(baseAmount.toFixed(2)),
      BaseCurrency: ACCOUNTING_BASE_CURRENCY,
      baseCurrency: ACCOUNTING_BASE_CURRENCY,
      FxRateToBase: Number(baseRate.toFixed(8)),
      TripTag: tripTag,
      tripTag: tripTag,
      ReceiptUrl: receiptUrl,
      receiptUrl: receiptUrl,
      Notes: notes,
      notes: notes,
      _month: monthStr,
      _rowIndex: rowIndex,
    };

    applyOptimisticUpdateToQueryCache(queryClient, monthStr, rowIndex, updatedRow);

    try {
      const ledgerWrite = updateUnifiedRow(monthStr, rowIndex, {
        Id: targetId,
        id: targetId,
        Date: date,
        Type: txType,
        Category: newCategory,
        SubCategory: subCategory,
        Description: description,
        Amount: newAmount,
        Currency: currency,
        BaseAmount: Number(baseAmount.toFixed(2)),
        BaseCurrency: ACCOUNTING_BASE_CURRENCY,
        FxRateToBase: Number(baseRate.toFixed(8)),
        TripTag: tripTag,
        ReceiptUrl: receiptUrl,
        Notes: notes,
      });

      recordRecentAction({
        actionType: 'edit',
        targetType: 'transaction',
        summary: `Corrected to ${currency} ${newAmount.toFixed(2)} (${newCategory}) for ${description}`,
        payload: {
          id: targetId,
          amount: newAmount,
          category: newCategory,
          description,
          date,
          monthStr,
        },
      });

      setInput('');
      toast.success(`✏️ Updated: ${currency} ${newAmount.toFixed(2)} (${newCategory}) for ${description}`);

      void (async () => {
        try {
          await ledgerWrite;
          queryClient.invalidateQueries({ queryKey: ['sheet'] });
          queryClient.invalidateQueries({ queryKey: ['months'] });
          queryClient.invalidateQueries({ queryKey: ['overview'] });
        } catch (err) {
          console.warn('Background update sync failed:', err);
        }
      })();
    } catch (err) {
      console.error('Failed to correct transaction:', err);
      toast.error('Failed to update transaction');
    }
  };

  const handleHabitChipClick = async (item: HabitSuggestionItem) => {
    if (!item.actionPayload) {
      setInput(item.text);
      inputRef.current?.focus();
      return;
    }

    const { amount, category, description, currency = 'MYR' } = item.actionPayload;
    const todayStr = getLocalDateString();
    const monthStr = todayStr.substring(0, 7);
    const tempId = `tx_${Date.now()}`;

    const rowData: Record<string, any> = {
      Id: tempId,
      id: tempId,
      Date: todayStr,
      date: todayStr,
      Type: 'expense',
      type: 'expense',
      Category: category,
      category,
      SubCategory: '',
      subCategory: '',
      Description: description,
      description,
      Amount: amount,
      amount,
      Currency: currency,
      currency,
      TripTag: '',
      tripTag: '',
      ReceiptUrl: '',
      receiptUrl: '',
      Notes: '[Habit 1-tap]',
      notes: '[Habit 1-tap]',
      _month: monthStr,
      _rowIndex: 2,
    };

    applyOptimisticAddToQueryCache(queryClient, monthStr, rowData);

    const ledgerWrite = addUnifiedRow(monthStr, {
      Id: tempId,
      id: tempId,
      Date: todayStr,
      Type: 'Expense',
      Category: category,
      SubCategory: '',
      Description: description,
      Amount: amount,
      Currency: currency,
      TripTag: '',
      ReceiptUrl: '',
      Notes: '[Habit 1-tap]',
    });

    recordRecentAction({
      actionType: 'record',
      targetType: 'transaction',
      summary: `Logged ${currency} ${amount.toFixed(2)} for ${description}`,
      payload: {
        id: tempId,
        amount,
        category,
        description,
        date: todayStr,
        monthStr,
      },
    });

    toast.success(`✨ Logged ${currency} ${amount.toFixed(2)} for ${description}`, {
      duration: 15000,
      action: {
        label: 'Undo / 撤销',
        onClick: () => {
          void handleUndoAction(tempId, monthStr);
        },
      },
    });

    void queryClient.invalidateQueries({ queryKey: ['sheet'] });
    void queryClient.invalidateQueries({ queryKey: ['months'] });
    void queryClient.invalidateQueries({ queryKey: ['overview'] });

    void (async () => {
      try {
        await ledgerWrite;
        queryClient.invalidateQueries({ queryKey: ['sheet'] });
        queryClient.invalidateQueries({ queryKey: ['months'] });
        queryClient.invalidateQueries({ queryKey: ['overview'] });
      } catch (e) {
        console.warn('Sync error:', e);
      }
    })();
  };

  const handleDismissHabitChip = (e: React.MouseEvent, itemText: string) => {
    e.stopPropagation();
    rejectHabitChip(itemText);
    setDismissedChipTexts((prev) => [...prev, itemText]);
    toast.info('Habit suggestion dismissed for 30 days');
  };

  const handleExecuteProposedAction = async (action: NonNullable<AssistantApiResponse['proposedAction']>) => {
    if (action.type === 'save_transaction' && action.payload) {
      const payload = action.payload as any;
      const todayStr = getLocalDateString();
      const txDate =
        typeof payload.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.date)
          ? payload.date
          : todayStr;
      const monthStr = txDate.substring(0, 7);
      const tempId = `tx_${Date.now()}`;
      const amount = Number(payload.amount) || 0;
      const rawType = String(payload.type || 'Expense').trim().toLowerCase();
      const sheetType =
        rawType === 'income'
          ? 'Income'
          : rawType === 'savings' || rawType === 'saving'
            ? 'Savings'
            : rawType === 'investment' || rawType === 'invest'
              ? 'Investment'
              : 'Expense';
      const normalizedType = sheetType.toLowerCase();
      const category = String(payload.category || 'Other');
      const description = String(payload.description || sheetType);
      const currency = String(payload.currency || 'MYR');
      const notes = String(payload.notes || '[Kinova Assistant]');

      const rowData = {
        Id: tempId,
        id: tempId,
        Date: txDate,
        date: txDate,
        Type: normalizedType,
        type: normalizedType,
        Category: category,
        category,
        SubCategory: '',
        subCategory: '',
        Description: description,
        description,
        Amount: amount,
        amount,
        Currency: currency,
        currency,
        TripTag: '',
        tripTag: '',
        ReceiptUrl: '',
        receiptUrl: '',
        Notes: notes,
        notes,
        _month: monthStr,
        _rowIndex: 2,
      };

      applyOptimisticAddToQueryCache(queryClient, monthStr, rowData);
      const ledgerWrite = addUnifiedRow(monthStr, {
        Id: tempId,
        id: tempId,
        Date: txDate,
        Type: sheetType,
        Category: category,
        SubCategory: '',
        Description: description,
        Amount: amount,
        Currency: currency,
        TripTag: '',
        ReceiptUrl: '',
        Notes: notes,
      });

      recordRecentAction({
        actionType: 'record',
        targetType: 'transaction',
        summary: `Recorded ${currency}\u00A0${amount.toFixed(2)} for ${description}`,
        payload: { id: tempId, amount, category, description, date: txDate, monthStr },
      });

      toast.success(`✨ Recorded ${currency}\u00A0${amount.toFixed(2)} for ${description}`, {
        duration: 15000,
        action: {
          label: 'Undo / 撤销',
          onClick: () => void handleUndoAction(tempId, monthStr),
        },
      });

      pendingAssistantContextRef.current = null;
      setInput('');
      setAssistantResult(null);

      void (async () => {
        try {
          await ledgerWrite;
          queryClient.invalidateQueries({ queryKey: ['sheet'] });
          queryClient.invalidateQueries({ queryKey: ['months'] });
          queryClient.invalidateQueries({ queryKey: ['overview'] });
        } catch (e) {
          console.warn('Sync error:', e);
        }
      })();
    } else if (action.type === 'set_preference' && action.payload) {
      const payload = action.payload as any;
      const key = String(payload.key || '').trim();
      const val = payload.value;
      if (key && val !== undefined) {
        applyLocalPreference({ key, value: val, label: String(action.label || key) });
        toast.success(`✨ ${action.label || 'Preference saved!'}`);
      } else if (key === 'goal' && typeof payload.name === 'string') {
        const currentGoals = [...profile.goals];
        const idx = currentGoals.findIndex((g) => g.name.toLowerCase() === String(payload.name).toLowerCase());
        const targetAmt = Number(payload.targetAmount || (idx >= 0 ? currentGoals[idx].targetAmount : 0)) || 0;
        const currentAmt = Number(payload.currentAmount ?? payload.savedAmount ?? (idx >= 0 ? currentGoals[idx].currentAmount : 0)) || 0;
        if (idx >= 0) currentGoals[idx] = { ...currentGoals[idx], name: String(payload.name), targetAmount: targetAmt, currentAmount: currentAmt };
        else currentGoals.push({ id: `goal_${Date.now()}`, name: String(payload.name), targetAmount: targetAmt, currentAmount: currentAmt });
        updateUserMoneyProfile({ goals: currentGoals });
        broadcastCrossTabEvent('SETTINGS_UPDATED');
        toast.success(`✨ Goal saved: ${String(payload.name)}`);
      }
      pendingAssistantContextRef.current = null;
      setInput('');
      setAssistantResult(null);
    } else if (action.type === 'save_installment' && action.payload) {
      setAiPrefill({ kind: 'installment', data: action.payload as any });
      setQuickAddOpen(true);
      pendingAssistantContextRef.current = null;
      setInput('');
      setAssistantResult(null);
    } else if (action.type === 'save_trade' && action.payload) {
      setAiPrefill({ kind: 'trade', data: action.payload as any });
      router.push('/investments');
      pendingAssistantContextRef.current = null;
      setInput('');
      setAssistantResult(null);
    } else if (action.type === 'save_trip' && action.payload) {
      setAiPrefill({ kind: 'trip', data: action.payload as any });
      router.push('/trips');
      pendingAssistantContextRef.current = null;
      setInput('');
      setAssistantResult(null);
    } else if (action.type === 'navigate' && action.payload?.path) {
      router.push(String(action.payload.path));
      setInput('');
      setAssistantResult(null);
    } else if (action.type === 'undo') {
      void handleUndoAction();
      setInput('');
      setAssistantResult(null);
    } else if (action.type === 'rebalance_caps' && action.payload) {
      const payload = action.payload as any;
      const nextCaps = (payload.updatedCaps || payload.rebalancedCaps) as Record<string, number> | undefined;
      if (nextCaps && typeof nextCaps === 'object') {
        saveCategoryCaps(nextCaps);
        try {
          broadcastCrossTabEvent('CATEGORY_CAPS_UPDATED', { caps: nextCaps });
        } catch {}
        queryClient.invalidateQueries({ queryKey: ['category_caps'] });
        queryClient.invalidateQueries({ queryKey: ['overview'] });
        queryClient.invalidateQueries({ queryKey: ['budget'] });
        toast.success(
          payload.summaryText || payload.donorSummary
            ? `✨ ${payload.summaryText || payload.donorSummary}`
            : action.label
              ? `✨ ${action.label} applied!`
              : '✨ Budget category caps rebalanced!'
        );
        pendingAssistantContextRef.current = null;
        setInput('');
        setAssistantResult(null);
      }
    } else if (action.type === 'allocate_payday_envelope' && action.payload) {
      const payload = action.payload as any;
      const transfers = Array.isArray(payload.transfers) ? payload.transfers : [];
      const todayStr = getLocalDateString();
      const monthStr = todayStr.substring(0, 7);

      for (const t of transfers) {
        const tempId = t.id || `tx_envelope_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const amount = Number(t.amount) || 0;
        const category = String(t.category || 'Emergency Savings');
        const desc = String(t.description || 'Payday Envelope Allocation');
        const rowData = {
          Id: tempId,
          id: tempId,
          Date: t.date || todayStr,
          date: t.date || todayStr,
          Type: 'investment',
          type: 'investment',
          Category: category,
          category,
          SubCategory: t.subCategory || 'Payday Auto-Envelope',
          subCategory: t.subCategory || 'Payday Auto-Envelope',
          Description: desc,
          description: desc,
          Amount: amount,
          amount,
          Currency: t.currency || 'MYR',
          currency: t.currency || 'MYR',
          TripTag: '',
          tripTag: '',
          ReceiptUrl: '',
          receiptUrl: '',
          Notes: t.notes || '[Payday Auto-Envelope]',
          notes: t.notes || '[Payday Auto-Envelope]',
          _month: monthStr,
          _rowIndex: 2,
        };
        applyOptimisticAddToQueryCache(queryClient, monthStr, rowData);
        void addUnifiedRow(monthStr, rowData);
      }
      queryClient.invalidateQueries({ queryKey: ['sheet'] });
      queryClient.invalidateQueries({ queryKey: ['overview'] });
      queryClient.invalidateQueries({ queryKey: ['budget'] });
      toast.success(action.label ? `✨ ${action.label} executed!` : '✨ Payday envelope allocations saved!');
      setInput('');
      setAssistantResult(null);
    }
  };

  // Reset assistant error when input is cleared
  useEffect(() => {
    if (!input.trim()) {
      setAssistantError(null);
    }
  }, [input]);

  const handleReceiptScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (!file.type.startsWith('image/')) {
      toast.error('Receipt scanning supports image files only');
      setScanError('Please choose a JPG, PNG, or WebP receipt image.');
      return;
    }

    setScanError('');
    setIsScanningReceipt(true);
    const toastId = toast.loading('🔍 Reading receipt with Gemini...');
    try {
      const { base64, dataUrl, mimeType } = await compressImageFile(file);
      const res = await fetch('/api/ai/parse-receipt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: base64, mimeType, today: getLocalDateString() }),
      });
      const json = await res.json();
      const payload = json.success ? (json.data as (AiCommand & {
        items?: AiReceiptItem[];
        rawText?: string;
        ocrReasoning?: { attempted: boolean; used: boolean; reasons: string[]; unresolved: string[]; fallback: boolean };
      })) : null;
      if (!res.ok || !payload || payload.intent !== 'transaction' || !payload.data) {
        throw new Error(json?.error || 'Could not read this receipt');
      }

      const tx = payload.data as AiTransactionData;
      const items = Array.isArray(payload.items)
        ? payload.items.filter((item) => item && typeof item.name === 'string' && Number(item.amount) > 0).slice(0, 40)
        : [];
      setHasScannedReceiptLineItems(items.length > 0);
      const safeItems = items.length > 0
        ? items
        : [{ name: tx.description, amount: tx.subtotal || tx.amount, category: tx.category }];

      const hasDiscount = Boolean(tx.discountAmount && tx.discountAmount > 0);
      if (hasDiscount && tx.amount > 0) {
        const singleItem = safeItems[0];
        if (safeItems.length === 1 && singleItem && singleItem.amount > tx.amount) {
          singleItem.amount = tx.amount;
          if (singleItem.quantity && singleItem.quantity > 0) {
            singleItem.unitPrice = Number((tx.amount / singleItem.quantity).toFixed(2));
          }
        }
      }

      const itemsSum = Number(safeItems.reduce((sum, item) => sum + item.amount, 0).toFixed(2));
      const hasExplicitSubtotal = Boolean(tx.subtotal && tx.subtotal > 0);
      const origSubtotal = hasDiscount && tx.subtotal && tx.subtotal > tx.amount
        ? (itemsSum > 0 && itemsSum <= tx.amount ? itemsSum : tx.amount)
        : (tx.subtotal && tx.subtotal > 0 ? tx.subtotal : itemsSum);
      const origTotal = tx.amount;

      // Reconcile combined tax rate & amount (e.g. Service Charge 10% + SST 6% = 16%)
      // Filter out rounding adjustments from tx.taxes
      const ROUNDING_LABEL_REGEX = /rounding|round|pelarasan|genap/i;
      const cleanTaxes = Array.isArray(tx.taxes)
        ? tx.taxes.filter((t) => !ROUNDING_LABEL_REGEX.test(String(t?.label || '')))
        : [];
      if (tx.taxLabel && ROUNDING_LABEL_REGEX.test(tx.taxLabel)) {
        tx.taxLabel = undefined;
        tx.taxAmount = null;
        tx.taxRate = null;
      }

      let effectiveTaxAmount = tx.taxAmount && tx.taxAmount >= 0 ? tx.taxAmount : 0;
      let effectiveTaxRate: number | null = tx.taxRate ?? null;

      if (cleanTaxes.length > 0) {
        const summedRate = Number(cleanTaxes.reduce((s, t) => s + (Number(t?.rate) > 0 ? Number(t.rate) : 0), 0).toFixed(2));
        const summedAmt = Number(cleanTaxes.reduce((s, t) => s + (Number(t?.amount) > 0 ? Number(t.amount) : 0), 0).toFixed(2));
        if (summedRate > 0 && (effectiveTaxRate == null || summedRate > effectiveTaxRate)) {
          effectiveTaxRate = summedRate;
        }
        if (summedAmt > 0 && summedAmt > effectiveTaxAmount) {
          effectiveTaxAmount = summedAmt;
        }
      }

      // In Malaysia, cash/card rounding (pelarasan genapan) is ±0.01 to ±0.05.
      // Differences <= 0.05 are purely rounding adjustments, NEVER tax!
      // Also, if the receipt has discounts/deals, differences are discounts, NEVER tax!
      const rawDiff = origTotal - origSubtotal;
      const impliedTaxAmount = !hasDiscount && rawDiff > 0.05 ? Number(rawDiff.toFixed(2)) : 0;
      if (!hasDiscount && origSubtotal > 0 && impliedTaxAmount > 0) {
        const impliedRate = Number(((impliedTaxAmount / origSubtotal) * 100).toFixed(2));
        // Valid consumer tax rates in Malaysia / ASEAN are >= 3% (e.g. SST 6%, 8%, Service Charge 10%, GST 9%)
        if (impliedRate >= 3) {
          if (effectiveTaxRate == null || Math.abs(impliedRate - effectiveTaxRate) > 1.2) {
            const commonRates = [6, 8, 10, 16, 18, 5, 7, 9, 12, 15];
            const snapped = commonRates.find((r) => Math.abs(r - impliedRate) <= 0.85);
            effectiveTaxRate = snapped ?? Number((Math.round(impliedRate * 2) / 2).toFixed(1));
            effectiveTaxAmount = impliedTaxAmount;
          } else if (effectiveTaxAmount <= 0 || Math.abs(impliedTaxAmount - effectiveTaxAmount) > 0.05) {
            effectiveTaxAmount = impliedTaxAmount;
          }
        }
      } else if (Math.abs(rawDiff) <= 0.05 && cleanTaxes.length === 0) {
        // Difference is 1-5 cents and no explicit SST lines were found -> tax is 0
        effectiveTaxAmount = 0;
        effectiveTaxRate = null;
      }

      tx.subtotal = origSubtotal;
      tx.taxAmount = effectiveTaxAmount > 0 ? effectiveTaxAmount : null;
      tx.taxRate = effectiveTaxAmount > 0 ? effectiveTaxRate : null;

      const rawOcrMerchantDesc = tx.description;
      const receiptHabitMatch = matchHabitMemory(rawOcrMerchantDesc);
      if (receiptHabitMatch) {
        tx.description = receiptHabitMatch.resolvedDescription;
        if (receiptHabitMatch.resolvedCategory && receiptHabitMatch.resolvedCategory !== 'Other') {
          tx.category = receiptHabitMatch.resolvedCategory;
        }
      }

      setOriginalReceiptData({
        totalAmount: origTotal,
        subtotal: origSubtotal,
        taxAmount: effectiveTaxAmount,
        taxRate: effectiveTaxRate,
        description: rawOcrMerchantDesc,
        hasExplicitSubtotal,
      });

      setReceiptAttachment({ dataUrl, base64, fileName: file.name, mimeType });
      setReceiptItems(safeItems);
      setSelectedReceiptItems(safeItems.map((_, index) => index));
      setReceiptRawText(typeof payload.rawText === 'string' ? payload.rawText : '');
      setAiParsed({ ...payload, data: tx });
      setIsAiEnhanced(true);
      setSaveReceiptPhoto(true);
      setInput(tx.description);
      const discountSuffix = tx.discountAmount && tx.discountAmount > 0
        ? ` · Saved ${tx.currency} ${tx.discountAmount.toFixed(2)} with Deals & Offers!`
        : '';
      const reviewedSuffix = payload.ocrReasoning?.used
        ? ' · details reviewed'
        : payload.ocrReasoning?.attempted
          ? ' · please review details'
          : '';
      toast.success(`✨ Receipt read${reviewedSuffix}: ${tx.currency} ${tx.amount.toFixed(2)} (${tx.description})${discountSuffix}`, { id: toastId });

      // Use local ledger facts for duplicate and category context; OCR reasoning is handled in the receipt scan.
      try {
        const facts = computeDeterministicLedgerFacts(transactions, profile, tx.description, getLocalDateString(), {
          amount: tx.amount,
          merchant: tx.description,
          date: tx.date,
          category: tx.category,
          notes: tx.notes,
        });
        let note = '';
        if (payload.ocrReasoning?.unresolved?.length) {
          note = '⚠️ Please confirm the merchant, items, quantities, and tax details before saving';
        } else if (facts.potentialDuplicate) {
          const priorCategory = facts.potentialDuplicate.category ? ` · ${facts.potentialDuplicate.category}` : '';
          note = `⚠️ Similar to “${facts.potentialDuplicate.description || 'another transaction'}”${priorCategory} (${tx.currency} ${facts.potentialDuplicate.amount.toFixed(2)} · ${facts.potentialDuplicate.date})`;
        } else {
          const catMedian = facts.categoryMedians[tx.category];
          if (catMedian && tx.amount > catMedian * 1.5) {
            note = `📈 Higher than usual (${tx.currency} ${tx.amount.toFixed(2)} vs median ${tx.currency} ${catMedian.toFixed(2)} for ${tx.category})`;
          } else {
            note = `✓ Verified under ${tx.category}`;
          }
        }
        setReceiptAssistantNote(note);
      } catch (err) {
        console.warn('Receipt interpretation non-fatal:', err);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Receipt scanning failed';
      setScanError(message);
      toast.error(message, { id: toastId });
    } finally {
      setIsScanningReceipt(false);
    }
  };

  const toggleListening = () => {
    if (!recognitionRef.current) {
      toast.info('Voice dictation is supported in Chrome, Edge, and Safari browsers.');
      return;
    }
    if (isListening) {
      recognitionRef.current.stop();
      setIsListening(false);
    } else {
      try {
        recognitionRef.current.start();
        setIsListening(true);
        toast.info('🎙️ Listening... Say e.g. "Mamak lunch 18" or "Shell petrol 60"');
      } catch (err) {
        console.error(err);
      }
    }
  };

  const applyLocalPreference = (pref: { key: string; value: unknown; label: string }) => {
    if (pref.key === 'categoryBudgetCap') {
      const { category, amount } = pref.value as { category: string; amount: number };
      const updated = { ...getSavedCategoryCaps(), [category]: amount };
      saveCategoryCaps(updated);
      try {
        broadcastCrossTabEvent('CATEGORY_CAPS_UPDATED', { caps: updated });
      } catch {}
    } else if (pref.key === 'paydayDay') {
      updateUserMoneyProfile({ paydayDay: pref.value as number });
      try {
        broadcastCrossTabEvent('SETTINGS_UPDATED');
      } catch {}
    } else if (pref.key === 'monthlyBudgetCap') {
      updateUserMoneyProfile({ monthlyBudgetCap: pref.value as number });
      try {
        broadcastCrossTabEvent('SETTINGS_UPDATED');
      } catch {}
    } else if (pref.key === 'language') {
      updateUserMoneyProfile({ language: pref.value as 'zh' | 'en' | 'ms' | 'auto' });
      try {
        broadcastCrossTabEvent('SETTINGS_UPDATED');
      } catch {}
    } else if (pref.key === 'alias') {
      const { rawPattern, alias } = (pref.value || {}) as { rawPattern?: string; alias?: string };
      if (rawPattern && alias) {
        const existing = matchHabitMemory(rawPattern);
        const parsedAliasCat = parseNaturalExpense(`${alias} 1`)?.category;
        const builtInAliasCat = normalizeToCanonicalCategory('', 'Expense', alias);
        const category =
          existing?.resolvedCategory ||
          (parsedAliasCat && parsedAliasCat !== 'Other' ? parsedAliasCat : '') ||
          (builtInAliasCat && builtInAliasCat !== 'Other' ? builtInAliasCat : '') ||
          'Other';
        learnOrStrengthenHabit({
          rawInputOrMerchant: rawPattern,
          aliasOrDescription: alias,
          category,
          source: 'manual',
        });
      }
    }
  };

  const handleQuickSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSubmitting || isAssistantThinking) return;

    if (localRoute && localRoute.mode === 'set_preference' && !pendingAssistantContextRef.current) {
      const pref = localRoute.preference;
      applyLocalPreference(pref);
      toast.success(`Saved preference: ${pref.label}`);
      setInput('');
      return;
    }

    // When answering an open multi-turn clarification, always route through Kinova Assistant
    // so bare numbers (e.g. "15") or short merchant names complete pendingContext instead of
    // triggering a misleading local quick-parse transaction.
    let commandToProcess = pendingAssistantContextRef.current ? null : activeCommand;

    // If no local transaction command is resolved, send to Kinova Assistant
    if (!commandToProcess) {
      const trimmed = input.trim();
      if (!trimmed) return;
      const outcome = await triggerAssistantTurn(trimmed);
      const assistantCmd = outcome?.command;
      if (assistantCmd && assistantCmd.intent === 'transaction' && assistantCmd.data) {
        commandToProcess = assistantCmd;
      } else {
        return;
      }
    }

    if (commandToProcess.intent !== 'transaction') {
      if (!commandToProcess.data) {
        toast.error('Gemini needs more details before opening a form');
        return;
      }

      if (commandToProcess.intent === 'installment') {
        setAiPrefill({ kind: 'installment', data: commandToProcess.data });
        setQuickAddOpen(true);
        toast.info('Review the installment details before saving');
      } else if (commandToProcess.intent === 'trade') {
        setAiPrefill({ kind: 'trade', data: commandToProcess.data });
        router.push('/investments');
        toast.info('Review the trade details before saving');
      } else if (commandToProcess.intent === 'trip') {
        setAiPrefill({ kind: 'trip', data: commandToProcess.data });
        router.push('/trips');
        toast.info('Review the trip details before saving');
      } else {
        toast.error('This command is not supported yet');
        return;
      }

      setInput('');
      setAiParsed(null);
      setAssistantResult(null);
      setIsAiEnhanced(false);
      clearReceiptState();
      return;
    }

    const activeParsed = commandToProcess.data as AiTransactionData;
    if (!activeParsed) return;
    if (!isSafeTransactionAmount(activeParsed.amount)) {
      toast.error('The parsed amount must be greater than zero and have at most two decimal places.');
      return;
    }

    setIsSubmitting(true);
    try {
      const safeDate = normalizeDateString(activeParsed.date);
      const monthStr = safeDate.substring(0, 7);
      const tempId = `tx_${Date.now()}`;

      // Check for suspected duplicates in existing transactions
      const suspectedDupes = findSuspectedDuplicates(
        {
          amount: activeParsed.amount,
          date: safeDate,
          currency: activeParsed.currency || 'MYR',
          description: activeParsed.description,
          notes: activeParsed.notes,
          category: activeParsed.category,
          items: receiptItems,
        },
        transactions
      );

      if (suspectedDupes.length > 0) {
        const topDupe = suspectedDupes[0];
        const isPhoto = Boolean(receiptAttachment);
        const confirmMsg = isPhoto
          ? '请核对是否重复扫描了同一张收据？确定要作为另一笔真实消费继续入账吗？'
          : '检测到与已有记录高度相似，确定要作为另一笔新账单入账吗？';

        const proceed = await confirmAction({
          title: '⚠️ 检测到疑似重复记账',
          description: (
            <div className="space-y-3 text-left text-xs text-slate-300">
              <p className="font-semibold text-amber-300 leading-relaxed">
                {topDupe.explanation}
              </p>
              <div className="rounded-xl bg-slate-800/90 p-3 border border-white/10 space-y-1 shadow-inner">
                <div className="text-[11px] font-medium text-slate-400">已存在的一笔记录：</div>
                <div className="font-mono font-bold text-white text-sm">
                  {topDupe.record.date} · {topDupe.record.currency || 'MYR'} {Number(topDupe.record.amount).toFixed(2)}
                </div>
                <div className="text-slate-200 truncate font-medium">
                  {topDupe.record.description}
                </div>
              </div>
              <p className="text-slate-400 text-[11px] leading-normal">
                {confirmMsg}
              </p>
            </div>
          ),
          confirmText: '确认继续入账（这是另一笔）',
          cancelText: '取消（不重复记）',
          variant: 'warning',
          icon: 'alert',
        });

        if (!proceed) {
          setIsSubmitting(false);
          return;
        }
      }

      let finalNotes = activeParsed.notes || '';
      if (
        localParsed?.habitMatch &&
        (localParsed.habitMatch.isAlias ||
          localParsed.habitMatch.matchedVia === 'keyword' ||
          localParsed.habitMatch.matchedVia === 'compact' ||
          localParsed.habitMatch.matchedVia === 'stem')
      ) {
        const habitTag =
          localParsed.habitMatch.matchedVia === 'keyword' ||
          localParsed.habitMatch.matchedVia === 'compact' ||
          localParsed.habitMatch.matchedVia === 'stem'
            ? `[习惯匹配: 字眼 ${localParsed.habitMatch.matchedToken || localParsed.habitMatch.rawPattern} → ${localParsed.habitMatch.rawPattern}]`
            : `[习惯匹配: 转给 ${localParsed.habitMatch.rawPattern}]`;
        if (!finalNotes.includes(habitTag)) {
          finalNotes = finalNotes ? `${finalNotes} ${habitTag}` : habitTag;
        }
      }
      if (activeParsed.taxAmount != null && activeParsed.taxAmount > 0) {
        const taxRateStr = activeParsed.taxRate != null ? ` (${activeParsed.taxRate}%)` : '';
        const taxNote = `[Tax: ${activeParsed.currency || 'MYR'} ${activeParsed.taxAmount.toFixed(2)}${taxRateStr}]`;
        if (!finalNotes.includes(taxNote)) {
          finalNotes = finalNotes ? `${finalNotes} ${taxNote}` : taxNote;
        }
      }
      if (receiptItems.length > 0 && selectedReceiptItems.length < receiptItems.length) {
        const chosenFoods = selectedReceiptItems
          .map((idx) => `${receiptItems[idx].name} (${activeParsed.currency || 'MYR'} ${receiptItems[idx].amount.toFixed(2)})`)
          .join(', ');
        finalNotes = finalNotes ? `${finalNotes} [Paid items: ${chosenFoods}]` : `[Paid items: ${chosenFoods}]`;
      }

      const currentReceipt = receiptAttachment;
      const shouldUploadPhoto = saveReceiptPhoto && Boolean(currentReceipt?.base64);

      let finalSubCategory = '';
      if (taxPreviewInfo?.isEligible && taxPreviewInfo.category) {
        const tagged = applyTaxReliefTag(taxPreviewInfo.category.id, finalNotes);
        finalSubCategory = tagged.subCategory;
        finalNotes = tagged.notes;
      }

      if (hasScannedReceiptLineItems && receiptItems.length > 0) {
        finalNotes = withReceiptItemsInNotes(finalNotes, receiptItems.map((item, index) => ({
          ...item,
          quantity: Math.max(1, Math.round(Number(item.quantity) || 1)),
          unitPrice: Number(item.unitPrice) > 0
            ? Number(item.unitPrice)
            : Number(item.amount) / Math.max(1, Math.round(Number(item.quantity) || 1)),
          includedInExpense: selectedReceiptItems.includes(index),
        })));
      }

      const rowData: Record<string, any> = {
        Id: tempId,
        id: tempId,
        Date: safeDate,
        date: safeDate,
        Type: activeParsed.type.toLowerCase(),
        type: activeParsed.type.toLowerCase(),
        Category: activeParsed.category,
        category: activeParsed.category,
        SubCategory: finalSubCategory,
        subCategory: finalSubCategory,
        Description: activeParsed.description,
        description: activeParsed.description,
        Amount: activeParsed.amount,
        amount: activeParsed.amount,
        Currency: activeParsed.currency || 'MYR',
        currency: activeParsed.currency || 'MYR',
        TripTag: '',
        tripTag: '',
        ReceiptUrl: '',
        receiptUrl: '',
        Notes: finalNotes,
        notes: finalNotes,
        _month: monthStr,
        _rowIndex: 2,
      };

      // Instant Optimistic Feedback (<10ms) across all active transaction queries + local SWR cache
      applyOptimisticAddToQueryCache(queryClient, monthStr, rowData);

      // Persist the financial row first; the row outbox is written synchronously
      // before addUnifiedRow waits for the Google Sheets response.
      const ledgerWrite = addUnifiedRow(monthStr, {
        Id: tempId,
        id: tempId,
        Date: safeDate,
        Type: activeParsed.type,
        Category: activeParsed.category,
        SubCategory: finalSubCategory,
        Description: activeParsed.description,
        Amount: activeParsed.amount,
        Currency: activeParsed.currency || 'MYR',
        TripTag: '',
        ReceiptUrl: '',
        Notes: finalNotes,
      });

      let receiptQueued = false;
      if (shouldUploadPhoto && currentReceipt?.base64) {
        const fileCatLabel = taxPreviewInfo?.isEligible && taxPreviewInfo.category
          ? `LHDN_${taxPreviewInfo.category.shortName}`
          : activeParsed.category;
        const fileName = formatClaimFileName(
          activeParsed.date,
          fileCatLabel,
          activeParsed.amount,
          activeParsed.description,
          currentReceipt.fileName
        );
        try {
          await enqueueReceiptUpload({
            accountScope: getActiveUserCacheScope(),
            transactionId: tempId,
            sheetName: monthStr,
            rowIndex: 2,
            fileName,
            mimeType: currentReceipt.mimeType || 'image/jpeg',
            base64: currentReceipt.base64,
            createdAt: Date.now(),
          });
          receiptQueued = true;
        } catch (error) {
          console.warn('Could not queue the receipt for retry:', error);
          toast.error('Transaction saved, but the receipt could not be safely queued. Please attach it again from transaction details.');
        }
      }

      const recordedText = `${activeParsed.currency || 'MYR'} ${activeParsed.amount.toFixed(2)} for ${activeParsed.description}`;
      const savedTaxCat = taxPreviewInfo?.isEligible ? taxPreviewInfo.category : null;
      const trimmedDesc = activeParsed.description?.trim() || '';
      const rawOcrMerchant = originalReceiptData?.description
        ? originalReceiptData.description.split(' (')[0].trim()
        : '';
      const rawTypedToken = localParsed?.description?.trim() || '';
      const userEditedTypedCommand =
        !rawOcrMerchant &&
        Boolean(localParsed) &&
        (trimmedDesc.toLowerCase() !== rawTypedToken.toLowerCase() ||
          activeParsed.category.toLowerCase() !== (localParsed?.category || '').toLowerCase());
      if (localParsed?.habitMatch && trimmedDesc) {
        observeHabitCandidate({
          rawInputOrMerchant: localParsed.habitMatch.rawPattern,
          aliasOrDescription: trimmedDesc,
          category: activeParsed.category,
          amount: activeParsed.amount,
        });
      } else if (
        rawOcrMerchant &&
        trimmedDesc &&
        rawOcrMerchant.toLowerCase() !== trimmedDesc.toLowerCase() &&
        trimmedDesc.toLowerCase() !== (originalReceiptData?.description || '').trim().toLowerCase() &&
        !trimmedDesc.toLowerCase().startsWith(`${rawOcrMerchant.toLowerCase()} (`)
      ) {
        observeHabitCandidate({
          rawInputOrMerchant: rawOcrMerchant,
          aliasOrDescription: trimmedDesc,
          category: activeParsed.category,
          amount: activeParsed.amount,
        });
      } else if (userEditedTypedCommand && rawTypedToken.length >= 2 && trimmedDesc) {
        observeHabitCandidate({
          rawInputOrMerchant: rawTypedToken,
          aliasOrDescription: trimmedDesc,
          category: activeParsed.category,
          amount: activeParsed.amount,
        });
      }

      recordRecentAction({
        actionType: 'record',
        targetType: 'transaction',
        summary: `Recorded ${activeParsed.currency || 'MYR'} ${activeParsed.amount.toFixed(2)} for ${activeParsed.description}`,
        payload: {
          id: tempId,
          amount: activeParsed.amount,
          category: activeParsed.category,
          description: activeParsed.description,
          date: safeDate,
          monthStr,
        },
      });

      setInput('');
      setAiParsed(null);
      setAssistantResult(null);
      setIsAiEnhanced(false);
      clearReceiptState();

      const toastOptions = {
        duration: 15000,
        action: {
          label: 'Undo / 撤销',
          onClick: () => {
            void handleUndoAction(tempId, monthStr);
          },
        },
      };

      const toastMsg = receiptQueued
        ? `📸 Recorded; receipt upload is queued: ${recordedText}!`
        : savedTaxCat
        ? `🇲🇾 Recorded (${savedTaxCat.shortName} Tax Relief): ${recordedText}! Remember to attach your receipt in Invoices & Tax.`
        : `✨ Recorded: ${recordedText}!`;
      toast.success(toastMsg, toastOptions);

      void queryClient.invalidateQueries({ queryKey: ['sheet'] });
      void queryClient.invalidateQueries({ queryKey: ['months'] });
      void queryClient.invalidateQueries({ queryKey: ['overview'] });

      // Wake the global retry worker after the ledger write has acknowledged or
      // safely entered its offline outbox. The receipt itself is already in IndexedDB.
      void (async () => {
        try {
          await ledgerWrite;
          if (receiptQueued) notifyReceiptUploadQueueChanged();
          queryClient.invalidateQueries({ queryKey: ['sheet'] });
          queryClient.invalidateQueries({ queryKey: ['months'] });
          queryClient.invalidateQueries({ queryKey: ['overview'] });
        } catch (err) {
          console.warn('Background sync failed', err);
        }
      })();
    } catch (err) {
      console.error('Failed to submit transaction:', err);
      toast.error('Failed to record transaction. Please verify the amount and date.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-2">
      <FirstRunGuidance
        expenseCount={transactions.length}
        onLogSampleExpense={(sample) => {
          setInput(sample);
          inputRef.current?.focus();
        }}
      />
      <div className="atelier-card p-2.5 sm:p-3 space-y-2 transition-all focus-within:border-[var(--volt)]/50">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            void handleQuickSubmit(e);
          }}
          className="relative flex items-center gap-2"
        >
          <div className="relative flex-1">
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const trimmed = input.trim();
                if (trimmed) {
                  void triggerAssistantTurn(trimmed);
                }
              }}
              disabled={!input.trim() || isAssistantThinking || isSubmitting}
              title={input.trim() ? "Ask Kinova to interpret / think (Ctrl+Enter)" : "Kinova Assistant"}
              aria-label="Ask Kinova Assistant"
              className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-muted-foreground hover:text-foreground transition-all cursor-pointer disabled:cursor-default disabled:opacity-40"
            >
              <Sparkles className={`h-4 w-4 shrink-0 transition-colors ${
                isAssistantThinking || isAiParsing ? 'animate-spin' : ''
              }`} style={{ color: isAssistantThinking || isAiParsing || isAiEnhanced ? 'var(--volt)' : undefined }} />
            </button>
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => {
              const val = e.target.value;
              setInput(val);
              if (receiptAttachment) {
                updateTransactionData({ description: val });
              } else {
                setAiParsed(null);
                setIsAiEnhanced(false);
                setScanError('');
                setAssistantResult(null);
                setAssistantError(null);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (e.ctrlKey || e.metaKey) {
                  e.preventDefault();
                  e.stopPropagation();
                  const trimmed = input.trim();
                  if (trimmed) {
                    void triggerAssistantTurn(trimmed);
                  }
                  return;
                }
                e.preventDefault();
                e.stopPropagation();
                void handleQuickSubmit(e);
              }
            }}
            onPointerDown={(e) => {
              // Pre-scroll instantly before focus so native caret coordinates are accurate
              e.currentTarget.scrollIntoView({ block: 'nearest', behavior: 'instant' as ScrollBehavior });
            }}

            placeholder={receiptAttachment ? 'Edit receipt description...' : 'Mamak lunch 18, Grab 25...'}
            className="block w-full h-11 rounded-2xl border border-[var(--hairline)] bg-black/[0.025] dark:bg-white/[0.03] py-2.5 pl-10 pr-20 text-[16px] sm:text-sm text-foreground placeholder:text-muted-foreground outline-none focus:border-[var(--volt)]/55 focus:bg-background transition-all touch-manipulation leading-5"
          />
          {/* Action buttons: Camera Scan + Voice Dictation */}
          <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
            <input
              ref={receiptInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handleReceiptScan(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => receiptInputRef.current?.click()}
              disabled={isScanningReceipt}
              title="Scan receipt with Gemini"
              aria-label="Scan receipt with Gemini"
              className="relative min-w-[34px] min-h-[34px] flex items-center justify-center rounded-xl text-foreground/75 hover:text-foreground hover:bg-black/[0.05] dark:hover:bg-white/[0.06] disabled:opacity-50 transition-all cursor-pointer touch-manipulation active:scale-[0.92]"
            >
              {isScanningReceipt ? <Loader2 className="h-4 w-4 animate-spin text-amber-500" /> : <Camera className="h-4 w-4" />}
            </button>
            {isListening && (
              <span className="absolute -inset-1 rounded-lg bg-rose-500/40 animate-ping pointer-events-none" />
            )}
            <button
              type="button"
              onClick={toggleListening}
              title={isListening ? 'Stop listening' : 'Speak to record'}
              aria-label={isListening ? 'Stop listening' : 'Speak to record'}
              className={`relative min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg transition-all cursor-pointer touch-manipulation active:scale-[0.92] ${
                isListening
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'text-muted-foreground hover:text-foreground hover:bg-black/[0.05] dark:hover:bg-white/[0.06]'
              }`}
            >
              {isListening ? <MicOff className="h-4 w-4 animate-pulse" /> : <Mic className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <motion.button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            void handleQuickSubmit(e);
          }}
          disabled={(!activeCommand && !input.trim()) || isSubmitting || isAssistantThinking}
          whileTap={{ scale: 0.95 }}
          className={`h-11 px-4 rounded-2xl flex items-center gap-1.5 text-xs font-semibold transition-all shrink-0 cursor-pointer ${
            (activeCommand || input.trim()) && !isSubmitting && !isAssistantThinking
              ? 'bg-[var(--volt)] text-[var(--volt-fg)] shadow-sm'
              : 'bg-black/[0.04] dark:bg-white/[0.05] text-muted-foreground border border-[var(--hairline)] cursor-not-allowed'
          }`}
        >
          {isSubmitting || isAssistantThinking ? (
            <div className="flex items-center gap-1.5">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{isSubmitting ? 'Saving...' : 'Thinking...'}</span>
            </div>
          ) : (
            <>
              {receiptAttachment ? (
                <>
                  <span>Save</span>
                  <CornerDownLeft className="h-3 w-3 opacity-60 hidden sm:inline" />
                </>
              ) : activeCommand ? (
                <>
                  <span>Record</span>
                  <CornerDownLeft className="h-3 w-3 opacity-60 hidden sm:inline" />
                </>
              ) : input.trim() ? (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Ask Kinova</span>
                  <CornerDownLeft className="h-3 w-3 opacity-60 hidden sm:inline" />
                </>
              ) : (
                <>
                  <span>Record</span>
                  <CornerDownLeft className="h-3 w-3 opacity-60 hidden sm:inline" />
                </>
              )}
            </>
          )}
        </motion.button>
      </form>

      {/* Time-of-day & Theme Contextual Quick Suggestions */}
      {!input && !receiptAttachment && !isScanningReceipt && (timeOfDaySuggestions.length > 0 || themeId !== 'atelier') && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5 px-0.5">
          <span className="text-[11px] font-medium text-muted-foreground shrink-0">Quick:</span>
          {themeId !== 'atelier' &&
            themeMeta.quickTagSamples.slice(0, 2).map((q) => (
              <button
                key={`theme-q-${q.label}`}
                type="button"
                onClick={() => setInput(q.example)}
                className="inline-flex items-center gap-1 shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium border transition-all cursor-pointer active:scale-95"
                style={{
                  borderColor: 'color-mix(in srgb, var(--volt) 35%, var(--hairline))',
                  background: 'color-mix(in srgb, var(--volt) 10%, transparent)',
                  color: 'var(--foreground)',
                }}
                title={`Fill ${themeMeta.name} entry: ${q.example}`}
              >
                <span>{q.emoji}</span>
                <span>{q.label}</span>
              </button>
            ))}
          {timeOfDaySuggestions.map((item) => (
            <div
              key={item.text}
              className="group inline-flex items-center shrink-0 rounded-full bg-black/[0.035] dark:bg-white/[0.045] border border-[var(--hairline)] text-muted-foreground hover:text-foreground transition-all text-[11px]"
            >
              <button
                type="button"
                onClick={() => void handleHabitChipClick(item)}
                className="px-2.5 py-1 font-medium cursor-pointer active:scale-95 transition-transform"
                title={`Tap to log immediately: ${item.text}`}
              >
                {item.label}
              </button>
              <button
                type="button"
                onClick={(e) => handleDismissHabitChip(e, item.text)}
                className="hidden sm:inline-block opacity-0 group-hover:opacity-100 pr-2 py-0.5 text-muted-foreground hover:text-rose-500 transition-opacity cursor-pointer"
                title="Dismiss habit suggestion for 30 days"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Loading state for OCR receipt scanning */}
      {isScanningReceipt && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border px-3 py-2 text-xs text-foreground"
          style={{
            borderColor: 'color-mix(in srgb, var(--volt) 35%, transparent)',
            background: 'color-mix(in srgb, var(--volt) 10%, transparent)',
          }}
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: 'var(--volt)' }} />
          <span>Gemini is reading your receipt...</span>
        </div>
      )}

      {/* OCR error banner */}
      {scanError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
          <span>{scanError}</span>
          <button type="button" onClick={() => setScanError('')} className="font-semibold underline underline-offset-2 hover:text-slate-950 dark:hover:text-white cursor-pointer">Dismiss</button>
        </div>
      )}

      {/* Assistant Thinking Indicator */}
      {isAssistantThinking && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border px-3 py-2 text-xs text-foreground animate-in fade-in duration-150"
          style={{
            borderColor: 'color-mix(in srgb, var(--volt) 28%, transparent)',
            background: 'color-mix(in srgb, var(--volt) 10%, transparent)',
          }}
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: 'var(--volt)' }} />
          <span>{themeMeta.aiPersonaName} is thinking…</span>
        </div>
      )}

      {/* Assistant Server Error with Retry */}
      {assistantError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
          <span className="truncate max-w-[280px] sm:max-w-md">{assistantError}</span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void triggerAssistantTurn(input)}
              className="font-bold underline underline-offset-2 hover:text-slate-950 dark:hover:text-white cursor-pointer"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => setAssistantError(null)}
              className="text-slate-500 hover:text-slate-700 dark:hover:text-zinc-300 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Local Router Special Modes: Undo */}
      {localRoute?.mode === 'undo' && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.07] p-3 shadow-sm space-y-2 text-left animate-in fade-in duration-150">
          <div className="text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-center justify-between">
            <span>↩️ {localRoute.message}</span>
          </div>
          {localRoute.actionToUndo ? (
            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-xs text-slate-700 dark:text-zinc-300">
                {String(localRoute.actionToUndo.payload?.currency || 'MYR')} {Number(localRoute.actionToUndo.payload?.amount || 0).toFixed(2)} · {String(localRoute.actionToUndo.payload?.description || '')}
              </span>
              <button
                type="button"
                onClick={() => void handleUndoAction(String(localRoute.actionToUndo?.payload?.id || localRoute.actionToUndo?.id), String(localRoute.actionToUndo?.payload?.monthStr || ''))}
                className="px-3 py-1.5 rounded-lg bg-[#0D6E52] hover:bg-[#0A5740] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm cursor-pointer transition-all"
              >
                Confirm Undo / 确认撤销
              </button>
            </div>
          ) : (
            <div className="text-xs text-slate-500">No confirmed action in this session to undo.</div>
          )}
        </div>
      )}

      {/* Local Router Special Modes: Set Preference */}
      {localRoute?.mode === 'set_preference' && (
        <div className="rounded-2xl border border-teal-500/30 bg-teal-500/10 p-3 shadow-md space-y-2 text-left animate-in fade-in duration-150">
          <div className="text-xs font-bold text-teal-900 dark:text-teal-200">
            ⚙️ {localRoute.message}
          </div>
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={() => {
                const pref = localRoute.preference;
                applyLocalPreference(pref);
                toast.success(`Saved preference: ${pref.label}`);
                setInput('');
              }}
              className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold shadow cursor-pointer transition-all"
            >
              Save to What Kinova knows / 保存偏好
            </button>
          </div>
        </div>
      )}

      {/* Local Router Special Modes: Navigate */}
      {localRoute?.mode === 'navigate' && (
        <div className="rounded-2xl border border-sky-500/30 bg-sky-500/10 p-3 shadow-md space-y-2 text-left animate-in fade-in duration-150">
          <div className="text-xs font-bold text-sky-900 dark:text-sky-200">
            🧭 {localRoute.message}
          </div>
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={() => {
                router.push(localRoute.path);
                setInput('');
              }}
              className="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold shadow cursor-pointer transition-all"
            >
              Go to {localRoute.label} / 前往
            </button>
          </div>
        </div>
      )}

      {/* Local Router Special Modes: Repeat */}
      {localRoute?.mode === 'repeat' && (
        <div className="rounded-2xl border border-blue-500/30 bg-blue-500/10 p-3.5 shadow-md space-y-2.5 text-left animate-in fade-in duration-150">
          <div className="text-xs font-bold text-blue-900 dark:text-blue-200 flex items-center justify-between">
            <span>🔁 {localRoute.message}</span>
          </div>
          {localRoute.baseAction ? (
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-xs text-slate-700 dark:text-zinc-300">
                {String(localRoute.baseAction.payload?.currency || 'MYR')}{' '}
                {Number(localRoute.baseAction.payload?.amount || 0).toFixed(2)} ·{' '}
                {String(localRoute.baseAction.payload?.description || '')} ·{' '}
                {String(localRoute.baseAction.payload?.category || '')} (Today / 今日)
              </span>
              <button
                type="button"
                onClick={() => void handleRepeatAction(localRoute.baseAction, localRoute.targetDate)}
                className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow cursor-pointer transition-all shrink-0"
              >
                Confirm Repeat / 确认记录
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-zinc-400">
              <span>No recent expense in this session to repeat.</span>
              <button
                type="button"
                onClick={() => void triggerAssistantTurn(input)}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 underline cursor-pointer"
              >
                Ask Assistant / 咨询助手
              </button>
            </div>
          )}
        </div>
      )}

      {/* Local Router Special Modes: Correct */}
      {localRoute?.mode === 'correct' && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 shadow-md space-y-2.5 text-left animate-in fade-in duration-150">
          <div className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center justify-between">
            <span>✏️ {localRoute.message}</span>
          </div>
          {localRoute.baseAction ? (
            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="text-xs text-slate-700 dark:text-zinc-300">
                {typeof localRoute.patch.amount === 'number' && (
                  <span>
                    Amount: RM {Number(localRoute.baseAction.payload?.amount || 0).toFixed(2)} ➔{' '}
                    <strong className="text-amber-700 dark:text-amber-300 font-bold">
                      RM {localRoute.patch.amount.toFixed(2)}
                    </strong>
                  </span>
                )}
                {typeof localRoute.patch.category === 'string' && (
                  <span>
                    Category: {String(localRoute.baseAction.payload?.category || '')} ➔{' '}
                    <strong className="text-amber-700 dark:text-amber-300 font-bold">
                      {localRoute.patch.category}
                    </strong>
                  </span>
                )}
                <span className="text-slate-500 block text-[11px] mt-0.5">
                  ({String(localRoute.baseAction.payload?.description || '')})
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleCorrectAction(localRoute.baseAction, localRoute.patch)}
                className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold shadow cursor-pointer transition-all shrink-0"
              >
                Confirm Update / 确认修改
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-zinc-400">
              <span>No recent expense in this session to update.</span>
              <button
                type="button"
                onClick={() => void triggerAssistantTurn(input)}
                className="text-xs font-semibold text-amber-600 dark:text-amber-400 underline cursor-pointer"
              >
                Ask Assistant / 咨询助手
              </button>
            </div>
          )}
        </div>
      )}

      {/* Assistant Mode: Advise */}
      {assistantResult?.mode === 'advise' && (
        <div className="rounded-xl border border-emerald-500/25 bg-card p-3.5 shadow-sm space-y-2.5 text-left animate-in fade-in duration-200">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/[0.06] pb-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300">
              <Sparkles className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
              <span>Kinova Financial Advice</span>
            </div>
            <button
              type="button"
              onClick={() => setAssistantResult(null)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="text-sm font-medium text-slate-900 dark:text-white leading-relaxed">
            {assistantResult.answer}
          </div>
          {assistantResult.reasoning && (
            <div className="text-xs text-slate-600 dark:text-zinc-400 bg-slate-100/80 dark:bg-zinc-900/80 p-2.5 rounded-xl border border-slate-200 dark:border-white/[0.04]">
              💡 <span className="font-semibold text-slate-700 dark:text-zinc-300">Ledger basis:</span> {assistantResult.reasoning}
            </div>
          )}
          {assistantResult.proposedAction && (
            <div className="pt-1 space-y-2">
              {assistantResult.proposedAction.type === 'rebalance_caps' && (
                <div className="text-xs bg-emerald-500/[0.08] p-2.5 rounded-xl border border-emerald-500/20 text-foreground">
                  <div className="font-semibold flex items-center gap-1.5 mb-1">
                    <span>⚖️ Proposed Budget Rebalance</span>
                  </div>
                  <div className="text-[11px] text-emerald-800 dark:text-emerald-300">
                    {(assistantResult.proposedAction.payload as any)?.donorSummary || (assistantResult.proposedAction.payload as any)?.explanation || 'Trims unspent slack to balance overspent categories.'}
                  </div>
                </div>
              )}
              {assistantResult.proposedAction.type === 'allocate_payday_envelope' && (
                <div className="text-xs bg-emerald-50/80 dark:bg-emerald-950/40 p-2.5 rounded-xl border border-emerald-200/60 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200">
                  <div className="font-semibold flex items-center gap-1.5 mb-1">
                    <span>💰 Payday Envelope Allocation</span>
                  </div>
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
                    {(assistantResult.proposedAction.payload as any)?.summary || '1-Tap allocation into Emergency Savings and Investments.'}
                  </div>
                </div>
              )}
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => void handleExecuteProposedAction(assistantResult.proposedAction!)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0D6E52] hover:bg-[#0A5740] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white font-semibold text-xs shadow-sm transition-all cursor-pointer"
                >
                  <span>{assistantResult.proposedAction.label}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Assistant Mode: Clarify / Unknown */}
      {(assistantResult?.mode === 'clarify' || assistantResult?.mode === 'unknown') && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 shadow-md space-y-2 text-left animate-in fade-in duration-200">
          <div className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
            <span>🤔 Kinova needs one clarification:</span>
          </div>
          <div className="text-xs text-slate-800 dark:text-zinc-200">
            {assistantResult.clarification?.question || assistantResult.answer}
          </div>
          {assistantResult.clarification?.options && (
            <div className="flex flex-wrap gap-2 pt-1">
              {assistantResult.clarification.options.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => {
                    setInput(opt);
                    void triggerAssistantTurn(opt);
                  }}
                  className="text-xs px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-amber-500/30 font-medium text-slate-800 dark:text-zinc-200 hover:bg-amber-500/20 transition-all cursor-pointer"
                >
                  {opt}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {assistantResult &&
        !['advise', 'clarify', 'unknown'].includes(assistantResult.mode) &&
        !assistantResult.command &&
        (assistantResult.answer || assistantResult.reasoning) && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.07] p-3 text-sm text-foreground leading-relaxed animate-in fade-in duration-200"
          >
            <div className="flex items-start gap-2">
              <Sparkles aria-hidden="true" className="h-4 w-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
              <p>{assistantResult.answer || assistantResult.reasoning}</p>
            </div>
          </div>
        )}

      {/* Command Preview & Receipt Item Selector */}
      <AnimatePresence>
        {activeCommand && (
          <motion.div
            initial={{ opacity: 0, y: -4, height: 0 }}
            animate={{ opacity: 1, y: 0, height: 'auto' }}
            exit={{ opacity: 0, y: -4, height: 0 }}
            className="pt-1 text-xs"
          >
            {/* If a receipt is attached, render full interactive preview card */}
            {receiptAttachment && activeCommand.intent === 'transaction' && activeCommand.data ? (
              <div className="rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-card p-3 sm:p-4 text-left shadow-sm space-y-3">
                {/* Header */}
                <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-white/[0.06] pb-2.5">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                      <Camera className="h-3 w-3" />
                      Receipt read
                    </span>
                    <span className="text-[11px] text-slate-600 dark:text-zinc-400">
                      {receiptAssistantNote || 'Edit details or tap save below'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      clearReceiptState();
                      setAiParsed(null);
                      setIsAiEnhanced(false);
                      setInput('');
                    }}
                    className="rounded-lg p-1 text-slate-600 dark:text-zinc-400 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs transition-colors cursor-pointer"
                    title="Discard receipt"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Option to save receipt photo to Drive */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/90 dark:bg-zinc-900/60 px-3 py-2 border border-slate-200 dark:border-white/[0.04]">
                  <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700 dark:text-zinc-300 hover:text-slate-950 dark:hover:text-white select-none">
                    <input
                      type="checkbox"
                      checked={saveReceiptPhoto}
                      onChange={(e) => setSaveReceiptPhoto(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-black/[0.15] dark:border-white/[0.15] bg-background text-emerald-700 dark:text-emerald-400 focus:ring-emerald-500 accent-emerald-600"
                    />
                    <span className="flex items-center gap-1.5 font-medium">
                      <Paperclip className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                      <span>Save receipt photo to Google Drive</span>
                    </span>
                  </label>
                  {receiptAttachment && (
                    <span className="text-[10px] text-slate-600 dark:text-zinc-400 truncate max-w-[200px]">
                      {receiptAttachment.fileName}
                    </span>
                  )}
                </div>

                {/* Discount & Savings Info Banner */}
                {typeof activeCommand.data.discountAmount === 'number' && activeCommand.data.discountAmount > 0 && (
                  <div className="flex items-start gap-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-2.5 text-xs text-emerald-900 dark:text-emerald-200">
                    <span className="text-base leading-none">🎉</span>
                    <div className="space-y-0.5">
                      <div className="font-semibold text-emerald-950 dark:text-emerald-100">
                        已自动扣减优惠：实付金额 {activeCommand.data.currency} {activeCommand.data.amount.toFixed(2)}
                        {activeCommand.data.billAmount != null && activeCommand.data.billAmount > activeCommand.data.amount ? (
                          <span className="font-normal opacity-80 text-[11px] ml-1.5 line-through">
                            (原账单 {activeCommand.data.currency} {activeCommand.data.billAmount.toFixed(2)})
                          </span>
                        ) : null}
                      </div>
                      <div className="text-[11px] text-emerald-800 dark:text-emerald-300">
                        立减优惠: -{activeCommand.data.currency} {activeCommand.data.discountAmount.toFixed(2)}
                        {activeCommand.data.dealsDescription ? ` (${activeCommand.data.dealsDescription})` : ''}
                      </div>
                    </div>
                  </div>
                )}

                {/* Pass 2 Assistant Interpretation & Proposed Action */}
                {assistantResult && (assistantResult.answer || assistantResult.reasoning) && (
                  <div className="flex items-start gap-2.5 rounded-xl bg-emerald-500/[0.07] border border-emerald-500/20 p-3 text-xs text-foreground">
                    <Sparkles className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div className="space-y-1.5 flex-1">
                      <div className="font-semibold text-slate-900 dark:text-white leading-snug">
                        {assistantResult.answer}
                      </div>
                      {assistantResult.reasoning && (
                        <div className="text-[11px] text-slate-600 dark:text-zinc-400 bg-white/60 dark:bg-zinc-900/60 p-2 rounded-lg border border-slate-200/60 dark:border-white/[0.04]">
                          💡 <span className="font-semibold text-slate-700 dark:text-zinc-300">Kinova judgment:</span> {assistantResult.reasoning}
                        </div>
                      )}
                      {assistantResult.proposedAction && (
                        <div className="pt-0.5 flex items-center justify-end">
                          <button
                            type="button"
                            onClick={() => void handleQuickSubmit()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0D6E52] hover:bg-[#0A5740] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white font-semibold text-xs shadow-sm transition-all cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>{assistantResult.proposedAction.label || 'Save this expense'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Food / Items Selector (if multiple items or discrete multi-quantity items detected) */}
                {(receiptItems.length > 1 || receiptItems.some(isDiscreteMultiQty)) && (
                  <div className="space-y-1.5 rounded-xl bg-white/90 dark:bg-zinc-900/70 p-2.5 border border-slate-200 dark:border-white/[0.04]">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-slate-800 dark:text-zinc-200">Which items did you pay for?</span>
                      <div className="flex items-center gap-2">
                        {receiptItems.some(isDiscreteMultiQty) && (
                          <button
                            type="button"
                            onClick={() => splitMultiQuantityReceiptItem()}
                            className="text-[10px] rounded-md bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/25 font-semibold cursor-pointer transition-colors"
                            title="Split multi-quantity items (e.g. 2× Laksa) into individual 1× plates so you can select just 1 plate"
                          >
                            ✂️ Split multi-qty into single plates
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (!originalReceiptData) return;
                            setSelectedReceiptItems(receiptItems.map((_, i) => i));
                            const activeTaxRate = activeCommand.data.taxRate ?? originalReceiptData.taxRate;
                            if (activeTaxRate != null && originalReceiptData.taxRate != null && Math.abs(activeTaxRate - originalReceiptData.taxRate) > 0.01) {
                              const fullTax = Number(((originalReceiptData.subtotal * activeTaxRate) / 100).toFixed(2));
                              updateTransactionData({
                                subtotal: originalReceiptData.subtotal,
                                taxRate: activeTaxRate,
                                taxAmount: fullTax,
                                amount: originalReceiptData.totalAmount,
                                description: originalReceiptData.description,
                              });
                            } else {
                              updateTransactionData({
                                amount: originalReceiptData.totalAmount,
                                subtotal: originalReceiptData.subtotal,
                                taxAmount: originalReceiptData.taxAmount,
                                taxRate: activeTaxRate,
                                description: originalReceiptData.description,
                              });
                            }
                          }}
                          className="text-[10px] text-emerald-700 dark:text-emerald-400 hover:underline font-medium cursor-pointer"
                        >
                          Select all
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {receiptItems.map((item, idx) => {
                        const isSelected = selectedReceiptItems.includes(idx);
                        const qty = Math.round(Number(item.quantity) || 1);
                        const unitPrice = Number((item.unitPrice && item.unitPrice > 0 ? item.unitPrice : item.amount / qty).toFixed(2));
                        return (
                          <button
                            key={`${item.name}-${idx}`}
                            type="button"
                            onClick={() => toggleReceiptItem(idx)}
                            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-emerald-500/15 border border-emerald-500/40 text-foreground shadow-sm'
                                : 'bg-background border border-black/[0.08] dark:border-white/[0.08] text-muted-foreground line-through opacity-60'
                            }`}
                          >
                            <span>{isSelected ? '✓' : '✗'}</span>
                            {qty > 1 && (
                              <span className="rounded bg-emerald-500/20 px-1 py-0.2 font-mono text-[10px] font-bold text-emerald-900 dark:text-emerald-200">
                                {qty}×
                              </span>
                            )}
                            <span>{item.name}</span>
                            {qty > 1 && (
                              <span className="text-[10px] opacity-75 font-mono">
                                (@{unitPrice.toFixed(2)})
                              </span>
                            )}
                            <span className="font-mono text-[11px] opacity-90">{activeCommand.data.currency} {item.amount.toFixed(2)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Compact Editable Fields */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="sm:col-span-2 space-y-1">
                    <label className="text-[10px] uppercase font-bold tracking-wider text-slate-600 dark:text-zinc-400">Description / Merchant</label>
                    <input
                      type="text"
                      value={activeCommand.data.description}
                      onChange={(e) => updateTransactionData({ description: e.target.value })}
                      className="w-full h-9 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white/90 dark:bg-zinc-900/90 px-3 text-sm text-slate-950 dark:text-white outline-none focus:border-emerald-500 transition-colors"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase font-bold tracking-wider text-slate-600 dark:text-zinc-400">Total Amount ({activeCommand.data.currency})</label>
                    <input
                      type="number"
                      step="0.01"
                      value={activeCommand.data.amount}
                      onChange={(e) => updateTransactionData({ amount: Number(e.target.value) || 0 })}
                      className="w-full h-9 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white/90 dark:bg-zinc-900/90 px-3 font-mono font-bold text-sm text-emerald-800 dark:text-emerald-400 outline-none focus:border-emerald-500 transition-colors"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <MoneyCalculator
                      value={String(activeCommand.data.amount || '')}
                      onChange={(val) => updateTransactionData({ amount: parseFloat(val) || 0 })}
                      currency={activeCommand.data.currency || 'MYR'}
                      compact
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase font-bold tracking-wider text-slate-600 dark:text-zinc-400">Date</label>
                    <input
                      type="date"
                      value={activeCommand.data.date}
                      onChange={(e) => updateTransactionData({ date: e.target.value })}
                      className="w-full h-9 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white/90 dark:bg-zinc-900/90 px-3 text-xs text-slate-950 dark:text-white outline-none focus:border-emerald-500 transition-colors"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase font-bold tracking-wider text-slate-600 dark:text-zinc-400">Category</label>
                    <select
                      value={activeCommand.data.category}
                      onChange={(e) => updateTransactionData({ category: e.target.value })}
                      className="w-full h-9 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white/90 dark:bg-zinc-900/90 px-2.5 text-xs text-slate-950 dark:text-white outline-none focus:border-emerald-500 transition-colors"
                    >
                      {EXPENSE_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>
                  {(activeCommand.data.taxAmount != null || activeCommand.data.taxRate != null || originalReceiptData != null) && (
                    <div className="space-y-1">
                      <label className="text-[10px] uppercase font-bold tracking-wider text-amber-800/90 dark:text-amber-400/90 flex items-center justify-between gap-1">
                        <span className="truncate" title={activeCommand.data.taxLabel || 'Tax / Service Charge'}>
                          {activeCommand.data.taxLabel ? `Tax (${activeCommand.data.taxLabel})` : 'Tax Rate (%)'}
                        </span>
                        {activeCommand.data.taxAmount != null && activeCommand.data.taxAmount > 0 && (
                          <span className="text-amber-800/70 dark:text-amber-400/70 lowercase font-mono shrink-0">
                            ≈ {activeCommand.data.currency} {activeCommand.data.taxAmount.toFixed(2)}
                          </span>
                        )}
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          max="100"
                          placeholder="e.g. 16"
                          value={
                            activeCommand.data.taxRate != null
                              ? activeCommand.data.taxRate
                              : activeCommand.data.taxAmount && (activeCommand.data.subtotal || originalReceiptData?.subtotal)
                              ? Number(((activeCommand.data.taxAmount / (activeCommand.data.subtotal || originalReceiptData!.subtotal)) * 100).toFixed(1))
                              : ''
                          }
                          onChange={(e) => {
                            const val = e.target.value.trim();
                            const subtotal = activeCommand.data.subtotal || originalReceiptData?.subtotal || (activeCommand.data.amount - (activeCommand.data.taxAmount || 0));
                            if (!val) {
                              updateTransactionData({ taxRate: null, taxAmount: null, amount: subtotal });
                              if (originalReceiptData) {
                                setOriginalReceiptData({
                                  ...originalReceiptData,
                                  taxRate: null,
                                  taxAmount: 0,
                                  totalAmount: originalReceiptData.subtotal,
                                });
                              }
                              return;
                            }
                            const r = parseFloat(val);
                            if (isNaN(r) || r < 0) return;
                            const newTax = Number(((subtotal * r) / 100).toFixed(2));
                            updateTransactionData({
                              taxRate: r,
                              taxAmount: newTax,
                              subtotal,
                              amount: Number((subtotal + newTax).toFixed(2)),
                            });
                            if (originalReceiptData) {
                              const origFullTax = Number(((originalReceiptData.subtotal * r) / 100).toFixed(2));
                              setOriginalReceiptData({
                                ...originalReceiptData,
                                taxRate: r,
                                taxAmount: origFullTax,
                                totalAmount: Number((originalReceiptData.subtotal + origFullTax).toFixed(2)),
                              });
                            }
                          }}
                          className="w-full h-9 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white/90 dark:bg-zinc-900/90 px-3 pr-8 font-mono text-xs text-amber-800 dark:text-amber-300 outline-none focus:border-emerald-500 transition-colors"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500 dark:text-zinc-400 font-mono pointer-events-none">%</span>
                      </div>
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {[
                          { label: '0%', rate: 0 },
                          { label: '6% SST', rate: 6 },
                          { label: '8% SST', rate: 8 },
                          { label: '10% Svc', rate: 10 },
                          { label: '16% (10+6)', rate: 16 },
                          { label: '18% (10+8)', rate: 18 },
                        ].map((preset) => {
                          const isCurrent = Math.abs((activeCommand.data.taxRate ?? -1) - preset.rate) < 0.05;
                          return (
                            <button
                              key={preset.rate}
                              type="button"
                              onClick={() => {
                                const subtotal = activeCommand.data.subtotal || originalReceiptData?.subtotal || (activeCommand.data.amount - (activeCommand.data.taxAmount || 0));
                                const newTax = Number(((subtotal * preset.rate) / 100).toFixed(2));
                                updateTransactionData({
                                  taxRate: preset.rate,
                                  taxAmount: newTax,
                                  subtotal,
                                  amount: Number((subtotal + newTax).toFixed(2)),
                                  taxLabel: preset.rate === 16 ? '10% Service Charge + 6% SST' : preset.rate === 18 ? '10% Service Charge + 8% SST' : activeCommand.data.taxLabel,
                                });
                                if (originalReceiptData) {
                                  const origFullTax = Number(((originalReceiptData.subtotal * preset.rate) / 100).toFixed(2));
                                  setOriginalReceiptData({
                                    ...originalReceiptData,
                                    taxRate: preset.rate,
                                    taxAmount: origFullTax,
                                    totalAmount: Number((originalReceiptData.subtotal + origFullTax).toFixed(2)),
                                  });
                                }
                              }}
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-mono font-semibold transition-colors cursor-pointer ${
                                isCurrent
                                  ? 'bg-amber-500/25 border border-amber-500/50 text-amber-900 dark:text-amber-200'
                                  : 'bg-slate-100 dark:bg-zinc-800/80 border border-slate-200 dark:border-zinc-700/60 text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                              }`}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Bottom Action Row: Direct Save & Modal Option */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200 dark:border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => {
                      setAiPrefill({
                        kind: 'transaction',
                        data: activeCommand.data,
                        receipt: receiptAttachment || undefined,
                        receiptItems: (hasScannedReceiptLineItems ? receiptItems : []).map((item, index) => ({
                          ...item,
                          includedInExpense: selectedReceiptItems.includes(index),
                        })),
                      });
                      setQuickAddOpen(true);
                      setInput('');
                      setAiParsed(null);
                      setIsAiEnhanced(false);
                      clearReceiptState();
                    }}
                    className="text-[11px] text-slate-600 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200 underline underline-offset-2 transition-colors cursor-pointer"
                  >
                    Open full form instead
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleQuickSubmit()}
                    disabled={isSubmitting}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#0D6E52] hover:bg-[#0A5740] dark:bg-emerald-600 dark:hover:bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-white shadow-sm active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Saving...</span>
                      </>
                    ) : (
                      <>
                        <Check className="h-4 w-4" />
                        <span>Save {activeCommand.data.currency} {activeCommand.data.amount.toFixed(2)} to Records</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              /* Non-receipt compact preview with inline editing support */
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400">Preview:</span>
                    
                    {assistantResult?.command || (aiParsed && isAiEnhanced) ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
                        <Sparkles className="h-3 w-3 text-emerald-700 dark:text-emerald-400" />
                        Kinova Assistant
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/[0.04] dark:bg-white/[0.05] text-muted-foreground border border-black/[0.08] dark:border-white/[0.08] text-[10px] font-medium">
                        Quick parse
                      </span>
                    )}

                    {activeCommand.intent === 'transaction' && activeCommand.data && (
                      <>
                        <button
                          type="button"
                          onClick={() => setIsEditingDetails(!isEditingDetails)}
                          title="Click to edit details"
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/12 text-emerald-800 dark:text-emerald-300 border border-emerald-500/25 font-medium hover:bg-emerald-500/20 transition-colors cursor-pointer"
                        >
                          <span>{CATEGORY_EMOJIS[activeCommand.data.category] || '🏷️'}</span>
                          <span>{activeCommand.data.category}</span>
                        </button>
                        <span className="font-mono font-bold text-foreground px-2 py-0.5 rounded-lg bg-black/[0.04] dark:bg-white/[0.05] border border-black/[0.08] dark:border-white/[0.08]">
                          {activeCommand.data.currency} {activeCommand.data.amount.toFixed(2)}
                        </span>
                        {localParsed?.formula && !aiParsed && (
                          <span className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-mono font-semibold text-amber-800 dark:text-amber-300">
                            {localParsed.formula}
                          </span>
                        )}
                        {(activeCommand.data.taxAmount != null || activeCommand.data.taxRate != null) && (
                          <span className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                            Tax {activeCommand.data.taxRate != null ? `${activeCommand.data.taxRate}%` : activeCommand.data.taxAmount?.toFixed(2)}
                          </span>
                        )}
                        {typeof activeCommand.data.discountAmount === 'number' && activeCommand.data.discountAmount > 0 && (
                          <span className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                            🎉 优惠 -{activeCommand.data.currency} {activeCommand.data.discountAmount.toFixed(2)}
                          </span>
                        )}
                        <span className="text-slate-800 dark:text-zinc-200 font-semibold truncate max-w-[200px]">
                          &ldquo;{activeCommand.data.description}&rdquo;{localParsed?.habitMatch && (
                            <span className="ml-1.5 inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                              ✨ ({localParsed.habitMatch.matchedVia === 'keyword' || localParsed.habitMatch.matchedVia === 'compact' || localParsed.habitMatch.matchedVia === 'stem'
                                ? `字眼: ${localParsed.habitMatch.matchedToken || localParsed.habitMatch.rawPattern}`
                                : `习惯: 转给 ${localParsed.habitMatch.rawPattern}`})
                            </span>
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsEditingDetails(!isEditingDetails)}
                          title="Click to edit date"
                          className="text-[11px] text-slate-600 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200 transition-colors cursor-pointer"
                        >
                          • {activeCommand.data.date}
                        </button>
                        {taxPreviewInfo?.isEligible && taxPreviewInfo.category && (
                          <button
                            type="button"
                            onClick={() => receiptInputRef.current?.click()}
                            title={`${taxPreviewInfo.reason} Tap to scan & save receipt photo!`}
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/35 text-[10px] font-bold hover:bg-emerald-500/25 transition-colors cursor-pointer"
                          >
                            <span>🇲🇾 LHDN {taxPreviewInfo.category.shortName}</span>
                            {taxPreviewInfo.catStatus && (
                              <span className="font-mono">
                                • RM {taxPreviewInfo.catStatus.remainingLimit.toFixed(0)} left
                              </span>
                            )}
                            <span>• 📸 Snap Receipt</span>
                          </button>
                        )}
                        {!taxPreviewInfo?.isEligible && taxPreviewInfo?.warningMessage && (
                          <span
                            title={taxPreviewInfo.warningMessage}
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/35 text-[10px] font-bold"
                          >
                            ⚠️ Not LHDN Deductible
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const trimmed = input.trim();
                            if (trimmed) {
                              void triggerAssistantTurn(trimmed);
                            }
                          }}
                          disabled={isAssistantThinking || isSubmitting}
                          title="Bypass quick parse and ask Kinova AI to interpret (Ctrl+Enter)"
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/25 text-[10px] font-medium hover:bg-amber-500/20 transition-colors cursor-pointer"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>Ask Kinova</span>
                        </button>
                      </>
                    )}

                    {activeCommand.intent === 'installment' && activeCommand.data && (
                      <>
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 font-medium">
                          Installment • {activeCommand.data.tenureMonths} months
                          {activeCommand.data.annualInterestRate > 0 ? ` • ${activeCommand.data.annualInterestRate}% p.a.` : ''}
                        </span>
                        <span className="font-mono font-bold text-slate-950 dark:text-white px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-zinc-800/80 border border-slate-300 dark:border-zinc-700/60">
                          {activeCommand.data.currency} {activeCommand.data.totalPrincipal.toFixed(2)}
                        </span>
                        <span className="text-slate-800 dark:text-zinc-200 font-semibold truncate max-w-[160px]">&ldquo;{activeCommand.data.name}&rdquo;</span>
                        <span className="text-[11px] text-slate-500 dark:text-zinc-400">• Review form</span>
                      </>
                    )}

                    {activeCommand.intent === 'trade' && activeCommand.data && (
                      <>
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30 font-medium">
                          Trade • {activeCommand.data.action}
                        </span>
                        <span className="font-mono font-bold text-slate-950 dark:text-white px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-zinc-800/80 border border-slate-300 dark:border-zinc-700/60">
                          {activeCommand.data.ticker}
                        </span>
                        <span className="text-slate-800 dark:text-zinc-200 font-semibold truncate max-w-[160px]">
                          {activeCommand.data.quantity ?? '—'} × {activeCommand.data.price ? `${activeCommand.data.currency} ${activeCommand.data.price}` : 'price needed'}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-zinc-400">• Review form</span>
                      </>
                    )}

                    {activeCommand.intent === 'trip' && activeCommand.data && (
                      <>
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-cyan-500/15 text-cyan-800 dark:text-cyan-300 border border-cyan-500/30 font-medium">
                          Trip plan
                        </span>
                        <span className="text-slate-800 dark:text-zinc-200 font-semibold truncate max-w-[160px]">&ldquo;{activeCommand.data.name}&rdquo;</span>
                        <span className="font-mono font-bold text-slate-950 dark:text-white px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-zinc-800/80 border border-slate-300 dark:border-zinc-700/60">
                          {activeCommand.data.budget ? `${activeCommand.data.currency} ${activeCommand.data.budget.toFixed(2)}` : 'Budget needed'}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-zinc-400">• {activeCommand.data.startDate}</span>
                      </>
                    )}

                    {activeCommand.intent === 'unknown' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-zinc-800 px-2.5 py-0.5 text-slate-700 dark:text-zinc-300 border border-slate-300 dark:border-zinc-700/60 font-medium">
                        Add more details and try Gemini again
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {activeCommand.intent === 'transaction' ? (
                      <button
                        type="button"
                        onClick={() => setIsEditingDetails((prev) => !prev)}
                        className={`text-[11px] font-bold flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-all cursor-pointer shrink-0 ${
                          isEditingDetails
                            ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border-emerald-500/40 shadow-sm'
                            : 'bg-black/[0.03] dark:bg-white/[0.04] text-emerald-800 dark:text-emerald-300 border-emerald-500/25 hover:bg-emerald-500/12'
                        }`}
                      >
                        <Pencil className="h-3 w-3" />
                        <span>{isEditingDetails ? 'Close edit' : 'Tap to edit'}</span>
                      </button>
                    ) : activeCommand.intent !== 'unknown' ? (
                      <button
                        type="button"
                        onClick={() => void handleQuickSubmit()}
                        className="text-[11px] font-bold text-emerald-800 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 flex items-center gap-1 underline underline-offset-2 cursor-pointer shrink-0"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Review & open form</span>
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Inline Quick Calculator & Tax Bar right under the preview */}
                {activeCommand.intent === 'transaction' && activeCommand.data && (
                  <MoneyCalculator
                    value={String(activeCommand.data.amount || '')}
                    onChange={(val) => updateTransactionData({ amount: parseFloat(val) || 0 })}
                    currency={activeCommand.data.currency || 'MYR'}
                    compact
                  />
                )}

                {/* Expandable inline editor for typed commands */}
                {isEditingDetails && activeCommand.intent === 'transaction' && activeCommand.data && (
                  <div className="rounded-xl border border-emerald-500/25 bg-card p-3 sm:p-4 text-left shadow-sm space-y-3 mt-1.5 animate-in fade-in slide-in-from-top-1 duration-200">
                    <div className="flex items-center justify-between border-b border-black/[0.06] dark:border-white/[0.06] pb-2">
                      <div className="flex items-center gap-1.5 text-xs text-emerald-800 dark:text-emerald-300 font-semibold">
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Edit transaction details before saving</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsEditingDetails(false)}
                        className="text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        Done
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="sm:col-span-2 space-y-1">
                        <label className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">Description</label>
                        <input
                          type="text"
                          value={activeCommand.data.description}
                          onChange={(e) => updateTransactionData({ description: e.target.value })}
                          className="w-full h-9 rounded-xl border border-black/[0.1] dark:border-white/[0.1] bg-background px-3 text-sm text-foreground outline-none focus:border-emerald-600 transition-colors"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">Total Amount ({activeCommand.data.currency})</label>
                        <input
                          type="number"
                          step="0.01"
                          value={activeCommand.data.amount}
                          onChange={(e) => updateTransactionData({ amount: Number(e.target.value) || 0 })}
                          className="w-full h-9 rounded-xl border border-black/[0.1] dark:border-white/[0.1] bg-background px-3 font-mono font-bold text-sm text-emerald-700 dark:text-emerald-400 outline-none focus:border-emerald-600 transition-colors"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">Date</label>
                        <input
                          type="date"
                          value={activeCommand.data.date}
                          onChange={(e) => updateTransactionData({ date: e.target.value })}
                          className="w-full h-9 rounded-xl border border-black/[0.1] dark:border-white/[0.1] bg-background px-3 text-xs text-foreground outline-none focus:border-emerald-600 transition-colors"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">Category</label>
                        <select
                          value={activeCommand.data.category}
                          onChange={(e) => updateTransactionData({ category: e.target.value })}
                          className="w-full h-9 rounded-xl border border-black/[0.1] dark:border-white/[0.1] bg-background px-2.5 text-xs text-foreground outline-none focus:border-emerald-600 transition-colors"
                        >
                          {EXPENSE_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>{cat}</option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] uppercase font-bold tracking-wider text-amber-800/90 dark:text-amber-400/90 flex items-center justify-between">
                          <span>Tax Rate (%)</span>
                          {activeCommand.data.taxAmount != null && activeCommand.data.taxAmount > 0 && (
                            <span className="text-amber-800/70 dark:text-amber-400/70 lowercase font-mono">
                              ≈ {activeCommand.data.currency} {activeCommand.data.taxAmount.toFixed(2)}
                            </span>
                          )}
                        </label>
                        <div className="relative">
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            max="100"
                            placeholder="e.g. 6 (SST)"
                            value={activeCommand.data.taxRate ?? ''}
                            onChange={(e) => {
                              const val = e.target.value.trim();
                              const base = activeCommand.data.subtotal || (activeCommand.data.taxAmount != null ? Number((activeCommand.data.amount - activeCommand.data.taxAmount).toFixed(2)) : activeCommand.data.amount);
                              if (!val) {
                                updateTransactionData({ taxRate: null, taxAmount: null, amount: base });
                                return;
                              }
                              const r = parseFloat(val);
                              if (isNaN(r) || r < 0) return;
                              const newTax = Number(((base * r) / 100).toFixed(2));
                              updateTransactionData({ 
                                taxRate: r, 
                                taxAmount: newTax,
                                subtotal: base,
                                amount: Number((base + newTax).toFixed(2))
                              });
                            }}
                            className="w-full h-9 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white/90 dark:bg-zinc-900/90 px-3 pr-8 font-mono text-xs text-amber-800 dark:text-amber-300 outline-none focus:border-emerald-500 transition-colors"
                          />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500 dark:text-zinc-400 font-mono pointer-events-none">%</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200 dark:border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => {
                          setAiPrefill({ kind: 'transaction', data: activeCommand.data });
                          setQuickAddOpen(true);
                          setInput('');
                          setAiParsed(null);
                          setIsAiEnhanced(false);
                          clearReceiptState();
                        }}
                        className="text-[11px] text-slate-600 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200 underline underline-offset-2 transition-colors cursor-pointer"
                      >
                        Open full form instead
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleQuickSubmit()}
                        disabled={isSubmitting}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#0D6E52] hover:bg-[#0A5740] dark:bg-emerald-600 dark:hover:bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-white shadow-sm active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50"
                      >
                        {isSubmitting ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Saving...</span>
                          </>
                        ) : (
                          <>
                            <Check className="h-4 w-4" />
                            <span>Save {activeCommand.data.currency} {activeCommand.data.amount.toFixed(2)} to Records</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  </div>
  );
}

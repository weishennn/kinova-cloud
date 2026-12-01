'use client';

import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { applyOptimisticAddToQueryCache } from '@/hooks/useSheets';
import { useTransactions } from '@/hooks/useTransactions';
import {
  checkAndAutoRecordInstallments,
  migrateLegacyInstallmentAutoRecord,
} from '@/lib/installment-helper';
import {
  checkAndAutoRecordCommitments,
  getSavedCommitments,
} from '@/lib/recurring-helper';
import { SETTINGS_UPDATED_EVENT } from '@/lib/cloud-settings-sync';
import { PLAN_RECOVERY_UPDATED_EVENT } from '@/lib/plan-sync';

let activeAutoRecordRun: Promise<void> | null = null;

export function AutoRecordScheduler() {
  const queryClient = useQueryClient();
  const { transactions, isLoading } = useTransactions({ period: 'all' });
  const transactionsRef = useRef(transactions);
  transactionsRef.current = transactions;

  useEffect(() => {
    if (isLoading || typeof window === 'undefined') return;
    if (localStorage.getItem('cashflow_test_mode') === 'true') return;

    let cancelled = false;

    const runCheck = () => {
      if (cancelled || activeAutoRecordRun) return;
      if (localStorage.getItem('cashflow_test_mode') === 'true') return;

      activeAutoRecordRun = (async () => {
        try {
          const txs = transactionsRef.current || [];
          const plans = migrateLegacyInstallmentAutoRecord();
          let anyRecorded = false;

          const recordedInstallments = await checkAndAutoRecordInstallments(
            plans,
            txs,
            (planName, monthIndex, amount) => {
              anyRecorded = true;
              toast.success(
                `Auto-recorded installment: ${planName} (${monthIndex}) · RM ${amount.toFixed(2)}`
              );
            },
            {
              onRowAdded: (month, rowData) => {
                applyOptimisticAddToQueryCache(queryClient, month, rowData);
              },
            }
          );

          const commitments = getSavedCommitments();
          if (commitments.length > 0) {
            await checkAndAutoRecordCommitments(
              commitments,
              txs,
              (name, amount, date) => {
                anyRecorded = true;
                toast.success(
                  `Auto-recorded commitment: ${name} · RM ${amount.toFixed(2)} (${date})`
                );
              },
              {
                onRowAdded: (month, rowData) => {
                  applyOptimisticAddToQueryCache(queryClient, month, rowData);
                },
              }
            );
          }

          if (anyRecorded || recordedInstallments.length > 0) {
            void queryClient.invalidateQueries({ queryKey: ['sheet'] });
            void queryClient.invalidateQueries({ queryKey: ['overview'] });
            void queryClient.invalidateQueries({ queryKey: ['months'] });
            void queryClient.invalidateQueries({ queryKey: ['budget'] });
          }
        } catch (err) {
          console.warn('[AutoRecordScheduler] Check failed:', err);
        } finally {
          activeAutoRecordRun = null;
        }
      })();
    };

    runCheck();

    const handleSettingsChange = (ev: Event) => {
      const detail = (ev as CustomEvent<{ key?: string; restored?: boolean }> | undefined)?.detail;
      const key = detail?.key;
      if (
        !key ||
        detail?.restored ||
        key === 'cashflow_recurring_commitments' ||
        key === 'cashflow_installment_plans'
      ) {
        runCheck();
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') runCheck();
    };

    window.addEventListener(SETTINGS_UPDATED_EVENT, handleSettingsChange);
    window.addEventListener(PLAN_RECOVERY_UPDATED_EVENT, runCheck);
    window.addEventListener('online', runCheck);
    window.addEventListener('focus', runCheck);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      window.removeEventListener(SETTINGS_UPDATED_EVENT, handleSettingsChange);
      window.removeEventListener(PLAN_RECOVERY_UPDATED_EVENT, runCheck);
      window.removeEventListener('online', runCheck);
      window.removeEventListener('focus', runCheck);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isLoading, transactions.length, queryClient]);

  return null;
}

'use client';

import React, { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { Calendar, Languages, Receipt, Sparkles, Check, X, ArrowRight } from 'lucide-react';
import {
  getUserMoneyProfile,
  updateUserMoneyProfile,
  type UserMoneyProfile,
} from '@/lib/user-money-profile';

const FIRST_RUN_DISMISSED_KEY = 'kinova_first_run_dismissed';

interface FirstRunGuidanceProps {
  expenseCount: number;
  onLogSampleExpense?: (text: string) => void;
}

export function FirstRunGuidance({ expenseCount, onLogSampleExpense }: FirstRunGuidanceProps) {
  const pathname = usePathname();
  const [isDismissed, setIsDismissed] = useState(true);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [profile, setProfile] = useState<UserMoneyProfile | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const dismissed = localStorage.getItem(FIRST_RUN_DISMISSED_KEY);
    if (!dismissed && expenseCount < 3) {
      setIsDismissed(false);
    }
    setProfile(getUserMoneyProfile());
  }, [expenseCount]);

  if (pathname !== '/' || isDismissed || expenseCount >= 3 || !profile) {
    return null;
  }

  const handleDismiss = () => {
    setIsDismissed(true);
    localStorage.setItem(FIRST_RUN_DISMISSED_KEY, 'true');
  };

  const handleSetLanguage = (lang: 'zh' | 'en' | 'ms' | 'auto') => {
    updateUserMoneyProfile({ language: lang });
    setProfile((prev) => (prev ? { ...prev, language: lang } : null));
    setStep(2);
  };

  const handleSetPayday = (day: number) => {
    updateUserMoneyProfile({ paydayDay: day });
    setProfile((prev) => (prev ? { ...prev, paydayDay: day } : null));
    setStep(3);
  };

  const handleSelectSample = (sample: string) => {
    if (onLogSampleExpense) {
      onLogSampleExpense(sample);
    }
    handleDismiss();
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -6 }}
        className="atelier-card p-4 space-y-3"
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div
              className="h-8 w-8 rounded-xl flex items-center justify-center font-bold text-xs shrink-0"
              style={{ backgroundColor: 'var(--surface-spotlight)', color: 'var(--volt)' }}
            >
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <span>Welcome to Kinova</span>
                <span className="text-[11px] font-medium text-muted-foreground">
                  Step {step} of 3
                </span>
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Personalize your AI & budget baseline
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            className="h-7 w-7 rounded-full border border-[var(--hairline)] flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            title="Dismiss guide"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="flex items-center gap-1.5">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className={`h-1 flex-1 rounded-full transition-all duration-300 ${
                step >= idx ? 'bg-[var(--volt)]' : 'bg-black/[0.08] dark:bg-white/[0.08]'
              }`}
            />
          ))}
        </div>

        {/* Step 1: Language */}
        {step === 1 && (
          <div className="space-y-2 pt-0.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Languages className="h-3.5 w-3.5" style={{ color: 'var(--volt)' }} />
              <span>Preferred assistant language</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { id: 'zh' as const, label: '中文' },
                { id: 'en' as const, label: 'English' },
                { id: 'ms' as const, label: 'Bahasa Melayu' },
                { id: 'auto' as const, label: 'Auto / Manglish' },
              ].map((lang) => {
                const selected = profile.language === lang.id;
                return (
                  <button
                    key={lang.id}
                    type="button"
                    onClick={() => handleSetLanguage(lang.id)}
                    className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border text-xs font-semibold transition-all active:scale-95 cursor-pointer ${
                      selected
                        ? 'border-[var(--volt)] bg-[var(--volt)] text-[var(--volt-fg)] shadow-sm'
                        : 'border-[var(--hairline)] bg-[var(--card)] text-foreground hover:border-foreground/25'
                    }`}
                  >
                    <span>{lang.label}</span>
                    {selected && <Check className="h-3 w-3" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Step 2: Payday */}
        {step === 2 && (
          <div className="space-y-2 pt-0.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Calendar className="h-3.5 w-3.5" style={{ color: 'var(--volt)' }} />
              <span>Monthly payday for safe daily forecasts</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {[25, 28, 30, 1].map((day) => {
                const selected = profile.paydayDay === day;
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => handleSetPayday(day)}
                    className={`py-1.5 px-3 rounded-xl border text-xs font-semibold transition-all active:scale-95 cursor-pointer ${
                      selected
                        ? 'border-[var(--volt)] bg-[var(--volt)] text-[var(--volt-fg)] shadow-sm'
                        : 'border-[var(--hairline)] bg-[var(--card)] text-foreground hover:border-foreground/25'
                    }`}
                  >
                    Day {day}
                  </button>
                );
              })}
              <input
                type="number"
                min="1"
                max="31"
                placeholder="Custom day"
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  if (val >= 1 && val <= 31) handleSetPayday(val);
                }}
                className="w-24 h-8 rounded-xl border border-[var(--hairline)] bg-background px-2.5 text-xs text-foreground text-center outline-none focus:border-[var(--volt)]"
              />
            </div>
          </div>
        )}

        {/* Step 3: First Expense Sample */}
        {step === 3 && (
          <div className="space-y-2 pt-0.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Receipt className="h-3.5 w-3.5" style={{ color: 'var(--volt)' }} />
              <span>Tap a sample to log your first entry</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {['午餐 15', 'Mamak lunch 18', 'Shell petrol 60', 'Groceries 45'].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => handleSelectSample(sample)}
                  className="py-1.5 px-3 rounded-xl border border-[var(--hairline)] bg-[var(--card)] text-foreground text-xs font-medium hover:border-[var(--volt)] transition-all active:scale-95 flex items-center gap-1 cursor-pointer"
                >
                  <span>{sample}</span>
                  <ArrowRight className="h-3 w-3 opacity-60" />
                </button>
              ))}
            </div>
          </div>
        )}
      </motion.div>
    </AnimatePresence>
  );
}

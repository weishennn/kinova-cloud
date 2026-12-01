'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Home,
  BarChart2,
  Sliders,
  TrendingUp,
  TrendingDown,
  Plus,
  Receipt,
  FileText,
  Plane,
  Settings,
  Eye,
  EyeOff,
  X,
  ArrowDownLeft,
  ArrowUpRight,
  Search,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAppStore } from '@/stores/app-store';
import { requestInvestmentTrade } from '@/lib/investment-trade-events';
import { useExperienceTheme } from '@/hooks/useExperienceTheme';

export const STEALTH_STORAGE_KEY = 'kinova_stealth_mode';

export function MobileDock({ onQuickAdd }: { onQuickAdd?: (type?: 'expense' | 'income') => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const { themeId } = useExperienceTheme();
  const { setQuickAddOpen, setQuickAddType } = useAppStore();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [isStealth, setIsStealth] = useState(false);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressedRef = useRef(false);

  const isInvestmentRoute = pathname === '/investments' || pathname?.startsWith('/investments/');

  useEffect(() => {
    const sync = () => {
      const enabled = localStorage.getItem(STEALTH_STORAGE_KEY) === 'true';
      setIsStealth(enabled);
      document.documentElement.dataset.stealth = enabled ? 'true' : 'false';
    };
    sync();
    window.addEventListener('kinova_stealth_changed', sync);
    return () => window.removeEventListener('kinova_stealth_changed', sync);
  }, []);

  const toggleStealth = () => {
    const next = !isStealth;
    localStorage.setItem(STEALTH_STORAGE_KEY, String(next));
    document.documentElement.dataset.stealth = next ? 'true' : 'false';
    setIsStealth(next);
    window.dispatchEvent(new Event('kinova_stealth_changed'));
    toast.info(next ? 'Stealth ON — hold any number to peek' : 'Stealth OFF');
  };

  const haptic = () => {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(10);
      } catch {}
    }
  };

  const triggerQuickAdd = (type: 'expense' | 'income' = 'expense') => {
    if (onQuickAdd) {
      onQuickAdd(type);
      return;
    }
    setQuickAddType(type);
    setQuickAddOpen(true);
  };

  const handlePlusPointerDown = () => {
    longPressedRef.current = false;
    longPressTimerRef.current = setTimeout(() => {
      longPressedRef.current = true;
      haptic();
      triggerQuickAdd('expense');
    }, 450);
  };

  const handlePlusPointerUp = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handlePlusClick = () => {
    if (longPressedRef.current) return;
    haptic();
    setSheetOpen((v) => !v);
  };

  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname?.startsWith(href));
  const dockShellShape =
    themeId === 'web3'
      ? 'rounded-xl'
      : themeId === 'futuristic' || themeId === 'vault'
        ? 'rounded-md'
        : 'rounded-full';
  const fabShape =
    themeId === 'web3'
      ? 'rounded-xl'
      : themeId === 'futuristic' || themeId === 'vault'
        ? 'rounded-lg'
        : 'rounded-full';

  return (
    <>
      <nav
        aria-label="Primary mobile navigation"
        className="lg:hidden fixed inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 px-4 pointer-events-none"
      >
        <div
          className={`mx-auto max-w-[390px] pointer-events-auto border border-[var(--hairline)] bg-[var(--card)]/95 backdrop-blur-sm shadow-[0_14px_34px_-10px_rgba(0,0,0,0.45)] px-2 py-1.5 flex items-center justify-between ${dockShellShape}`}
        >
          {[
            { href: '/', label: 'Home', icon: Home },
            { href: '/analytics', label: 'Pulse', icon: BarChart2 },
          ].map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={haptic}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                className={`relative flex-1 flex flex-col items-center justify-center py-1.5 transition-colors ${dockShellShape} ${
                  active ? 'text-foreground' : 'text-muted-foreground'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="kinova-dock-active"
                    transition={{ type: 'spring', stiffness: 520, damping: 34 }}
                    className={`absolute inset-x-1.5 inset-y-0.5 bg-black/[0.06] dark:bg-white/[0.08] pointer-events-none ${dockShellShape}`}
                  />
                )}
                <Icon className={`relative z-10 h-[19px] w-[19px] transition-transform ${active ? 'scale-105' : ''}`} />
                <span className="relative z-10 text-[10px] font-medium tracking-tight mt-0.5">{item.label}</span>
              </Link>
            );
          })}

          <div className="mx-1 relative flex items-center justify-center shrink-0">
            <button
              type="button"
              onPointerDown={handlePlusPointerDown}
              onPointerUp={handlePlusPointerUp}
              onPointerCancel={handlePlusPointerUp}
              onPointerLeave={handlePlusPointerUp}
              onClick={handlePlusClick}
              aria-label="Quick actions (hold to quick record)"
              aria-expanded={sheetOpen}
              style={{ boxShadow: '0 8px 24px -4px var(--volt)' }}
              className={`relative h-12 w-12 ${fabShape} bg-[var(--volt)] text-[var(--volt-fg)] flex items-center justify-center shrink-0 active:scale-90 transition-transform cursor-pointer ring-4 ring-[var(--background)]`}
            >
              <motion.div
                animate={{ rotate: sheetOpen ? 45 : 0 }}
                transition={{ type: 'spring', stiffness: 460, damping: 28 }}
              >
                <Plus className="h-6 w-6 stroke-[2.5]" />
              </motion.div>
            </button>
          </div>

          {[
            { href: '/budget', label: 'Budget', icon: Sliders },
            { href: '/investments', label: 'Invest', icon: TrendingUp },
          ].map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={haptic}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                className={`relative flex-1 flex flex-col items-center justify-center py-1.5 transition-colors ${dockShellShape} ${
                  active ? 'text-foreground' : 'text-muted-foreground'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="kinova-dock-active"
                    transition={{ type: 'spring', stiffness: 520, damping: 34 }}
                    className={`absolute inset-x-1.5 inset-y-0.5 bg-black/[0.06] dark:bg-white/[0.08] pointer-events-none ${dockShellShape}`}
                  />
                )}
                <Icon className={`relative z-10 h-[19px] w-[19px] transition-transform ${active ? 'scale-105' : ''}`} />
                <span className="relative z-10 text-[10px] font-medium tracking-tight mt-0.5">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <AnimatePresence>
        {sheetOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex items-end justify-center">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSheetOpen(false)}
              className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="KINOVA OS quick menu"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 450, damping: 38 }}
              className="relative z-10 w-full max-w-md rounded-t-[28px] border-t border-[var(--hairline)] bg-[var(--card)] px-5 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] space-y-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-widest text-muted-foreground">
                  KINOVA OS
                </span>
                <button
                  type="button"
                  onClick={() => setSheetOpen(false)}
                  aria-label="Close quick menu"
                  className="h-9 w-9 rounded-full border border-[var(--hairline)] flex items-center justify-center active:scale-90 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-2">
                {isInvestmentRoute ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        haptic();
                        setSheetOpen(false);
                        requestInvestmentTrade('BUY');
                      }}
                      className="monolith-btn-primary w-full py-3 text-xs"
                    >
                      <TrendingUp className="h-4 w-4" />
                      <span>Buy Asset</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        haptic();
                        setSheetOpen(false);
                        requestInvestmentTrade('SELL');
                      }}
                      className="w-full min-h-[44px] rounded-full border border-[var(--coral)]/40 text-[var(--coral)] flex items-center justify-center gap-1.5 text-xs font-bold active:scale-95 cursor-pointer"
                    >
                      <TrendingDown className="h-4 w-4" />
                      <span>Sell Asset</span>
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        haptic();
                        setSheetOpen(false);
                        triggerQuickAdd('expense');
                      }}
                      className="monolith-btn-primary w-full py-3 text-xs"
                    >
                      <ArrowUpRight className="h-4 w-4" />
                      <span>New Expense</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        haptic();
                        setSheetOpen(false);
                        triggerQuickAdd('income');
                      }}
                      className="w-full min-h-[44px] rounded-full border border-[var(--hairline)] flex items-center justify-center gap-1.5 text-xs font-bold text-foreground active:scale-95 cursor-pointer"
                    >
                      <ArrowDownLeft className="h-4 w-4" />
                      <span>New Income</span>
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    haptic();
                    toggleStealth();
                    setSheetOpen(false);
                  }}
                  className="w-full min-h-[44px] rounded-full border border-[var(--hairline)] flex items-center justify-center gap-2 text-xs font-semibold text-foreground active:scale-95 cursor-pointer"
                >
                  {isStealth ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  <span>{isStealth ? 'Stealth Privacy: ON' : 'Enable Stealth Privacy'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                {[
                  { href: '/transactions', label: 'Ledger', icon: Receipt },
                  { href: '/invoices', label: 'Bills & Tax', icon: FileText },
                  { href: '/trips', label: 'Trips', icon: Plane },
                  { href: '/receipt-prices', label: 'Price Recall', icon: Search },
                  { href: '/settings', label: 'Settings', icon: Settings },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.href}
                      type="button"
                      onClick={() => {
                        haptic();
                        setSheetOpen(false);
                        router.push(item.href);
                      }}
                      className="flex items-center gap-3 p-3.5 rounded-2xl border border-[var(--hairline)] text-xs font-semibold text-foreground active:scale-95 cursor-pointer"
                    >
                      <Icon className="h-4 w-4 text-muted-foreground" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}

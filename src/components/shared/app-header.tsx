'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'framer-motion';
import { RefreshCw, Check, LoaderCircle, Eye, EyeOff, Plus, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { useSyncAndRefresh } from '@/hooks/useSyncAndRefresh';
import { useSyncStatus } from '@/hooks/useSyncStatus';
import { ThemeToggle } from './theme-toggle';
import { useAppStore } from '@/stores/app-store';
import { STEALTH_STORAGE_KEY } from '@/components/monolith/mobile-dock';
import { requestInvestmentTrade } from '@/lib/investment-trade-events';
import { useExperienceTheme } from '@/hooks/useExperienceTheme';

const DESKTOP_NAV_LINKS = [
  { label: 'Home', href: '/' },
  { label: 'Flow', href: '/transactions' },
  { label: 'Budget', href: '/budget' },
  { label: 'Invest', href: '/investments' },
  { label: 'Pulse', href: '/analytics' },
  { label: 'Bills', href: '/invoices' },
  { label: 'Trips', href: '/trips' },
  { label: 'Settings', href: '/settings' },
];

export function AppHeader() {
  const pathname = usePathname();
  const { themeId, meta: themeMeta } = useExperienceTheme();
  const { setKinovaAIOpen, setQuickAddOpen, setQuickAddType } = useAppStore();
  const { isRefreshing, justRefreshed, syncAndRefresh } = useSyncAndRefresh();
  const { isOnline, hasCloudEndpoint, isConnected, pendingCount, formattedLastSync, lastSyncError, isReady } =
    useSyncStatus();
  const [isStealth, setIsStealth] = useState(false);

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
    toast.info(next ? 'Stealth ON — hover or hold any amount to peek' : 'Stealth OFF');
  };

  const isInvestmentRoute = pathname === '/investments' || pathname?.startsWith('/investments/');

  const statusLabel = !isReady
    ? 'Syncing…'
    : pendingCount > 0
      ? `${pendingCount} pending`
      : !isOnline
        ? 'Offline'
        : !hasCloudEndpoint
          ? 'Local'
          : lastSyncError
            ? 'Needs sync'
            : isConnected && formattedLastSync !== 'Never'
              ? formattedLastSync
              : isConnected
                ? 'Live'
                : formattedLastSync;

  const isWarning = isReady && (pendingCount > 0 || !isOnline || Boolean(lastSyncError));
  const isHealthy = isReady && !isWarning && isConnected;

  const isActiveLink = (href: string) => (href === '/' ? pathname === '/' : pathname?.startsWith(href));
  const navShape =
    themeId === 'web3'
      ? 'rounded-md'
      : themeId === 'futuristic' || themeId === 'vault'
        ? 'rounded-sm'
        : 'rounded-full';
  const brandWordmark =
    themeId === 'web3'
      ? 'KINOVA://0x'
      : themeId === 'futuristic'
        ? 'KNV // HUD'
        : themeId === 'vault'
          ? 'KINOVA · PRIVATE'
          : themeId === 'festival'
            ? `KINOVA ${themeMeta.quickTagSamples[0]?.emoji || '✨'}`
            : 'KINOVA';

  return (
    <header className="sticky top-0 z-30 w-full border-b border-[var(--hairline)] bg-background/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-[1200px] items-center justify-between gap-3 px-4 sm:px-6">
        {/* Left: Monolith Brand Wordmark + Subtle Sync Dot */}
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/"
            className={`text-sm font-extrabold tracking-[0.18em] text-foreground shrink-0 ${
              themeId === 'vault' ? 'font-serif tracking-[0.22em]' : 'font-mono'
            }`}
            aria-label="Kinova home"
          >
            {brandWordmark}
          </Link>

          {pendingCount > 0 ? (
            <Link
              href="/settings"
              title={lastSyncError || 'Click to inspect pending sync items in Settings'}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground shrink-0"
            >
              <span className="relative flex h-2 w-2 shrink-0">
                <span
                  className="animate-kinetic-beacon absolute inset-0 rounded-full"
                  style={{ backgroundColor: isWarning ? 'var(--amber)' : 'var(--volt)' }}
                />
                <span
                  className="relative inline-flex rounded-full h-2 w-2"
                  style={{ backgroundColor: isWarning ? 'var(--amber)' : 'var(--volt)' }}
                />
              </span>
              <span>{statusLabel}</span>
            </Link>
          ) : (
            <span
              title={lastSyncError || statusLabel}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-muted-foreground shrink-0"
            >
              <span className="relative flex h-2 w-2 shrink-0">
                {isHealthy && (
                  <span
                    className="animate-kinetic-beacon absolute inset-0 rounded-full"
                    style={{ backgroundColor: 'var(--volt)' }}
                  />
                )}
                <span
                  className="relative inline-flex rounded-full h-2 w-2"
                  style={{
                    backgroundColor: isWarning
                      ? 'var(--coral)'
                      : isHealthy
                        ? 'var(--volt)'
                        : 'var(--muted-foreground)',
                  }}
                />
              </span>
              <span>{statusLabel}</span>
            </span>
          )}
        </div>

        {/* Center: Clean Editorial Desktop Navigation */}
        <nav
          aria-label="Desktop navigation"
          className={`hidden lg:flex items-center gap-1 border border-[var(--hairline)] bg-black/[0.03] dark:bg-white/[0.04] p-1 ${navShape}`}
        >
          {DESKTOP_NAV_LINKS.map((item) => {
            const active = isActiveLink(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`relative px-3.5 py-1 text-xs font-semibold tracking-tight transition-colors ${navShape} ${
                  active
                    ? 'text-[var(--volt-fg)]'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="desktop-nav-pill"
                    transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                    className={`absolute inset-0 bg-[var(--volt)] pointer-events-none ${navShape}`}
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Right: Quick Record (Desktop), Ask Kinova AI, Stealth, Theme, Sync */}
        <div className="flex items-center gap-1.5 shrink-0" aria-live="polite">
          <button
            type="button"
            aria-label={isInvestmentRoute ? 'Record investment trade' : 'Record payment'}
            onClick={() => {
              if (isInvestmentRoute) {
                requestInvestmentTrade('BUY');
              } else {
                setQuickAddType('expense');
                setQuickAddOpen(true);
              }
            }}
            className="hidden lg:inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[var(--volt)] text-[var(--volt-fg)] text-xs font-bold cursor-pointer active:scale-95 transition-transform"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{isInvestmentRoute ? 'Trade' : 'Record'}</span>
          </button>

          <button
            type="button"
            onClick={() => setKinovaAIOpen(true)}
            title="Ask Kinova AI (Ctrl+K / Cmd+K)"
            aria-label="Open Kinova AI"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-[var(--hairline)] bg-[var(--card)] text-xs font-semibold text-foreground hover:border-foreground/30 cursor-pointer active:scale-95 transition-transform"
          >
            <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--volt)' }} />
            <span className="hidden sm:inline">Ask</span>
            <kbd className="hidden md:inline font-mono text-[10px] text-muted-foreground">⌘K</kbd>
          </button>

          <button
            type="button"
            onClick={toggleStealth}
            aria-label={isStealth ? 'Disable stealth blur' : 'Enable stealth blur'}
            title={isStealth ? 'Stealth ON (hold amounts to peek)' : 'Stealth Privacy Blur'}
            className={`hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--hairline)] cursor-pointer active:scale-90 transition-transform ${
              isStealth ? 'bg-[var(--volt)] text-[var(--volt-fg)]' : 'bg-[var(--card)] text-muted-foreground hover:text-foreground'
            }`}
          >
            {isStealth ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>

          <ThemeToggle className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--hairline)] bg-[var(--card)] text-muted-foreground hover:text-foreground cursor-pointer active:scale-90 transition-transform" />

          <button
            type="button"
            onClick={() => void syncAndRefresh()}
            disabled={isRefreshing}
            title="Sync with cloud database and refresh all latest data"
            aria-label={isRefreshing ? 'Syncing data with cloud' : justRefreshed ? 'Data synced' : 'Sync and refresh data'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--hairline)] bg-[var(--card)] text-muted-foreground hover:text-foreground cursor-pointer active:scale-90 transition-transform disabled:opacity-50"
          >
            {isRefreshing ? (
              <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
            ) : justRefreshed ? (
              <Check className="h-3.5 w-3.5" style={{ color: 'var(--volt)' }} />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}

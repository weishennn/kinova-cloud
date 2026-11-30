'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Coins, Layers, TrendingUp } from 'lucide-react';
import {
  INVESTMENT_ROLLUP_EVENT,
  mergeAssetRollups,
  readInvestmentRollup,
  type InvestmentRollupSnapshot,
} from '@/lib/binance-browser-cache';

function formatRm(val: number, signed = false): string {
  const abs = Math.abs(val).toLocaleString('en-MY', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (!signed) return `RM\u00A0${abs}`;
  return `${val >= 0 ? '+' : '−'}RM\u00A0${abs}`;
}

export function InvestmentsSubnav() {
  const pathname = usePathname();
  const isBinance = pathname.startsWith('/investments/binance');

  const [stocksRollup, setStocksRollup] = useState<InvestmentRollupSnapshot | null>(null);
  const [binanceRollup, setBinanceRollup] = useState<InvestmentRollupSnapshot | null>(null);

  useEffect(() => {
    const refresh = () => {
      setStocksRollup(readInvestmentRollup('stocks'));
      setBinanceRollup(readInvestmentRollup('binance'));
    };
    refresh();
    window.addEventListener(INVESTMENT_ROLLUP_EVENT, refresh);
    return () => window.removeEventListener(INVESTMENT_ROLLUP_EVENT, refresh);
  }, []);

  // Aggregate true Stocks (Moomoo/Manual Equities + Binance Stock/bStock) vs Crypto (Binance Crypto + Manual Crypto)
  const combinedStocks = mergeAssetRollups(
    stocksRollup?.stocksBreakdown ??
      (stocksRollup
        ? {
            valueMyr: stocksRollup.totalValueMyr,
            valueUsd: stocksRollup.totalValueUsd,
            costBasisMyr: 0,
            unrealizedPnlMyr: stocksRollup.unrealizedPnlMyr,
            unrealizedPnlUsd: stocksRollup.unrealizedPnlUsd,
            realizedPnlMyr: stocksRollup.realizedPnlMyr,
            realizedPnlUsd: stocksRollup.realizedPnlUsd,
            count: 1,
          }
        : null),
    binanceRollup?.stocksBreakdown ?? null
  );

  const combinedCrypto = mergeAssetRollups(
    stocksRollup?.cryptoBreakdown ?? null,
    binanceRollup?.cryptoBreakdown ??
      (binanceRollup
        ? {
            valueMyr: binanceRollup.totalValueMyr,
            valueUsd: binanceRollup.totalValueUsd,
            costBasisMyr: 0,
            unrealizedPnlMyr: binanceRollup.unrealizedPnlMyr,
            unrealizedPnlUsd: binanceRollup.unrealizedPnlUsd,
            realizedPnlMyr: binanceRollup.realizedPnlMyr,
            realizedPnlUsd: binanceRollup.realizedPnlUsd,
            count: 1,
          }
        : null)
  );

  const combinedValueMyr = combinedStocks.valueMyr + combinedCrypto.valueMyr;
  const combinedTotalPnlMyr =
    combinedStocks.unrealizedPnlMyr +
    combinedStocks.realizedPnlMyr +
    combinedCrypto.unrealizedPnlMyr +
    combinedCrypto.realizedPnlMyr;

  const stocksTotalPnlMyr = combinedStocks.unrealizedPnlMyr + combinedStocks.realizedPnlMyr;
  const cryptoTotalPnlMyr = combinedCrypto.unrealizedPnlMyr + combinedCrypto.realizedPnlMyr;
  const hasAnyRollup = Boolean(stocksRollup || binanceRollup);

  return (
    <div className="space-y-3.5 pb-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Unified Spring Navigation Switcher */}
        <nav
          aria-label="Investment accounts"
          className="flex w-full sm:w-auto items-center gap-1 rounded-2xl border border-[var(--hairline)] bg-black/[0.03] dark:bg-white/[0.04] p-1"
        >
          <Link
            href="/investments"
            aria-current={!isBinance ? 'page' : undefined}
            className={`relative flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 sm:px-4 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
              !isBinance ? 'text-[var(--volt-fg)]' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {!isBinance && (
              <motion.span
                layoutId="invest-subnav-pill"
                transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                className="absolute inset-0 rounded-xl bg-[var(--volt)] shadow-sm pointer-events-none"
              />
            )}
            <TrendingUp className="relative z-10 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="relative z-10">Stocks & Moomoo</span>
          </Link>
          <Link
            href="/investments/binance"
            aria-current={isBinance ? 'page' : undefined}
            className={`relative flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 sm:px-4 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
              isBinance ? 'text-[var(--volt-fg)]' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {isBinance && (
              <motion.span
                layoutId="invest-subnav-pill"
                transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                className="absolute inset-0 rounded-xl bg-[var(--volt)] shadow-sm pointer-events-none"
              />
            )}
            <Coins className="relative z-10 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="relative z-10">Binance & Crypto</span>
          </Link>
        </nav>

        {hasAnyRollup && (
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--hairline)] bg-[var(--surface-elevated)] px-3.5 py-1.5 text-xs kinova-money">
            <Layers className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--volt)' }} />
            <span className="text-muted-foreground">Total:</span>
            <strong className="font-semibold text-foreground num-hero">{formatRm(combinedValueMyr)}</strong>
            <span
              className="font-semibold num-hero"
              style={{ color: combinedTotalPnlMyr >= 0 ? 'var(--volt)' : 'var(--coral)' }}
            >
              ({formatRm(combinedTotalPnlMyr, true)})
            </span>
          </div>
        )}
      </div>

      {/* Unified Stocks vs Crypto P&L Comparison Strip */}
      {hasAnyRollup && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Link
            href="/investments"
            className={`atelier-card p-4 flex items-center justify-between gap-3 transition-all active:scale-[0.99] ${
              !isBinance ? 'ring-1 ring-[var(--volt)]/40' : ''
            }`}
          >
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[var(--volt)]" />
                <span className="text-xs font-semibold text-foreground">Stocks & Equities</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground num-hero kinova-money">
                <span className="whitespace-nowrap">
                  Unrl{' '}
                  <strong style={{ color: combinedStocks.unrealizedPnlMyr >= 0 ? 'var(--volt)' : 'var(--coral)' }}>
                    {formatRm(combinedStocks.unrealizedPnlMyr, true)}
                  </strong>
                </span>
                <span className="whitespace-nowrap">
                  Real{' '}
                  <strong style={{ color: combinedStocks.realizedPnlMyr >= 0 ? 'var(--volt)' : 'var(--coral)' }}>
                    {formatRm(combinedStocks.realizedPnlMyr, true)}
                  </strong>
                </span>
              </div>
            </div>
            <div className="text-right shrink-0 kinova-money">
              <div className="text-sm font-bold num-hero text-foreground">{formatRm(combinedStocks.valueMyr)}</div>
              <div
                className="text-xs font-semibold num-hero"
                style={{ color: stocksTotalPnlMyr >= 0 ? 'var(--volt)' : 'var(--coral)' }}
              >
                Net {formatRm(stocksTotalPnlMyr, true)}
              </div>
            </div>
          </Link>

          <Link
            href="/investments/binance"
            className={`atelier-card p-4 flex items-center justify-between gap-3 transition-all active:scale-[0.99] ${
              isBinance ? 'ring-1 ring-[var(--volt)]/40' : ''
            }`}
          >
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[var(--amber)]" />
                <span className="text-xs font-semibold text-foreground">Crypto Portfolio</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground num-hero kinova-money">
                <span className="whitespace-nowrap">
                  Unrl{' '}
                  <strong style={{ color: combinedCrypto.unrealizedPnlMyr >= 0 ? 'var(--volt)' : 'var(--coral)' }}>
                    {formatRm(combinedCrypto.unrealizedPnlMyr, true)}
                  </strong>
                </span>
                <span className="whitespace-nowrap">
                  Real{' '}
                  <strong style={{ color: combinedCrypto.realizedPnlMyr >= 0 ? 'var(--volt)' : 'var(--coral)' }}>
                    {formatRm(combinedCrypto.realizedPnlMyr, true)}
                  </strong>
                </span>
              </div>
            </div>
            <div className="text-right shrink-0 kinova-money">
              <div className="text-sm font-bold num-hero text-foreground">{formatRm(combinedCrypto.valueMyr)}</div>
              <div
                className="text-xs font-semibold num-hero"
                style={{ color: cryptoTotalPnlMyr >= 0 ? 'var(--volt)' : 'var(--coral)' }}
              >
                Net {formatRm(cryptoTotalPnlMyr, true)}
              </div>
            </div>
          </Link>
        </div>
      )}
    </div>
  );
}

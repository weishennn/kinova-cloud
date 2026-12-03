import crypto from 'node:crypto';
import type { BinanceHoldingSummary } from './binance-sync.ts';
import type { MoomooMarketCode, MoomooNormalizedPosition } from './moomoo-sync.ts';

export type BotPlatform = 'binance' | 'moomoo';
export type BotPrivacyMode = 'strict' | 'standard';
export type BotExposureTier = 'core' | 'significant' | 'satellite' | 'minor';
export type BotAssetClass =
  | 'crypto'
  | 'us_stock'
  | 'my_stock'
  | 'hk_stock'
  | 'sg_stock'
  | 'tokenized_stock'
  | 'stablecoin'
  | 'other';

export interface BotNewsHeadline {
  title: string;
  publisher: string;
  publishedAt: string | null;
  link: string;
  relatedTickers: string[];
}

export interface BotRawHolding {
  ticker: string;
  yahooSymbol: string;
  name: string;
  platform: BotPlatform;
  assetClass: BotAssetClass;
  market: string;
  currency: string;
  side: 'long' | 'short';
  isStablecoin: boolean;
  quantity: number;
  avgCost: number;
  currentPrice: number;
  marketValueUsd: number;
  marketValueMyr: number;
  unrealizedPnlUsd: number;
  unrealizedPnlMyr: number;
  unrealizedPnlPct: number;
  change24hPct: number;
}

export interface BotPublicHolding {
  ticker: string;
  yahooSymbol: string;
  name: string;
  platform: BotPlatform;
  assetClass: BotAssetClass;
  market: string;
  currency: string;
  positionSide: 'long' | 'short';
  isStablecoin: boolean;
  weightPct: number;
  platformWeightPct: number;
  exposureTier: BotExposureTier;
  currentPrice: number;
  change24hPct: number;
  unrealizedPnlPct: number;
  quantity?: number;
  avgCost?: number;
  marketValueUsd?: number;
  marketValueMyr?: number;
  unrealizedPnlUsd?: number;
  unrealizedPnlMyr?: number;
  news?: BotNewsHeadline[];
}

export interface BotSourceStatus {
  status: 'live' | 'cached' | 'sheets_fallback' | 'unconfigured' | 'error' | 'skipped';
  holdingsCount: number;
  warnings: string[];
}

export interface BotHoldingsResponsePayload {
  success: true;
  privacyMode: BotPrivacyMode;
  redactionsApplied: string[];
  generatedAt: string;
  fx: {
    usdToMyr: number;
  };
  sources: {
    binance: BotSourceStatus;
    moomoo: BotSourceStatus;
  };
  totals: {
    holdingsCount: number;
    platformsActive: BotPlatform[];
    netWorthRedacted: boolean;
    totalValueUsd?: number;
    totalValueMyr?: number;
    binanceValueUsd?: number;
    moomooValueUsd?: number;
    unrealizedPnlUsd?: number;
    unrealizedPnlMyr?: number;
  };
  exposure: {
    byPlatformPct: Record<BotPlatform, number>;
    byAssetClassPct: Record<string, number>;
    byMarketPct: Record<string, number>;
    topHoldings: Array<{
      ticker: string;
      platform: BotPlatform;
      assetClass: BotAssetClass;
      weightPct: number;
      exposureTier: BotExposureTier;
      change24hPct: number;
      unrealizedPnlPct: number;
    }>;
  };
  holdings: BotPublicHolding[];
  portfolioContextSummary: string;
}

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'bot_token',
  'bottoken',
  'apikey',
  'api_key',
  'key',
  'secret',
  'auth',
  'authorization',
  'password',
  'bearer',
  'x-bot-token',
]);

export function inspectBotRequestUrlSafety(rawUrl: string): {
  safe: boolean;
  leakedParams: string[];
} {
  const leakedParams: string[] = [];
  try {
    const parsed = new URL(rawUrl, 'http://localhost');
    parsed.searchParams.forEach((_val, key) => {
      if (SENSITIVE_QUERY_KEYS.has(key.trim().toLowerCase())) {
        leakedParams.push(key);
      }
    });
    if (parsed.hash && parsed.hash.length > 1) {
      const hashParams = new URLSearchParams(parsed.hash.slice(1));
      hashParams.forEach((_val, key) => {
        if (SENSITIVE_QUERY_KEYS.has(key.trim().toLowerCase())) {
          leakedParams.push(key);
        }
      });
    }
  } catch {
    return { safe: true, leakedParams: [] };
  }
  return {
    safe: leakedParams.length === 0,
    leakedParams: [...new Set(leakedParams)],
  };
}

export function extractBotTokenFromHeaders(
  headers: Headers | Record<string, string | undefined>
): string {
  const getHeader = (name: string): string => {
    if (headers instanceof Headers) {
      return (headers.get(name) || '').trim();
    }
    const lower = name.toLowerCase();
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === lower && typeof v === 'string') {
        return v.trim();
      }
    }
    return '';
  };

  const direct = getHeader('x-bot-token') || getHeader('x-api-key');
  if (direct) return direct;

  const auth = getHeader('authorization');
  if (auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

function sha256Digest(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

export function verifyBotTokenValue(
  providedToken: string,
  configuredSecrets: Array<string | undefined | null>
): { configured: boolean; valid: boolean } {
  const validSecrets = configuredSecrets
    .map((s) => (typeof s === 'string' ? s.trim() : ''))
    .filter(Boolean);

  if (validSecrets.length === 0) {
    return { configured: false, valid: false };
  }

  const candidate = (providedToken || '').trim();
  if (!candidate) {
    return { configured: true, valid: false };
  }

  const candidateDigest = sha256Digest(candidate);
  let matched = false;
  for (const expected of validSecrets) {
    const expectedDigest = sha256Digest(expected);
    if (crypto.timingSafeEqual(candidateDigest, expectedDigest)) {
      matched = true;
    }
  }
  return { configured: true, valid: matched };
}

export function resolvePrivacyMode(
  requested?: string | null,
  strictPrivacyOnly?: string | boolean | null
): BotPrivacyMode {
  const lockedStrict =
    strictPrivacyOnly === true ||
    String(strictPrivacyOnly || '').trim().toLowerCase() === 'true' ||
    String(strictPrivacyOnly || '').trim() === '1';

  if (lockedStrict) return 'strict';

  const normalized = String(requested || '').trim().toLowerCase();
  if (normalized === 'standard' || normalized === 'amounts' || normalized === 'full') {
    return 'standard';
  }
  return 'strict';
}

function round(val: number, decimals = 2): number {
  if (!Number.isFinite(val)) return 0;
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function classifyExposureTier(weightPct: number): BotExposureTier {
  if (weightPct >= 15) return 'core';
  if (weightPct >= 5) return 'significant';
  if (weightPct >= 1) return 'satellite';
  return 'minor';
}

function mapMoomooAssetClass(market: MoomooMarketCode): BotAssetClass {
  switch (market) {
    case 'US':
      return 'us_stock';
    case 'MY':
      return 'my_stock';
    case 'HK':
      return 'hk_stock';
    case 'SG':
      return 'sg_stock';
    default:
      return 'other';
  }
}

export function mapBinanceHoldingsToBotRaw(
  holdings: BinanceHoldingSummary[],
  usdToMyr: number
): BotRawHolding[] {
  const out: BotRawHolding[] = [];
  for (const h of holdings) {
    if (h.status === 'closed' || h.totalQty <= 1e-8) continue;
    const ticker = h.asset.trim().toUpperCase();
    const isStock = h.assetKind === 'Stock';
    const isStablecoin = Boolean(h.isStablecoin);
    const yahooSymbol = isStock ? ticker : isStablecoin ? ticker : `${ticker}-USD`;
    const marketValueUsd = Math.max(0, h.marketValueUsd);
    const marketValueMyr = h.marketValueMyr > 0 ? h.marketValueMyr : marketValueUsd * usdToMyr;
    const unrealizedPnlUsd = h.unrealizedPnlFifoUsd || 0;
    const unrealizedPnlMyr = unrealizedPnlUsd * usdToMyr;

    out.push({
      ticker,
      yahooSymbol,
      name: ticker,
      platform: 'binance',
      assetClass: isStablecoin ? 'stablecoin' : isStock ? 'tokenized_stock' : 'crypto',
      market: isStock ? 'US' : 'CRYPTO',
      currency: 'USD',
      side: 'long',
      isStablecoin,
      quantity: h.totalQty,
      avgCost: h.avgCostFifoUsd || 0,
      currentPrice: h.livePriceUsd || 0,
      marketValueUsd,
      marketValueMyr,
      unrealizedPnlUsd,
      unrealizedPnlMyr,
      unrealizedPnlPct: h.unrealizedPctFifo || 0,
      change24hPct: h.change24hPct || 0,
    });
  }
  return out;
}

export function mapMoomooPositionsToBotRaw(
  positions: MoomooNormalizedPosition[],
  ratesToMyr: Record<string, number>
): BotRawHolding[] {
  const usdToMyr = ratesToMyr.USD && ratesToMyr.USD > 0 ? ratesToMyr.USD : 4.2;
  return positions
    .filter((p) => p.quantity > 1e-8)
    .map((p) => {
      const rateToMyr = ratesToMyr[p.currency] && ratesToMyr[p.currency] > 0 ? ratesToMyr[p.currency] : usdToMyr;
      const marketValueMyr = p.currency === 'MYR' ? p.marketValue : p.marketValue * rateToMyr;
      const marketValueUsd = p.currency === 'USD' ? p.marketValue : marketValueMyr / usdToMyr;
      const unrealizedPnlMyr = p.currency === 'MYR' ? p.unrealizedPnl : p.unrealizedPnl * rateToMyr;
      const unrealizedPnlUsd = p.currency === 'USD' ? p.unrealizedPnl : unrealizedPnlMyr / usdToMyr;

      return {
        ticker: p.ticker,
        yahooSymbol: p.yahooSymbol,
        name: p.name,
        platform: 'moomoo',
        assetClass: mapMoomooAssetClass(p.market),
        market: p.market,
        currency: p.currency,
        side: p.side,
        isStablecoin: false,
        quantity: p.quantity,
        avgCost: p.avgCost,
        currentPrice: p.currentPrice,
        marketValueUsd: Math.max(0, marketValueUsd),
        marketValueMyr: Math.max(0, marketValueMyr),
        unrealizedPnlUsd,
        unrealizedPnlMyr,
        unrealizedPnlPct: p.unrealizedPnlPct || 0,
        change24hPct: p.change24hPct || 0,
      };
    });
}

export function buildBotHoldingsResponse(params: {
  binanceHoldings: BotRawHolding[];
  moomooHoldings: BotRawHolding[];
  binanceStatus: Omit<BotSourceStatus, 'holdingsCount'>;
  moomooStatus: Omit<BotSourceStatus, 'holdingsCount'>;
  usdToMyr: number;
  privacyMode: BotPrivacyMode;
  sourceFilter?: 'all' | 'binance' | 'moomoo';
  includeStablecoins?: boolean;
  minValueUsd?: number;
  minWeightPct?: number;
  newsBySymbol?: Record<string, BotNewsHeadline[]>;
  generatedAt?: string;
}): BotHoldingsResponsePayload {
  const {
    binanceHoldings,
    moomooHoldings,
    binanceStatus,
    moomooStatus,
    usdToMyr,
    privacyMode,
    sourceFilter = 'all',
    includeStablecoins = true,
    minValueUsd = 1,
    minWeightPct = 0,
    newsBySymbol = {},
    generatedAt = new Date().toISOString(),
  } = params;

  const selectedRaw: BotRawHolding[] = [];
  if (sourceFilter === 'all' || sourceFilter === 'binance') {
    selectedRaw.push(...binanceHoldings);
  }
  if (sourceFilter === 'all' || sourceFilter === 'moomoo') {
    selectedRaw.push(...moomooHoldings);
  }

  const activeRaw = selectedRaw.filter(
    (h) =>
      (includeStablecoins || !h.isStablecoin) &&
      (h.marketValueUsd >= minValueUsd || (minValueUsd <= 0 && h.quantity > 0))
  );

  const totalValueUsd = activeRaw.reduce((sum, h) => sum + h.marketValueUsd, 0);
  const totalValueMyr = activeRaw.reduce((sum, h) => sum + h.marketValueMyr, 0);
  const binanceValueUsd = activeRaw
    .filter((h) => h.platform === 'binance')
    .reduce((sum, h) => sum + h.marketValueUsd, 0);
  const moomooValueUsd = activeRaw
    .filter((h) => h.platform === 'moomoo')
    .reduce((sum, h) => sum + h.marketValueUsd, 0);
  const totalUnrealizedPnlUsd = activeRaw.reduce((sum, h) => sum + h.unrealizedPnlUsd, 0);
  const totalUnrealizedPnlMyr = activeRaw.reduce((sum, h) => sum + h.unrealizedPnlMyr, 0);

  const enriched = activeRaw
    .map((h) => {
      const weightPct = totalValueUsd > 0 ? (h.marketValueUsd / totalValueUsd) * 100 : 0;
      const platformTotal = h.platform === 'binance' ? binanceValueUsd : moomooValueUsd;
      const platformWeightPct = platformTotal > 0 ? (h.marketValueUsd / platformTotal) * 100 : 0;
      return { raw: h, weightPct, platformWeightPct };
    })
    .filter((item) => item.weightPct >= minWeightPct)
    .sort((a, b) => b.weightPct - a.weightPct || b.raw.marketValueUsd - a.raw.marketValueUsd);

  const byAssetClassUsd: Record<string, number> = {};
  const byMarketUsd: Record<string, number> = {};
  for (const item of activeRaw) {
    byAssetClassUsd[item.assetClass] = (byAssetClassUsd[item.assetClass] || 0) + item.marketValueUsd;
    byMarketUsd[item.market] = (byMarketUsd[item.market] || 0) + item.marketValueUsd;
  }

  const byAssetClassPct: Record<string, number> = {};
  for (const [k, v] of Object.entries(byAssetClassUsd)) {
    byAssetClassPct[k] = totalValueUsd > 0 ? round((v / totalValueUsd) * 100, 2) : 0;
  }
  const byMarketPct: Record<string, number> = {};
  for (const [k, v] of Object.entries(byMarketUsd)) {
    byMarketPct[k] = totalValueUsd > 0 ? round((v / totalValueUsd) * 100, 2) : 0;
  }

  const holdings: BotPublicHolding[] = enriched.map(({ raw, weightPct, platformWeightPct }) => {
    const roundedWeight = round(weightPct, 2);
    const headlines = newsBySymbol[raw.yahooSymbol] || newsBySymbol[raw.ticker];
    const base: BotPublicHolding = {
      ticker: raw.ticker,
      yahooSymbol: raw.yahooSymbol,
      name: raw.name,
      platform: raw.platform,
      assetClass: raw.assetClass,
      market: raw.market,
      currency: raw.currency,
      positionSide: raw.side,
      isStablecoin: raw.isStablecoin,
      weightPct: roundedWeight,
      platformWeightPct: round(platformWeightPct, 2),
      exposureTier: classifyExposureTier(roundedWeight),
      currentPrice: round(raw.currentPrice, raw.currentPrice >= 1 ? 4 : 6),
      change24hPct: round(raw.change24hPct, 2),
      unrealizedPnlPct: round(raw.unrealizedPnlPct, 2),
    };

    if (privacyMode === 'standard') {
      base.quantity = round(raw.quantity, 8);
      base.avgCost = round(raw.avgCost, raw.avgCost >= 1 ? 4 : 6);
      base.marketValueUsd = round(raw.marketValueUsd, 2);
      base.marketValueMyr = round(raw.marketValueMyr, 2);
      base.unrealizedPnlUsd = round(raw.unrealizedPnlUsd, 2);
      base.unrealizedPnlMyr = round(raw.unrealizedPnlMyr, 2);
    }

    if (headlines && headlines.length > 0) {
      base.news = headlines;
    }

    return base;
  });

  const binanceReturnedCount = holdings.filter((h) => h.platform === 'binance').length;
  const moomooReturnedCount = holdings.filter((h) => h.platform === 'moomoo').length;
  const platformsActive: BotPlatform[] = [];
  if (binanceReturnedCount > 0) platformsActive.push('binance');
  if (moomooReturnedCount > 0) platformsActive.push('moomoo');

  const binancePct = totalValueUsd > 0 ? round((binanceValueUsd / totalValueUsd) * 100, 2) : 0;
  const moomooPct = totalValueUsd > 0 ? round((moomooValueUsd / totalValueUsd) * 100, 2) : 0;

  const topHoldings = holdings.slice(0, 8).map((h) => ({
    ticker: h.ticker,
    platform: h.platform,
    assetClass: h.assetClass,
    weightPct: h.weightPct,
    exposureTier: h.exposureTier,
    change24hPct: h.change24hPct,
    unrealizedPnlPct: h.unrealizedPnlPct,
  }));

  const redactionsApplied = [
    'account_ids',
    'user_emails',
    'order_ids',
    'wallet_addresses',
    'trade_history',
    'funding_events',
  ];
  if (privacyMode === 'strict') {
    redactionsApplied.push(
      'exact_quantities',
      'absolute_market_values',
      'cost_basis_amounts',
      'dollar_pnl_amounts',
      'total_net_worth'
    );
  }

  const topSummaryList = holdings
    .slice(0, 8)
    .map((h) => `${h.ticker} (${h.platform}/${h.assetClass}, ${h.weightPct}% weight, 24h ${h.change24hPct >= 0 ? '+' : ''}${h.change24hPct}%, PnL ${h.unrealizedPnlPct >= 0 ? '+' : ''}${h.unrealizedPnlPct}%)`)
    .join('; ');

  const portfolioContextSummary =
    holdings.length === 0
      ? 'No active holdings found across the requested sources.'
      : `Portfolio has ${holdings.length} active position(s) across Binance (${binancePct}%) and Moomoo (${moomooPct}%).${
          privacyMode === 'strict' ? ' Exact monetary amounts are redacted for privacy.' : ''
        } Top exposures: ${topSummaryList}.`;

  return {
    success: true,
    privacyMode,
    redactionsApplied,
    generatedAt,
    fx: {
      usdToMyr: round(usdToMyr, 4),
    },
    sources: {
      binance: {
        status: sourceFilter === 'moomoo' ? 'skipped' : binanceStatus.status,
        holdingsCount: binanceReturnedCount,
        warnings: binanceStatus.warnings,
      },
      moomoo: {
        status: sourceFilter === 'binance' ? 'skipped' : moomooStatus.status,
        holdingsCount: moomooReturnedCount,
        warnings: moomooStatus.warnings,
      },
    },
    totals:
      privacyMode === 'strict'
        ? {
            holdingsCount: holdings.length,
            platformsActive,
            netWorthRedacted: true,
          }
        : {
            holdingsCount: holdings.length,
            platformsActive,
            netWorthRedacted: false,
            totalValueUsd: round(totalValueUsd, 2),
            totalValueMyr: round(totalValueMyr, 2),
            binanceValueUsd: round(binanceValueUsd, 2),
            moomooValueUsd: round(moomooValueUsd, 2),
            unrealizedPnlUsd: round(totalUnrealizedPnlUsd, 2),
            unrealizedPnlMyr: round(totalUnrealizedPnlMyr, 2),
          },
    exposure: {
      byPlatformPct: {
        binance: binancePct,
        moomoo: moomooPct,
      },
      byAssetClassPct,
      byMarketPct,
      topHoldings,
    },
    holdings,
    portfolioContextSummary,
  };
}

import { callBinanceSigned, getBinanceConfig } from '@/lib/binance-client';
import {
  fetchBinanceEquityQuotes,
  fetchBinanceTickers24h,
  fetchServerUsdToMyr,
  fetchTokenizedEquityMap,
  readAdminBinanceLedger,
} from '@/lib/binance-cloud-store';
import {
  computeBinanceAnalytics,
  createEmptyBinanceLedger,
  extractWalletUsdValuations,
  hasSpotMarketTicker,
  mergeSpotAndFundingBalances,
  normalizeBinanceAssetSymbol,
  resolveAssetPriceUsd,
  STABLECOIN_ASSETS,
} from '@/lib/binance-sync';
import { callMoomooApi, getMoomooConfig } from '@/lib/moomoo-client';
import {
  deriveMoomooPositionsFromTrades,
  normalizeMoomooPosition,
  selectMoomooAuthorizedAccounts,
  type MoomooNormalizedPosition,
} from '@/lib/moomoo-sync';
import { fetchAdminAppsScript, getAdminAppsScriptEndpoint } from '@/lib/admin-registry';
import { DEFAULT_RATES_TO_MYR } from '@/lib/currency';
import {
  buildBotHoldingsResponse,
  mapBinanceHoldingsToBotRaw,
  mapMoomooPositionsToBotRaw,
  type BotHoldingsResponsePayload,
  type BotNewsHeadline,
  type BotPrivacyMode,
  type BotRawHolding,
  type BotSourceStatus,
} from '@/lib/bot-holdings-core';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type JsonRecord = Record<string, any>;

type SpotAccountResp = {
  balances?: Array<{ asset?: string; free?: string; locked?: string }>;
};

type FundingAssetRow = {
  asset?: string;
  free?: string;
  locked?: string;
  freeze?: string;
  withdrawing?: string;
};

type WalletBalanceRow = {
  walletName?: string;
  activate?: boolean;
  assetBalances?: Array<{
    asset?: string;
    free?: string;
    locked?: string;
    freeze?: string;
    withdrawing?: string;
  }>;
};

const yahooQuoteCache = new Map<string, { price: number; changePct: number; fetchedAt: number }>();
const YAHOO_QUOTE_TTL_MS = 30_000;

async function fetchYahooQuote(yahooSymbol: string): Promise<{ price: number; changePct: number } | null> {
  const sym = yahooSymbol.trim().toUpperCase();
  if (!sym) return null;
  const cached = yahooQuoteCache.get(sym);
  if (cached && Date.now() - cached.fetchedAt < YAHOO_QUOTE_TTL_MS) {
    return { price: cached.price, changePct: cached.changePct };
  }

  for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
    try {
      const url = `https://${host}/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=1d`;
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(4500),
        cache: 'no-store',
      });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        chart?: {
          result?: Array<{
            meta?: {
              regularMarketPrice?: number;
              chartPreviousClose?: number;
              regularMarketChangePercent?: number;
            };
          }>;
        };
      };
      const meta = json?.chart?.result?.[0]?.meta;
      const price = Number(meta?.regularMarketPrice || meta?.chartPreviousClose || 0);
      const changePct = Number(meta?.regularMarketChangePercent ?? 0) || 0;
      if (Number.isFinite(price) && price > 0) {
        yahooQuoteCache.set(sym, { price, changePct, fetchedAt: Date.now() });
        return { price, changePct };
      }
    } catch {
      // try fallback host
    }
  }
  return null;
}

async function fetchServerFxRatesToMyr(usdToMyr: number): Promise<Record<string, number>> {
  const rates: Record<string, number> = {
    ...DEFAULT_RATES_TO_MYR,
    MYR: 1.0,
    USD: usdToMyr > 0 ? usdToMyr : DEFAULT_RATES_TO_MYR.USD,
  };

  const pairs: Array<{ code: string; symbol: string }> = [
    { code: 'HKD', symbol: 'HKDMYR=X' },
    { code: 'SGD', symbol: 'SGDMYR=X' },
    { code: 'JPY', symbol: 'JPYMYR=X' },
    { code: 'AUD', symbol: 'AUDMYR=X' },
  ];

  await Promise.all(
    pairs.map(async ({ code, symbol }) => {
      const quote = await fetchYahooQuote(symbol);
      if (quote && quote.price > 0) {
        rates[code] = quote.price;
      }
    })
  );

  return rates;
}

async function fetchYahooNewsForSymbol(symbol: string): Promise<BotNewsHeadline[]> {
  const clean = symbol.trim().toUpperCase();
  if (!clean) return [];
  try {
    const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(clean)}&quotesCount=0&newsCount=5`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(4000),
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      news?: Array<{
        title?: string;
        publisher?: string;
        providerPublishTime?: number;
        link?: string;
        relatedTickers?: string[];
      }>;
    };
    const items = Array.isArray(json.news) ? json.news : [];
    return items
      .filter((item) => typeof item.title === 'string' && item.title.trim())
      .slice(0, 5)
      .map((item) => ({
        title: String(item.title || '').trim(),
        publisher: String(item.publisher || 'Unknown').trim(),
        publishedAt:
          typeof item.providerPublishTime === 'number' && Number.isFinite(item.providerPublishTime)
            ? new Date(item.providerPublishTime * 1000).toISOString()
            : null,
        link: String(item.link || '').trim(),
        relatedTickers: Array.isArray(item.relatedTickers)
          ? item.relatedTickers.map((t) => String(t).trim().toUpperCase()).filter(Boolean).slice(0, 6)
          : [],
      }));
  } catch {
    return [];
  }
}

function unwrapMoomooData(value: unknown): JsonRecord {
  let current = value as JsonRecord;
  if (current?.data && typeof current.data === 'object') current = current.data;
  if (current?.d && typeof current.d === 'object') current = current.d;
  return current || {};
}

function moomooRecordsFromPage(data: JsonRecord, keys: string[]): JsonRecord[] {
  for (const key of keys) {
    if (Array.isArray(data[key])) return data[key];
  }
  if (Array.isArray(data.d)) return data.d;
  return [];
}

async function fetchBotBinanceHoldings(
  usdToMyr: number,
  fresh: boolean
): Promise<{
  holdings: BotRawHolding[];
  status: Omit<BotSourceStatus, 'holdingsCount'>;
}> {
  const warnings: string[] = [];
  const config = getBinanceConfig();
  const storedLedger = await readAdminBinanceLedger().catch((err) => {
    warnings.push(`Stored Binance ledger read warning: ${err instanceof Error ? err.message : 'Unavailable'}`);
    return null;
  });

  if (!config) {
    if (storedLedger?.lastBalances && storedLedger.lastBalances.length > 0) {
      const tickerMap = await fetchBinanceTickers24h(null, fresh).catch(() => ({}));
      const analytics = computeBinanceAnalytics({
        balances: storedLedger.lastBalances,
        trades: storedLedger.trades,
        fundingEvents: storedLedger.fundingEvents,
        tickerMap,
        usdToMyr,
        costBasisOverrides: storedLedger.costBasisOverrides,
        tokenizedAssetMap: storedLedger.tokenizedAssetMap || {},
        equityNetAdjustment: storedLedger.equityNetAdjustment || {},
      });
      warnings.push('Binance API credentials not configured on server; serving cached ledger balances.');
      return {
        holdings: mapBinanceHoldingsToBotRaw(analytics.holdings, usdToMyr),
        status: { status: 'cached', warnings },
      };
    }

    return {
      holdings: [],
      status: {
        status: 'unconfigured',
        warnings: ['BINANCE_API_KEY and BINANCE_PRIVATE_KEY are not configured on the server.'],
      },
    };
  }

  const [spotRes, fundingRes, walletRes, tickerMap, tokenizedMap] = await Promise.all([
    callBinanceSigned<SpotAccountResp>('/api/v3/account', {
      method: 'GET',
      params: { omitZeroBalances: 'true' },
      config,
    }),
    callBinanceSigned<FundingAssetRow[]>('/sapi/v1/asset/get-funding-asset', {
      method: 'POST',
      params: { needBtcValuation: 'false' },
      config,
    }),
    callBinanceSigned<WalletBalanceRow[]>('/sapi/v1/asset/wallet/balance', {
      method: 'GET',
      params: { needBalanceDetail: 'true', quoteAsset: 'BTC' },
      config,
    }),
    fetchBinanceTickers24h(config, fresh),
    fetchTokenizedEquityMap(config),
  ]);

  if (!spotRes.success) {
    warnings.push(spotRes.error || 'Failed to load live Binance Spot account.');
    if (storedLedger?.lastBalances && storedLedger.lastBalances.length > 0) {
      const analytics = computeBinanceAnalytics({
        balances: storedLedger.lastBalances,
        trades: storedLedger.trades,
        fundingEvents: storedLedger.fundingEvents,
        tickerMap,
        usdToMyr,
        costBasisOverrides: storedLedger.costBasisOverrides,
        tokenizedAssetMap: storedLedger.tokenizedAssetMap || {},
        equityNetAdjustment: storedLedger.equityNetAdjustment || {},
      });
      warnings.push('Falling back to cached Binance ledger balances.');
      return {
        holdings: mapBinanceHoldingsToBotRaw(analytics.holdings, usdToMyr),
        status: { status: 'cached', warnings },
      };
    }
    return {
      holdings: [],
      status: { status: 'error', warnings },
    };
  }

  if (!fundingRes.success) {
    warnings.push(`Funding wallet read warning: ${fundingRes.error || 'Unavailable'}`);
  }
  if (!walletRes.success) {
    warnings.push(`All-wallets read warning: ${walletRes.error || 'Unavailable'}`);
  }

  const walletRows = walletRes.success && Array.isArray(walletRes.data) ? walletRes.data : [];
  const balances = mergeSpotAndFundingBalances(
    spotRes.data?.balances || [],
    fundingRes.success && Array.isArray(fundingRes.data) ? fundingRes.data : [],
    walletRows,
    tickerMap
  );

  const btcPriceUsd = resolveAssetPriceUsd('BTC', tickerMap).priceUsd;
  const fallbackUsdPriceMap = extractWalletUsdValuations(walletRows, btcPriceUsd, tickerMap);
  const ledger = storedLedger || createEmptyBinanceLedger();
  const effectiveTokenizedMap = {
    ...(ledger.tokenizedAssetMap || {}),
    ...tokenizedMap,
  };

  const equitySymbols = new Set<string>();
  for (const b of balances) {
    if (effectiveTokenizedMap[b.asset]) {
      equitySymbols.add(effectiveTokenizedMap[b.asset]);
    } else if (b.isStock || (b.equityQty || 0) > 0) {
      equitySymbols.add(b.asset);
    } else if (
      !STABLECOIN_ASSETS.has(b.asset) &&
      !hasSpotMarketTicker(b.asset, tickerMap) &&
      b.asset.length >= 3 &&
      (b.asset.endsWith('ON') || b.asset.endsWith('B'))
    ) {
      equitySymbols.add(b.asset.replace(/(ON|B)$/, ''));
    }
  }
  for (const tr of ledger.trades) {
    if (tr.source === 'equity') {
      equitySymbols.add(normalizeBinanceAssetSymbol(tr.baseAsset, { tickerMap, fromEquityWallet: true }).symbol);
    }
  }

  const equityPrices = await fetchBinanceEquityQuotes([...equitySymbols], config, fresh);
  const analytics = computeBinanceAnalytics({
    balances,
    trades: ledger.trades,
    fundingEvents: ledger.fundingEvents,
    tickerMap,
    usdToMyr,
    costBasisOverrides: ledger.costBasisOverrides,
    equityPrices,
    tokenizedAssetMap: effectiveTokenizedMap,
    equityNetAdjustment: ledger.equityNetAdjustment || {},
    fallbackUsdPriceMap,
  });

  return {
    holdings: mapBinanceHoldingsToBotRaw(analytics.holdings, usdToMyr),
    status: { status: 'live', warnings },
  };
}

async function enrichMoomooPositionsWithQuotes(
  positions: MoomooNormalizedPosition[]
): Promise<MoomooNormalizedPosition[]> {
  if (positions.length === 0) return positions;
  const uniqueSymbols = [...new Set(positions.map((p) => p.yahooSymbol))].slice(0, 40);
  const quotes = new Map<string, { price: number; changePct: number }>();
  await Promise.all(
    uniqueSymbols.map(async (sym) => {
      const q = await fetchYahooQuote(sym);
      if (q) quotes.set(sym, q);
    })
  );

  return positions.map((pos) => {
    const q = quotes.get(pos.yahooSymbol);
    if (!q) return pos;
    const currentPrice = pos.currentPrice > 0 ? pos.currentPrice : q.price;
    const marketValue = pos.marketValue > 0 ? pos.marketValue : pos.quantity * currentPrice;
    const costTotal = pos.avgCost * pos.quantity;
    const unrealizedPnl =
      pos.unrealizedPnl !== 0 || costTotal <= 0
        ? pos.unrealizedPnl
        : pos.side === 'short'
          ? costTotal - marketValue
          : marketValue - costTotal;
    const unrealizedPnlPct =
      pos.avgCost > 0 && currentPrice > 0
        ? ((currentPrice - pos.avgCost) / pos.avgCost) * 100 * (pos.side === 'short' ? -1 : 1)
        : pos.unrealizedPnlPct;

    return {
      ...pos,
      currentPrice,
      marketValue,
      unrealizedPnl,
      unrealizedPnlPct,
      change24hPct: pos.change24hPct !== 0 ? pos.change24hPct : q.changePct,
    };
  });
}

async function fetchMoomooPositionsFromSheetsFallback(): Promise<{
  positions: MoomooNormalizedPosition[];
  warnings: string[];
}> {
  const warnings: string[] = [];
  if (!getAdminAppsScriptEndpoint()) {
    return { positions: [], warnings: ['Admin Apps Script endpoint is not configured for fallback.'] };
  }

  const [tradesRes, portfolioRes] = await Promise.all([
    fetchAdminAppsScript('GET', 'getTrades') as Promise<JsonRecord | null>,
    fetchAdminAppsScript('GET', 'getPortfolio') as Promise<JsonRecord | null>,
  ]);

  const tradesData = tradesRes?.data?.data || tradesRes?.data;
  const tradeRows: Array<Record<string, unknown>> = Array.isArray(tradesData?.rows)
    ? tradesData.rows
    : Array.isArray(tradesData)
      ? tradesData
      : [];

  const portfolioData = portfolioRes?.data?.data || portfolioRes?.data;
  const portfolioRows: Array<Record<string, unknown>> = Array.isArray(portfolioData)
    ? portfolioData
    : Array.isArray(portfolioData?.rows)
      ? portfolioData.rows
      : [];

  if (!tradesRes?.success && !portfolioRes?.success) {
    warnings.push('Could not read Trades or Portfolio from Google Sheets.');
    return { positions: [], warnings };
  }

  const derived = deriveMoomooPositionsFromTrades(tradeRows, portfolioRows, {
    includeAllStockTradesIfNoMoomooTag: true,
  });

  if (derived.length > 0) {
    const enriched = await enrichMoomooPositionsWithQuotes(derived);
    return { positions: enriched, warnings };
  }

  // Fallback directly to Portfolio tab rows if Trades tab had no derivable rows
  const fromPortfolio: MoomooNormalizedPosition[] = [];
  for (const row of portfolioRows) {
    const pos = normalizeMoomooPosition({
      code: row.ticker ?? row.Ticker,
      stock_name: row.name ?? row.Name,
      qty: row.units ?? row.Units ?? row.quantity ?? row.Quantity,
      cost_price: row.avgCost ?? row['Avg Cost'],
      nominal_price: row.livePrice ?? row['Live Price'],
      market_val: row.marketValue ?? row['Market Value'],
      pl_val: row.pnl ?? row.PnL,
      currency: row.currency ?? row.Currency,
    });
    if (pos) fromPortfolio.push(pos);
  }

  const enriched = await enrichMoomooPositionsWithQuotes(fromPortfolio);
  return { positions: enriched, warnings };
}

async function fetchBotMoomooHoldings(
  ratesToMyr: Record<string, number>
): Promise<{
  holdings: BotRawHolding[];
  status: Omit<BotSourceStatus, 'holdingsCount'>;
}> {
  const warnings: string[] = [];
  const config = getMoomooConfig();

  if (config) {
    try {
      const accountsRes = await callMoomooApi<JsonRecord>('/api/v1.0/accounts/authorized_trd_accs', {
        method: 'GET',
        config,
      });

      if (!accountsRes.success) {
        throw new Error(accountsRes.error || 'Could not read authorized Moomoo accounts.');
      }

      const accountData = unwrapMoomooData(accountsRes.data);
      const authorizedAccounts = moomooRecordsFromPage(accountData, ['accounts', 'list']);
      const selectedAccounts = selectMoomooAuthorizedAccounts(authorizedAccounts, config.accountId);

      const perAccountPositions = await Promise.all(
        selectedAccounts.map(async (account) => {
          const accountId = String(account.account_id || '').trim();
          const accountCurrency = String(account.currency || '').trim().toUpperCase();
          if (!accountId) return [];
          const posRes = await callMoomooApi<JsonRecord>(
            `/api/v1.0/accounts/${encodeURIComponent(accountId)}/positions`,
            { method: 'GET', config }
          );
          if (!posRes.success) {
            warnings.push(`Moomoo positions warning: ${posRes.error || 'Request failed'}`);
            return [];
          }
          const rawList = moomooRecordsFromPage(unwrapMoomooData(posRes.data), [
            'positions',
            'position_list',
            'list',
          ]);
          return rawList
            .map((item) => normalizeMoomooPosition(item, accountCurrency))
            .filter((p): p is MoomooNormalizedPosition => Boolean(p));
        })
      );

      // Merge positions across accounts if user holds the same ticker in multiple accounts
      const mergedByTicker = new Map<string, MoomooNormalizedPosition>();
      for (const pos of perAccountPositions.flat()) {
        const key = `${pos.ticker}:${pos.side}`;
        const existing = mergedByTicker.get(key);
        if (!existing) {
          mergedByTicker.set(key, { ...pos });
        } else {
          const combinedQty = existing.quantity + pos.quantity;
          const combinedCost = existing.avgCost * existing.quantity + pos.avgCost * pos.quantity;
          existing.quantity = combinedQty;
          existing.avgCost = combinedQty > 0 ? combinedCost / combinedQty : existing.avgCost;
          existing.marketValue += pos.marketValue;
          existing.unrealizedPnl += pos.unrealizedPnl;
          existing.unrealizedPnlPct = combinedCost > 0 ? (existing.unrealizedPnl / combinedCost) * 100 : existing.unrealizedPnlPct;
        }
      }

      const livePositions = await enrichMoomooPositionsWithQuotes([...mergedByTicker.values()]);
      if (livePositions.length > 0 || warnings.length === 0) {
        return {
          holdings: mapMoomooPositionsToBotRaw(livePositions, ratesToMyr),
          status: { status: 'live', warnings },
        };
      }
    } catch (err) {
      warnings.push(
        `Moomoo OpenAPI live fetch warning: ${err instanceof Error ? err.message : 'Unavailable'}`
      );
    }
  } else {
    warnings.push('MOOMOO_API_KEY and MOOMOO_SECRET_KEY are not configured on the server; checking Google Sheets ledger.');
  }

  // Fallback to Google Sheets synced Moomoo trades / portfolio
  const fallback = await fetchMoomooPositionsFromSheetsFallback();
  warnings.push(...fallback.warnings);

  if (fallback.positions.length > 0) {
    return {
      holdings: mapMoomooPositionsToBotRaw(fallback.positions, ratesToMyr),
      status: { status: 'sheets_fallback', warnings },
    };
  }

  return {
    holdings: [],
    status: {
      status: config ? 'error' : 'unconfigured',
      warnings,
    },
  };
}

export async function loadBotHoldingsPayload(options: {
  privacyMode: BotPrivacyMode;
  sourceFilter?: 'all' | 'binance' | 'moomoo';
  includeNews?: boolean;
  includeStablecoins?: boolean;
  minValueUsd?: number;
  minWeightPct?: number;
  fresh?: boolean;
}): Promise<BotHoldingsResponsePayload> {
  const {
    privacyMode,
    sourceFilter = 'all',
    includeNews = false,
    includeStablecoins = true,
    minValueUsd = 1,
    minWeightPct = 0,
    fresh = false,
  } = options;

  const usdToMyr = await fetchServerUsdToMyr();
  const ratesToMyr = await fetchServerFxRatesToMyr(usdToMyr);

  const [binanceResult, moomooResult] = await Promise.all([
    sourceFilter === 'moomoo'
      ? Promise.resolve({
          holdings: [] as BotRawHolding[],
          status: { status: 'skipped' as const, warnings: [] as string[] },
        })
      : fetchBotBinanceHoldings(usdToMyr, fresh),
    sourceFilter === 'binance'
      ? Promise.resolve({
          holdings: [] as BotRawHolding[],
          status: { status: 'skipped' as const, warnings: [] as string[] },
        })
      : fetchBotMoomooHoldings(ratesToMyr),
  ]);

  let newsBySymbol: Record<string, BotNewsHeadline[]> = {};
  if (includeNews) {
    const allNonStable = [...binanceResult.holdings, ...moomooResult.holdings]
      .filter((h) => !h.isStablecoin && h.marketValueUsd >= minValueUsd)
      .sort((a, b) => b.marketValueUsd - a.marketValueUsd);

    const topYahooSymbols = [...new Set(allNonStable.map((h) => h.yahooSymbol))].slice(0, 10);
    const newsPairs = await Promise.all(
      topYahooSymbols.map(async (sym) => [sym, await fetchYahooNewsForSymbol(sym)] as const)
    );
    newsBySymbol = Object.fromEntries(newsPairs.filter(([, list]) => list.length > 0));
  }

  return buildBotHoldingsResponse({
    binanceHoldings: binanceResult.holdings,
    moomooHoldings: moomooResult.holdings,
    binanceStatus: binanceResult.status,
    moomooStatus: moomooResult.status,
    usdToMyr,
    privacyMode,
    sourceFilter,
    includeStablecoins,
    minValueUsd,
    minWeightPct,
    newsBySymbol,
  });
}

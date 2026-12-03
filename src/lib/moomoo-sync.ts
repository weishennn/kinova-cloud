export const MOOMOO_SYNC_STATE_KEY = 'moomoo_sync_state_v2';
export const MOOMOO_FULL_SYNC_START_MS = Date.UTC(2000, 0, 1);
export const MOOMOO_SYNC_OVERLAP_MS = 48 * 60 * 60 * 1000;

const ENABLE_MARKET_TO_TRD_MARKET: Record<number, string> = {
  1: 'HK',
  2: 'US',
  4: 'HKCC',
  5: 'FUTURES',
  6: 'SG',
  8: 'AU',
  9: 'FOREX',
  11: 'MY',
  12: 'CA',
  15: 'JP',
  17: 'PREDICTION',
  18: 'KR',
};

export interface MoomooSyncState {
  version: 2;
  lastSyncAt: string;
  accountLastSyncAt: Record<string, string>;
  flowSyncVersion?: 1;
}

/**
 * Resolves only real trading account IDs returned by authorized_trd_accs.
 * Universal-account card numbers and Moomoo user IDs are not account IDs.
 */
export function selectMoomooAuthorizedAccounts<T extends Record<string, unknown>>(
  accounts: T[],
  configuredAccountId?: string
): T[] {
  const withAccountId = accounts.filter((account) => String(account.account_id ?? '').trim());
  const requestedId = String(configuredAccountId || '').trim();
  if (!requestedId) return withAccountId;

  const selected = withAccountId.filter((account) => String(account.account_id).trim() === requestedId);
  if (selected.length === 0) {
    throw new Error(
      'MOOMOO_ACCOUNT_ID did not match an authorized account_id. Use the full account_id from Moomoo OpenAPI; a Universal Account card number or Moomoo user ID is not the trading account ID.'
    );
  }
  return selected;
}

/** Resolves the trd_market values required by Moomoo order-history requests. */
export function getMoomooTradingMarkets(account: Record<string, unknown>): string[] {
  const enabledMarkets = Array.isArray(account.enable_market) ? account.enable_market : [];
  return [...new Set(enabledMarkets
    .map((value) => ENABLE_MARKET_TO_TRD_MARKET[Number(value)])
    .filter((market): market is string => Boolean(market)))];
}

function asFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const parsed = Number(String(value).replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseMoomooDate(value: unknown): string {
  if (value === null || value === undefined || String(value).trim() === '') return '';
  if (typeof value === 'number' || /^\d+$/.test(String(value).trim())) {
    const numeric = Number(value);
    const milliseconds = numeric > 1e14 ? numeric / 1000 : numeric > 1e11 ? numeric : numeric > 1e8 ? numeric * 1000 : NaN;
    if (Number.isFinite(milliseconds)) {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kuala_Lumpur',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(new Date(milliseconds));
      const datePart = (type: string) => parts.find((part) => part.type === type)?.value || '';
      return `${datePart('year')}-${datePart('month')}-${datePart('day')}`;
    }
  }

  const text = String(value).trim();
  const isoDate = text.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoDate) return isoDate[1];
  const slashDate = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (slashDate) {
    return `${slashDate[3]}-${slashDate[1].padStart(2, '0')}-${slashDate[2].padStart(2, '0')}`;
  }
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return '';
  return parseMoomooDate(parsed.getTime());
}

export function parseMoomooSyncState(value: unknown): MoomooSyncState | null {
  let raw: unknown = value;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!raw || typeof raw !== 'object') return null;
  const state = raw as Record<string, unknown>;
  if (state.version !== 2) return null;
  const lastSyncAt = typeof state.lastSyncAt === 'string' ? state.lastSyncAt : '';
  const accountLastSyncAt = state.accountLastSyncAt && typeof state.accountLastSyncAt === 'object'
    ? Object.fromEntries(
        Object.entries(state.accountLastSyncAt as Record<string, unknown>)
          .filter(([, timestamp]) => typeof timestamp === 'string' && Number.isFinite(Date.parse(timestamp)))
          .map(([accountId, timestamp]) => [accountId, timestamp as string])
      )
    : {};
  if (!lastSyncAt && Object.keys(accountLastSyncAt).length === 0) return null;
  return {
    version: 2,
    lastSyncAt,
    accountLastSyncAt,
    ...(Number(state.flowSyncVersion) === 1 ? { flowSyncVersion: 1 as const } : {}),
  };
}

export function getMoomooSyncStartMs(lastSyncAt: string | undefined): number {
  if (!lastSyncAt || !Number.isFinite(Date.parse(lastSyncAt))) return MOOMOO_FULL_SYNC_START_MS;
  return Math.max(MOOMOO_FULL_SYNC_START_MS, Date.parse(lastSyncAt) - MOOMOO_SYNC_OVERLAP_MS);
}

export function makeMoomooTradeId(accountId: string, orderId: string): string {
  return `moo_${accountId}_${orderId}`;
}

export function findMoomooOrderTradeIndex(
  rows: Array<Record<string, unknown>>,
  accountId: string,
  orderId: string
): number {
  const stableId = makeMoomooTradeId(accountId, orderId);
  return rows.findIndex((row) => {
    const id = String(row.Id || row.id || '');
    if (id === stableId) return true;
    const notes = String(row.Notes || row.notes || '');
    const notedOrderId = notes.match(/\bOrder:\s*([^;\s)]+)/i)?.[1] || '';
    const notedAccountId = notes.match(/\bAccount:\s*([^;\s)]+)/i)?.[1] || '';
    if (id === `moo_${orderId}`) return !notedAccountId || notedAccountId === accountId;
    return Boolean(orderId && notedOrderId === orderId && notedAccountId === accountId);
  });
}

export function calculateMoomooNetTotal(action: string, quantity: number, price: number, fees: number): number {
  const gross = quantity * price;
  return Number((action === 'SELL' ? gross - fees : gross + fees).toFixed(2));
}

export function normalizeMoomooOrder(
  order: Record<string, unknown>,
  accountId: string,
  feeInfo?: { totalFee?: unknown; currency?: unknown; items?: Array<{ type?: unknown; amount?: unknown }> }
): Record<string, unknown> | null {
  const orderId = String(order.order_id || order.orderId || '').trim();
  const ticker = String(order.code || order.symbol || '').replace(/^(US\.|HK\.|MY\.|SG\.|JP\.|AU\.)/i, '').trim().toUpperCase();
  const quantity = asFiniteNumber(order.dealt_qty ?? order.dealtQty ?? order.filled_qty ?? order.filledQty) ?? 0;
  const price = asFiniteNumber(order.dealt_avg_price ?? order.dealtAvgPrice ?? order.avg_price ?? order.avgPrice) ?? 0;
  const rawSide = String(order.side || order.trd_side || order.action || '').toUpperCase();
  const action = rawSide.includes('SELL') ? 'SELL' : rawSide.includes('BUY') ? 'BUY' : '';
  const date = parseMoomooDate(order.dealt_time || order.deal_time || order.updated_time || order.update_time || order.create_time || order.time);
  if (!orderId || !ticker || !action || quantity <= 0 || price <= 0 || !date) return null;

  const feeValue = asFiniteNumber(feeInfo?.totalFee);
  const fallbackFee = asFiniteNumber(order.dealt_fee ?? order.fee ?? order.fees ?? order.total_fee ?? order.commission);
  const fees = Math.abs(feeValue ?? fallbackFee ?? 0);
  const currency = String(order.currency || feeInfo?.currency || 'USD').trim().toUpperCase();
  const feeItems = (feeInfo?.items || [])
    .map((item) => {
      const type = String(item.type || '').trim();
      const amount = asFiniteNumber(item.amount);
      return type && amount !== null ? `${type} ${Math.abs(amount).toFixed(2)}` : '';
    })
    .filter(Boolean);
  const feeNote = feeItems.length > 0 ? `; Fee breakdown: ${feeItems.join(', ')}` : '';
  const feeSyncNote = feeInfo && (feeValue !== null || feeItems.length > 0) ? '; Fee sync: confirmed' : '';
  const accountNote = accountId ? `Account: ${accountId}; ` : '';

  return {
    Id: makeMoomooTradeId(accountId, orderId),
    Date: date,
    Action: action,
    Ticker: ticker,
    'Asset Name': String(order.stock_name || order.name || ticker),
    Quantity: quantity,
    Price: price,
    Fees: fees,
    'Net Total': calculateMoomooNetTotal(action, quantity, price, fees),
    Currency: currency,
    Notes: `Moomoo Auto-Sync (${accountNote}Order: ${orderId}${feeSyncNote}${feeNote})`,
  };
}

export type MoomooMarketCode = 'US' | 'MY' | 'HK' | 'SG' | 'JP' | 'AU' | 'OTHER';

export interface MoomooNormalizedPosition {
  ticker: string;
  yahooSymbol: string;
  name: string;
  market: MoomooMarketCode;
  currency: string;
  side: 'long' | 'short';
  quantity: number;
  avgCost: number;
  currentPrice: number;
  marketValue: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
  change24hPct: number;
}

const MARKET_CURRENCY_MAP: Record<MoomooMarketCode, string> = {
  US: 'USD',
  MY: 'MYR',
  HK: 'HKD',
  SG: 'SGD',
  JP: 'JPY',
  AU: 'AUD',
  OTHER: 'USD',
};

const SEC_MARKET_ENUM_MAP: Record<number, MoomooMarketCode> = {
  1: 'HK',
  2: 'HK',
  11: 'US',
  21: 'SG',
  31: 'JP',
  41: 'AU',
  51: 'MY',
};

function formatHkYahooTicker(rawSymbol: string): string {
  const digits = rawSymbol.replace(/\.HK$/i, '').replace(/^0+/, '');
  const padded = (digits || '0').padStart(4, '0');
  return `${padded}.HK`;
}

export function parseMoomooMarketAndTicker(
  rawCode: unknown,
  options: { rawMarket?: unknown; currency?: unknown } = {}
): {
  ticker: string;
  yahooSymbol: string;
  market: MoomooMarketCode;
  currency: string;
} {
  const cleaned = String(rawCode || '').trim().toUpperCase();
  const explicitCurrency = String(options.currency || '').trim().toUpperCase();
  let market: MoomooMarketCode = 'OTHER';
  let symbol = cleaned;

  const prefixMatch = cleaned.match(/^(US|MY|HK|SG|JP|AU)\.(.+)$/);
  if (prefixMatch) {
    market = prefixMatch[1] as MoomooMarketCode;
    symbol = prefixMatch[2].trim();
  } else if (cleaned.endsWith('.KL')) {
    market = 'MY';
    symbol = cleaned;
  } else if (cleaned.endsWith('.HK')) {
    market = 'HK';
    symbol = formatHkYahooTicker(cleaned);
  } else if (cleaned.endsWith('.SI')) {
    market = 'SG';
    symbol = cleaned;
  } else if (cleaned.endsWith('.T')) {
    market = 'JP';
    symbol = cleaned;
  } else if (cleaned.endsWith('.AX')) {
    market = 'AU';
    symbol = cleaned;
  } else {
    const rawMktStr = String(options.rawMarket || '').trim().toUpperCase();
    const rawMktNum = Number(options.rawMarket);
    if (rawMktStr && ['US', 'MY', 'HK', 'SG', 'JP', 'AU'].includes(rawMktStr)) {
      market = rawMktStr as MoomooMarketCode;
    } else if (Number.isFinite(rawMktNum) && SEC_MARKET_ENUM_MAP[rawMktNum]) {
      market = SEC_MARKET_ENUM_MAP[rawMktNum];
    } else if (explicitCurrency === 'MYR' || /^\d{4}(\.KL)?$/.test(cleaned)) {
      market = 'MY';
    } else if (explicitCurrency === 'HKD' || /^\d{5}$/.test(cleaned)) {
      market = 'HK';
    } else if (explicitCurrency === 'SGD') {
      market = 'SG';
    } else if (explicitCurrency === 'JPY') {
      market = 'JP';
    } else if (explicitCurrency === 'AUD') {
      market = 'AU';
    } else if (/^[A-Z0-9.-]{1,10}$/.test(cleaned)) {
      market = 'US';
    }
  }

  let ticker = symbol;
  let yahooSymbol = symbol;
  if (market === 'MY') {
    const base = symbol.replace(/\.KL$/i, '');
    ticker = `${base}.KL`;
    yahooSymbol = `${base}.KL`;
  } else if (market === 'HK') {
    yahooSymbol = formatHkYahooTicker(symbol);
    ticker = yahooSymbol;
  } else if (market === 'SG') {
    const base = symbol.replace(/\.SI$/i, '');
    ticker = `${base}.SI`;
    yahooSymbol = `${base}.SI`;
  } else if (market === 'JP') {
    const base = symbol.replace(/\.T$/i, '');
    ticker = `${base}.T`;
    yahooSymbol = `${base}.T`;
  } else if (market === 'AU') {
    const base = symbol.replace(/\.AX$/i, '');
    ticker = `${base}.AX`;
    yahooSymbol = `${base}.AX`;
  }

  const currency = explicitCurrency || MARKET_CURRENCY_MAP[market] || 'USD';
  return { ticker, yahooSymbol, market, currency };
}

export function normalizeMoomooPosition(
  rawPosition: Record<string, unknown>,
  accountCurrency?: string
): MoomooNormalizedPosition | null {
  const rawCode = rawPosition.code ?? rawPosition.stock_code ?? rawPosition.symbol ?? rawPosition.ticker;
  if (!rawCode) return null;

  const rawQty = asFiniteNumber(
    rawPosition.qty ?? rawPosition.position_qty ?? rawPosition.holding_qty ?? rawPosition.can_sell_qty
  );
  if (rawQty === null || Math.abs(rawQty) <= 1e-8) return null;

  const rawSide = String(rawPosition.position_side ?? rawPosition.side ?? '').trim().toUpperCase();
  const side: 'long' | 'short' = rawSide.includes('SHORT') || rawQty < 0 ? 'short' : 'long';
  const quantity = Math.abs(rawQty);

  const parsed = parseMoomooMarketAndTicker(rawCode, {
    rawMarket: rawPosition.sec_market ?? rawPosition.market ?? rawPosition.trd_market,
    currency: rawPosition.currency ?? accountCurrency,
  });

  const avgCost = Math.max(
    0,
    asFiniteNumber(
      rawPosition.cost_price ?? rawPosition.diluted_cost_price ?? rawPosition.average_cost ?? rawPosition.avg_cost
    ) ?? 0
  );
  const currentPriceRaw = asFiniteNumber(
    rawPosition.nominal_price ?? rawPosition.current_price ?? rawPosition.market_price ?? rawPosition.price
  );
  const marketValueRaw = asFiniteNumber(
    rawPosition.market_val ?? rawPosition.market_value ?? rawPosition.val
  );

  const currentPrice =
    currentPriceRaw !== null && currentPriceRaw > 0
      ? currentPriceRaw
      : marketValueRaw !== null && Math.abs(marketValueRaw) > 0 && quantity > 0
        ? Math.abs(marketValueRaw) / quantity
        : avgCost;

  const marketValue =
    marketValueRaw !== null && Math.abs(marketValueRaw) > 0
      ? Math.abs(marketValueRaw)
      : quantity * currentPrice;

  const costTotal = avgCost * quantity;
  const plValRaw = asFiniteNumber(rawPosition.pl_val ?? rawPosition.unrealized_pl ?? rawPosition.pnl);
  const unrealizedPnl =
    plValRaw !== null
      ? plValRaw
      : costTotal > 0 && currentPrice > 0
        ? side === 'short'
          ? costTotal - marketValue
          : marketValue - costTotal
        : 0;

  let unrealizedPnlPct = 0;
  if (avgCost > 0 && currentPrice > 0) {
    const rawPct = ((currentPrice - avgCost) / avgCost) * 100;
    unrealizedPnlPct = side === 'short' ? -rawPct : rawPct;
  } else if (costTotal > 0) {
    unrealizedPnlPct = (unrealizedPnl / costTotal) * 100;
  } else {
    const plRatio = asFiniteNumber(rawPosition.pl_ratio ?? rawPosition.pl_ratio_avg_cost);
    if (plRatio !== null) unrealizedPnlPct = plRatio;
  }

  const change24hPct =
    asFiniteNumber(rawPosition.change_rate ?? rawPosition.price_change_percent ?? rawPosition.change_pct) ?? 0;

  return {
    ticker: parsed.ticker,
    yahooSymbol: parsed.yahooSymbol,
    name: String(rawPosition.stock_name || rawPosition.name || parsed.ticker).trim() || parsed.ticker,
    market: parsed.market,
    currency: parsed.currency,
    side,
    quantity,
    avgCost,
    currentPrice,
    marketValue,
    unrealizedPnl,
    unrealizedPnlPct,
    change24hPct,
  };
}

export function deriveMoomooPositionsFromTrades(
  trades: Array<Record<string, unknown>>,
  portfolioRows: Array<Record<string, unknown>> = [],
  options: { includeAllStockTradesIfNoMoomooTag?: boolean } = {}
): MoomooNormalizedPosition[] {
  const isMoomooRow = (row: Record<string, unknown>): boolean => {
    const id = String(row.Id ?? row.id ?? '').trim();
    const notes = String(row.Notes ?? row.notes ?? '');
    return id.startsWith('moo_') || /Moomoo Auto-Sync/i.test(notes);
  };

  const moomooTrades = trades.filter(isMoomooRow);
  const sourceTrades =
    moomooTrades.length > 0
      ? moomooTrades
      : options.includeAllStockTradesIfNoMoomooTag
        ? trades
        : [];

  const liveByTicker = new Map<string, { price: number; name?: string; currency?: string }>();
  for (const row of portfolioRows) {
    const rawTicker = String(row.ticker ?? row.Ticker ?? '').trim().toUpperCase();
    if (!rawTicker) continue;
    const parsed = parseMoomooMarketAndTicker(rawTicker, { currency: row.currency ?? row.Currency });
    const price = asFiniteNumber(row.livePrice ?? row['Live Price'] ?? row.price ?? row.Price) ?? 0;
    const name = String(row.name ?? row['Asset Name'] ?? '').trim();
    const currency = String(row.currency ?? row.Currency ?? '').trim().toUpperCase();
    const entry = { price, name: name || undefined, currency: currency || undefined };
    liveByTicker.set(rawTicker, entry);
    liveByTicker.set(parsed.ticker, entry);
  }

  const sorted = [...sourceTrades].sort((a, b) => {
    const da = String(a.Date ?? a.date ?? '');
    const db = String(b.Date ?? b.date ?? '');
    if (da !== db) return da.localeCompare(db);
    const aa = String(a.Action ?? a.action ?? '').toUpperCase();
    const ab = String(b.Action ?? b.action ?? '').toUpperCase();
    if (aa === 'SELL' && ab !== 'SELL') return 1;
    if (aa !== 'SELL' && ab === 'SELL') return -1;
    return 0;
  });

  const acc = new Map<
    string,
    {
      ticker: string;
      yahooSymbol: string;
      name: string;
      market: MoomooMarketCode;
      currency: string;
      quantity: number;
      totalCost: number;
      lastPrice: number;
    }
  >();

  for (const row of sorted) {
    const rawTicker = row.Ticker ?? row.ticker ?? row.Symbol ?? row.symbol ?? row.code;
    if (!rawTicker) continue;
    const parsed = parseMoomooMarketAndTicker(rawTicker, { currency: row.Currency ?? row.currency });
    const action = String(row.Action ?? row.action ?? row.side ?? 'BUY').trim().toUpperCase();
    const qty = asFiniteNumber(row.Quantity ?? row.quantity ?? row.Qty ?? row.qty) ?? 0;
    const price = asFiniteNumber(row.Price ?? row.price) ?? 0;
    const fees = Math.abs(asFiniteNumber(row.Fees ?? row.fees) ?? 0);
    const netTotal = asFiniteNumber(row['Net Total'] ?? row.NetTotal ?? row.net_total);
    if (qty <= 0) continue;

    let entry = acc.get(parsed.ticker);
    if (!entry) {
      entry = {
        ticker: parsed.ticker,
        yahooSymbol: parsed.yahooSymbol,
        name: String(row['Asset Name'] ?? row.AssetName ?? row.name ?? parsed.ticker).trim() || parsed.ticker,
        market: parsed.market,
        currency: parsed.currency,
        quantity: 0,
        totalCost: 0,
        lastPrice: price,
      };
      acc.set(parsed.ticker, entry);
    }

    const rowName = String(row['Asset Name'] ?? row.AssetName ?? row.name ?? '').trim();
    if (rowName && rowName !== parsed.ticker) entry.name = rowName;
    if (price > 0) entry.lastPrice = price;

    const notes = String(row.Notes ?? row.notes ?? '').toLowerCase();
    const isReinvest = action === 'REINVEST' || (action === 'DIVIDEND' && (notes.includes('reinvest') || notes.includes('drip')));
    if (action === 'BUY' || isReinvest) {
      const cost = netTotal !== null && netTotal > 0 ? netTotal : qty * price + fees;
      entry.quantity += qty;
      entry.totalCost += cost;
    } else if (action === 'SELL') {
      if (entry.quantity > 0) {
        const avg = entry.totalCost / entry.quantity;
        const soldQty = Math.min(entry.quantity, qty);
        entry.quantity = Math.max(0, entry.quantity - soldQty);
        entry.totalCost = Math.max(0, entry.totalCost - soldQty * avg);
      }
    }
  }

  const out: MoomooNormalizedPosition[] = [];
  for (const entry of acc.values()) {
    if (entry.quantity <= 1e-8) continue;
    const liveInfo = liveByTicker.get(entry.ticker);
    const currentPrice = (liveInfo?.price && liveInfo.price > 0 ? liveInfo.price : entry.lastPrice) || 0;
    const avgCost = entry.quantity > 0 ? entry.totalCost / entry.quantity : 0;
    const marketValue = entry.quantity * currentPrice;
    const unrealizedPnl = marketValue - entry.totalCost;
    const unrealizedPnlPct = entry.totalCost > 0 ? (unrealizedPnl / entry.totalCost) * 100 : 0;

    out.push({
      ticker: entry.ticker,
      yahooSymbol: entry.yahooSymbol,
      name: liveInfo?.name || entry.name,
      market: entry.market,
      currency: liveInfo?.currency || entry.currency,
      side: 'long',
      quantity: entry.quantity,
      avgCost,
      currentPrice,
      marketValue,
      unrealizedPnl,
      unrealizedPnlPct,
      change24hPct: 0,
    });
  }

  out.sort((a, b) => b.marketValue - a.marketValue);
  return out;
}


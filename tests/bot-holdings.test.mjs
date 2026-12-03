import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildBotHoldingsResponse,
  extractBotTokenFromHeaders,
  inspectBotRequestUrlSafety,
  mapBinanceHoldingsToBotRaw,
  mapMoomooPositionsToBotRaw,
  resolvePrivacyMode,
  verifyBotTokenValue,
} from '../src/lib/bot-holdings-core.ts';
import {
  deriveMoomooPositionsFromTrades,
  normalizeMoomooPosition,
  parseMoomooMarketAndTicker,
} from '../src/lib/moomoo-sync.ts';

test('URL safety check blocks sensitive token/key query parameters', () => {
  assert.deepEqual(
    inspectBotRequestUrlSafety('https://example.com/api/bot/holdings?privacy=strict&includeNews=1'),
    { safe: true, leakedParams: [] }
  );

  const badQuery = inspectBotRequestUrlSafety('https://example.com/api/bot/holdings?token=abc&apiKey=xyz');
  assert.equal(badQuery.safe, false);
  assert.ok(badQuery.leakedParams.includes('token'));
  assert.ok(badQuery.leakedParams.includes('apiKey'));

  const badHash = inspectBotRequestUrlSafety('https://example.com/api/bot/holdings#secret=123');
  assert.equal(badHash.safe, false);
  assert.ok(badHash.leakedParams.includes('secret'));
});

test('header token extraction and timing-safe verification fail closed', () => {
  assert.equal(
    extractBotTokenFromHeaders({ Authorization: 'Bearer my_secret_token_123' }),
    'my_secret_token_123'
  );
  assert.equal(
    extractBotTokenFromHeaders(new Headers({ 'x-bot-token': 'bot_tok_456' })),
    'bot_tok_456'
  );

  assert.deepEqual(verifyBotTokenValue('anything', [undefined, '']), {
    configured: false,
    valid: false,
  });
  assert.deepEqual(verifyBotTokenValue('', ['real-secret-token']), {
    configured: true,
    valid: false,
  });
  assert.deepEqual(verifyBotTokenValue('wrong-token', ['real-secret-token']), {
    configured: true,
    valid: false,
  });
  assert.deepEqual(verifyBotTokenValue('real-secret-token', ['', 'real-secret-token']), {
    configured: true,
    valid: true,
  });
});

test('resolvePrivacyMode defaults to strict and enforces BOT_STRICT_PRIVACY_ONLY', () => {
  assert.equal(resolvePrivacyMode(undefined, undefined), 'strict');
  assert.equal(resolvePrivacyMode('strict', undefined), 'strict');
  assert.equal(resolvePrivacyMode('standard', undefined), 'standard');
  assert.equal(resolvePrivacyMode('standard', 'true'), 'strict');
  assert.equal(resolvePrivacyMode('full', true), 'strict');
});

test('Moomoo market/ticker parser and position normalizer handle US, MY, HK, and SG positions', () => {
  assert.deepEqual(parseMoomooMarketAndTicker('US.NVDA'), {
    ticker: 'NVDA',
    yahooSymbol: 'NVDA',
    market: 'US',
    currency: 'USD',
  });
  assert.deepEqual(parseMoomooMarketAndTicker('MY.1155'), {
    ticker: '1155.KL',
    yahooSymbol: '1155.KL',
    market: 'MY',
    currency: 'MYR',
  });
  assert.deepEqual(parseMoomooMarketAndTicker('HK.00700'), {
    ticker: '0700.HK',
    yahooSymbol: '0700.HK',
    market: 'HK',
    currency: 'HKD',
  });

  const pos = normalizeMoomooPosition(
    {
      account_id: '281756476993717634',
      position_id: '9999999999999',
      code: 'US.NVDA',
      stock_name: 'NVIDIA Corp',
      qty: '10',
      cost_price: '100',
      nominal_price: '140',
      market_val: '1400',
      pl_val: '400',
      currency: 'USD',
    },
    'USD'
  );

  assert.ok(pos);
  assert.equal(pos.ticker, 'NVDA');
  assert.equal(pos.quantity, 10);
  assert.equal(pos.marketValue, 1400);
  assert.equal(pos.unrealizedPnlPct, 40);
  assert.equal('account_id' in pos, false);
});

test('deriveMoomooPositionsFromTrades reconstructs open Moomoo positions from synced trades', () => {
  const trades = [
    {
      Id: 'moo_acc1_ord1',
      Date: '2026-01-10',
      Action: 'BUY',
      Ticker: 'NVDA',
      'Asset Name': 'NVIDIA Corp',
      Quantity: 10,
      Price: 100,
      Fees: 2,
      'Net Total': 1002,
      Currency: 'USD',
      Notes: 'Moomoo Auto-Sync (Account: acc1; Order: ord1)',
    },
    {
      Id: 'moo_acc1_ord2',
      Date: '2026-02-01',
      Action: 'SELL',
      Ticker: 'NVDA',
      'Asset Name': 'NVIDIA Corp',
      Quantity: 4,
      Price: 120,
      Fees: 2,
      'Net Total': 478,
      Currency: 'USD',
      Notes: 'Moomoo Auto-Sync (Account: acc1; Order: ord2)',
    },
    {
      Id: 'manual_1',
      Date: '2026-02-05',
      Action: 'BUY',
      Ticker: 'AAPL',
      Quantity: 5,
      Price: 200,
      Fees: 0,
      'Net Total': 1000,
      Currency: 'USD',
      Notes: 'Manual buy',
    },
  ];

  const portfolioRows = [{ ticker: 'NVDA', livePrice: 150, currency: 'USD', name: 'NVIDIA Corp' }];
  const positions = deriveMoomooPositionsFromTrades(trades, portfolioRows);
  assert.equal(positions.length, 1);
  assert.equal(positions[0].ticker, 'NVDA');
  assert.equal(positions[0].quantity, 6);
  assert.equal(positions[0].currentPrice, 150);
  assert.equal(positions[0].marketValue, 900);
});

test('strict privacy mode aggregates Binance + Moomoo weights without leaking amounts or PII', () => {
  const binanceSummaries = [
    {
      asset: 'BTC',
      assetKind: 'Crypto',
      isStablecoin: false,
      spotQty: 0.05,
      fundingQty: 0,
      equityQty: 0,
      lockedQty: 0,
      totalQty: 0.05,
      livePriceUsd: 80000,
      change24hPct: 2.5,
      marketValueUsd: 4000,
      marketValueMyr: 16800,
      avgCostFifoUsd: 60000,
      avgCostWeightedUsd: 60000,
      totalCostFifoUsd: 3000,
      totalCostWeightedUsd: 3000,
      unrealizedPnlFifoUsd: 1000,
      unrealizedPnlWeightedUsd: 1000,
      unrealizedPctFifo: 33.33,
      unrealizedPctWeighted: 33.33,
      realizedPnlFifoUsd: 0,
      realizedPnlWeightedUsd: 0,
      totalFeesUsd: 5,
      tradesCount: 1,
      closedTradesCount: 0,
      untrackedQty: 0,
      status: 'active',
    },
    {
      asset: 'USDT',
      assetKind: 'Crypto',
      isStablecoin: true,
      spotQty: 1000,
      fundingQty: 0,
      equityQty: 0,
      lockedQty: 0,
      totalQty: 1000,
      livePriceUsd: 1,
      change24hPct: 0,
      marketValueUsd: 1000,
      marketValueMyr: 4200,
      avgCostFifoUsd: 1,
      avgCostWeightedUsd: 1,
      totalCostFifoUsd: 1000,
      totalCostWeightedUsd: 1000,
      unrealizedPnlFifoUsd: 0,
      unrealizedPnlWeightedUsd: 0,
      unrealizedPctFifo: 0,
      unrealizedPctWeighted: 0,
      realizedPnlFifoUsd: 0,
      realizedPnlWeightedUsd: 0,
      totalFeesUsd: 0,
      tradesCount: 0,
      closedTradesCount: 0,
      untrackedQty: 0,
      status: 'stablecoin',
    },
  ];

  const moomooPos = normalizeMoomooPosition({
    account_id: 'secret-moomoo-id',
    code: 'US.NVDA',
    stock_name: 'NVIDIA Corp',
    qty: 25,
    cost_price: 100,
    nominal_price: 200,
    market_val: 5000,
    pl_val: 2500,
    currency: 'USD',
  });
  assert.ok(moomooPos);

  const rates = { MYR: 1, USD: 4.2 };
  const strictPayload = buildBotHoldingsResponse({
    binanceHoldings: mapBinanceHoldingsToBotRaw(binanceSummaries, 4.2),
    moomooHoldings: mapMoomooPositionsToBotRaw([moomooPos], rates),
    binanceStatus: { status: 'live', warnings: [] },
    moomooStatus: { status: 'live', warnings: [] },
    usdToMyr: 4.2,
    privacyMode: 'strict',
    newsBySymbol: {
      NVDA: [
        {
          title: 'NVIDIA announces new AI chip architecture',
          publisher: 'Reuters',
          publishedAt: '2026-12-03T12:00:00.000Z',
          link: 'https://example.com/nvda-news',
          relatedTickers: ['NVDA'],
        },
      ],
    },
  });

  assert.equal(strictPayload.privacyMode, 'strict');
  assert.equal(strictPayload.totals.netWorthRedacted, true);
  assert.equal(strictPayload.totals.totalValueUsd, undefined);
  assert.equal(strictPayload.totals.totalValueMyr, undefined);
  assert.deepEqual(strictPayload.exposure.byPlatformPct, { binance: 50, moomoo: 50 });

  assert.equal(strictPayload.holdings.length, 3);
  assert.equal(strictPayload.holdings[0].ticker, 'NVDA');
  assert.equal(strictPayload.holdings[0].weightPct, 50);
  assert.equal(strictPayload.holdings[0].exposureTier, 'core');
  assert.equal(strictPayload.holdings[0].unrealizedPnlPct, 100);
  assert.equal(strictPayload.holdings[0].news?.length, 1);

  // Strict privacy: no quantities, values, cost basis, or account IDs anywhere in payload
  const serialized = JSON.stringify(strictPayload);
  assert.equal(serialized.includes('secret-moomoo-id'), false);
  assert.equal('quantity' in strictPayload.holdings[0], false);
  assert.equal('marketValueUsd' in strictPayload.holdings[0], false);
  assert.equal('avgCost' in strictPayload.holdings[0], false);

  // Standard mode includes amounts when requested, while still stripping PII
  const standardPayload = buildBotHoldingsResponse({
    binanceHoldings: mapBinanceHoldingsToBotRaw(binanceSummaries, 4.2),
    moomooHoldings: mapMoomooPositionsToBotRaw([moomooPos], rates),
    binanceStatus: { status: 'live', warnings: [] },
    moomooStatus: { status: 'live', warnings: [] },
    usdToMyr: 4.2,
    privacyMode: 'standard',
    includeStablecoins: false,
  });

  assert.equal(standardPayload.privacyMode, 'standard');
  assert.equal(standardPayload.totals.netWorthRedacted, false);
  assert.equal(standardPayload.totals.totalValueUsd, 9000);
  assert.equal(standardPayload.holdings.length, 2);
  assert.equal(standardPayload.holdings[0].marketValueUsd, 5000);
  assert.equal(standardPayload.holdings[0].quantity, 25);
  assert.equal(JSON.stringify(standardPayload).includes('secret-moomoo-id'), false);
});

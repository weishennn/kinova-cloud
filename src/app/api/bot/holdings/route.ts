import { NextRequest, NextResponse } from 'next/server';
import {
  extractBotTokenFromHeaders,
  inspectBotRequestUrlSafety,
  resolvePrivacyMode,
  verifyBotTokenValue,
} from '@/lib/bot-holdings-core';
import { loadBotHoldingsPayload } from '@/lib/bot-holdings';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const PRIVATE_RESPONSE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
};

function parseBooleanFlag(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  const normalized = String(value ?? '').trim().toLowerCase();
  if (!normalized) return fallback;
  if (normalized === '1' || normalized === 'true' || normalized === 'yes') return true;
  if (normalized === '0' || normalized === 'false' || normalized === 'no') return false;
  return fallback;
}

function parseNonNegativeNumber(value: unknown, fallback: number): number {
  if (value === null || value === undefined || String(value).trim() === '') return fallback;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

function parseSourceFilter(value: unknown): 'all' | 'binance' | 'moomoo' {
  const normalized = String(value ?? '').trim().toLowerCase();
  if (normalized === 'binance' || normalized === 'moomoo') return normalized;
  return 'all';
}

async function handleBotHoldingsRequest(
  req: NextRequest,
  bodyParams: Record<string, unknown> = {}
): Promise<NextResponse> {
  try {
    const urlSafety = inspectBotRequestUrlSafety(req.url);
    if (!urlSafety.safe) {
      return NextResponse.json(
        {
          success: false,
          error: `Privacy violation: do not pass sensitive credentials (${urlSafety.leakedParams.join(', ')}) in URL query parameters. Pass the token in Authorization: Bearer <token> or x-bot-token header.`,
        },
        { status: 400, headers: PRIVATE_RESPONSE_HEADERS }
      );
    }

    const token = extractBotTokenFromHeaders(req.headers);
    const auth = verifyBotTokenValue(token, [
      process.env.BOT_HOLDINGS_TOKEN,
      process.env.CASHFLOW_PROXY_TOKEN,
      process.env.KINOVA_SHORTCUT_TOKEN,
    ]);

    if (!auth.configured) {
      return NextResponse.json(
        {
          success: false,
          error: 'Bot holdings API token is not configured. Set BOT_HOLDINGS_TOKEN (or CASHFLOW_PROXY_TOKEN) in server environment.',
        },
        { status: 503, headers: PRIVATE_RESPONSE_HEADERS }
      );
    }

    if (!auth.valid) {
      return NextResponse.json(
        {
          success: false,
          error: 'Unauthorized. Provide a valid token in Authorization: Bearer <token> or x-bot-token header.',
        },
        { status: 401, headers: PRIVATE_RESPONSE_HEADERS }
      );
    }

    const sp = req.nextUrl.searchParams;
    const requestedPrivacy = String(bodyParams.privacy ?? sp.get('privacy') ?? 'strict');
    const privacyMode = resolvePrivacyMode(requestedPrivacy, process.env.BOT_STRICT_PRIVACY_ONLY);
    const sourceFilter = parseSourceFilter(bodyParams.source ?? sp.get('source'));
    const includeNews = parseBooleanFlag(bodyParams.includeNews ?? sp.get('includeNews'), false);
    const includeStablecoins = parseBooleanFlag(
      bodyParams.includeStablecoins ?? sp.get('includeStablecoins'),
      true
    );
    const minValueUsd = parseNonNegativeNumber(bodyParams.minValueUsd ?? sp.get('minValueUsd'), 1);
    const minWeightPct = parseNonNegativeNumber(bodyParams.minWeightPct ?? sp.get('minWeightPct'), 0);
    const fresh = parseBooleanFlag(bodyParams.fresh ?? sp.get('fresh'), false);

    const payload = await loadBotHoldingsPayload({
      privacyMode,
      sourceFilter,
      includeNews,
      includeStablecoins,
      minValueUsd,
      minWeightPct,
      fresh,
    });

    return NextResponse.json(payload, {
      status: 200,
      headers: PRIVATE_RESPONSE_HEADERS,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load bot holdings.';
    return NextResponse.json(
      { success: false, error: message },
      { status: 500, headers: PRIVATE_RESPONSE_HEADERS }
    );
  }
}

export async function GET(req: NextRequest) {
  return handleBotHoldingsRequest(req);
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown> = {};
  try {
    const parsed = await req.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      body = parsed as Record<string, unknown>;
    }
  } catch {
    // Empty or non-JSON body defaults to query parameters
  }
  return handleBotHoldingsRequest(req, body);
}

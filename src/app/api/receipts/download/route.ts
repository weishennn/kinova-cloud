import { NextRequest, NextResponse } from 'next/server';
import { getValidGoogleSession, setSessionCookie } from '@/lib/google-auth';
import { isUserBlocked } from '@/lib/admin-registry';

const DRIVE_FILE_ID_REGEX = /^[a-zA-Z0-9_-]{10,128}$/;
const FETCH_TIMEOUT_MS = 25000;

function hasValidAdminProxyToken(req: NextRequest): boolean {
  const provided = (req.headers.get('x-cashflow-proxy-token') || '').trim();
  const expected = (process.env.CASHFLOW_PROXY_TOKEN || '').trim();
  return Boolean(provided && expected && provided === expected);
}

function sanitizeDownloadFilename(raw: string | null): string {
  const cleaned = String(raw || 'receipt')
    .replace(/[\r\n"\\/:*?<>|]+/g, '_')
    .trim();
  return cleaned || 'receipt';
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      cache: 'no-store',
    });
  } finally {
    clearTimeout(timer);
  }
}

function isHtmlResponse(res: Response): boolean {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  return ct.includes('text/html');
}

export async function GET(req: NextRequest) {
  const fileId = (req.nextUrl.searchParams.get('fileId') || '').trim();
  if (!DRIVE_FILE_ID_REGEX.test(fileId)) {
    return NextResponse.json(
      { success: false, message: 'Invalid Google Drive fileId.' },
      { status: 400 }
    );
  }

  const { session, refreshed } = await getValidGoogleSession(req);
  if (session) {
    const blocked = await isUserBlocked(session.email);
    if (blocked) {
      return NextResponse.json(
        { success: false, blocked: true, message: 'Your account access has been restricted by the administrator.' },
        { status: 403 }
      );
    }
  } else if (!hasValidAdminProxyToken(req)) {
    return NextResponse.json(
      { success: false, unauthenticated: true, message: 'Please sign in with your Google Account first.' },
      { status: 401 }
    );
  }

  let fileBytes: ArrayBuffer | null = null;
  let mimeType = 'application/octet-stream';
  let lastStatus = 502;
  let lastError = 'Unable to download receipt from Google Drive.';

  // 1. Authenticated Google Drive v3 API (works for both private and shared OAuth-uploaded files)
  if (session?.accessToken) {
    try {
      const driveRes = await fetchWithTimeout(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${session.accessToken}`,
          },
        }
      );

      if (driveRes.ok && !isHtmlResponse(driveRes)) {
        fileBytes = await driveRes.arrayBuffer();
        mimeType = driveRes.headers.get('content-type') || 'application/octet-stream';
      } else {
        lastStatus = driveRes.status || 502;
        if (driveRes.status !== 403 && driveRes.status !== 404) {
          lastError = `Google Drive API returned HTTP ${driveRes.status}`;
        }
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  // 2. Fallback for shared files (e.g. admin Apps Script files not created by OAuth app's drive.file scope)
  if (!fileBytes) {
    const fallbackUrls = [
      `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`,
      `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`,
    ];

    for (const url of fallbackUrls) {
      try {
        const res = await fetchWithTimeout(url, {
          method: 'GET',
          redirect: 'follow',
        });

        if (res.ok && !isHtmlResponse(res)) {
          fileBytes = await res.arrayBuffer();
          mimeType = res.headers.get('content-type') || 'application/octet-stream';
          break;
        }
        lastStatus = res.status || 404;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }
  }

  if (!fileBytes || fileBytes.byteLength === 0) {
    const status = lastStatus === 404 ? 404 : lastStatus === 403 ? 403 : 502;
    const errRes = NextResponse.json(
      { success: false, message: lastError },
      { status }
    );
    if (session && refreshed) {
      setSessionCookie(errRes, session);
    }
    return errRes;
  }

  const requestedName = sanitizeDownloadFilename(req.nextUrl.searchParams.get('filename'));
  const asciiFallback = requestedName.replace(/[^\x20-\x7e]/g, '_') || 'receipt';
  const encodedUtf8 = encodeURIComponent(requestedName);

  const response = new NextResponse(fileBytes, {
    status: 200,
    headers: {
      'Content-Type': mimeType,
      'X-Receipt-Mime-Type': mimeType,
      'Content-Disposition': `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8}`,
      'Cache-Control': 'private, no-store',
    },
  });

  if (session && refreshed) {
    setSessionCookie(response, session);
  }

  return response;
}

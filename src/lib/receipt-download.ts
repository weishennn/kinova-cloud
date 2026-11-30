import { buildZipArchive } from './zip-builder.ts';

export interface ReceiptDownloadItem {
  id?: string;
  url: string;
  filename: string;
}

export interface FetchedReceiptFile {
  id?: string;
  url: string;
  filename: string;
  data: Uint8Array;
  mimeType: string;
}

export interface FailedReceiptItem {
  id?: string;
  url: string;
  filename: string;
  error: string;
}

export interface BatchDownloadResult {
  total: number;
  succeededCount: number;
  failedCount: number;
  mode: 'single' | 'zip' | 'none';
  zipFilename?: string;
  singleFilename?: string;
  failedItems: FailedReceiptItem[];
}

export interface FetchReceiptDeps {
  fetchImpl?: typeof fetch;
  proxyHeaders?: Record<string, string>;
}

export interface BatchDownloadOptions extends FetchReceiptDeps {
  onProgress?: (current: number, total: number) => void;
  concurrency?: number;
  zipFilename?: string;
  forceZip?: boolean;
  triggerDownload?: (blob: Blob, filename: string) => void;
}

/**
 * Extracts Google Drive file ID from common Drive sharing/view/download URLs.
 */
export function extractDriveFileId(url: string): string | null {
  if (!url) return null;
  const match =
    url.match(/\/d\/([a-zA-Z0-9_-]+)/) ||
    url.match(/(?:^|[?&])id=([a-zA-Z0-9_-]+)/);
  return match ? match[1] : null;
}

export function extensionForMimeType(mimeType: string | null | undefined): string | null {
  if (!mimeType) return null;
  const base = mimeType.split(';')[0].trim().toLowerCase();
  switch (base) {
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/gif':
      return 'gif';
    case 'image/heic':
      return 'heic';
    case 'image/heif':
      return 'heif';
    case 'image/bmp':
      return 'bmp';
    case 'image/svg+xml':
      return 'svg';
    case 'application/pdf':
      return 'pdf';
    default:
      return null;
  }
}

export function resolveFilenameWithMimeType(
  desiredFilename: string,
  mimeType: string | null | undefined
): string {
  const cleanName = String(desiredFilename || 'receipt.jpg').trim() || 'receipt.jpg';
  const ext = extensionForMimeType(mimeType);
  if (!ext) return cleanName;

  const dotIdx = cleanName.lastIndexOf('.');
  if (dotIdx <= 0) {
    return `${cleanName}.${ext}`;
  }
  const stem = cleanName.slice(0, dotIdx);
  return `${stem}.${ext}`;
}

export function decodeDataUrl(dataUrl: string): { bytes: Uint8Array; mimeType: string } | null {
  if (!dataUrl || !dataUrl.startsWith('data:')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return null;

  const header = dataUrl.slice(5, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  const parts = header.split(';').filter(Boolean);
  const isBase64 = parts.some((part) => part.toLowerCase() === 'base64');
  const mimePart = parts.find((part) => part.includes('/'));
  const mimeType = mimePart || 'application/octet-stream';

  try {
    if (isBase64) {
      const cleanedBase64 = payload.replace(/\s+/g, '');
      if (typeof atob === 'function') {
        const binary = atob(cleanedBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        return { bytes, mimeType };
      }
      return { bytes: new Uint8Array(Buffer.from(cleanedBase64, 'base64')), mimeType };
    }

    const decodedText = decodeURIComponent(payload);
    return { bytes: new TextEncoder().encode(decodedText), mimeType };
  } catch {
    return null;
  }
}

export async function fetchReceiptBytes(
  item: ReceiptDownloadItem,
  deps: FetchReceiptDeps = {}
): Promise<FetchedReceiptFile> {
  const url = String(item.url || '').trim();
  if (!url) {
    throw new Error('Missing receipt URL');
  }

  if (url.startsWith('data:')) {
    const decoded = decodeDataUrl(url);
    if (!decoded || decoded.bytes.byteLength === 0) {
      throw new Error('Invalid embedded receipt data URL');
    }
    return {
      id: item.id,
      url,
      filename: resolveFilenameWithMimeType(item.filename, decoded.mimeType),
      data: decoded.bytes,
      mimeType: decoded.mimeType,
    };
  }

  const fetchImpl = deps.fetchImpl || fetch;
  const fileId = extractDriveFileId(url);
  const isDriveUrl = Boolean(fileId);
  const targetUrl = fileId
    ? `/api/receipts/download?fileId=${encodeURIComponent(fileId)}&filename=${encodeURIComponent(item.filename)}`
    : url;

  const init: RequestInit = isDriveUrl
    ? {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: deps.proxyHeaders,
      }
    : {
        method: 'GET',
      };

  const response = await fetchImpl(targetUrl, init);
  if (!response.ok) {
    let reason = `HTTP ${response.status}`;
    try {
      const errJson = await response.json();
      if (errJson?.message) {
        reason = String(errJson.message);
      }
    } catch {
      // Ignore non-JSON error body
    }
    throw new Error(reason);
  }

  const mimeType =
    response.headers.get('x-receipt-mime-type') ||
    response.headers.get('content-type') ||
    'application/octet-stream';

  if (mimeType.toLowerCase().includes('text/html')) {
    throw new Error('Drive returned an HTML page instead of a receipt file');
  }

  const buf = await response.arrayBuffer();
  const bytes = new Uint8Array(buf);
  if (bytes.byteLength === 0) {
    throw new Error('Receipt file is empty');
  }

  return {
    id: item.id,
    url,
    filename: resolveFilenameWithMimeType(item.filename, mimeType),
    data: bytes,
    mimeType,
  };
}

export async function collectReceiptFiles(
  items: ReceiptDownloadItem[],
  options: Pick<BatchDownloadOptions, 'onProgress' | 'concurrency' | 'fetchImpl' | 'proxyHeaders'> = {}
): Promise<{ succeeded: FetchedReceiptFile[]; failed: FailedReceiptItem[] }> {
  const total = items.length;
  if (total === 0) {
    return { succeeded: [], failed: [] };
  }

  const concurrency = Math.max(1, Math.min(options.concurrency ?? 3, 6));
  const results: Array<{ ok: true; file: FetchedReceiptFile } | { ok: false; err: FailedReceiptItem }> =
    new Array(total);

  let nextIndex = 0;
  let completed = 0;

  async function worker() {
    while (true) {
      const idx = nextIndex;
      nextIndex++;
      if (idx >= total) return;

      const item = items[idx];
      try {
        const file = await fetchReceiptBytes(item, {
          fetchImpl: options.fetchImpl,
          proxyHeaders: options.proxyHeaders,
        });
        results[idx] = { ok: true, file };
      } catch (err) {
        results[idx] = {
          ok: false,
          err: {
            id: item.id,
            url: item.url,
            filename: item.filename,
            error: err instanceof Error ? err.message : String(err),
          },
        };
      } finally {
        completed++;
        options.onProgress?.(completed, total);
      }
    }
  }

  const workerCount = Math.min(concurrency, total);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const succeeded: FetchedReceiptFile[] = [];
  const failed: FailedReceiptItem[] = [];
  for (const entry of results) {
    if (entry.ok) {
      succeeded.push(entry.file);
    } else {
      failed.push(entry.err);
    }
  }

  return { succeeded, failed };
}

export function triggerBrowserBlobDownload(blob: Blob, filename: string): void {
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
}

export function buildDefaultBatchZipFilename(now = new Date()): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `Kinova_Receipts_${yyyy}-${mm}-${dd}.zip`;
}

/**
 * Downloads all selected receipts reliably in one shot:
 * - Single receipt: downloads the file directly with its resolved claim filename
 * - Multiple receipts: fetches all receipts via same-origin proxy (no CORS/popup blocking)
 *   and bundles them into a single .zip archive downloaded in one shot
 */
export async function downloadReceiptBatchArchive(
  items: ReceiptDownloadItem[],
  options: BatchDownloadOptions = {}
): Promise<BatchDownloadResult> {
  const total = items.length;
  if (total === 0) {
    return {
      total: 0,
      succeededCount: 0,
      failedCount: 0,
      mode: 'none',
      failedItems: [],
    };
  }

  const { succeeded, failed } = await collectReceiptFiles(items, options);
  const trigger = options.triggerDownload || triggerBrowserBlobDownload;

  if (succeeded.length === 0) {
    const firstError = failed[0]?.error || 'Unable to download receipts';
    throw new Error(firstError);
  }

  if (total === 1 && !options.forceZip) {
    const only = succeeded[0];
    const copy = new Uint8Array(only.data.byteLength);
    copy.set(only.data);
    const blob = new Blob([copy.buffer], { type: only.mimeType || 'application/octet-stream' });
    trigger(blob, only.filename);
    return {
      total,
      succeededCount: 1,
      failedCount: 0,
      mode: 'single',
      singleFilename: only.filename,
      failedItems: [],
    };
  }

  const zipBytes = buildZipArchive(
    succeeded.map((file) => ({
      name: file.filename,
      data: file.data,
    }))
  );
  const zipCopy = new Uint8Array(zipBytes.byteLength);
  zipCopy.set(zipBytes);
  const zipBlob = new Blob([zipCopy.buffer], { type: 'application/zip' });
  const zipFilename = options.zipFilename || buildDefaultBatchZipFilename();

  trigger(zipBlob, zipFilename);

  return {
    total,
    succeededCount: succeeded.length,
    failedCount: failed.length,
    mode: 'zip',
    zipFilename,
    failedItems: failed,
  };
}

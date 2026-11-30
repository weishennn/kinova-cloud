/**
 * Helper utilities for formatting, downloading, and managing receipts in Google Drive for allowance and expense claims.
 */

import { toast } from 'sonner';
import { driveApi, getServerProxyToken } from './sheets-api';
import { getLocalDateString } from './date-helper';
import {
  extractDriveFileId as extractDriveIdFromUrl,
  fetchReceiptBytes,
  triggerBrowserBlobDownload,
  downloadReceiptBatchArchive,
  type ReceiptDownloadItem,
  type BatchDownloadResult,
  type BatchDownloadOptions,
} from './receipt-download';

export type { ReceiptDownloadItem, BatchDownloadResult, BatchDownloadOptions };

export function formatClaimFileName(
  date: string,
  category: string,
  amount: number,
  description: string,
  originalName?: string
): string {
  const cleanDate = date || getLocalDateString();
  const cleanCat = (category || 'Expense').replace(/[^a-zA-Z0-9]/g, '');
  const cleanDesc = (description || category || 'Receipt')
    .replace(/[^a-zA-Z0-9_\u4e00-\u9fa5]/g, '_')
    .substring(0, 25);
  const formattedAmt = `RM${amount.toFixed(2)}`;

  let ext = 'jpg';
  if (originalName && originalName.toLowerCase().endsWith('.pdf')) {
    ext = 'pdf';
  }

  return `CLAIM_${cleanDate}_${cleanCat}_${formattedAmt}_${cleanDesc}.${ext}`;
}

/**
 * Extracts Google Drive file ID from various Drive URL formats.
 */
export function extractDriveFileId(url: string): string | null {
  return extractDriveIdFromUrl(url);
}

/**
 * Resolves a direct, high-speed image thumbnail URL for Google Drive files and images.
 */
export function getReceiptThumbnailUrl(url: string, size: number = 800): string {
  if (!url) return '';
  if (url.startsWith('data:') || url.startsWith('blob:')) {
    return url;
  }
  const fileId = extractDriveFileId(url);
  if (fileId) {
    return `https://drive.google.com/thumbnail?id=${fileId}&sz=w${size}`;
  }
  return url;
}

function getOptionalProxyHeaders(): Record<string, string> | undefined {
  const token = getServerProxyToken();
  return token ? { 'x-cashflow-proxy-token': token } : undefined;
}

/**
 * Downloads a single receipt file directly with the standardized claim file name.
 */
export async function downloadReceiptFile(url: string, desiredFilename: string): Promise<boolean> {
  if (!url) return false;

  try {
    const file = await fetchReceiptBytes(
      { url, filename: desiredFilename },
      { proxyHeaders: getOptionalProxyHeaders() }
    );
    const copy = new Uint8Array(file.data.byteLength);
    copy.set(file.data);
    const blob = new Blob([copy.buffer], { type: file.mimeType || 'application/octet-stream' });
    triggerBrowserBlobDownload(blob, file.filename);
    return true;
  } catch (err) {
    console.error('Download error:', err);
    const isDrive = Boolean(extractDriveFileId(url));
    if (!isDrive) {
      // Non-Drive external URL may block fetch via CORS; fall back to opening directly.
      window.open(url, '_blank', 'noopener,noreferrer');
      return true;
    }
    const message = err instanceof Error ? err.message : 'Unable to download receipt';
    toast.error(`Download failed: ${message}`);
    return false;
  }
}

/**
 * Downloads a batch of receipts in one shot (bundled as a single ZIP archive when multiple receipts are selected).
 */
export async function downloadReceiptBatch(
  items: ReceiptDownloadItem[],
  onProgress?: (current: number, total: number) => void,
  options?: Omit<BatchDownloadOptions, 'onProgress' | 'proxyHeaders'>
): Promise<BatchDownloadResult> {
  return downloadReceiptBatchArchive(items, {
    ...options,
    onProgress,
    proxyHeaders: getOptionalProxyHeaders(),
  });
}

/**
 * Deletes a receipt file from Google Drive via fileId or Drive URL.
 */
export async function deleteDriveReceipt(urlOrFileId: string): Promise<boolean> {
  if (!urlOrFileId) return false;
  const fileId = urlOrFileId.includes('/') || urlOrFileId.includes('?') || urlOrFileId.includes('.')
    ? extractDriveFileId(urlOrFileId)
    : urlOrFileId;

  if (!fileId) return false;

  try {
    const res = await driveApi.deleteFile(fileId);
    return Boolean(res?.success);
  } catch (err) {
    console.error('Error deleting file from Google Drive:', err);
    return false;
  }
}

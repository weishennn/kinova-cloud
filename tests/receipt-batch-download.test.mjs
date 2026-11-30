import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  crc32,
  buildZipArchive,
  dedupeZipEntryNames,
} from '../src/lib/zip-builder.ts';
import {
  extractDriveFileId,
  decodeDataUrl,
  resolveFilenameWithMimeType,
  fetchReceiptBytes,
  downloadReceiptBatchArchive,
} from '../src/lib/receipt-download.ts';

function parseStoredZip(zipBytes) {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const decoder = new TextDecoder();
  const entries = [];
  let offset = 0;

  while (offset + 4 <= zipBytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break;

    const flags = view.getUint16(offset + 6, true);
    const method = view.getUint16(offset + 8, true);
    const expectedCrc = view.getUint32(offset + 14, true);
    const compSize = view.getUint32(offset + 18, true);
    const uncompSize = view.getUint32(offset + 22, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);

    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = decoder.decode(zipBytes.subarray(nameStart, nameStart + nameLen));
    const data = zipBytes.subarray(dataStart, dataStart + compSize);

    assert.equal(method, 0);
    assert.equal(compSize, uncompSize);
    assert.equal(flags & 0x0800, 0x0800);
    assert.equal(crc32(data), expectedCrc);

    entries.push({ name, data });
    offset = dataStart + compSize;
  }

  // Verify Central Directory follows immediately and ends with EOCD
  const cdStart = offset;
  let cdCount = 0;
  while (offset + 4 <= zipBytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x02014b50) break;
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    offset += 46 + nameLen + extraLen + commentLen;
    cdCount++;
  }

  assert.equal(cdCount, entries.length);
  assert.equal(view.getUint32(offset, true), 0x06054b50);
  assert.equal(view.getUint16(offset + 8, true), entries.length);
  assert.equal(view.getUint16(offset + 10, true), entries.length);
  assert.equal(view.getUint32(offset + 16, true), cdStart);
  assert.equal(offset + 22, zipBytes.length);

  return entries;
}

test('buildZipArchive builds a valid PKZIP archive with UTF-8 filenames and deduplication', () => {
  const payloadA = new TextEncoder().encode('receipt-image-bytes-1');
  const payloadB = new TextEncoder().encode('receipt-image-bytes-2');
  const payloadC = new TextEncoder().encode('%PDF-1.4 sample');

  const zip = buildZipArchive([
    { name: 'CLAIM_2026-11-30_Food_RM12.00_鸡饭.jpg', data: payloadA },
    { name: 'CLAIM_2026-11-30_Food_RM12.00_鸡饭.jpg', data: payloadB },
    { name: 'CLAIM_2026-11-29_Clinic_RM85.00_Med.pdf', data: payloadC },
  ]);

  const parsed = parseStoredZip(zip);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].name, 'CLAIM_2026-11-30_Food_RM12.00_鸡饭.jpg');
  assert.equal(parsed[1].name, 'CLAIM_2026-11-30_Food_RM12.00_鸡饭_(2).jpg');
  assert.equal(parsed[2].name, 'CLAIM_2026-11-29_Clinic_RM85.00_Med.pdf');
  assert.deepEqual(parsed[0].data, payloadA);
  assert.deepEqual(parsed[1].data, payloadB);
  assert.deepEqual(parsed[2].data, payloadC);

  assert.deepEqual(
    dedupeZipEntryNames(['Receipt.JPG', 'receipt.jpg', 'receipt.jpg']),
    ['Receipt.JPG', 'receipt_(2).jpg', 'receipt_(3).jpg']
  );
});

test('extractDriveFileId and resolveFilenameWithMimeType handle Drive URLs and MIME extensions', () => {
  assert.equal(
    extractDriveFileId('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing'),
    '1AbCdEfGhIjKlMnOpQrStUvWxYz'
  );
  assert.equal(
    extractDriveFileId('https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOpQrStUvWxYz'),
    '1AbCdEfGhIjKlMnOpQrStUvWxYz'
  );
  assert.equal(extractDriveFileId('data:image/png;base64,AAAA'), null);

  assert.equal(resolveFilenameWithMimeType('CLAIM_2026-11-30_Tax.jpg', 'application/pdf'), 'CLAIM_2026-11-30_Tax.pdf');
  assert.equal(resolveFilenameWithMimeType('CLAIM_2026-11-30_Food.jpg', 'image/png; charset=binary'), 'CLAIM_2026-11-30_Food.png');
  assert.equal(resolveFilenameWithMimeType('CLAIM_2026-11-30_Food.jpg', 'image/webp'), 'CLAIM_2026-11-30_Food.webp');
  assert.equal(resolveFilenameWithMimeType('CLAIM_2026-11-30_Food.jpg', 'application/octet-stream'), 'CLAIM_2026-11-30_Food.jpg');

  const decoded = decodeDataUrl('data:image/png;base64,' + Buffer.from('png-data').toString('base64'));
  assert.ok(decoded);
  assert.equal(decoded.mimeType, 'image/png');
  assert.deepEqual(decoded.bytes, new TextEncoder().encode('png-data'));
});

test('fetchReceiptBytes routes Google Drive URLs through same-origin /api/receipts/download and rejects HTML responses', async () => {
  const requestedUrls = [];
  const fakeFetch = async (url, init) => {
    requestedUrls.push({ url, credentials: init?.credentials, headers: init?.headers });
    return new Response(new Uint8Array([1, 2, 3, 4]), {
      status: 200,
      headers: {
        'content-type': 'application/pdf',
        'x-receipt-mime-type': 'application/pdf',
      },
    });
  };

  const file = await fetchReceiptBytes(
    {
      url: 'https://drive.google.com/file/d/1DriveFileId123456/view',
      filename: 'CLAIM_2026-11-30_Medical_RM120.00_Clinic.jpg',
    },
    { fetchImpl: fakeFetch, proxyHeaders: { 'x-cashflow-proxy-token': 'tok' } }
  );

  assert.equal(requestedUrls.length, 1);
  assert.match(requestedUrls[0].url, /^\/api\/receipts\/download\?fileId=1DriveFileId123456/);
  assert.equal(requestedUrls[0].credentials, 'same-origin');
  assert.equal(requestedUrls[0].headers['x-cashflow-proxy-token'], 'tok');
  assert.equal(file.filename, 'CLAIM_2026-11-30_Medical_RM120.00_Clinic.pdf');
  assert.deepEqual(file.data, new Uint8Array([1, 2, 3, 4]));

  await assert.rejects(
    fetchReceiptBytes(
      { url: 'https://drive.google.com/file/d/1DriveFileId123456/view', filename: 'x.jpg' },
      {
        fetchImpl: async () =>
          new Response('<html>Login</html>', {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          }),
      }
    ),
    /HTML page/
  );
});

test('downloadReceiptBatchArchive bundles multiple receipts into ONE ZIP download in one shot', async () => {
  const downloads = [];
  const progressEvents = [];

  const result = await downloadReceiptBatchArchive(
    [
      {
        id: '1',
        url: 'https://drive.google.com/file/d/111111111111/view',
        filename: 'CLAIM_2026-11-01_Food_RM10.00_Nasi.jpg',
      },
      {
        id: '2',
        url: 'https://drive.google.com/file/d/222222222222/view',
        filename: 'CLAIM_2026-11-02_Medical_RM50.00_Clinic.jpg',
      },
      {
        id: '3',
        url: 'data:image/png;base64,' + Buffer.from('embedded-png').toString('base64'),
        filename: 'CLAIM_2026-11-03_Book_RM35.00_Popular.jpg',
      },
    ],
    {
      zipFilename: 'Kinova_Receipts_Test.zip',
      onProgress: (current, total) => progressEvents.push([current, total]),
      fetchImpl: async (url) => {
        if (String(url).includes('111111111111')) {
          return new Response(new TextEncoder().encode('jpg-bytes'), {
            status: 200,
            headers: { 'content-type': 'image/jpeg' },
          });
        }
        return new Response(new TextEncoder().encode('pdf-bytes'), {
          status: 200,
          headers: { 'content-type': 'application/pdf' },
        });
      },
      triggerDownload: (blob, filename) => {
        downloads.push({ blob, filename });
      },
    }
  );

  assert.equal(result.mode, 'zip');
  assert.equal(result.total, 3);
  assert.equal(result.succeededCount, 3);
  assert.equal(result.failedCount, 0);
  assert.equal(result.zipFilename, 'Kinova_Receipts_Test.zip');
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].filename, 'Kinova_Receipts_Test.zip');
  assert.equal(progressEvents.length, 3);
  assert.deepEqual(progressEvents[2], [3, 3]);

  const zipBytes = new Uint8Array(await downloads[0].blob.arrayBuffer());
  const entries = parseStoredZip(zipBytes);
  assert.deepEqual(
    entries.map((e) => e.name),
    [
      'CLAIM_2026-11-01_Food_RM10.00_Nasi.jpg',
      'CLAIM_2026-11-02_Medical_RM50.00_Clinic.pdf',
      'CLAIM_2026-11-03_Book_RM35.00_Popular.png',
    ]
  );
});

test('downloadReceiptBatchArchive handles partial failures safely and rejects when all fail', async () => {
  const downloads = [];

  const partial = await downloadReceiptBatchArchive(
    [
      { id: 'ok', url: 'https://drive.google.com/file/d/aaaaaaaaaaaa/view', filename: 'ok.jpg' },
      { id: 'bad', url: 'https://drive.google.com/file/d/bbbbbbbbbbbb/view', filename: 'bad.jpg' },
    ],
    {
      fetchImpl: async (url) => {
        if (String(url).includes('bbbbbbbbbbbb')) {
          return new Response(JSON.stringify({ message: 'Not found in Drive' }), {
            status: 404,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(new TextEncoder().encode('ok-bytes'), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        });
      },
      triggerDownload: (blob, filename) => downloads.push({ blob, filename }),
    }
  );

  assert.equal(partial.succeededCount, 1);
  assert.equal(partial.failedCount, 1);
  assert.equal(partial.failedItems[0].id, 'bad');
  assert.match(partial.failedItems[0].error, /Not found in Drive/);
  assert.equal(downloads.length, 1);

  await assert.rejects(
    downloadReceiptBatchArchive(
      [{ id: 'bad', url: 'https://drive.google.com/file/d/bbbbbbbbbbbb/view', filename: 'bad.jpg' }],
      {
        fetchImpl: async () =>
          new Response(JSON.stringify({ message: 'Please sign in' }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
          }),
        triggerDownload: () => {
          throw new Error('Should not trigger download when all items fail');
        },
      }
    ),
    /Please sign in/
  );
});

test('UI callers guard Drive cleanup on zero failures and route monthly Download All through batch ZIP', async () => {
  const modalSrc = await readFile(
    new URL('../src/components/invoices/date-range-download-modal.tsx', import.meta.url),
    'utf8'
  );
  const calendarSrc = await readFile(
    new URL('../src/components/invoices/claims-calendar.tsx', import.meta.url),
    'utf8'
  );

  assert.ok(modalSrc.includes('result.failedCount > 0'));
  assert.ok(modalSrc.includes("applyPreset(preset)") && modalSrc.includes("'all'"));
  assert.ok(calendarSrc.includes('downloadReceiptBatch('));
  assert.ok(calendarSrc.includes('isDownloadingAll'));
});

/**
 * Minimal, dependency-free PKZIP (STORE + UTF-8) archive builder for bundling
 * downloaded receipts into a single one-shot .zip download.
 */

export interface ZipEntryInput {
  name: string;
  data: Uint8Array;
  modifiedAt?: Date;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function sanitizeZipEntryName(rawName: string, fallbackIndex = 1): string {
  const normalized = String(rawName || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .map((seg) => seg.replace(/[<>:"|?*\x00-\x1f]/g, '_').trim())
    .filter(Boolean)
    .join('/');

  return normalized || `receipt_${fallbackIndex}.bin`;
}

export function dedupeZipEntryNames(names: string[]): string[] {
  const usedLower = new Set<string>();
  return names.map((raw, idx) => {
    const clean = sanitizeZipEntryName(raw, idx + 1);
    if (!usedLower.has(clean.toLowerCase())) {
      usedLower.add(clean.toLowerCase());
      return clean;
    }

    const lastSlash = clean.lastIndexOf('/');
    const dir = lastSlash >= 0 ? clean.slice(0, lastSlash + 1) : '';
    const base = lastSlash >= 0 ? clean.slice(lastSlash + 1) : clean;
    const dotIndex = base.lastIndexOf('.');
    const stem = dotIndex > 0 ? base.slice(0, dotIndex) : base;
    const ext = dotIndex > 0 ? base.slice(dotIndex) : '';

    let counter = 2;
    while (true) {
      const candidate = `${dir}${stem}_(${counter})${ext}`;
      if (!usedLower.has(candidate.toLowerCase())) {
        usedLower.add(candidate.toLowerCase());
        return candidate;
      }
      counter++;
    }
  });
}

function toDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

export function buildZipArchive(entries: ZipEntryInput[]): Uint8Array {
  const encoder = new TextEncoder();
  const uniqueNames = dedupeZipEntryNames(entries.map((entry) => entry.name));

  interface PreparedEntry {
    nameBytes: Uint8Array;
    data: Uint8Array;
    crc: number;
    dosTime: number;
    dosDate: number;
    localHeaderOffset: number;
  }

  const prepared: PreparedEntry[] = [];
  let offset = 0;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const nameBytes = encoder.encode(uniqueNames[i]);
    const data = entry.data;
    const crc = crc32(data);
    const { dosTime, dosDate } = toDosDateTime(entry.modifiedAt || new Date());

    prepared.push({
      nameBytes,
      data,
      crc,
      dosTime,
      dosDate,
      localHeaderOffset: offset,
    });

    offset += 30 + nameBytes.length + data.length;
  }

  const centralDirectoryOffset = offset;
  let centralDirectorySize = 0;
  for (const item of prepared) {
    centralDirectorySize += 46 + item.nameBytes.length;
  }

  const totalSize = centralDirectoryOffset + centralDirectorySize + 22;
  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);

  let cursor = 0;

  // Local file headers + file data
  for (const item of prepared) {
    view.setUint32(cursor, 0x04034b50, true); // Local file header signature
    view.setUint16(cursor + 4, 20, true); // Version needed to extract (2.0)
    view.setUint16(cursor + 6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(cursor + 8, 0, true); // Compression method: 0 (STORE)
    view.setUint16(cursor + 10, item.dosTime, true);
    view.setUint16(cursor + 12, item.dosDate, true);
    view.setUint32(cursor + 14, item.crc, true);
    view.setUint32(cursor + 18, item.data.length, true); // Compressed size
    view.setUint32(cursor + 22, item.data.length, true); // Uncompressed size
    view.setUint16(cursor + 26, item.nameBytes.length, true);
    view.setUint16(cursor + 28, 0, true); // Extra field length
    cursor += 30;

    output.set(item.nameBytes, cursor);
    cursor += item.nameBytes.length;

    output.set(item.data, cursor);
    cursor += item.data.length;
  }

  // Central directory headers
  for (const item of prepared) {
    view.setUint32(cursor, 0x02014b50, true); // Central file header signature
    view.setUint16(cursor + 4, 20, true); // Version made by
    view.setUint16(cursor + 6, 20, true); // Version needed to extract
    view.setUint16(cursor + 8, 0x0800, true); // UTF-8 filename flag
    view.setUint16(cursor + 10, 0, true); // Compression method: 0 (STORE)
    view.setUint16(cursor + 12, item.dosTime, true);
    view.setUint16(cursor + 14, item.dosDate, true);
    view.setUint32(cursor + 16, item.crc, true);
    view.setUint32(cursor + 20, item.data.length, true);
    view.setUint32(cursor + 24, item.data.length, true);
    view.setUint16(cursor + 28, item.nameBytes.length, true);
    view.setUint16(cursor + 30, 0, true); // Extra field length
    view.setUint16(cursor + 32, 0, true); // File comment length
    view.setUint16(cursor + 34, 0, true); // Disk number start
    view.setUint16(cursor + 36, 0, true); // Internal file attributes
    view.setUint32(cursor + 38, 0, true); // External file attributes
    view.setUint32(cursor + 42, item.localHeaderOffset, true);
    cursor += 46;

    output.set(item.nameBytes, cursor);
    cursor += item.nameBytes.length;
  }

  // End of central directory record (EOCD)
  view.setUint32(cursor, 0x06054b50, true);
  view.setUint16(cursor + 4, 0, true); // Number of this disk
  view.setUint16(cursor + 6, 0, true); // Disk where central directory starts
  view.setUint16(cursor + 8, prepared.length, true);
  view.setUint16(cursor + 10, prepared.length, true);
  view.setUint32(cursor + 12, centralDirectorySize, true);
  view.setUint32(cursor + 16, centralDirectoryOffset, true);
  view.setUint16(cursor + 20, 0, true); // ZIP file comment length

  return output;
}

export function createZipBlob(entries: ZipEntryInput[]): Blob {
  const bytes = buildZipArchive(entries);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: 'application/zip' });
}

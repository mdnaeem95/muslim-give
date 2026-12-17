/**
 * A ZIP file writer for "Export everything" (R-EXP-04). Files are stored, not compressed: receipts
 * are already JPEGs and PDFs, and the CSV and JSON files are small. Each file is written to the
 * sink as soon as it is added, so a whole export is never held in memory. The format is the plain
 * ZIP of APPNOTE 4.3 (no ZIP64), with UTF-8 file names.
 */

/** Where the bytes of the ZIP go, in order. */
export interface ZipSink {
  readonly write: (chunk: Uint8Array) => Promise<void>;
}

export interface ZipWriter {
  /** Adds a file. Names use `/` and must not start with it. */
  readonly add: (name: string, bytes: Uint8Array) => Promise<void>;
  /** Writes the table of contents that ends the ZIP. Nothing can be added afterwards. */
  readonly finish: () => Promise<void>;
}

/** Why a ZIP could not be made. */
export const ZIP_TOO_LARGE = 'zip.too_large';

/** The stamp given to `createZip` was not an ISO time. */
export const ZIP_BAD_TIME = 'zip.bad_time';

const MAX_ENTRIES = 0xffff;
const MAX_BYTES = 0xffffffff;

/** The 256 CRC-32 table entries, read through a view so that a lookup is always a number. */
const CRC_TABLE: DataView = (() => {
  const view = new DataView(new ArrayBuffer(256 * 4));
  for (let n = 0; n < 256; n += 1) {
    let value = n;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    view.setUint32(n * 4, value >>> 0, true);
  }
  return view;
})();

/** The CRC-32 of the bytes, as every ZIP reader checks it. */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = CRC_TABLE.getUint32(((crc ^ byte) & 0xff) * 4, true) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** The date and time as the two 16-bit fields ZIP uses (two-second steps, counted from 1980). */
export function dosStamp(instant: string): { readonly date: number; readonly time: number } {
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(instant);
  if (parts === null) throw new Error(ZIP_BAD_TIME);
  const field = (index: number): number => Number(parts[index]);
  return {
    date: (Math.max(field(1) - 1980, 0) << 9) | (field(2) << 5) | field(3),
    time: (field(4) << 11) | (field(5) << 5) | (field(6) >>> 1),
  };
}

/** Throws `zip.too_large` when a ZIP without ZIP64 could not hold this. */
export function checkZipLimits(entries: number, bytes: number): void {
  if (entries > MAX_ENTRIES || bytes > MAX_BYTES) throw new Error(ZIP_TOO_LARGE);
}

interface ZipRecord {
  readonly name: Uint8Array;
  readonly crc: number;
  readonly size: number;
  readonly offset: number;
}

const UTF8_NAMES = 0x0800;
const VERSION = 20;

function localHeader(
  record: ZipRecord,
  stamp: { readonly date: number; readonly time: number },
): Uint8Array {
  const header = new Uint8Array(30 + record.name.length);
  const view = new DataView(header.buffer);
  view.setUint32(0, 0x04034b50, true);
  view.setUint16(4, VERSION, true);
  view.setUint16(6, UTF8_NAMES, true);
  view.setUint16(8, 0, true);
  view.setUint16(10, stamp.time, true);
  view.setUint16(12, stamp.date, true);
  view.setUint32(14, record.crc, true);
  view.setUint32(18, record.size, true);
  view.setUint32(22, record.size, true);
  view.setUint16(26, record.name.length, true);
  view.setUint16(28, 0, true);
  header.set(record.name, 30);
  return header;
}

function tableOfContents(
  records: readonly ZipRecord[],
  start: number,
  stamp: { readonly date: number; readonly time: number },
): Uint8Array {
  const names = records.reduce((total, record) => total + record.name.length, 0);
  const out = new Uint8Array(46 * records.length + names + 22);
  const view = new DataView(out.buffer);
  let at = 0;
  for (const record of records) {
    view.setUint32(at, 0x02014b50, true);
    view.setUint16(at + 4, VERSION, true);
    view.setUint16(at + 6, VERSION, true);
    view.setUint16(at + 8, UTF8_NAMES, true);
    view.setUint16(at + 10, 0, true);
    view.setUint16(at + 12, stamp.time, true);
    view.setUint16(at + 14, stamp.date, true);
    view.setUint32(at + 16, record.crc, true);
    view.setUint32(at + 20, record.size, true);
    view.setUint32(at + 24, record.size, true);
    view.setUint16(at + 28, record.name.length, true);
    view.setUint32(at + 42, record.offset, true);
    out.set(record.name, at + 46);
    at += 46 + record.name.length;
  }
  view.setUint32(at, 0x06054b50, true);
  view.setUint16(at + 8, records.length, true);
  view.setUint16(at + 10, records.length, true);
  view.setUint32(at + 12, at, true);
  view.setUint32(at + 16, start, true);
  return out;
}

/**
 * Starts a ZIP. `instant` (an ISO time such as `2027-03-05T01:02:03.000Z`) is stamped on every
 * file. Files go to the sink in the order they are added.
 */
export function createZip(sink: ZipSink, instant: string): ZipWriter {
  const stamp = dosStamp(instant);
  const encoder = new TextEncoder();
  const records: ZipRecord[] = [];
  let written = 0;
  const put = async (chunk: Uint8Array): Promise<void> => {
    await sink.write(chunk);
    written += chunk.length;
  };
  return {
    add: async (name, bytes) => {
      checkZipLimits(records.length + 1, written + bytes.length);
      const record: ZipRecord = {
        name: encoder.encode(name),
        crc: crc32(bytes),
        size: bytes.length,
        offset: written,
      };
      await put(localHeader(record, stamp));
      await put(bytes);
      records.push(record);
    },
    finish: async () => {
      checkZipLimits(records.length, written);
      await put(tableOfContents(records, written, stamp));
    },
  };
}

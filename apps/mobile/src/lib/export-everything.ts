import type { ExportDonation, ExportReceipt, ExportTable } from '@muslim-give/local-db';
import { csvDocument, donationsCsv } from './export-csv';
import type { Say } from './log-view';
import type { DownloadOutcome } from './receipt-download';
import { extensionForMime } from './receipt-intake';
import { createZip, type ZipSink, type ZipWriter } from './zip';

/** The ZIP file the share sheet gets (R-EXP-04). */
export const ZIP_FILE = 'muslim-give-export.zip';

/** Where the ZIP is being written. `close` and `discard` never throw. */
export interface ZipOutput {
  readonly sink: ZipSink;
  readonly uri: string;
  /** Finishes writing the file. */
  readonly close: () => void;
  /** Deletes the file. */
  readonly discard: () => void;
}

/** What "Export everything" needs from the phone, so it is tested without a file system. */
export interface EverythingDeps {
  readonly donations: () => ExportDonation[];
  readonly tables: () => ExportTable[];
  readonly receipts: () => ExportReceipt[];
  readonly homeCountryCode: string;
  readonly say: Say;
  /** The current time, ISO, stamped on the files in the ZIP. */
  readonly now: () => string;
  /** Starts a new file in the cache with this name, replacing an older export. */
  readonly open: (name: string) => ZipOutput;
  readonly readFile: (path: string) => Promise<Uint8Array>;
  /** Downloads a receipt that is not on this phone (R-RCP-06); the file is checked on arrival. */
  readonly fetchReceipt: (receipt: ExportReceipt) => Promise<DownloadOutcome>;
  readonly canShare: () => Promise<boolean>;
  readonly share: (uri: string) => Promise<void>;
  /** True once the person has pressed Cancel. */
  readonly cancelled: () => boolean;
  /** Receipts done so far, and in all. */
  readonly progress: (done: number, total: number) => void;
  readonly report: (code: 'export.failed') => void;
}

interface Shared {
  readonly status: 'shared';
  /** Receipts that could not be put in the ZIP. */
  readonly missing: number;
}

interface Cancelled {
  readonly status: 'cancelled';
}

/** Nothing was made: no donations, no share sheet on this phone, or an error. */
interface NotMade {
  readonly status: 'empty' | 'unavailable' | 'failed';
}

export type EverythingOutcome = Shared | Cancelled | NotMade;

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

const cell = (value: string | number | null | undefined): string =>
  value === null || value === undefined ? '' : String(value);

/** A table as a CSV file: its columns, then a row per record (R-EXP-03 quoting and protection). */
export function tableCsv(table: ExportTable): string {
  return csvDocument([
    table.columns,
    ...table.rows.map((row) => table.columns.map((column) => cell(row[column]))),
  ]);
}

/** A table as a JSON file: a list of records, with the column names as keys. */
export const tableJson = (table: ExportTable): string => JSON.stringify(table.rows, null, 2);

/** The file's name in the ZIP: its donation's date and its ID, so it sorts by date. */
export function receiptEntryName(receipt: ExportReceipt): string {
  const id = receipt.id.replace(/[^A-Za-z0-9_-]/g, '_');
  return `receipts/${receipt.donationDate}-${id}.${extensionForMime(receipt.mimeType) ?? 'bin'}`;
}

async function addData(
  zip: ZipWriter,
  deps: EverythingDeps,
  donations: readonly ExportDonation[],
): Promise<void> {
  await zip.add('README.txt', encode(deps.say('exportAll.readme')));
  await zip.add(
    'muslim-give-donations.csv',
    encode(donationsCsv(donations, deps.homeCountryCode, deps.say)),
  );
  for (const table of deps.tables()) {
    await zip.add(`data/${table.name}.csv`, encode(tableCsv(table)));
    await zip.add(`data/${table.name}.json`, encode(tableJson(table)));
  }
}

/** The receipt's bytes from this phone, or downloaded; null when neither works. */
async function receiptBytes(
  deps: EverythingDeps,
  receipt: ExportReceipt,
): Promise<Uint8Array | null> {
  if (receipt.localPath !== null) {
    try {
      return await deps.readFile(receipt.localPath);
    } catch {
      // The file on this phone is gone or unreadable: fetch it again below.
    }
  }
  const fetched = await deps.fetchReceipt(receipt);
  if (!fetched.ok) return null;
  try {
    return await deps.readFile(fetched.path);
  } catch {
    return null;
  }
}

function missingText(receipts: readonly ExportReceipt[], say: Say): string {
  const lines = receipts.map((r) => `${r.donationDate}  ${r.fileName}  (${r.id})`);
  return [say('exportAll.missing.intro'), '', ...lines, ''].join('\r\n');
}

/**
 * R-EXP-04: a ZIP of everything, made on the phone: the readable donations.csv, every table as CSV
 * and JSON, and the receipt files, those from other phones downloaded first. It is written to
 * the cache one file at a time and handed to the share sheet; nothing is uploaded. Cancel
 * stops it between receipts and deletes the partial file. A receipt that cannot be had is listed in
 * `receipts/MISSING.txt` and counted, and the rest is still exported.
 */
export async function exportEverything(deps: EverythingDeps): Promise<EverythingOutcome> {
  let output: ZipOutput | null = null;
  const release = (discard: boolean): void => {
    const current = output;
    output = null;
    if (current === null) return;
    current.close();
    if (discard) current.discard();
  };
  try {
    const donations = deps.donations();
    if (donations.length === 0) return { status: 'empty' };
    if (!(await deps.canShare())) return { status: 'unavailable' };
    const receipts = deps.receipts();
    deps.progress(0, receipts.length);
    const opened = deps.open(ZIP_FILE);
    output = opened;
    const zip = createZip(opened.sink, deps.now());
    await addData(zip, deps, donations);
    const missing: ExportReceipt[] = [];
    for (const [index, receipt] of receipts.entries()) {
      if (deps.cancelled()) {
        release(true);
        return { status: 'cancelled' };
      }
      const bytes = await receiptBytes(deps, receipt);
      if (bytes === null) missing.push(receipt);
      else await zip.add(receiptEntryName(receipt), bytes);
      deps.progress(index + 1, receipts.length);
    }
    if (missing.length > 0) {
      await zip.add('receipts/MISSING.txt', encode(missingText(missing, deps.say)));
    }
    await zip.finish();
    release(false);
    await deps.share(opened.uri);
    return { status: 'shared', missing: missing.length };
  } catch {
    deps.report('export.failed');
    release(true);
    return { status: 'failed' };
  }
}

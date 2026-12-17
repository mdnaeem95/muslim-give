import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ExportDonation, ExportReceipt, ExportTable } from '@muslim-give/local-db';
import { CSV_BOM } from './export-csv';
import {
  ZIP_FILE,
  exportEverything,
  receiptEntryName,
  tableCsv,
  tableJson,
  type EverythingDeps,
  type ZipOutput,
} from './export-everything';

const catalog = JSON.parse(
  readFileSync(join(process.cwd(), 'src', 'i18n', 'en.json'), 'utf8'),
) as Record<string, string>;
const say = (key: string): string => catalog[key] ?? `MISSING ${key}`;

const donation = (id: string): ExportDonation =>
  ({
    id,
    date: '2027-03-05',
    amountMinor: 1000,
    currency: 'SGD',
    countryCode: 'SG',
    category: 'individual',
    recipientName: 'Aisha',
    relationship: null,
    relationshipSide: null,
    relationshipLine: null,
    occasion: 'none',
    occasionOther: null,
    givingType: 'sadaqah',
    onBehalf: 'self',
    onBehalfName: null,
    note: null,
    source: 'manual',
    monthly: false,
    eidPlan: false,
    receipts: 0,
  }) as ExportDonation;

const receipt = (id: string, over: Partial<ExportReceipt> = {}): ExportReceipt => ({
  id,
  donationId: 'd1',
  donationDate: '2027-01-02',
  fileName: `${id}.jpg`,
  mimeType: 'image/jpeg',
  sha256: 'a'.repeat(64),
  localPath: `file:///receipts/${id}.jpg`,
  ...over,
});

const TABLES: ExportTable[] = [
  {
    name: 'donations',
    columns: ['id', 'recipient_name', 'note'],
    rows: [
      { id: 'd1', recipient_name: 'Aisha', note: null },
      { id: 'd2', recipient_name: '=SUM(A1)', note: 'a, "b"' },
    ],
  },
  { name: 'reminders', columns: ['id', 'label'], rows: [] },
];

interface Entry {
  readonly name: string;
  readonly data: Uint8Array;
}

/** Reads the files back by walking the local headers: name length at 26, size at 22. */
function entriesOf(chunks: readonly Uint8Array[]): Entry[] {
  const all = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  const view = new DataView(all.buffer);
  const entries: Entry[] = [];
  at = 0;
  while (view.getUint32(at, true) === 0x04034b50) {
    const size = view.getUint32(at + 22, true);
    const nameLength = view.getUint16(at + 26, true);
    const name = new TextDecoder().decode(all.subarray(at + 30, at + 30 + nameLength));
    const start = at + 30 + nameLength;
    entries.push({ name, data: all.subarray(start, start + size) });
    at = start + size;
  }
  return entries;
}

const textOf = (entry: Entry | undefined): string =>
  new TextDecoder('utf-8', { ignoreBOM: true }).decode(entry?.data);

interface Harness {
  readonly deps: EverythingDeps;
  readonly calls: string[];
  readonly chunks: Uint8Array[];
  readonly progress: string[];
}

function harness(over: Partial<EverythingDeps> = {}, files: Record<string, string> = {}): Harness {
  const calls: string[] = [];
  const chunks: Uint8Array[] = [];
  const progress: string[] = [];
  const output: ZipOutput = {
    sink: {
      write: (chunk) => {
        chunks.push(chunk);
        return Promise.resolve();
      },
    },
    uri: `file:///cache/${ZIP_FILE}`,
    close: () => {
      calls.push('close');
    },
    discard: () => {
      calls.push('discard');
    },
  };
  const deps: EverythingDeps = {
    donations: () => [donation('d1')],
    tables: () => TABLES,
    receipts: () => [],
    homeCountryCode: 'SG',
    say,
    now: () => '2027-03-05T01:02:03.000Z',
    open: (name) => {
      calls.push(`open ${name}`);
      return output;
    },
    readFile: (path) => {
      const content = files[path];
      return content === undefined
        ? Promise.reject(new Error('no such file'))
        : Promise.resolve(new TextEncoder().encode(content));
    },
    fetchReceipt: () => Promise.resolve({ ok: false, failure: 'unavailable' }),
    canShare: () => Promise.resolve(true),
    share: (uri) => {
      calls.push(`share ${uri}`);
      return Promise.resolve();
    },
    cancelled: () => false,
    progress: (done, total) => progress.push(`${String(done)}/${String(total)}`),
    report: (code) => {
      calls.push(`report ${code}`);
    },
    ...over,
  };
  return { deps, calls, chunks, progress };
}

describe('tableCsv and tableJson (R-EXP-04)', () => {
  it('writes the columns, then a row per record, with empty cells for nothing', () => {
    expect(tableCsv(TABLES[0] as ExportTable)).toBe(
      `${CSV_BOM}id,recipient_name,note\r\nd1,Aisha,\r\nd2,'=SUM(A1),"a, ""b"""\r\n`,
    );
  });

  it('writes the header of a table with no rows, and an empty list as JSON', () => {
    expect(tableCsv(TABLES[1] as ExportTable)).toBe(`${CSV_BOM}id,label\r\n`);
    expect(tableJson(TABLES[1] as ExportTable)).toBe('[]');
  });

  it('writes the records as JSON with the column names as keys', () => {
    expect(JSON.parse(tableJson(TABLES[0] as ExportTable))).toEqual([
      { id: 'd1', recipient_name: 'Aisha', note: null },
      { id: 'd2', recipient_name: '=SUM(A1)', note: 'a, "b"' },
    ]);
  });

  it('leaves a cell empty when a row does not have the column', () => {
    const table: ExportTable = { name: 't', columns: ['a', 'b'], rows: [{ a: 'x' }] };
    expect(tableCsv(table)).toBe(`${CSV_BOM}a,b\r\nx,\r\n`);
  });
});

describe('receiptEntryName', () => {
  it('names a receipt by its donation date, its ID and its type', () => {
    expect(receiptEntryName(receipt('r1'))).toBe('receipts/2027-01-02-r1.jpg');
    expect(receiptEntryName(receipt('r1', { mimeType: 'application/pdf' }))).toBe(
      'receipts/2027-01-02-r1.pdf',
    );
  });

  it('cannot be made to leave the receipts folder', () => {
    expect(receiptEntryName(receipt('../../x/y'))).toBe('receipts/2027-01-02-______x_y.jpg');
  });

  it('gives a type the app does not know the extension bin', () => {
    expect(receiptEntryName(receipt('r1', { mimeType: 'application/x-odd' }))).toBe(
      'receipts/2027-01-02-r1.bin',
    );
  });
});

describe('exportEverything (R-EXP-04)', () => {
  it('writes the readme, donations.csv and every table as CSV and JSON, then shares', async () => {
    const { deps, calls, chunks, progress } = harness();
    expect(await exportEverything(deps)).toEqual({ status: 'shared', missing: 0 });
    const entries = entriesOf(chunks);
    expect(entries.map((entry) => entry.name)).toEqual([
      'README.txt',
      'muslim-give-donations.csv',
      'data/donations.csv',
      'data/donations.json',
      'data/reminders.csv',
      'data/reminders.json',
    ]);
    expect(textOf(entries[0])).toBe(say('exportAll.readme'));
    expect([...(entries[1]?.data.subarray(0, 3) ?? [])]).toEqual([0xef, 0xbb, 0xbf]);
    expect(textOf(entries[2])).toBe(tableCsv(TABLES[0] as ExportTable));
    expect(calls).toEqual([`open ${ZIP_FILE}`, 'close', `share file:///cache/${ZIP_FILE}`]);
    expect(progress).toEqual(['0/0']);
  });

  it('puts the receipts from this phone in the ZIP and counts progress', async () => {
    const { deps, chunks, progress } = harness(
      { receipts: () => [receipt('r1'), receipt('r2', { donationDate: '2027-02-03' })] },
      { 'file:///receipts/r1.jpg': 'one', 'file:///receipts/r2.jpg': 'two' },
    );
    expect(await exportEverything(deps)).toEqual({ status: 'shared', missing: 0 });
    const entries = entriesOf(chunks).filter((entry) => entry.name.startsWith('receipts/'));
    expect(entries.map((entry) => [entry.name, textOf(entry)])).toEqual([
      ['receipts/2027-01-02-r1.jpg', 'one'],
      ['receipts/2027-02-03-r2.jpg', 'two'],
    ]);
    expect(progress).toEqual(['0/2', '1/2', '2/2']);
  });

  it('downloads a receipt that is not on this phone, and one whose file has gone', async () => {
    const fetched: string[] = [];
    const { deps, chunks } = harness(
      {
        receipts: () => [receipt('r1', { localPath: null }), receipt('r2')],
        fetchReceipt: (r) => {
          fetched.push(r.id);
          return Promise.resolve({ ok: true, path: `file:///downloads/${r.id}.jpg` });
        },
      },
      { 'file:///downloads/r1.jpg': 'one', 'file:///downloads/r2.jpg': 'two' },
    );
    expect(await exportEverything(deps)).toEqual({ status: 'shared', missing: 0 });
    expect(fetched).toEqual(['r1', 'r2']);
    const names = entriesOf(chunks).map((entry) => entry.name);
    expect(names).toContain('receipts/2027-01-02-r1.jpg');
    expect(names).toContain('receipts/2027-01-02-r2.jpg');
  });

  it('lists a receipt it cannot get in MISSING.txt, counts it, and exports the rest', async () => {
    const { deps, chunks } = harness(
      {
        receipts: () => [
          receipt('r1'),
          receipt('r2', { localPath: null }),
          receipt('r3', { localPath: null }),
        ],
        fetchReceipt: (r) =>
          Promise.resolve(
            r.id === 'r2'
              ? { ok: false, failure: 'offline' }
              : { ok: true, path: 'file:///downloads/unreadable.jpg' },
          ),
      },
      { 'file:///receipts/r1.jpg': 'one' },
    );
    expect(await exportEverything(deps)).toEqual({ status: 'shared', missing: 2 });
    const entries = entriesOf(chunks);
    const names = entries.map((entry) => entry.name);
    expect(names).toContain('receipts/2027-01-02-r1.jpg');
    expect(names).not.toContain('receipts/2027-01-02-r2.jpg');
    const missing = textOf(entries.find((entry) => entry.name === 'receipts/MISSING.txt'));
    expect(missing).toContain(say('exportAll.missing.intro'));
    expect(missing).toContain('2027-01-02  r2.jpg  (r2)');
    expect(missing).toContain('2027-01-02  r3.jpg  (r3)');
    expect(missing).not.toContain('r1');
  });

  it('stops at Cancel, closes and deletes the partial file, and shares nothing', async () => {
    let asked = 0;
    const { deps, calls } = harness(
      {
        receipts: () => [receipt('r1'), receipt('r2')],
        cancelled: () => {
          asked += 1;
          return asked > 1;
        },
      },
      { 'file:///receipts/r1.jpg': 'one', 'file:///receipts/r2.jpg': 'two' },
    );
    expect(await exportEverything(deps)).toEqual({ status: 'cancelled' });
    expect(calls).toEqual([`open ${ZIP_FILE}`, 'close', 'discard']);
  });

  it('has nothing to export with no donations', async () => {
    const { deps, calls } = harness({ donations: () => [] });
    expect(await exportEverything(deps)).toEqual({ status: 'empty' });
    expect(calls).toEqual([]);
  });

  it('does nothing where sharing is not available', async () => {
    const { deps, calls } = harness({ canShare: () => Promise.resolve(false) });
    expect(await exportEverything(deps)).toEqual({ status: 'unavailable' });
    expect(calls).toEqual([]);
  });

  it('reports a failure by code, closes and deletes the file, and shares nothing', async () => {
    const { deps, calls } = harness({
      tables: () => {
        throw new Error('disk full for Aisha');
      },
    });
    expect(await exportEverything(deps)).toEqual({ status: 'failed' });
    expect(calls).toEqual([`open ${ZIP_FILE}`, 'report export.failed', 'close', 'discard']);
  });

  it('reports a failure to share after the file is closed', async () => {
    const { deps, calls } = harness({ share: () => Promise.reject(new Error('no app')) });
    expect(await exportEverything(deps)).toEqual({ status: 'failed' });
    expect(calls).toEqual([`open ${ZIP_FILE}`, 'close', 'report export.failed']);
  });
});

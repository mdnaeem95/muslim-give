import type { ExportDonation } from '@muslim-give/local-db';
import { CSV_BOM } from './export-csv';
import { DONATIONS_FILE, exportMyData, exportOutcomeKey, type ExportDeps } from './export-flow';

const row = (id: string): ExportDonation =>
  ({
    id,
    date: '2027-03-05',
    amountMinor: 1000,
    currency: 'SGD',
    countryCode: 'SG',
    category: 'individual',
    recipientName: null,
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

interface Harness {
  readonly deps: ExportDeps;
  readonly calls: string[];
}

function harness(
  over: Partial<ExportDeps> = {},
  donations: ExportDonation[] = [row('a')],
): Harness {
  const calls: string[] = [];
  const deps: ExportDeps = {
    donations: () => donations,
    homeCountryCode: 'SG',
    say: (key) => key,
    write: (name, text) => {
      calls.push(`write ${name} ${String(text.startsWith(CSV_BOM))}`);
      return Promise.resolve(`file:///cache/${name}`);
    },
    canShare: () => Promise.resolve(true),
    share: (uri) => {
      calls.push(`share ${uri}`);
      return Promise.resolve();
    },
    report: (code) => calls.push(`report ${code}`),
    ...over,
  };
  return { deps, calls };
}

describe('exportMyData (R-EXP-01)', () => {
  it('writes the file, then opens the share sheet for it', async () => {
    const { deps, calls } = harness();
    expect(await exportMyData(deps)).toBe('shared');
    expect(calls).toEqual([
      `write ${DONATIONS_FILE} true`,
      `share file:///cache/${DONATIONS_FILE}`,
    ]);
  });

  it('writes nothing when there are no donations', async () => {
    const { deps, calls } = harness({}, []);
    expect(await exportMyData(deps)).toBe('empty');
    expect(calls).toEqual([]);
  });

  it('writes nothing when the phone cannot share', async () => {
    const { deps, calls } = harness({ canShare: () => Promise.resolve(false) });
    expect(await exportMyData(deps)).toBe('unavailable');
    expect(calls).toEqual([]);
  });

  it('reports a code, never the error, when the file cannot be written', async () => {
    const { deps, calls } = harness({
      write: () => Promise.reject(new Error('disk full: /private/path')),
    });
    expect(await exportMyData(deps)).toBe('failed');
    expect(calls).toEqual(['report export.failed']);
  });

  it('reports a failure when the share sheet rejects', async () => {
    const { deps, calls } = harness({ share: () => Promise.reject(new Error('no')) });
    expect(await exportMyData(deps)).toBe('failed');
    expect(calls.at(-1)).toBe('report export.failed');
  });

  it('has a message for every outcome that is not a success', () => {
    expect(exportOutcomeKey('empty')).toBe('export.empty');
    expect(exportOutcomeKey('unavailable')).toBe('export.unavailable');
    expect(exportOutcomeKey('failed')).toBe('export.failed');
  });
});

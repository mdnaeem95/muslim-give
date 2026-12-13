import type { ExportDonation } from '@muslim-give/local-db';
import { donationsCsv } from './export-csv';
import type { CopyKey, Say } from './log-view';

/** What "Export my data" needs from the phone, so it is tested without a file system (spec 10.13). */
export interface ExportDeps {
  readonly donations: () => ExportDonation[];
  readonly homeCountryCode: string;
  readonly say: Say;
  /** Writes a file in the cache and returns where it is. */
  readonly write: (name: string, text: string) => Promise<string>;
  /** Whether the share sheet can be opened on this phone. */
  readonly canShare: () => Promise<boolean>;
  /** Opens the share sheet for the file. */
  readonly share: (uri: string) => Promise<void>;
  readonly report: (code: 'export.failed') => void;
}

export type ExportOutcome = 'shared' | 'empty' | 'unavailable' | 'failed';

const OUTCOME_COPY: Readonly<Record<Exclude<ExportOutcome, 'shared'>, CopyKey>> = {
  empty: 'export.empty',
  unavailable: 'export.unavailable',
  failed: 'export.failed',
};

export const exportOutcomeKey = (outcome: Exclude<ExportOutcome, 'shared'>): CopyKey =>
  OUTCOME_COPY[outcome];

export const DONATIONS_FILE = 'muslim-give-donations.csv';

/**
 * Builds donations.csv on the phone and hands it to the share sheet (R-EXP-01). Nothing is
 * uploaded and nothing is kept: the file sits in the cache until the system clears it.
 */
export async function exportMyData(deps: ExportDeps): Promise<ExportOutcome> {
  try {
    const donations = deps.donations();
    if (donations.length === 0) return 'empty';
    if (!(await deps.canShare())) return 'unavailable';
    const uri = await deps.write(
      DONATIONS_FILE,
      donationsCsv(donations, deps.homeCountryCode, deps.say),
    );
    await deps.share(uri);
    return 'shared';
  } catch {
    deps.report('export.failed');
    return 'failed';
  }
}

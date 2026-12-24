import type { MessageParams } from './i18n';
import type { CopyKey } from './log-view';
import type { ReceiptFailure } from './receipt-intake';

const FAILURE_COPY: Readonly<Record<ReceiptFailure, CopyKey>> = {
  unsupported: 'receipts.fail.unsupported',
  too_many: 'receipts.fail.too_many',
  too_big: 'receipts.fail.too_big',
  donation_missing: 'receipts.fail.missing',
  failed: 'receipts.fail.failed',
};

/** The words for why a file was not attached (R-RCP-01, R-RCP-03). */
export const receiptFailureKey = (failure: ReceiptFailure): CopyKey => FAILURE_COPY[failure];

/**
 * The note under a receipt's name (spec 10.11): why the cloud holds no copy of a file that is still
 * on this phone, or "Saving…" while it is on its way, or none once it is safely uploaded.
 */
export function receiptNoteKey(rejection: string | null, uploadState: string): CopyKey | null {
  if (rejection !== null) {
    return rejection === 'over_quota' ? 'receipts.rejected.over_quota' : 'receipts.rejected.other';
  }
  return uploadState === 'uploaded' ? null : 'receipts.saving';
}

const KIB = 1024;
const MIB = KIB * KIB;

/** A file size for a list: bytes, whole kilobytes, or megabytes with one decimal. */
export function sizeText(bytes: number): string {
  if (bytes < KIB) return `${String(bytes)} B`;
  if (bytes < MIB) return `${String(Math.round(bytes / KIB))} KB`;
  return `${(bytes / MIB).toFixed(1)} MB`;
}

/** Images open in the app's own viewer; every other type opens in the system's sheet (R-RCP-05). */
export const opensInApp = (mimeType: string): boolean => mimeType.startsWith('image/');

/** Looks up copy and fills its `{name}` places; the app's `t`. */
export type Tell = (key: CopyKey, params?: MessageParams) => string;

/** The small label under an entry in a list, written and as a screen reader says it. */
export interface EntryTag {
  readonly text: string;
  readonly spoken: string;
}

/**
 * The label under an entry in the Log and Dashboard lists: "🔁 Monthly" for a monthly entry
 * (R-REC-11) and "📎 2 receipts" once a receipt is attached (R-LOG-04), joined when both apply. An
 * entry with neither has no label. `receipts` is undefined for an entry with no row in the counts.
 */
export function entryTag(
  entry: { readonly recurring: boolean; readonly receipts: number | undefined },
  tell: Tell,
): EntryTag | undefined {
  const texts: string[] = [];
  const spoken: string[] = [];
  if (entry.recurring) {
    texts.push(tell('monthly.tag'));
    spoken.push(tell('monthly.tag.spoken'));
  }
  const count = entry.receipts ?? 0;
  if (count > 0) {
    const one = count === 1;
    texts.push(tell(one ? 'receipts.tag.one' : 'receipts.tag.other', { count }));
    spoken.push(tell(one ? 'receipts.tag.spoken.one' : 'receipts.tag.spoken.other', { count }));
  }
  if (texts.length === 0) return undefined;
  return { text: texts.join(' · '), spoken: spoken.join(', ') };
}

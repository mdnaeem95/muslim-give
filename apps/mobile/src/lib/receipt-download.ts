import { extensionForMime } from './receipt-intake';
import { NETWORK_CODE, storageCode } from './receipt-upload';

export const DOWNLOAD_FAILURES = ['offline', 'unavailable', 'corrupt', 'failed'] as const;

/** Why a receipt could not be opened on this phone (R-RCP-06). */
export type DownloadFailure = (typeof DOWNLOAD_FAILURES)[number];

export type DownloadOutcome =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly failure: DownloadFailure };

/** The receipt record's own details; the file is checked against them. */
export interface ReceiptToFetch {
  readonly id: string;
  readonly mimeType: string;
  readonly sha256: string;
}

/** What fetching a receipt needs from Storage and the phone, so it is tested without them. */
export interface DownloadDeps {
  /** Downloads `users/{uid}/receipts/{id}` into the private folder as `name` and returns where it is. */
  readonly fetch: (id: string, name: string) => Promise<string>;
  readonly sha256: (path: string) => Promise<string>;
  readonly discard: (path: string) => void;
  /** Records where the file is, so the next open needs no download. */
  readonly save: (id: string, path: string) => void;
  readonly report: (event: 'receipt.download_failed', code: string) => void;
}

const FAILURE_FOR: Readonly<Record<string, DownloadFailure>> = {
  [NETWORK_CODE]: 'offline',
  'storage/object-not-found': 'unavailable',
};

/**
 * R-RCP-06: a receipt made on another phone is downloaded when it is opened, and kept. The file
 * must hash to what the record says; one that does not is deleted and refused, so a swapped or
 * damaged file is never shown. Only error codes are reported.
 */
export async function downloadReceipt(
  deps: DownloadDeps,
  receipt: ReceiptToFetch,
): Promise<DownloadOutcome> {
  const extension = extensionForMime(receipt.mimeType);
  if (extension === null) return { ok: false, failure: 'failed' };
  let path: string;
  try {
    path = await deps.fetch(receipt.id, `${receipt.id}.${extension}`);
  } catch (failure: unknown) {
    const code = storageCode(failure);
    deps.report('receipt.download_failed', code);
    return { ok: false, failure: FAILURE_FOR[code] ?? 'failed' };
  }
  try {
    if ((await deps.sha256(path)) !== receipt.sha256) {
      deps.discard(path);
      deps.report('receipt.download_failed', 'receipt.hash_mismatch');
      return { ok: false, failure: 'corrupt' };
    }
    deps.save(receipt.id, path);
  } catch {
    deps.report('receipt.download_failed', 'receipt.unreadable');
    return { ok: false, failure: 'failed' };
  }
  return { ok: true, path };
}

import type { RemovalJob, UploadJob } from '@muslim-give/local-db';

/** R-RCP-04: how long a receipt waits after its first failed try, and the longest it ever waits. */
export const FIRST_RETRY_MS = 5_000;
export const LONGEST_RETRY_MS = 60 * 60 * 1000;
/** How long a failed cloud removal waits before it is tried again. */
export const REMOVAL_RETRY_MS = 30_000;
/** How many files one pass handles, so a long queue never blocks the rest of the sync. */
export const PASS_LIMIT = 20;

/** How long after an upload the app asks the cloud whether the server refused the file. */
export const REJECTION_CHECK_MS = 30_000;
/** How long a failed look at the refusals waits before it is tried again. */
export const REJECTION_RETRY_MS = 60_000;

/** Why the server deletes an uploaded receipt (`onReceiptUploaded`); anything else it records is ignored. */
export const REJECTION_REASONS = [
  'too_big',
  'type_not_allowed',
  'type_mismatch',
  'over_quota',
] as const;

/** A receipt file the server refused after it was uploaded. */
export interface ReceiptRejection {
  readonly id: string;
  readonly reason: string;
}

const isRejectionReason = (reason: string): boolean =>
  (REJECTION_REASONS as readonly string[]).includes(reason);

/** The Storage error that means there is no connection; the rest of the pass is not tried. */
export const NETWORK_CODE = 'storage/retry-limit-exceeded';

/**
 * Spec 8.3's back-off for a receipt that failed `attempts` times: it doubles from 5 seconds up to
 * an hour, and `random` (0 to 1) spreads phones apart by up to half the wait.
 */
export function uploadRetryMs(attempts: number, random: number): number {
  const base = Math.min(FIRST_RETRY_MS * 2 ** Math.max(attempts - 1, 0), LONGEST_RETRY_MS);
  return Math.round(base * (0.5 + random / 2));
}

/** The error's Storage code, or a fixed one: a message can hold a path or a name and is never kept. */
export function storageCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const { code } = error as { readonly code: unknown };
    if (typeof code === 'string' && code.startsWith('storage/')) return code;
  }
  return 'storage/unknown';
}

/** The error's Firestore code, or a fixed one; a message is never kept. */
export function firestoreCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const { code } = error as { readonly code: unknown };
    if (typeof code === 'string' && code.startsWith('firestore/')) return code;
  }
  return 'firestore/unknown';
}

/** The path the native upload wants: no `file://`, and no URL escapes. */
export function nativePath(uri: string): string {
  return decodeURI(uri.startsWith('file://') ? uri.slice('file://'.length) : uri);
}

/** The sooner of two waits, either of which may be absent. */
export function soonest(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.min(a, b);
}

export type ReceiptQueueEvent =
  | 'receipt.upload_failed'
  | 'receipt.removal_failed'
  | 'receipt.rejections_failed';

/** What the receipt queue needs from the database, Storage and the clock, so it is tested without them. */
export interface ReceiptQueueDeps {
  readonly uploadJobs: (limit: number) => UploadJob[];
  readonly removalJobs: (limit: number) => RemovalJob[];
  /** Sends the file to `users/{uid}/receipts/{id}`; rejects with an error that has a `storage/` code. */
  readonly upload: (job: UploadJob) => Promise<void>;
  /** Deletes the cloud copy; a copy that is already gone is success. */
  readonly removeCloud: (id: string) => Promise<void>;
  readonly markUploading: (id: string) => void;
  readonly markUploaded: (id: string) => void;
  readonly markFailed: (id: string, code: string) => void;
  readonly markRemovalDone: (id: string) => void;
  /** The server's record of refused files for this user; rejects when it cannot be read. */
  readonly rejections: () => Promise<readonly ReceiptRejection[]>;
  /** Marks an uploaded receipt as refused by the server, for a reason from `REJECTION_REASONS`. */
  readonly markRejected: (id: string, reason: string) => void;
  readonly discard: (path: string) => void;
  readonly nowMs: () => number;
  readonly random: () => number;
  readonly report: (event: ReceiptQueueEvent, code: string) => void;
}

/** When each receipt may be tried again; it lives as long as the sync that owns it. */
export type RetryTimes = Map<string, number>;

/**
 * When the refusals were last read: the server checks a file a moment after it arrives, so they are
 * read once when the queue first runs and once after each batch of uploads.
 */
export interface RejectionWatch {
  checked: boolean;
  /** When the next look is due, or null when none is. */
  checkAt: number | null;
}

export const newRejectionWatch = (): RejectionWatch => ({ checked: false, checkAt: null });

/** Milliseconds until the first waiting receipt may be tried, or null when none waits. */
function waitLeft(waiting: RetryTimes, now: number): number | null {
  let wait: number | null = null;
  for (const at of waiting.values()) wait = soonest(wait, Math.max(at - now, 0));
  return wait;
}

async function removeOne(deps: ReceiptQueueDeps, job: RemovalJob): Promise<string | null> {
  try {
    await deps.removeCloud(job.id);
    if (job.localPath !== null) deps.discard(job.localPath);
  } catch (failure: unknown) {
    return storageCode(failure);
  }
  deps.markRemovalDone(job.id);
  return null;
}

async function readRejections(
  deps: ReceiptQueueDeps,
  watch: RejectionWatch,
  now: number,
): Promise<void> {
  try {
    for (const refused of await deps.rejections()) {
      if (isRejectionReason(refused.reason)) deps.markRejected(refused.id, refused.reason);
    }
    watch.checked = true;
    watch.checkAt = null;
  } catch (failure: unknown) {
    deps.report('receipt.rejections_failed', firestoreCode(failure));
    watch.checkAt = now + REJECTION_RETRY_MS;
  }
}

/**
 * One pass over the receipt queue (R-RCP-04, R-RCP-07): first the cloud copies of removed
 * receipts, then the files that are not uploaded yet. A failed file is counted, kept, and waits
 * longer each time; with no connection the pass stops at once. Returns how long until something
 * may be tried again, or null when nothing waits. Only error codes are reported. After an upload,
 * and when it first runs, it also reads which files the server refused and marks those receipts
 * (spec 10.11), so a file that is not in the cloud is never shown as saved.
 */
export async function processReceiptQueue(
  deps: ReceiptQueueDeps,
  waiting: RetryTimes,
  watch: RejectionWatch,
): Promise<number | null> {
  let uploaded = 0;
  for (const job of deps.removalJobs(PASS_LIMIT)) {
    const key = `remove:${job.id}`;
    if ((waiting.get(key) ?? 0) > deps.nowMs()) continue;
    const code = await removeOne(deps, job);
    if (code === null) {
      waiting.delete(key);
      continue;
    }
    deps.report('receipt.removal_failed', code);
    waiting.set(key, deps.nowMs() + REMOVAL_RETRY_MS);
  }
  for (const job of deps.uploadJobs(PASS_LIMIT)) {
    if ((waiting.get(job.id) ?? 0) > deps.nowMs()) continue;
    deps.markUploading(job.id);
    try {
      await deps.upload(job);
    } catch (failure: unknown) {
      const code = storageCode(failure);
      deps.markFailed(job.id, code);
      deps.report('receipt.upload_failed', code);
      waiting.set(job.id, deps.nowMs() + uploadRetryMs(job.attempts + 1, deps.random()));
      if (code === NETWORK_CODE) break;
      continue;
    }
    deps.markUploaded(job.id);
    waiting.delete(job.id);
    uploaded += 1;
  }
  if (uploaded > 0) watch.checkAt = deps.nowMs() + REJECTION_CHECK_MS;
  const due = !watch.checked || (watch.checkAt !== null && watch.checkAt <= deps.nowMs());
  if (due) await readRejections(deps, watch, deps.nowMs());
  const now = deps.nowMs();
  return soonest(
    waitLeft(waiting, now),
    watch.checkAt === null ? null : Math.max(watch.checkAt - now, 0),
  );
}

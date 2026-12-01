import { isNewer, parseHlc, type Hlc, type Instant } from '@muslim-give/domain';
import type { SqlExecutor } from './executor.js';
import {
  acknowledge,
  markFailed,
  markPermanentFailure,
  takeBatch,
  type OutboxRow,
} from './outbox.js';

/** One document to write remotely: the outbox row's whole-record snapshot (spec 8.2). */
export interface RemoteWrite {
  readonly collection: string;
  readonly recordId: string;
  /** The record in camelCase with `_hlc` and `_deleted`. The adapter adds `_deviceId`, `_schema` and `_serverUpdatedAt`. */
  readonly payload: Readonly<Record<string, unknown>>;
}

export type WriteResult =
  /** Firestore acknowledged every write. */
  | { readonly status: 'ok' }
  /** The security rules refused it: a stale `_hlc`, or a record the rules do not accept. */
  | { readonly status: 'rejected' }
  /** Offline, a timeout or a server hiccup: try again later. */
  | { readonly status: 'transient'; readonly code: string };

export type StampResult =
  | { readonly status: 'ok'; readonly hlc: string | null }
  | { readonly status: 'transient'; readonly code: string };

/** What the push needs from Firestore, so the engine is tested without it. */
export interface PushPort {
  /** One batched write of up to 400 documents; all or nothing. */
  writeBatch(writes: readonly RemoteWrite[]): Promise<WriteResult>;
  /** The `_hlc` stored remotely for a record, or null when there is none. */
  remoteHlc(collection: string, recordId: string): Promise<StampResult>;
}

export interface PushSummary {
  /** Rows Firestore accepted. */
  readonly sent: number;
  /** Rows dropped because the remote copy is newer; the next pull brings it in (spec 8.3 step 4). */
  readonly stale: number;
  /** Rows parked for a fix release because the rules refuse them for another reason (step 5). */
  readonly parked: number;
  /** A transient failure stopped the push; rows are scheduled for a later try. */
  readonly retryLater: boolean;
}

export interface PushContext {
  readonly now: () => Instant;
  /** A number in [0, 1) for the retry jitter. */
  readonly random: () => number;
}

const toWrite = (row: OutboxRow): RemoteWrite => ({
  collection: row.collection,
  recordId: row.recordId,
  payload: JSON.parse(row.payload) as Record<string, unknown>,
});

/** Schedules a later try; a row whose next try would fall beyond the supported years is parked. */
function scheduleRetry(
  db: SqlExecutor,
  rows: readonly OutboxRow[],
  code: string,
  context: PushContext,
): void {
  for (const row of rows) {
    const scheduled = markFailed(db, row.seq, code, context.now(), context.random());
    if (!scheduled.ok) markPermanentFailure(db, row.seq, 'sync.retry_out_of_range');
  }
}

/**
 * Spec 8.3: sends the outbox in batches of up to 400. A batch the rules refuse is retried one row
 * at a time; a row that is still refused is dropped when the remote copy is newer, and parked
 * otherwise. Transient failures back off and stop the push. Rows leave the outbox only after
 * Firestore has acknowledged them, so a crash at any point resends rather than loses.
 */
export async function pushOutbox(
  db: SqlExecutor,
  port: PushPort,
  context: PushContext,
): Promise<PushSummary> {
  let sent = 0;
  let stale = 0;
  let parked = 0;
  for (;;) {
    const batch = takeBatch(db, context.now());
    if (batch.length === 0) return { sent, stale, parked, retryLater: false };
    const result = await port.writeBatch(batch.map(toWrite));
    if (result.status === 'ok') {
      acknowledge(
        db,
        batch.map((row) => row.seq),
      );
      sent += batch.length;
      continue;
    }
    if (result.status === 'transient') {
      scheduleRetry(db, batch, result.code, context);
      return { sent, stale, parked, retryLater: true };
    }
    for (const row of batch) {
      const single = await port.writeBatch([toWrite(row)]);
      if (single.status === 'ok') {
        acknowledge(db, [row.seq]);
        sent += 1;
      } else if (single.status === 'transient') {
        scheduleRetry(db, [row], single.code, context);
        return { sent, stale, parked, retryLater: true };
      } else {
        const remote = await port.remoteHlc(row.collection, row.recordId);
        if (remote.status === 'transient') {
          scheduleRetry(db, [row], remote.code, context);
          return { sent, stale, parked, retryLater: true };
        }
        // The rules refuse an equal clock too, so a write that landed after its first try timed out
        // comes back refused: when the remote copy is this very change, it is already saved.
        if (remote.hlc === row.hlc) {
          acknowledge(db, [row.seq]);
          sent += 1;
          continue;
        }
        const remoteIsNewer =
          remote.hlc !== null &&
          parseHlc(remote.hlc).ok &&
          isNewer(remote.hlc as Hlc, row.hlc as Hlc);
        if (remoteIsNewer) {
          acknowledge(db, [row.seq]);
          stale += 1;
        } else {
          markPermanentFailure(db, row.seq, 'sync.rejected');
          parked += 1;
        }
      }
    }
  }
}

import { err, type AppError, type Result } from '@muslim-give/domain';
import type { SqlExecutor } from './executor.js';
import { pendingCount } from './outbox.js';
import { firstOpen, type FirstOpenInput } from './profile.js';
import { PULL_ORDER } from './sync-pull.js';

/** The tables that only this phone holds; wiped with the records on sign-out (spec 8.7). */
const LOCAL_TABLES = [
  'outbox',
  'sync_state',
  'ref_cache',
  'official_dates_cache',
  'notification_schedule',
  'device',
] as const;

/** Deletes every record and local table, then writes the first-open profile, in one transaction. */
function wipeEverything(db: SqlExecutor, input: FirstOpenInput): Result<void, AppError> {
  return db.transaction(() => {
    for (const table of [...PULL_ORDER].reverse()) db.run(`delete from ${table}`);
    for (const table of LOCAL_TABLES) db.run(`delete from ${table}`);
    return firstOpen(db, input);
  });
}

/**
 * Spec 8.7: sign-out is allowed only when nothing waits to upload, then the phone is wiped and
 * starts again as a new guest: no records, no queue, a new install identity and a first-open
 * profile. The records stay in the account and return on the next sign-in. Done in one
 * transaction, so a failure leaves the phone as it was.
 */
export function wipeForSignOut(db: SqlExecutor, input: FirstOpenInput): Result<void, AppError> {
  if (pendingCount(db) > 0) return err({ code: 'signout.unsent' });
  try {
    return wipeEverything(db, input);
  } catch {
    // The transaction is undone, so the phone is as it was; the caller shows a calm message.
    return err({ code: 'signout.failed' });
  }
}

/**
 * Spec 9.7: after the server has deleted the account, the phone is wiped the same way. Unsent
 * changes do not stop it, because the account they belonged to no longer exists.
 */
export function wipeForDelete(db: SqlExecutor, input: FirstOpenInput): Result<void, AppError> {
  try {
    return wipeEverything(db, input);
  } catch {
    return err({ code: 'delete.wipe_failed' });
  }
}

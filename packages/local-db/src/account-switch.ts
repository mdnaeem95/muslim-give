import { err, makeHlc, ok, type AppError, type Result } from '@muslim-give/domain';
import type { SqlExecutor } from './executor.js';
import { readInstallId } from './device.js';
import { whole } from './row.js';

/** The tables whose rows are the person's own records, not settings (spec 7.5). */
const RECORD_TABLES = ['donations', 'recurring_rules', 'eid_plans', 'receipts'] as const;

/**
 * Whether this phone holds anything the person made: a donation, a monthly rule, an Eid plan or a
 * receipt that is not deleted. Settings (profile, budget, prompt state) do not count: signing in
 * to an existing account takes the account's values for those (spec 9.5).
 */
export function hasUserRecords(db: SqlExecutor): boolean {
  return RECORD_TABLES.some((table) =>
    db.all(`select count(*) as n from ${table} where deleted = 0`).some((row) => whole(row.n) > 0),
  );
}

/**
 * Spec 9.5, "a user on a new phone with no records who signs in": readies this phone to receive an
 * existing account's settings. Call it after the sign-in succeeded and before sync runs for the
 * new user. The phone's profile, budget and prompt state are given the oldest possible time, so
 * the account's copies always win the next pull; nothing queued for the old guest user is
 * uploaded to the account; and the pull cursors restart so the whole account is read.
 */
export function resetForAccount(db: SqlExecutor): Result<void, AppError> {
  const installId = readInstallId(db);
  if (installId === null) return err({ code: 'device.missing' });
  const oldest = makeHlc({ millis: 0, counter: 0 }, installId);
  if (!oldest.ok) return err(oldest.error);
  return db.transaction(() => {
    for (const table of ['profile', 'budget', 'prompt_state'] as const) {
      db.run(`update ${table} set hlc = ?`, [oldest.value]);
    }
    db.run('delete from outbox');
    db.run('delete from sync_state');
    return ok(undefined);
  });
}

import type { Hlc, Instant, MonthKey, OccurrenceToCreate } from '@muslim-give/domain';
import type { SqlExecutor, SqlValue } from './executor.js';
import { recordChange } from './outbox.js';
import { payloadFields } from './payload.js';
import { nullableText, text } from './row.js';

/** The upload payload of an occurrence row: camelCase fields plus `_hlc` and `_deleted` (spec 7.2). */
function payload(
  fields: Record<string, SqlValue>,
  hlc: Hlc,
  deleted: boolean,
): Record<string, unknown> {
  return { ...fields, _hlc: hlc, _deleted: deleted };
}

/**
 * Saves an occurrence the generator made (R-REC-03) and queues it for upload, in the caller's
 * transaction. The ID is deterministic, so the same month on another device is the same record.
 */
export function insertOccurrence(
  db: SqlExecutor,
  occurrence: OccurrenceToCreate,
  now: Instant,
  hlc: Hlc,
): void {
  const fields: Record<string, SqlValue> = {
    id: occurrence.id,
    createdAt: now,
    updatedAt: now,
    ruleId: occurrence.ruleId,
    month: occurrence.month,
    dueDate: occurrence.dueDate,
    status: occurrence.status,
    amountMinor: occurrence.amountMinor,
    currency: occurrence.currency,
    donationId: occurrence.donationId,
  };
  recordChange(
    db,
    {
      collection: 'recurring_occurrences',
      recordId: occurrence.id,
      op: 'upsert',
      hlc,
      payload: payload(fields, hlc, false),
    },
    () => {
      db.run(
        `insert into recurring_occurrences
           (id, created_at, updated_at, hlc, rule_id, month, due_date, status, amount_minor,
            currency, donation_id)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          occurrence.id,
          now,
          now,
          hlc,
          occurrence.ruleId,
          occurrence.month,
          occurrence.dueDate,
          occurrence.status,
          occurrence.amountMinor,
          occurrence.currency,
          occurrence.donationId,
        ],
      );
    },
  );
}

/**
 * Moves an occurrence to a new state and queues the change, in the caller's transaction. The
 * linked donation is kept, or set when a confirm-mode month is logged (R-REC-06).
 */
export function settleOccurrence(
  db: SqlExecutor,
  row: Record<string, SqlValue>,
  status: 'logged' | 'declined',
  donationId: string | null,
  now: Instant,
  hlc: Hlc,
): void {
  const id = text(row.id);
  recordChange(
    db,
    {
      collection: 'recurring_occurrences',
      recordId: id,
      op: 'upsert',
      hlc,
      payload: payload({ ...payloadFields(row), updatedAt: now, status, donationId }, hlc, false),
    },
    () => {
      db.run(
        `update recurring_occurrences set status = ?, donation_id = ?, updated_at = ?, hlc = ?
         where id = ?`,
        [status, donationId, now, hlc, id],
      );
    },
  );
}

/**
 * R-LOG-06: deleting an entry that a monthly rule made turns that month into `declined`, so it is
 * never made again. Does nothing when the month has no live occurrence still waiting or logged.
 * It shares the clock reading of the delete that caused it, in the caller's transaction.
 */
export function declineOccurrence(
  db: SqlExecutor,
  ruleId: string,
  month: MonthKey,
  now: Instant,
  hlc: Hlc,
): void {
  const [row] = db.all(
    `select * from recurring_occurrences
     where rule_id = ? and month = ? and deleted = 0 and status in ('pending', 'logged')`,
    [ruleId, month],
  );
  if (row === undefined) return;
  settleOccurrence(db, row, 'declined', nullableText(row.donation_id), now, hlc);
}

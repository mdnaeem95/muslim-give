import {
  resumeFromMonthOnResume,
  type CivilDate,
  type Hlc,
  type Instant,
  type RecurringStatus,
} from '@muslim-give/domain';
import { nextHlc } from './device.js';
import type { SqlExecutor, SqlValue } from './executor.js';
import { settleOccurrence } from './occurrences.js';
import { recordChange } from './outbox.js';
import { columnOf, payloadFields, uploadPayload } from './payload.js';
import { whole } from './row.js';

export type RuleChangeOutcome =
  | { readonly status: 'saved' }
  | { readonly status: 'invalid_amount' }
  | { readonly status: 'not_found' }
  | { readonly status: 'failed'; readonly code: string };

/**
 * Changes one monthly rule and queues the whole rule for upload, in one transaction. It only
 * applies to a live rule in one of the `from` states; anything else is `not_found` and writes
 * nothing. `after` runs inside the same transaction with the change's clock reading.
 */
function changeRule(
  db: SqlExecutor,
  id: string,
  from: readonly RecurringStatus[],
  changes: (row: Record<string, SqlValue>) => Record<string, SqlValue>,
  now: Instant,
  wallMillis: number,
  after?: (hlc: Hlc) => void,
): RuleChangeOutcome {
  return db.transaction((): RuleChangeOutcome => {
    const [row] = db.all(
      `select * from recurring_rules where id = ? and deleted = 0 and status in (${from
        .map(() => '?')
        .join(', ')})`,
      [id, ...from],
    );
    if (row === undefined) return { status: 'not_found' };
    const hlc = nextHlc(db, wallMillis);
    if (!hlc.ok) return { status: 'failed', code: hlc.error.code };
    const fields = { ...changes(row), updatedAt: now };
    recordChange(
      db,
      {
        collection: 'recurring_rules',
        recordId: id,
        op: 'upsert',
        hlc: hlc.value,
        payload: uploadPayload({ ...payloadFields(row), ...fields }, hlc.value, false),
      },
      () => {
        const columns = Object.keys(fields).map(columnOf);
        db.run(
          `update recurring_rules set ${columns.map((column) => `${column} = ?`).join(', ')}, hlc = ?
           where id = ?`,
          [...Object.values(fields), hlc.value, id],
        );
      },
    );
    if (after !== undefined) after(hlc.value);
    return { status: 'saved' };
  });
}

/** R-REC-07: nothing is generated while a rule is paused. */
export function pauseRule(
  db: SqlExecutor,
  id: string,
  now: Instant,
  wallMillis: number,
): RuleChangeOutcome {
  return changeRule(db, id, ['active'], () => ({ status: 'paused' }), now, wallMillis);
}

/**
 * R-REC-07: resuming starts next month if this month's due date has passed, otherwise this month.
 * The months skipped while paused stay skipped.
 */
export function resumeRule(
  db: SqlExecutor,
  id: string,
  today: CivilDate,
  now: Instant,
  wallMillis: number,
): RuleChangeOutcome {
  return changeRule(
    db,
    id,
    ['paused'],
    (row) => ({
      status: 'active',
      resumeFromMonth: resumeFromMonthOnResume(whole(row.day_of_month), today),
    }),
    now,
    wallMillis,
  );
}

/**
 * R-REC-08: stops a rule for good and declines the months still waiting for an answer. Entries
 * already logged stay.
 */
export function stopRule(
  db: SqlExecutor,
  id: string,
  now: Instant,
  wallMillis: number,
): RuleChangeOutcome {
  return changeRule(
    db,
    id,
    ['active', 'paused'],
    () => ({ status: 'stopped' }),
    now,
    wallMillis,
    (hlc) => {
      const waiting = db.all(
        `select * from recurring_occurrences where rule_id = ? and deleted = 0 and status = 'pending'`,
        [id],
      );
      for (const occurrence of waiting) {
        settleOccurrence(db, occurrence, 'declined', null, now, hlc);
      }
    },
  );
}

/**
 * R-REC-09: the new amount applies to months made from now on; months already made, and months
 * waiting for an answer, keep the amount they were made with.
 */
export function changeRuleAmount(
  db: SqlExecutor,
  id: string,
  amountMinor: number,
  now: Instant,
  wallMillis: number,
): RuleChangeOutcome {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) return { status: 'invalid_amount' };
  return changeRule(db, id, ['active', 'paused'], () => ({ amountMinor }), now, wallMillis);
}

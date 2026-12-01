import {
  reconcile,
  type AppError,
  type CivilDate,
  type Instant,
  type MonthKey,
  type OccurrenceStatus,
  type ReconcileFix,
  type ReconcileSnapshot,
  type Result,
  err,
  ok,
} from '@muslim-give/domain';
import { nextHlc } from './device.js';
import type { SqlExecutor } from './executor.js';
import { insertOccurrence, settleOccurrence } from './occurrences.js';
import { nullableText, text, whole } from './row.js';

function snapshotOf(db: SqlExecutor): ReconcileSnapshot {
  return {
    donations: db
      .all(
        `select id, deleted, date, amount_minor, currency, recurring_rule_id, occurrence_month,
                eid_person_id from donations`,
      )
      .map((row) => ({
        id: text(row.id),
        deleted: whole(row.deleted) === 1,
        date: text(row.date) as CivilDate,
        amountMinor: whole(row.amount_minor),
        currency: text(row.currency),
        recurringRuleId: nullableText(row.recurring_rule_id),
        occurrenceMonth: nullableText(row.occurrence_month) as MonthKey | null,
        eidPersonId: nullableText(row.eid_person_id),
      })),
    eidPeople: db.all('select id, deleted, donation_id from eid_people').map((row) => ({
      id: text(row.id),
      deleted: whole(row.deleted) === 1,
      donationId: nullableText(row.donation_id),
    })),
    occurrences: db
      .all('select id, deleted, rule_id, month, status, donation_id from recurring_occurrences')
      .map((row) => ({
        id: text(row.id),
        deleted: whole(row.deleted) === 1,
        ruleId: text(row.rule_id),
        month: text(row.month) as MonthKey,
        status: text(row.status) as OccurrenceStatus,
        donationId: nullableText(row.donation_id),
      })),
    receipts: db.all('select id, deleted, donation_id from receipts').map((row) => ({
      id: text(row.id),
      deleted: whole(row.deleted) === 1,
      donationId: text(row.donation_id),
    })),
  };
}

/**
 * Spec 8.6: after a pull, repairs links that last-writer-wins can leave inconsistent, as ordinary
 * changes that upload like any other. Returns how many fixes were written. Only the monthly-giving
 * fixes are applied for now; the Eid and receipt fixes arrive with those features, which cannot
 * produce such records yet. `plan` is the domain's `reconcile`, replaceable in tests.
 */
export function reconcileLocal(
  db: SqlExecutor,
  now: Instant,
  wallMillis: number,
  plan: (snapshot: ReconcileSnapshot) => ReconcileFix[] = reconcile,
): Result<number, AppError> {
  return db.transaction(() => {
    let written = 0;
    for (const fix of plan(snapshotOf(db))) {
      if (fix.kind === 'decline_occurrence') {
        const [row] = db.all('select * from recurring_occurrences where id = ?', [
          fix.occurrenceId,
        ]);
        if (row === undefined) return err({ code: 'reconcile.occurrence_missing' });
        const hlc = nextHlc(db, wallMillis);
        if (!hlc.ok) return hlc;
        settleOccurrence(db, row, 'declined', nullableText(row.donation_id), now, hlc.value);
        written += 1;
      } else if (fix.kind === 'create_occurrence') {
        const hlc = nextHlc(db, wallMillis);
        if (!hlc.ok) return hlc;
        insertOccurrence(db, fix.occurrence, now, hlc.value);
        written += 1;
      }
    }
    return ok(written);
  });
}

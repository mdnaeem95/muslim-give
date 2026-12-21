import {
  occurrenceDonationId,
  type CivilDate,
  type Instant,
  type MonthKey,
} from '@muslim-give/domain';
import { nextHlc } from './device.js';
import { createDonation, type StoredDonation } from './donations.js';
import type { SqlExecutor } from './executor.js';
import { settleOccurrence } from './occurrences.js';
import { donationFor, readRule, toRule } from './recurring.js';
import { nullableText, text, whole } from './row.js';

/** A confirm-mode month waiting for "Did it go out?" (R-REC-06). */
export interface PendingMonth {
  readonly occurrenceId: string;
  readonly month: MonthKey;
  /** The gift as it would be logged, with the amount the month was made with. */
  readonly donation: StoredDonation;
}

/**
 * R-REC-06: for each rule that is not stopped, its oldest month still waiting, oldest rule first.
 * The amount is the one the month was made with, even if the rule has changed since (R-REC-09).
 */
export function pendingMonths(db: SqlExecutor): PendingMonth[] {
  const rows = db.all(
    `select o.id as occ_id, o.month as occ_month, o.due_date as occ_due,
            o.amount_minor as occ_amount, o.currency as occ_currency, r.*
     from recurring_occurrences o join recurring_rules r on r.id = o.rule_id
     where o.deleted = 0 and o.status = 'pending' and r.deleted = 0 and r.status <> 'stopped'
     order by r.created_at, r.id, o.month`,
  );
  const oldest = new Map<string, PendingMonth>();
  for (const row of rows) {
    const rule = toRule(row);
    if (oldest.has(rule.id)) continue;
    const month = text(row.occ_month) as MonthKey;
    oldest.set(rule.id, {
      occurrenceId: text(row.occ_id),
      month,
      donation: {
        ...donationFor(rule, {
          dueDate: text(row.occ_due) as CivilDate,
          amountMinor: whole(row.occ_amount),
          currency: text(row.occ_currency),
        }),
        id: occurrenceDonationId(rule.id, month),
      },
    });
  }
  return [...oldest.values()];
}

export type AnswerOutcome =
  | { readonly status: 'logged'; readonly amountMinor: number; readonly currency: string }
  | { readonly status: 'declined' }
  | { readonly status: 'not_found' }
  | { readonly status: 'failed'; readonly code: string };

/**
 * R-REC-06: "Yes, log it" creates the donation with the month's own amount and date; "It didn't"
 * marks the month declined. Either way the change and its upload are written together. A month
 * that is no longer waiting (answered on another device, say) is reported and nothing is written.
 */
export function answerPending(
  db: SqlExecutor,
  occurrenceId: string,
  wentOut: boolean,
  now: Instant,
  wallMillis: number,
): AnswerOutcome {
  return db.transaction((): AnswerOutcome => {
    const [row] = db.all(
      `select * from recurring_occurrences
       where id = ? and deleted = 0 and status = 'pending'`,
      [occurrenceId],
    );
    if (row === undefined) return { status: 'not_found' };
    const rule = readRule(db, text(row.rule_id));
    if (rule === null) return { status: 'not_found' };
    const hlc = nextHlc(db, wallMillis);
    if (!hlc.ok) return { status: 'failed', code: hlc.error.code };
    if (!wentOut) {
      settleOccurrence(db, row, 'declined', nullableText(row.donation_id), now, hlc.value);
      return { status: 'declined' };
    }
    const month = text(row.month) as MonthKey;
    const donationId = occurrenceDonationId(rule.id, month);
    const donation = donationFor(rule, {
      dueDate: text(row.due_date) as CivilDate,
      amountMinor: whole(row.amount_minor),
      currency: text(row.currency),
    });
    createDonation(db, {
      id: donationId,
      now,
      hlc: hlc.value,
      donation,
      recurring: { ruleId: rule.id, month },
    });
    settleOccurrence(db, row, 'logged', donationId, now, hlc.value);
    return { status: 'logged', amountMinor: donation.amountMinor, currency: donation.currency };
  });
}

/**
 * The month of a rule that is waiting for "Did it go out?", or null when it is not (answered, on
 * this or another phone; or not made yet). A notification button names the rule and the month, and
 * this is how the app finds the record to answer.
 */
export function findPendingOccurrence(
  db: SqlExecutor,
  ruleId: string,
  month: MonthKey,
): string | null {
  const [row] = db.all(
    `select id from recurring_occurrences
     where rule_id = ? and month = ? and deleted = 0 and status = 'pending'`,
    [ruleId, month],
  );
  return row === undefined ? null : text(row.id);
}

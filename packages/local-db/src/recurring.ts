import {
  RECURRING_MODES,
  RECURRING_STATUSES,
  err,
  generateOccurrences,
  ok,
  type AppError,
  type CivilDate,
  type Hlc,
  type Instant,
  type MonthKey,
  type NewDonation,
  type OccurrenceToCreate,
  type RecurringRule,
  type RecurringStatus,
  type RuleFields,
  type Result,
} from '@muslim-give/domain';
import { nextHlc } from './device.js';
import { createDonation, readGift } from './donations.js';
import type { SqlExecutor, SqlValue } from './executor.js';
import { insertOccurrence } from './occurrences.js';
import { recordChange } from './outbox.js';
import { columnOf } from './payload.js';
import { choice, nullableText, text, whole } from './row.js';

export type { RuleFields };

export interface StoredRule extends RuleFields {
  readonly id: string;
  readonly status: RecurringStatus;
  readonly resumeFromMonth: MonthKey | null;
  readonly backfillDecided: boolean;
}

export interface CreateRuleInput {
  readonly id: string;
  readonly now: Instant;
  readonly hlc: Hlc;
  readonly rule: RuleFields;
  /** R-REC-05: "No" to the back-fill question sets this to the current month. */
  readonly resumeFromMonth: MonthKey | null;
  readonly backfillDecided: boolean;
}

/** Saves a monthly rule and queues it for upload, together (spec 8.2). */
export function createRule(db: SqlExecutor, input: CreateRuleInput): void {
  const { rule } = input;
  const fields: Record<string, SqlValue> = {
    id: input.id,
    createdAt: input.now,
    updatedAt: input.now,
    category: rule.category,
    recipientName: rule.recipientName,
    recipientRefId: null,
    relationship: rule.relationship,
    relationshipSide: rule.relationshipSide,
    relationshipLine: rule.relationshipLine,
    occasion: rule.occasion,
    occasionOther: rule.occasionOther,
    givingType: rule.givingType,
    onBehalf: rule.onBehalf,
    onBehalfName: rule.onBehalfName,
    note: rule.note,
    amountMinor: rule.amountMinor,
    currency: rule.currency,
    countryCode: rule.countryCode,
    dayOfMonth: rule.dayOfMonth,
    startMonth: rule.startMonth,
    mode: rule.mode,
    status: 'active',
    resumeFromMonth: input.resumeFromMonth,
    backfillDecided: input.backfillDecided ? 1 : 0,
  };
  const names = ['hlc', ...Object.keys(fields).map(columnOf)];
  const values = [input.hlc, ...Object.values(fields)];
  recordChange(
    db,
    {
      collection: 'recurring_rules',
      recordId: input.id,
      op: 'upsert',
      hlc: input.hlc,
      payload: { ...fields, _hlc: input.hlc, _deleted: false },
    },
    () => {
      db.run(
        `insert into recurring_rules (${names.join(', ')}) values (${names.map(() => '?').join(', ')})`,
        values,
      );
    },
  );
}

export function toRule(raw: Record<string, SqlValue>): StoredRule {
  return {
    ...readGift(raw),
    id: text(raw.id),
    dayOfMonth: whole(raw.day_of_month),
    startMonth: text(raw.start_month) as MonthKey,
    mode: choice(RECURRING_MODES, raw.mode),
    status: choice(RECURRING_STATUSES, raw.status),
    resumeFromMonth: nullableText(raw.resume_from_month) as MonthKey | null,
    backfillDecided: whole(raw.backfill_decided) === 1,
  };
}

/** One monthly rule, or null when there is none with this ID or it was deleted. */
export function readRule(db: SqlExecutor, id: string): StoredRule | null {
  const [raw] = db.all('select * from recurring_rules where id = ? and deleted = 0', [id]);
  return raw === undefined ? null : toRule(raw);
}

/** Every monthly rule that has not been deleted, oldest first. */
export function readRules(db: SqlExecutor): StoredRule[] {
  return db
    .all('select * from recurring_rules where deleted = 0 order by created_at, id')
    .map(toRule);
}

function asDomainRule(rule: StoredRule): RecurringRule {
  return {
    id: rule.id,
    dayOfMonth: rule.dayOfMonth,
    startMonth: rule.startMonth,
    resumeFromMonth: rule.resumeFromMonth,
    mode: rule.mode,
    status: rule.status,
    amountMinor: rule.amountMinor,
    currency: rule.currency,
  };
}

/** The donation an automatic occurrence logs: the rule's gift, dated the due date (R-REC-03). */
export function donationFor(
  rule: StoredRule,
  occurrence: Pick<OccurrenceToCreate, 'dueDate' | 'amountMinor' | 'currency'>,
): NewDonation {
  return {
    date: occurrence.dueDate,
    amountMinor: occurrence.amountMinor,
    currency: occurrence.currency,
    countryCode: rule.countryCode,
    category: rule.category,
    recipientName: rule.recipientName,
    relationship: rule.relationship,
    relationshipSide: rule.relationshipSide,
    relationshipLine: rule.relationshipLine,
    occasion: rule.occasion,
    occasionOther: rule.occasionOther,
    givingType: rule.givingType,
    onBehalf: rule.onBehalf,
    onBehalfName: rule.onBehalfName,
    note: rule.note,
    source: 'recurring',
  };
}

export interface GenerationResult {
  /** Automatic months added to the log (R-REC-04: "{n} monthly donations added..."). */
  readonly logged: number;
  /** Confirm-mode months now waiting for "Did it go out?". */
  readonly pending: number;
}

/**
 * R-REC-03 and R-REC-04: for every active rule, adds the months that are due and not yet there.
 * Automatic months are logged with their donation, confirm months wait. It runs on app open, on
 * return to the foreground and after a sync; the IDs are fixed by rule and month, so running it
 * again, or on a second device, adds nothing twice. All of it is one transaction.
 */
export function generateDue(
  db: SqlExecutor,
  today: CivilDate,
  now: Instant,
  wallMillis: number,
): Result<GenerationResult, AppError> {
  return db.transaction(() => {
    let logged = 0;
    let pending = 0;
    for (const rule of readRules(db).filter((candidate) => candidate.status === 'active')) {
      // Deleted months count too: the unique index covers every row, and a month stays decided.
      const months = db
        .all('select month from recurring_occurrences where rule_id = ?', [rule.id])
        .map((row) => text(row.month) as MonthKey);
      for (const occurrence of generateOccurrences(asDomainRule(rule), months, today)) {
        // One clock reading covers the month's donation and its occurrence, which are one change.
        const hlc = nextHlc(db, wallMillis);
        if (!hlc.ok) return err(hlc.error);
        if (occurrence.status === 'logged') {
          createDonation(db, {
            id: text(occurrence.donationId),
            now,
            hlc: hlc.value,
            donation: donationFor(rule, occurrence),
            recurring: { ruleId: rule.id, month: occurrence.month },
          });
          logged += 1;
        } else {
          pending += 1;
        }
        insertOccurrence(db, occurrence, now, hlc.value);
      }
    }
    return ok({ logged, pending });
  });
}

import {
  CATEGORIES,
  OCCASIONS,
  REMINDER_LABEL_MAX,
  RELATIONSHIPS,
  RELATIONSHIP_LINES,
  RELATIONSHIP_SIDES,
  err,
  findMatchingReminder,
  ok,
  parseCivilDate,
  parseMonthDay,
  reminderMonthDay,
  type AppError,
  type Category,
  type CivilDate,
  type Hlc,
  type Instant,
  type MonthDay,
  type NewDonation,
  type Occasion,
  type Relationship,
  type RelationshipLine,
  type RelationshipSide,
  type Result,
} from '@muslim-give/domain';
import { nextHlc } from './device.js';
import type { SqlExecutor, SqlValue } from './executor.js';
import { recordChange } from './outbox.js';
import { columnOf, payloadFields } from './payload.js';
import { choice, nullableChoice, nullableText, text } from './row.js';

/** A yearly reminder: a date to remember and what the person gave last time (spec 10.6). */
export interface StoredReminder {
  readonly id: string;
  readonly label: string;
  readonly monthDay: MonthDay;
  readonly occasion: Occasion;
  readonly category: Category;
  readonly recipientName: string | null;
  readonly relationship: Relationship | null;
  readonly relationshipSide: RelationshipSide | null;
  readonly relationshipLine: RelationshipLine | null;
  readonly lastAmountMinor: number | null;
  readonly lastCurrency: string | null;
  readonly lastDate: CivilDate | null;
  readonly sourceDonationId: string | null;
}

const nullableWhole = (value: SqlValue | undefined): number | null => {
  if (value === null) return null;
  if (typeof value !== 'number') throw new Error('row.corrupt');
  return value;
};

function toReminder(raw: Record<string, SqlValue>): StoredReminder {
  const monthDay = parseMonthDay(text(raw.month_day));
  if (!monthDay.ok) throw new Error('row.corrupt');
  const lastDateText = nullableText(raw.last_date);
  let lastDate: CivilDate | null = null;
  if (lastDateText !== null) {
    const parsed = parseCivilDate(lastDateText);
    if (!parsed.ok) throw new Error('row.corrupt');
    lastDate = parsed.value;
  }
  return {
    id: text(raw.id),
    label: text(raw.label),
    monthDay: monthDay.value,
    occasion: choice(OCCASIONS, raw.occasion),
    category: choice(CATEGORIES, raw.category),
    recipientName: nullableText(raw.recipient_name),
    relationship: nullableChoice(RELATIONSHIPS, raw.relationship),
    relationshipSide: nullableChoice(RELATIONSHIP_SIDES, raw.relationship_side),
    relationshipLine: nullableChoice(RELATIONSHIP_LINES, raw.relationship_line),
    lastAmountMinor: nullableWhole(raw.last_amount_minor),
    lastCurrency: nullableText(raw.last_currency),
    lastDate,
    sourceDonationId: nullableText(raw.source_donation_id),
  };
}

/** Every reminder, in calendar order (January first), then by name (R-YR-06). Deleted ones are skipped. */
export function listReminders(db: SqlExecutor): StoredReminder[] {
  return db
    .all('select * from reminders where deleted = 0 order by month_day, lower(label), id', [])
    .map(toReminder);
}

/** One reminder, or null when there is none with this id (or it was removed). */
export function readReminder(db: SqlExecutor, id: string): StoredReminder | null {
  const [raw] = db.all('select * from reminders where id = ? and deleted = 0', [id]);
  return raw === undefined ? null : toReminder(raw);
}

export interface UpsertReminderInput {
  /** The ID used when a new reminder is made; ignored when one with the same key already exists. */
  readonly id: string;
  readonly label: string;
  /** The gift just logged: its recipient, occasion, amount and date are what the reminder keeps. */
  readonly donation: NewDonation;
  readonly donationId: string;
  readonly now: Instant;
  readonly wallMillis: number;
}

/**
 * R-YR-01, R-YR-02: makes the reminder for a gift, or, when one with the same month-day and name
 * (capitals ignored) exists, updates it with this gift instead of adding a second. The change and
 * its upload are written together (spec 8.2). Say which happened, so the screen can tell the person.
 */
export function upsertReminder(
  db: SqlExecutor,
  input: UpsertReminderInput,
): Result<'created' | 'updated', AppError> {
  const length = Array.from(input.label).length;
  if (input.label.trim() !== input.label || length < 1 || length > REMINDER_LABEL_MAX) {
    return err({ code: 'reminder.label_invalid' });
  }
  const { donation } = input;
  const monthDay = reminderMonthDay(donation.date);
  return db.transaction((): Result<'created' | 'updated', AppError> => {
    const hlc = nextHlc(db, input.wallMillis);
    if (!hlc.ok) return hlc;
    const kept: Record<string, SqlValue> = {
      label: input.label,
      occasion: donation.occasion,
      category: donation.category,
      recipientName: donation.recipientName,
      relationship: donation.relationship,
      relationshipSide: donation.relationshipSide,
      relationshipLine: donation.relationshipLine,
      lastAmountMinor: donation.amountMinor,
      lastCurrency: donation.currency,
      lastDate: donation.date,
      sourceDonationId: input.donationId,
    };
    const existing = findMatchingReminder(listReminders(db), { monthDay, label: input.label });
    if (existing === null) {
      create(db, input.id, input.now, hlc.value, { ...kept, monthDay });
      return ok('created');
    }
    const [raw] = db.all('select * from reminders where id = ?', [existing.id]);
    // The row was just read from this table, so it is there.
    change(
      db,
      raw as Record<string, SqlValue>,
      { ...kept, updatedAt: input.now },
      hlc.value,
      false,
    );
    return ok('updated');
  });
}

function create(
  db: SqlExecutor,
  id: string,
  now: Instant,
  hlc: Hlc,
  fields: Record<string, SqlValue>,
): void {
  const row: Record<string, SqlValue> = {
    id,
    createdAt: now,
    updatedAt: now,
    ...fields,
    recipientRefId: null,
  };
  const names = ['hlc', ...Object.keys(row).map(columnOf)];
  recordChange(
    db,
    {
      collection: 'reminders',
      recordId: id,
      op: 'upsert',
      hlc,
      payload: { ...row, _hlc: hlc, _deleted: false },
    },
    () => {
      db.run(
        `insert into reminders (${names.map((name) => `"${name}"`).join(', ')}) values (${names.map(() => '?').join(', ')})`,
        [hlc, ...Object.values(row)],
      );
    },
  );
}

function change(
  db: SqlExecutor,
  raw: Record<string, SqlValue>,
  edited: Record<string, SqlValue>,
  hlc: Hlc,
  deleted: boolean,
): void {
  const recordId = text(raw.id);
  recordChange(
    db,
    {
      collection: 'reminders',
      recordId,
      op: deleted ? 'delete' : 'upsert',
      hlc,
      payload: { ...payloadFields(raw), ...edited, _hlc: hlc, _deleted: deleted },
    },
    () => {
      const assignments = Object.keys(edited).map((field) => `"${columnOf(field)}" = ?`);
      db.run(`update reminders set hlc = ?, deleted = ?, ${assignments.join(', ')} where id = ?`, [
        hlc,
        deleted ? 1 : 0,
        ...Object.values(edited),
        recordId,
      ]);
    },
  );
}

/**
 * R-YR-06: removes a reminder. The row stays as a tombstone and its removal is queued, so other
 * devices drop it too. Past donations are never touched.
 */
export function removeReminder(
  db: SqlExecutor,
  id: string,
  now: Instant,
  wallMillis: number,
): Result<void, AppError> {
  return db.transaction((): Result<void, AppError> => {
    const [raw] = db.all('select * from reminders where id = ? and deleted = 0', [id]);
    if (raw === undefined) return err({ code: 'reminder.not_found' });
    const hlc = nextHlc(db, wallMillis);
    if (!hlc.ok) return hlc;
    change(db, raw, { updatedAt: now }, hlc.value, true);
    return ok(undefined);
  });
}

import {
  CATEGORIES,
  DONATION_SOURCES,
  GIVING_TYPES,
  OCCASIONS,
  ON_BEHALF,
  RELATIONSHIPS,
  RELATIONSHIP_LINES,
  RELATIONSHIP_SIDES,
  type Category,
  type AppError,
  type CivilDate,
  type DonationSource,
  type EidPacketGroupKey,
  type GivingType,
  type Hlc,
  type Instant,
  type MonthKey,
  type NewDonation,
  type Occasion,
  type OnBehalf,
  type Relationship,
  type RelationshipLine,
  type RelationshipSide,
  type Result,
  err,
  parseCivilDate,
} from '@muslim-give/domain';
import { nextHlc } from './device.js';
import type { SqlExecutor, SqlValue } from './executor.js';
import { declineOccurrence } from './occurrences.js';
import { recordChange } from './outbox.js';
import { removeReceiptsOf } from './receipts.js';
import { columnOf, payloadFields } from './payload.js';
import { choice, nullableChoice, nullableText, text, whole } from './row.js';

/** What the caller supplies besides the form: the id, the time and the clock reading (R-LOG-01). */
export interface CreateDonationInput {
  readonly id: string;
  readonly now: Instant;
  readonly hlc: Hlc;
  readonly donation: NewDonation;
  /** Set when a monthly rule made this donation (R-REC-03): which rule, and for which month. */
  readonly recurring?: { readonly ruleId: string; readonly month: MonthKey };
  /** Set when an Eid plan made this donation (R-EID-05, R-EID-07): the plan, and who or what for. */
  readonly eid?: {
    readonly planId: string;
    readonly personId: string | null;
    readonly packetGroup: EidPacketGroupKey | null;
  };
}

/**
 * Saves a donation and queues its upload in one transaction (R-LOG-01, spec 8.2). If either step
 * fails, neither is kept, so the log and the outbox cannot disagree.
 *
 * The queued payload mirrors the row in camelCase plus `_hlc` and `_deleted` (spec 7.2); the
 * uploader adds the device, schema version and server time.
 */
export function createDonation(db: SqlExecutor, input: CreateDonationInput): void {
  const { donation } = input;
  const fields: Record<string, SqlValue> = {
    id: input.id,
    createdAt: input.now,
    updatedAt: input.now,
    date: donation.date,
    amountMinor: donation.amountMinor,
    currency: donation.currency,
    countryCode: donation.countryCode,
    category: donation.category,
    recipientName: donation.recipientName,
    recipientRefId: null,
    relationship: donation.relationship,
    relationshipSide: donation.relationshipSide,
    relationshipLine: donation.relationshipLine,
    occasion: donation.occasion,
    occasionOther: donation.occasionOther,
    givingType: donation.givingType,
    onBehalf: donation.onBehalf,
    onBehalfName: donation.onBehalfName,
    note: donation.note,
    source: donation.source,
    recurringRuleId: input.recurring?.ruleId ?? null,
    occurrenceMonth: input.recurring?.month ?? null,
    eidPlanId: input.eid?.planId ?? null,
    eidPersonId: input.eid?.personId ?? null,
    eidPacketGroup: input.eid?.packetGroup ?? null,
  };
  const names = ['hlc', ...Object.keys(fields).map(columnOf)];
  const values = [input.hlc, ...Object.values(fields)];
  recordChange(
    db,
    {
      collection: 'donations',
      recordId: input.id,
      op: 'upsert',
      hlc: input.hlc,
      payload: { ...fields, _hlc: input.hlc, _deleted: false },
    },
    () => {
      db.run(
        `insert into donations (${names.join(', ')}) values (${names.map(() => '?').join(', ')})`,
        values,
      );
    },
  );
}

/** A saved donation as the log and the Dashboard show it. */
export interface StoredDonation {
  readonly id: string;
  readonly date: CivilDate;
  readonly amountMinor: number;
  readonly currency: string;
  readonly countryCode: string;
  readonly category: Category;
  readonly recipientName: string | null;
  readonly relationship: Relationship | null;
  readonly relationshipSide: RelationshipSide | null;
  readonly relationshipLine: RelationshipLine | null;
  readonly occasion: Occasion;
  readonly occasionOther: string | null;
  readonly givingType: GivingType;
  readonly onBehalf: OnBehalf;
  readonly onBehalfName: string | null;
  readonly note: string | null;
  readonly source: DonationSource;
}

/** What a gift is, without its date and source: shared by donations and monthly rules. */
export function readGift(raw: Record<string, SqlValue>): Omit<NewDonation, 'date' | 'source'> {
  return {
    amountMinor: whole(raw.amount_minor),
    currency: text(raw.currency),
    countryCode: text(raw.country_code),
    category: choice(CATEGORIES, raw.category),
    recipientName: nullableText(raw.recipient_name),
    relationship: nullableChoice(RELATIONSHIPS, raw.relationship),
    relationshipSide: nullableChoice(RELATIONSHIP_SIDES, raw.relationship_side),
    relationshipLine: nullableChoice(RELATIONSHIP_LINES, raw.relationship_line),
    occasion: choice(OCCASIONS, raw.occasion),
    occasionOther: nullableText(raw.occasion_other),
    givingType: choice(GIVING_TYPES, raw.giving_type),
    onBehalf: choice(ON_BEHALF, raw.on_behalf),
    onBehalfName: nullableText(raw.on_behalf_name),
    note: nullableText(raw.note),
  };
}

export function toDonation(raw: Record<string, SqlValue>): StoredDonation {
  const date = parseCivilDate(text(raw.date));
  if (!date.ok) throw new Error('row.corrupt');
  return {
    ...readGift(raw),
    id: text(raw.id),
    date: date.value,
    source: choice(DONATION_SOURCES, raw.source),
  };
}

/** The newest donations first, by gift date then by when they were saved. Deleted ones are skipped. */
export function latestDonations(db: SqlExecutor, limit: number): StoredDonation[] {
  return db
    .all(
      `select * from donations where deleted = 0
       order by date desc, created_at desc, id desc limit ?`,
      [limit],
    )
    .map(toDonation);
}

/** Every saved donation, newest first, for the Dashboard totals and charts (spec 10.3). */
export function allDonations(db: SqlExecutor): StoredDonation[] {
  return db
    .all(
      `select * from donations where deleted = 0
       order by date desc, created_at desc, id desc`,
      [],
    )
    .map(toDonation);
}

/**
 * The recipient names typed for gifts of this category, newest first, for "Used before" in the
 * charity list (spec 10.1). A name can repeat; the caller removes the repeats.
 */
export function recipientNames(db: SqlExecutor, category: Category): string[] {
  return db
    .all(
      `select recipient_name from donations
       where deleted = 0 and category = ? and recipient_name is not null
       order by date desc, created_at desc, id desc`,
      [category],
    )
    .map((raw) => text(raw.recipient_name));
}

/** One saved donation, or null when there is none with this id (or it was deleted). */
export function readDonation(db: SqlExecutor, id: string): StoredDonation | null {
  const [raw] = db.all('select * from donations where id = ? and deleted = 0', [id]);
  return raw === undefined ? null : toDonation(raw);
}

/**
 * Deletes a donation (R-LOG-06): the row is kept as a tombstone and the whole record is queued
 * with `_deleted: true`, together (spec 8.2), so other devices delete it too. A donation that is
 * not there is reported and nothing is written.
 */
export function deleteDonation(
  db: SqlExecutor,
  id: string,
  now: Instant,
  wallMillis: number,
): Result<void, AppError> {
  return db.transaction(() => {
    const [raw] = db.all('select * from donations where id = ? and deleted = 0', [id]);
    if (raw === undefined) return err({ code: 'donation.not_found' });
    const hlc = nextHlc(db, wallMillis);
    if (!hlc.ok) return hlc;
    const fields = payloadFields(raw);
    recordChange(
      db,
      {
        collection: 'donations',
        recordId: id,
        op: 'delete',
        hlc: hlc.value,
        payload: { ...fields, updatedAt: now, _hlc: hlc.value, _deleted: true },
      },
      () => {
        db.run('update donations set deleted = 1, updated_at = ?, hlc = ? where id = ?', [
          now,
          hlc.value,
          id,
        ]);
      },
    );
    // R-LOG-06: an entry a monthly rule made turns its month into "declined", so it stays gone.
    const ruleId = nullableText(raw.recurring_rule_id);
    if (ruleId !== null) {
      declineOccurrence(db, ruleId, text(raw.occurrence_month) as MonthKey, now, hlc.value);
    }
    // R-LOG-06: the entry's receipts go with it.
    return removeReceiptsOf(db, id, now, wallMillis);
  });
}

export interface UpdateDonationInput {
  readonly id: string;
  readonly now: Instant;
  readonly hlc: Hlc;
  readonly donation: NewDonation;
}

/**
 * Changes what the person can edit on a saved donation (R-LOG-05) and queues the whole record for
 * upload, together (spec 8.2). The id, the creation time, where it came from and every link to an
 * Eid plan, monthly rule or receipt stay as they were. Returns false when there is no such
 * donation (or it was deleted) and writes nothing.
 */
export function updateDonation(db: SqlExecutor, input: UpdateDonationInput): boolean {
  const [raw] = db.all('select * from donations where id = ? and deleted = 0', [input.id]);
  if (raw === undefined) return false;
  const { donation } = input;
  const edited: Record<string, SqlValue> = {
    updatedAt: input.now,
    date: donation.date,
    amountMinor: donation.amountMinor,
    currency: donation.currency,
    countryCode: donation.countryCode,
    category: donation.category,
    recipientName: donation.recipientName,
    relationship: donation.relationship,
    relationshipSide: donation.relationshipSide,
    relationshipLine: donation.relationshipLine,
    occasion: donation.occasion,
    occasionOther: donation.occasionOther,
    givingType: donation.givingType,
    onBehalf: donation.onBehalf,
    onBehalfName: donation.onBehalfName,
    note: donation.note,
  };
  recordChange(
    db,
    {
      collection: 'donations',
      recordId: input.id,
      op: 'upsert',
      hlc: input.hlc,
      payload: { ...payloadFields(raw), ...edited, _hlc: input.hlc, _deleted: false },
    },
    () => {
      const assignments = Object.keys(edited).map((field) => `${columnOf(field)} = ?`);
      db.run(`update donations set hlc = ?, ${assignments.join(', ')} where id = ?`, [
        input.hlc,
        ...Object.values(edited),
        input.id,
      ]);
    },
  );
  return true;
}

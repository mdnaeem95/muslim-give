import {
  EID_PACKET_GROUP_KEYS,
  EID_PERSON_GROUPS,
  RELATIONSHIPS,
  RELATIONSHIP_LINES,
  RELATIONSHIP_SIDES,
  checkEidBudget,
  checkEidPerson,
  checkPacketGroup,
  err,
  isEidYear,
  ok,
  type AppError,
  type EidPacketGroupKey,
  type EidPersonDraft,
  type EidPersonGroup,
  type Hlc,
  type Instant,
  type PacketGroupDraft,
  type Relationship,
  type RelationshipLine,
  type RelationshipSide,
  type Result,
} from '@muslim-give/domain';
import { nextHlc } from './device.js';
import type { SqlExecutor, SqlValue } from './executor.js';
import { recordChange } from './outbox.js';
import { columnOf, payloadFields } from './payload.js';
import { readProfile } from './profile.js';
import { choice, nullableChoice, nullableText, text, whole } from './row.js';

/** One Eid plan: a year, its own budget, and the currency the budget is in (spec 10.8). */
export interface StoredEidPlan {
  readonly id: string;
  readonly year: number;
  readonly budgetMinor: number;
  readonly currency: string;
}

/** Someone the person plans to give to; `donationId` is set while they are ticked (R-EID-05). */
export interface StoredEidPerson {
  readonly id: string;
  readonly planId: string;
  readonly name: string;
  readonly relationship: Relationship;
  readonly relationshipSide: RelationshipSide | null;
  readonly relationshipLine: RelationshipLine | null;
  readonly group: EidPersonGroup;
  readonly amountMinor: number;
  readonly donationId: string | null;
}

/** "People I may meet": packets to prepare for kids or elderly, and what each holds (R-EID-07). */
export interface StoredPacketGroup {
  readonly id: string;
  readonly planId: string;
  readonly groupKey: EidPacketGroupKey;
  readonly count: number;
  readonly amountEachMinor: number;
}

const toPlan = (raw: Record<string, SqlValue>): StoredEidPlan => ({
  id: text(raw.id),
  year: whole(raw.year),
  budgetMinor: whole(raw.budget_minor),
  currency: text(raw.currency),
});

export const toPerson = (raw: Record<string, SqlValue>): StoredEidPerson => ({
  id: text(raw.id),
  planId: text(raw.plan_id),
  name: text(raw.name),
  relationship: choice(RELATIONSHIPS, raw.relationship),
  relationshipSide: nullableChoice(RELATIONSHIP_SIDES, raw.relationship_side),
  relationshipLine: nullableChoice(RELATIONSHIP_LINES, raw.relationship_line),
  group: choice(EID_PERSON_GROUPS, raw.group),
  amountMinor: whole(raw.amount_minor),
  donationId: nullableText(raw.live_donation_id),
});

const toPacketGroup = (raw: Record<string, SqlValue>): StoredPacketGroup => ({
  id: text(raw.id),
  planId: text(raw.plan_id),
  groupKey: choice(EID_PACKET_GROUP_KEYS, raw.group_key),
  count: whole(raw.count),
  amountEachMinor: whole(raw.amount_each_minor),
});

/** Every plan that has not been removed, earliest year first. */
export function readEidPlans(db: SqlExecutor): StoredEidPlan[] {
  return db.all('select * from eid_plans where deleted = 0 order by year').map(toPlan);
}

export function readEidPlan(db: SqlExecutor, planId: string): StoredEidPlan | null {
  const [raw] = db.all('select * from eid_plans where id = ? and deleted = 0', [planId]);
  return raw === undefined ? null : toPlan(raw);
}

export function readEidPlanByYear(db: SqlExecutor, year: number): StoredEidPlan | null {
  const [raw] = db.all('select * from eid_plans where year = ? and deleted = 0', [year]);
  return raw === undefined ? null : toPlan(raw);
}

/**
 * A person with the ID of their gift only while that gift is still in the log: a gift deleted from
 * the Log screen unticks them (R-EID-05), whatever the stored link says.
 */
export const PERSON_WITH_LIVE_GIFT = `select p.*, (select d.id from donations d
    where d.id = p.donation_id and d.deleted = 0) as live_donation_id
  from eid_people p`;

/** A plan's people in the order they were added. */
export function readEidPeople(db: SqlExecutor, planId: string): StoredEidPerson[] {
  return db
    .all(
      `${PERSON_WITH_LIVE_GIFT} where p.plan_id = ? and p.deleted = 0 order by p.created_at, p.id`,
      [planId],
    )
    .map(toPerson);
}

/** A plan's packet groups, kids first. */
export function readPacketGroups(db: SqlExecutor, planId: string): StoredPacketGroup[] {
  return db
    .all('select * from eid_packet_groups where plan_id = ? and deleted = 0 order by group_key', [
      planId,
    ])
    .map(toPacketGroup);
}

/**
 * Inserts a record and queues its upload, together (spec 8.2). The names are quoted because
 * `group` is a reserved word in SQL.
 */
export function insertRecord(
  db: SqlExecutor,
  table: 'eid_plans' | 'eid_people' | 'eid_packet_groups',
  collection: 'eidPlans' | 'eidPeople' | 'eidPacketGroups',
  fields: Record<string, SqlValue> & { readonly id: string },
  hlc: Hlc,
): void {
  const names = ['hlc', ...Object.keys(fields).map(columnOf)].map((name) => `"${name}"`);
  recordChange(
    db,
    {
      collection,
      recordId: fields.id,
      op: 'upsert',
      hlc,
      payload: { ...fields, _hlc: hlc, _deleted: false },
    },
    () => {
      db.run(
        `insert into ${table} (${names.join(', ')}) values (${names.map(() => '?').join(', ')})`,
        [hlc, ...Object.values(fields)],
      );
    },
  );
}

/** Changes some fields of a stored row and queues the whole record, together (spec 8.2). */
export function changeRecord(
  db: SqlExecutor,
  table: 'eid_plans' | 'eid_people' | 'eid_packet_groups',
  collection: 'eidPlans' | 'eidPeople' | 'eidPacketGroups',
  raw: Record<string, SqlValue>,
  edited: Record<string, SqlValue>,
  hlc: Hlc,
  deleted: boolean,
): void {
  const recordId = text(raw.id);
  recordChange(
    db,
    {
      collection,
      recordId,
      op: deleted ? 'delete' : 'upsert',
      hlc,
      payload: { ...payloadFields(raw), ...edited, _hlc: hlc, _deleted: deleted },
    },
    () => {
      const assignments = Object.keys(edited).map((field) => `"${columnOf(field)}" = ?`);
      db.run(`update ${table} set hlc = ?, deleted = ?, ${assignments.join(', ')} where id = ?`, [
        hlc,
        deleted ? 1 : 0,
        ...Object.values(edited),
        recordId,
      ]);
    },
  );
}

export interface CreateEidPlanInput {
  /** The new plan's ID, made by the caller from a secure random source. */
  readonly id: string;
  /** The Gregorian year of the Eid (R-EID-09). */
  readonly year: number;
  readonly budgetMinor: number;
  readonly currency: string;
  readonly now: Instant;
  readonly wallMillis: number;
}

/**
 * Starts the plan for a year (spec 10.8: one plan per Eid year). A year that already has a plan is
 * refused, so opening the same year twice never makes two.
 */
export function createEidPlan(
  db: SqlExecutor,
  input: CreateEidPlanInput,
): Result<StoredEidPlan, AppError> {
  if (!isEidYear(input.year)) return err({ code: 'eid.year_invalid' });
  const budget = checkEidBudget(input.budgetMinor, input.currency);
  if (!budget.ok) return budget;
  return db.transaction((): Result<StoredEidPlan, AppError> => {
    if (db.all('select id from eid_plans where year = ?', [input.year]).length > 0) {
      return err({ code: 'eid.plan_exists' });
    }
    const hlc = nextHlc(db, input.wallMillis);
    if (!hlc.ok) return hlc;
    insertRecord(
      db,
      'eid_plans',
      'eidPlans',
      {
        id: input.id,
        createdAt: input.now,
        updatedAt: input.now,
        year: input.year,
        budgetMinor: budget.value.budgetMinor,
        currency: budget.value.currency,
      },
      hlc.value,
    );
    return ok({
      id: input.id,
      year: input.year,
      budgetMinor: budget.value.budgetMinor,
      currency: budget.value.currency,
    });
  });
}

/** Sets a plan's Eid budget and its currency (R-EID-03). */
export function setEidBudget(
  db: SqlExecutor,
  planId: string,
  budgetMinor: number,
  currency: string,
  now: Instant,
  wallMillis: number,
): Result<void, AppError> {
  const budget = checkEidBudget(budgetMinor, currency);
  if (!budget.ok) return budget;
  return db.transaction((): Result<void, AppError> => {
    const [raw] = db.all('select * from eid_plans where id = ? and deleted = 0', [planId]);
    if (raw === undefined) return err({ code: 'eid.plan_not_found' });
    const hlc = nextHlc(db, wallMillis);
    if (!hlc.ok) return hlc;
    changeRecord(
      db,
      'eid_plans',
      'eidPlans',
      raw,
      { updatedAt: now, budgetMinor: budget.value.budgetMinor, currency: budget.value.currency },
      hlc.value,
      false,
    );
    return ok(undefined);
  });
}

export interface AddEidPersonInput {
  readonly id: string;
  readonly planId: string;
  readonly draft: EidPersonDraft;
  readonly now: Instant;
  readonly wallMillis: number;
}

function insertPerson(
  db: SqlExecutor,
  hlc: Hlc,
  record: Omit<StoredEidPerson, 'donationId'>,
  now: Instant,
): void {
  insertRecord(
    db,
    'eid_people',
    'eidPeople',
    {
      id: record.id,
      createdAt: now,
      updatedAt: now,
      planId: record.planId,
      name: record.name,
      relationship: record.relationship,
      relationshipSide: record.relationshipSide,
      relationshipLine: record.relationshipLine,
      group: record.group,
      amountMinor: record.amountMinor,
      donationId: null,
    },
    hlc,
  );
}

/** R-EID-04: adds someone to a plan, unticked. Nothing is written unless the person is valid. */
export function addEidPerson(db: SqlExecutor, input: AddEidPersonInput): Result<void, AppError> {
  const profile = readProfile(db);
  if (profile === null) return err({ code: 'profile.missing' });
  const checked = checkEidPerson(input.draft, profile.maritalStatus);
  if (!checked.ok) return checked;
  return db.transaction((): Result<void, AppError> => {
    if (readEidPlan(db, input.planId) === null) return err({ code: 'eid.plan_not_found' });
    const hlc = nextHlc(db, input.wallMillis);
    if (!hlc.ok) return hlc;
    insertPerson(
      db,
      hlc.value,
      { ...checked.value, id: input.id, planId: input.planId },
      input.now,
    );
    return ok(undefined);
  });
}

/**
 * R-EID-06: removes someone who is not ticked. A ticked person has a gift in the log, which has to
 * go with them, so they are refused here and handled by the tick code.
 */
export function removeEidPerson(
  db: SqlExecutor,
  personId: string,
  now: Instant,
  wallMillis: number,
): Result<void, AppError> {
  return db.transaction((): Result<void, AppError> => {
    const [raw] = db.all(`${PERSON_WITH_LIVE_GIFT} where p.id = ? and p.deleted = 0`, [personId]);
    if (raw === undefined) return err({ code: 'eid.person_not_found' });
    if (raw.live_donation_id !== null) return err({ code: 'eid.person_ticked' });
    const hlc = nextHlc(db, wallMillis);
    if (!hlc.ok) return hlc;
    changeRecord(db, 'eid_people', 'eidPeople', raw, { updatedAt: now }, hlc.value, true);
    return ok(undefined);
  });
}

export interface SetPacketGroupInput {
  /** The ID used when the group is created; ignored when the plan already has this group. */
  readonly id: string;
  readonly planId: string;
  readonly draft: PacketGroupDraft;
  readonly now: Instant;
  readonly wallMillis: number;
}

/** R-EID-07: sets how many packets to prepare for a group and what each holds. */
export function setPacketGroup(
  db: SqlExecutor,
  input: SetPacketGroupInput,
): Result<StoredPacketGroup, AppError> {
  const checked = checkPacketGroup(input.draft);
  if (!checked.ok) return checked;
  const { groupKey, count, amountEachMinor } = checked.value;
  return db.transaction((): Result<StoredPacketGroup, AppError> => {
    if (readEidPlan(db, input.planId) === null) return err({ code: 'eid.plan_not_found' });
    const hlc = nextHlc(db, input.wallMillis);
    if (!hlc.ok) return hlc;
    const [raw] = db.all('select * from eid_packet_groups where plan_id = ? and group_key = ?', [
      input.planId,
      groupKey,
    ]);
    if (raw === undefined) {
      insertRecord(
        db,
        'eid_packet_groups',
        'eidPacketGroups',
        {
          id: input.id,
          createdAt: input.now,
          updatedAt: input.now,
          planId: input.planId,
          groupKey,
          count,
          amountEachMinor,
        },
        hlc.value,
      );
      return ok({ id: input.id, planId: input.planId, groupKey, count, amountEachMinor });
    }
    changeRecord(
      db,
      'eid_packet_groups',
      'eidPacketGroups',
      raw,
      { updatedAt: input.now, count, amountEachMinor },
      hlc.value,
      false,
    );
    return ok({ id: text(raw.id), planId: input.planId, groupKey, count, amountEachMinor });
  });
}

export interface CopyEidPeopleInput {
  readonly fromPlanId: string;
  readonly toPlanId: string;
  /** Makes the ID of each copy, from a secure random source. */
  readonly newId: () => string;
  readonly now: Instant;
  readonly wallMillis: number;
}

/**
 * Spec 10.8: "Copy people from {last year}". Names, relationships, groups and amounts are copied;
 * nothing is ticked. It only works on a plan with nobody in it yet, so a second tap cannot add
 * everyone twice. Returns how many people were copied.
 */
export function copyEidPeople(
  db: SqlExecutor,
  input: CopyEidPeopleInput,
): Result<number, AppError> {
  return db.transaction((): Result<number, AppError> => {
    if (input.fromPlanId === input.toPlanId) return err({ code: 'eid.copy_same_plan' });
    if (readEidPlan(db, input.fromPlanId) === null || readEidPlan(db, input.toPlanId) === null) {
      return err({ code: 'eid.plan_not_found' });
    }
    if (readEidPeople(db, input.toPlanId).length > 0) return err({ code: 'eid.plan_not_empty' });
    const people = readEidPeople(db, input.fromPlanId);
    for (const person of people) {
      const hlc = nextHlc(db, input.wallMillis);
      if (!hlc.ok) return hlc;
      insertPerson(
        db,
        hlc.value,
        { ...person, id: input.newId(), planId: input.toPlanId },
        input.now,
      );
    }
    return ok(people.length);
  });
}

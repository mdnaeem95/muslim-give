import {
  eidPersonDonationId,
  err,
  ok,
  type AppError,
  type CivilDate,
  type EidPacketGroupKey,
  type Hlc,
  type Instant,
  type NewDonation,
  type Result,
} from '@muslim-give/domain';
import { nextHlc } from './device.js';
import { createDonation, deleteDonation } from './donations.js';
import {
  PERSON_WITH_LIVE_GIFT,
  changeRecord,
  readEidPlan,
  removeEidPerson,
  toPerson,
  type StoredEidPlan,
} from './eid-plan.js';
import type { SqlExecutor } from './executor.js';
import { recordChange } from './outbox.js';
import { columnOf, payloadFields } from './payload.js';
import { readProfile } from './profile.js';
import { text, whole } from './row.js';

/** R-EID-05, R-EID-07: what the planner writes into the log, and how it is labelled there. */
const EID_OCCASION = 'eid_al_fitr';
const EID_GIVING_TYPE = 'eid_money';
const PACKET_RECIPIENT: Record<EidPacketGroupKey, string> = {
  kids: 'Child I met',
  elderly: 'Elder I met',
};

interface GiftBase {
  readonly plan: StoredEidPlan;
  readonly homeCountryCode: string;
}

function baseDonation(
  base: GiftBase,
  date: CivilDate,
  amountMinor: number,
  recipientName: string,
): Omit<NewDonation, 'relationship' | 'relationshipSide' | 'relationshipLine' | 'source'> {
  return {
    date,
    amountMinor,
    currency: base.plan.currency,
    countryCode: base.homeCountryCode,
    category: 'individual',
    recipientName,
    occasion: EID_OCCASION,
    occasionOther: null,
    givingType: EID_GIVING_TYPE,
    onBehalf: 'self',
    onBehalfName: null,
    note: `Eid ${String(base.plan.year)} plan`,
  };
}

export interface TickInput {
  readonly personId: string;
  /** The day the person gave, which is today for a tick. */
  readonly date: CivilDate;
  readonly now: Instant;
  readonly wallMillis: number;
}

/**
 * R-EID-05: ticking a person writes their gift into the log and links it, in one transaction. The
 * gift's ID is `don_eid_<personId>`, so ticking, unticking and ticking again always reuses the one
 * ID (spec 7.3). If an earlier gift with that ID was deleted, the deleted row comes back instead of
 * a second one being made.
 */
export function tickEidPerson(db: SqlExecutor, input: TickInput): Result<void, AppError> {
  return db.transaction((): Result<void, AppError> => {
    const [raw] = db.all(`${PERSON_WITH_LIVE_GIFT} where p.id = ? and p.deleted = 0`, [
      input.personId,
    ]);
    if (raw === undefined) return err({ code: 'eid.person_not_found' });
    const person = toPerson(raw);
    if (person.donationId !== null) return err({ code: 'eid.person_ticked' });
    const plan = readEidPlan(db, person.planId);
    if (plan === null) return err({ code: 'eid.plan_not_found' });
    const profile = readProfile(db);
    if (profile === null) return err({ code: 'profile.missing' });
    const hlc = nextHlc(db, input.wallMillis);
    if (!hlc.ok) return hlc;
    const donationId = eidPersonDonationId(person.id);
    const donation: NewDonation = {
      ...baseDonation(
        { plan, homeCountryCode: profile.homeCountryCode },
        input.date,
        person.amountMinor,
        person.name,
      ),
      relationship: person.relationship,
      relationshipSide: person.relationshipSide,
      relationshipLine: person.relationshipLine,
      source: 'eid_person',
    };
    const [old] = db.all('select * from donations where id = ?', [donationId]);
    if (old === undefined) {
      createDonation(db, {
        id: donationId,
        now: input.now,
        hlc: hlc.value,
        donation,
        eid: { planId: plan.id, personId: person.id, packetGroup: null },
      });
    } else {
      reviveDonation(db, old, donation, input.now, hlc.value);
    }
    changeRecord(
      db,
      'eid_people',
      'eidPeople',
      raw,
      { updatedAt: input.now, donationId },
      hlc.value,
      false,
    );
    return ok(undefined);
  });
}

/** Brings a deleted gift back with this gift's details, queued as one upload (spec 8.2). */
function reviveDonation(
  db: SqlExecutor,
  old: Record<string, string | number | null>,
  donation: NewDonation,
  now: Instant,
  hlc: Hlc,
): void {
  const edited = {
    updatedAt: now,
    date: donation.date,
    amountMinor: donation.amountMinor,
    currency: donation.currency,
    countryCode: donation.countryCode,
    recipientName: donation.recipientName,
    relationship: donation.relationship,
    relationshipSide: donation.relationshipSide,
    relationshipLine: donation.relationshipLine,
    note: donation.note,
  };
  recordChange(
    db,
    {
      collection: 'donations',
      recordId: text(old.id),
      op: 'upsert',
      hlc,
      payload: { ...payloadFields(old), ...edited, _hlc: hlc, _deleted: false },
    },
    () => {
      const assignments = Object.keys(edited).map((field) => `${columnOf(field)} = ?`);
      db.run(`update donations set hlc = ?, deleted = 0, ${assignments.join(', ')} where id = ?`, [
        hlc,
        ...Object.values(edited),
        text(old.id),
      ]);
    },
  );
}

/**
 * R-EID-05: unticking removes the person's gift from the log (with its receipts, R-LOG-06) and
 * clears the link, together. The person and their amount stay in the plan.
 */
export function untickEidPerson(
  db: SqlExecutor,
  personId: string,
  now: Instant,
  wallMillis: number,
): Result<void, AppError> {
  return db.transaction((): Result<void, AppError> => {
    const [raw] = db.all(`${PERSON_WITH_LIVE_GIFT} where p.id = ? and p.deleted = 0`, [personId]);
    if (raw === undefined) return err({ code: 'eid.person_not_found' });
    const person = toPerson(raw);
    if (person.donationId === null) return err({ code: 'eid.person_not_ticked' });
    const hlc = nextHlc(db, wallMillis);
    if (!hlc.ok) return hlc;
    // Cannot fail: the gift was just read as live in this transaction, and the clock works.
    deleteDonation(db, person.donationId, now, wallMillis);
    changeRecord(
      db,
      'eid_people',
      'eidPeople',
      raw,
      { updatedAt: now, donationId: null },
      hlc.value,
      false,
    );
    return ok(undefined);
  });
}

export interface PacketGiftInput {
  /** The ID of the new gift in the log, made by the caller from a secure random source. */
  readonly donationId: string;
  readonly planId: string;
  readonly groupKey: EidPacketGroupKey;
  readonly date: CivilDate;
  readonly now: Instant;
  readonly wallMillis: number;
}

/** How many gifts of this packet group are in the log for the plan (R-EID-07's "{given} / {count}"). */
export function packetsGiven(db: SqlExecutor, planId: string, groupKey: EidPacketGroupKey): number {
  return db.all(
    `select id from donations where eid_plan_id = ? and eid_packet_group = ? and deleted = 0`,
    [planId, groupKey],
  ).length;
}

/**
 * R-EID-07: "+ Gave one" writes one gift for a stranger, of the group's amount, until the packet
 * count is reached. A group with no amount cannot be given from, since a gift needs an amount.
 */
export function giveOnePacket(db: SqlExecutor, input: PacketGiftInput): Result<void, AppError> {
  return db.transaction((): Result<void, AppError> => {
    const plan = readEidPlan(db, input.planId);
    if (plan === null) return err({ code: 'eid.plan_not_found' });
    const [group] = db.all(
      'select * from eid_packet_groups where plan_id = ? and group_key = ? and deleted = 0',
      [input.planId, input.groupKey],
    );
    if (group === undefined) return err({ code: 'eid.packet_group_missing' });
    const amountMinor = whole(group.amount_each_minor);
    if (amountMinor === 0) return err({ code: 'eid.packet_amount_zero' });
    if (packetsGiven(db, input.planId, input.groupKey) >= whole(group.count)) {
      return err({ code: 'eid.packets_all_given' });
    }
    const profile = readProfile(db);
    if (profile === null) return err({ code: 'profile.missing' });
    const hlc = nextHlc(db, input.wallMillis);
    if (!hlc.ok) return hlc;
    createDonation(db, {
      id: input.donationId,
      now: input.now,
      hlc: hlc.value,
      donation: {
        ...baseDonation(
          { plan, homeCountryCode: profile.homeCountryCode },
          input.date,
          amountMinor,
          PACKET_RECIPIENT[input.groupKey],
        ),
        relationship: 'stranger',
        relationshipSide: null,
        relationshipLine: null,
        source: 'eid_packet',
      },
      eid: { planId: plan.id, personId: null, packetGroup: input.groupKey },
    });
    return ok(undefined);
  });
}

/** R-EID-07: "Undo one" removes the most recent packet gift of the group from the log. */
export function undoOnePacket(
  db: SqlExecutor,
  planId: string,
  groupKey: EidPacketGroupKey,
  now: Instant,
  wallMillis: number,
): Result<void, AppError> {
  return db.transaction((): Result<void, AppError> => {
    const [latest] = db.all(
      `select id from donations
       where eid_plan_id = ? and eid_packet_group = ? and deleted = 0
       order by created_at desc, id desc limit 1`,
      [planId, groupKey],
    );
    if (latest === undefined) return err({ code: 'eid.packets_none_given' });
    return deleteDonation(db, text(latest.id), now, wallMillis);
  });
}

/**
 * R-EID-02: what has been given for a plan: the sum of its live gifts in the log, people and
 * packets together. It is read from the log every time, so the planner and the log cannot disagree.
 */
export function readEidGivenMinor(db: SqlExecutor, planId: string): number {
  return db
    .all('select amount_minor from donations where eid_plan_id = ? and deleted = 0', [planId])
    .reduce((total, row) => total + whole(row.amount_minor), 0);
}

/**
 * R-EID-06: removing a person who is ticked removes their gift from the log too, in one
 * transaction. An unticked person is removed alone.
 */
export function removeEidPersonWithGift(
  db: SqlExecutor,
  personId: string,
  now: Instant,
  wallMillis: number,
): Result<void, AppError> {
  return db.transaction((): Result<void, AppError> => {
    const [raw] = db.all(`${PERSON_WITH_LIVE_GIFT} where p.id = ? and p.deleted = 0`, [personId]);
    if (raw === undefined) return err({ code: 'eid.person_not_found' });
    if (toPerson(raw).donationId !== null) {
      const unticked = untickEidPerson(db, personId, now, wallMillis);
      if (!unticked.ok) return unticked;
    }
    return removeEidPerson(db, personId, now, wallMillis);
  });
}

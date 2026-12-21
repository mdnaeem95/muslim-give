import type { CivilDate, Instant } from '@muslim-give/domain';
import { eidGivenMinor } from '@muslim-give/domain';
import { allDonations, deleteDonation, readDonation } from './donations.js';
import {
  giveOnePacket,
  packetsGiven,
  readEidGivenMinor,
  removeEidPersonWithGift,
  tickEidPerson,
  undoOnePacket,
  untickEidPerson,
} from './eid-gifts.js';
import {
  addEidPerson,
  createEidPlan,
  readEidPeople,
  removeEidPerson,
  setPacketGroup,
} from './eid-plan.js';
import type { SqlExecutor } from './executor.js';
import { firstOpen } from './profile.js';
import { takeBatch } from './outbox.js';
import { insert, openExecutor, syncRow, type TestDb } from './test-support.js';

const NOW = '2027-03-05T00:00:00.000Z' as Instant;
const LATER = '2027-03-10T00:00:00.000Z' as Instant;
const TODAY = '2027-03-10' as CivilDate;

let db: TestDb;
let executor: SqlExecutor;

beforeEach(() => {
  ({ db, executor } = openExecutor());
  firstOpen(executor, {
    installId: 'install-one',
    now: NOW,
    wallMillis: 1000,
    homeCountryCode: 'SG',
    homeCurrency: 'SGD',
  });
  createEidPlan(executor, {
    id: 'plan-2027',
    year: 2027,
    budgetMinor: 50000,
    currency: 'SGD',
    now: NOW,
    wallMillis: 2000,
  });
  addEidPerson(executor, {
    id: 'p1',
    planId: 'plan-2027',
    now: NOW,
    wallMillis: 3000,
    draft: {
      name: 'Aiman',
      relationship: 'nephew',
      side: null,
      line: null,
      group: 'kids',
      amountMinor: 1000,
    },
  });
});

const tick = (personId = 'p1', wallMillis = 5000) =>
  tickEidPerson(executor, { personId, date: TODAY, now: LATER, wallMillis });
const packets = (count: number, amountEachMinor = 200, groupKey: 'kids' | 'elderly' = 'kids') =>
  setPacketGroup(executor, {
    id: `g-${groupKey}`,
    planId: 'plan-2027',
    draft: { groupKey, count, amountEachMinor },
    now: NOW,
    wallMillis: 3500,
  });
const give = (donationId: string, groupKey: 'kids' | 'elderly' = 'kids', wallMillis = 6000) =>
  giveOnePacket(executor, {
    donationId,
    planId: 'plan-2027',
    groupKey,
    date: TODAY,
    now: LATER,
    wallMillis,
  });
const code = (result: { readonly ok: boolean; readonly error?: { readonly code: string } }) =>
  result.ok ? 'ok' : (result.error?.code ?? '');
const queuedOf = (collection: string, recordId: string) =>
  takeBatch(executor, LATER).find(
    (item) => item.collection === collection && item.recordId === recordId,
  );

describe('R-EID-05 ticking a person', () => {
  it('writes their gift into the log, linked, and queues both together', () => {
    expect(tick()).toEqual({ ok: true, value: undefined });
    expect(readDonation(executor, 'don_eid_p1')).toEqual({
      id: 'don_eid_p1',
      date: TODAY,
      amountMinor: 1000,
      currency: 'SGD',
      countryCode: 'SG',
      category: 'individual',
      recipientName: 'Aiman',
      relationship: 'nephew',
      relationshipSide: null,
      relationshipLine: null,
      occasion: 'eid_al_fitr',
      occasionOther: null,
      givingType: 'eid_money',
      onBehalf: 'self',
      onBehalfName: null,
      note: 'Eid 2027 plan',
      source: 'eid_person',
    });
    expect(readEidPeople(executor, 'plan-2027')[0]?.donationId).toBe('don_eid_p1');
    const gift = queuedOf('donations', 'don_eid_p1');
    expect(JSON.parse(gift?.payload ?? '{}')).toMatchObject({
      eidPlanId: 'plan-2027',
      eidPersonId: 'p1',
      eidPacketGroup: null,
      source: 'eid_person',
      _deleted: false,
    });
    const person = queuedOf('eidPeople', 'p1');
    expect(JSON.parse(person?.payload ?? '{}')).toMatchObject({ donationId: 'don_eid_p1' });
  });

  it('counts the gift as given against the plan (R-EID-02)', () => {
    tick();
    const [row] = db.prepare('select eid_plan_id, amount_minor from donations').all();
    expect(
      eidGivenMinor(
        [{ eidPlanId: String(row?.eid_plan_id), amountMinor: Number(row?.amount_minor) }],
        'plan-2027',
      ),
    ).toBe(1000);
  });

  it('refuses a person who is already ticked, missing, or in a plan that is gone', () => {
    tick();
    expect(code(tick())).toBe('eid.person_ticked');
    expect(code(tick('nobody'))).toBe('eid.person_not_found');
    expect(allDonations(executor)).toHaveLength(1);
    addEidPerson(executor, {
      id: 'p2',
      planId: 'plan-2027',
      now: NOW,
      wallMillis: 3000,
      draft: {
        name: 'B',
        relationship: 'kids',
        side: null,
        line: null,
        group: 'kids',
        amountMinor: 100,
      },
    });
    db.prepare("update eid_plans set deleted = 1 where id = 'plan-2027'").run();
    expect(code(tick('p2'))).toBe('eid.plan_not_found');
  });

  it('reports a missing profile and a clock that cannot be read, writing nothing', () => {
    const bare = openExecutor();
    insert(bare.db, 'eid_plans', {
      ...syncRow('plan-x'),
      year: 2027,
      budget_minor: 0,
      currency: 'SGD',
    });
    insert(bare.db, 'eid_people', {
      ...syncRow('px'),
      plan_id: 'plan-x',
      name: 'A',
      relationship: 'kids',
      group: 'kids',
      amount_minor: 100,
    });
    expect(
      code(
        tickEidPerson(bare.executor, { personId: 'px', date: TODAY, now: LATER, wallMillis: 5000 }),
      ),
    ).toBe('profile.missing');
    db.prepare("update device set install_id = 'not valid!'").run();
    expect(code(tick())).toBe('hlc.invalid');
    expect(allDonations(executor)).toEqual([]);
  });
});

describe('R-EID-05 unticking a person', () => {
  it('removes the gift from the log and clears the link, keeping the person', () => {
    tick();
    expect(untickEidPerson(executor, 'p1', LATER, 7000)).toEqual({ ok: true, value: undefined });
    expect(readDonation(executor, 'don_eid_p1')).toBeNull();
    expect(readEidPeople(executor, 'plan-2027')[0]).toMatchObject({ id: 'p1', donationId: null });
    expect(JSON.parse(queuedOf('donations', 'don_eid_p1')?.payload ?? '{}')).toMatchObject({
      _deleted: true,
    });
    expect(JSON.parse(queuedOf('eidPeople', 'p1')?.payload ?? '{}')).toMatchObject({
      donationId: null,
      _deleted: false,
    });
  });

  it('refuses a person who is not ticked or not there, and a clock that cannot be read', () => {
    expect(code(untickEidPerson(executor, 'p1', LATER, 7000))).toBe('eid.person_not_ticked');
    expect(code(untickEidPerson(executor, 'nobody', LATER, 7000))).toBe('eid.person_not_found');
    tick();
    db.prepare("update device set install_id = 'not valid!'").run();
    expect(code(untickEidPerson(executor, 'p1', LATER, 7000))).toBe('hlc.invalid');
    expect(readDonation(executor, 'don_eid_p1')).not.toBeNull();
  });

  it('can be ticked again with the same gift ID, bringing the deleted gift back', () => {
    tick();
    untickEidPerson(executor, 'p1', LATER, 7000);
    expect(
      tickEidPerson(executor, {
        personId: 'p1',
        date: '2027-03-11' as CivilDate,
        now: LATER,
        wallMillis: 8000,
      }).ok,
    ).toBe(true);
    expect(allDonations(executor)).toHaveLength(1);
    expect(readDonation(executor, 'don_eid_p1')).toMatchObject({
      date: '2027-03-11',
      amountMinor: 1000,
    });
    expect(JSON.parse(queuedOf('donations', 'don_eid_p1')?.payload ?? '{}')).toMatchObject({
      _deleted: false,
      date: '2027-03-11',
      eidPersonId: 'p1',
    });
    expect(readEidPeople(executor, 'plan-2027')[0]?.donationId).toBe('don_eid_p1');
  });
});

describe('R-EID-05 a gift deleted from the Log screen', () => {
  it('shows the person as not ticked, lets them be ticked again, and lets them be removed', () => {
    tick();
    deleteDonation(executor, 'don_eid_p1', LATER, 7000);
    expect(readEidPeople(executor, 'plan-2027')[0]?.donationId).toBeNull();
    expect(code(untickEidPerson(executor, 'p1', LATER, 7500))).toBe('eid.person_not_ticked');
    expect(tick('p1', 8000).ok).toBe(true);
    expect(readEidPeople(executor, 'plan-2027')[0]?.donationId).toBe('don_eid_p1');
    deleteDonation(executor, 'don_eid_p1', LATER, 9000);
    expect(removeEidPerson(executor, 'p1', LATER, 9500).ok).toBe(true);
  });

  it('does not let a ticked person be removed', () => {
    tick();
    expect(code(removeEidPerson(executor, 'p1', LATER, 7000))).toBe('eid.person_ticked');
    expect(readEidPeople(executor, 'plan-2027')).toHaveLength(1);
  });
});

describe('R-EID-07 packets', () => {
  it('"+ Gave one" writes a gift to a stranger, labelled by group', () => {
    packets(3, 200);
    packets(2, 500, 'elderly');
    expect(give('pk1')).toEqual({ ok: true, value: undefined });
    expect(give('pk2', 'elderly')).toEqual({ ok: true, value: undefined });
    expect(readDonation(executor, 'pk1')).toMatchObject({
      amountMinor: 200,
      recipientName: 'Child I met',
      relationship: 'stranger',
      occasion: 'eid_al_fitr',
      givingType: 'eid_money',
      note: 'Eid 2027 plan',
      source: 'eid_packet',
      currency: 'SGD',
      countryCode: 'SG',
    });
    expect(readDonation(executor, 'pk2')).toMatchObject({
      amountMinor: 500,
      recipientName: 'Elder I met',
    });
    expect(JSON.parse(queuedOf('donations', 'pk1')?.payload ?? '{}')).toMatchObject({
      eidPlanId: 'plan-2027',
      eidPersonId: null,
      eidPacketGroup: 'kids',
    });
    expect(packetsGiven(executor, 'plan-2027', 'kids')).toBe(1);
    expect(packetsGiven(executor, 'plan-2027', 'elderly')).toBe(1);
  });

  it('stops when every packet has been given, and a delete from the Log frees one', () => {
    packets(2);
    give('pk1');
    give('pk2');
    expect(code(give('pk3'))).toBe('eid.packets_all_given');
    expect(packetsGiven(executor, 'plan-2027', 'kids')).toBe(2);
    deleteDonation(executor, 'pk1', LATER, 7000);
    expect(packetsGiven(executor, 'plan-2027', 'kids')).toBe(1);
    expect(give('pk4').ok).toBe(true);
  });

  it('"Undo one" removes the most recent packet gift, and says so when there is none', () => {
    packets(3);
    expect(code(undoOnePacket(executor, 'plan-2027', 'kids', LATER, 7000))).toBe(
      'eid.packets_none_given',
    );
    give('pk1', 'kids', 6000);
    db.prepare(
      "update donations set created_at = '2027-03-11T00:00:00.000Z' where id = 'pk1'",
    ).run();
    give('pk2', 'kids', 6100);
    db.prepare(
      "update donations set created_at = '2027-03-12T00:00:00.000Z' where id = 'pk2'",
    ).run();
    expect(undoOnePacket(executor, 'plan-2027', 'kids', LATER, 7000)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(readDonation(executor, 'pk2')).toBeNull();
    expect(readDonation(executor, 'pk1')).not.toBeNull();
    expect(packetsGiven(executor, 'plan-2027', 'kids')).toBe(1);
  });

  it('refuses a missing plan, a missing group, a group with no amount, and a missing profile', () => {
    expect(code(give('pk1'))).toBe('eid.packet_group_missing');
    packets(2, 0);
    expect(code(give('pk1'))).toBe('eid.packet_amount_zero');
    expect(
      code(
        giveOnePacket(executor, {
          donationId: 'x',
          planId: 'nope',
          groupKey: 'kids',
          date: TODAY,
          now: LATER,
          wallMillis: 6000,
        }),
      ),
    ).toBe('eid.plan_not_found');
    const bare = openExecutor();
    insert(bare.db, 'eid_plans', {
      ...syncRow('plan-x'),
      year: 2027,
      budget_minor: 0,
      currency: 'SGD',
    });
    insert(bare.db, 'eid_packet_groups', {
      ...syncRow('gx'),
      plan_id: 'plan-x',
      group_key: 'kids',
      count: 2,
      amount_each_minor: 100,
    });
    expect(
      code(
        giveOnePacket(bare.executor, {
          donationId: 'x',
          planId: 'plan-x',
          groupKey: 'kids',
          date: TODAY,
          now: LATER,
          wallMillis: 6000,
        }),
      ),
    ).toBe('profile.missing');
  });

  it('writes nothing when the clock cannot be read', () => {
    packets(2);
    db.prepare("update device set install_id = 'not valid!'").run();
    expect(code(give('pk1'))).toBe('hlc.invalid');
    expect(allDonations(executor)).toEqual([]);
  });
});

describe('R-EID-02 given is read back from the log', () => {
  it('adds people gifts and packet gifts, and drops a gift that is deleted from the Log', () => {
    expect(readEidGivenMinor(executor, 'plan-2027')).toBe(0);
    tick();
    packets(3, 200);
    give('pk1');
    give('pk2');
    expect(readEidGivenMinor(executor, 'plan-2027')).toBe(1400);
    deleteDonation(executor, 'pk1', LATER, 7000);
    expect(readEidGivenMinor(executor, 'plan-2027')).toBe(1200);
    expect(readEidGivenMinor(executor, 'another-plan')).toBe(0);
  });
});

describe('R-EID-06 removing a person', () => {
  it('removes an unticked person alone', () => {
    expect(removeEidPersonWithGift(executor, 'p1', LATER, 7000)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(readEidPeople(executor, 'plan-2027')).toEqual([]);
  });

  it('removes a ticked person and their log entry together', () => {
    tick();
    expect(removeEidPersonWithGift(executor, 'p1', LATER, 7000)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(readEidPeople(executor, 'plan-2027')).toEqual([]);
    expect(readDonation(executor, 'don_eid_p1')).toBeNull();
    expect(readEidGivenMinor(executor, 'plan-2027')).toBe(0);
  });

  it('says so when the person is not there, and keeps both when the clock fails', () => {
    expect(code(removeEidPersonWithGift(executor, 'nobody', LATER, 7000))).toBe(
      'eid.person_not_found',
    );
    tick();
    db.prepare("update device set install_id = 'not valid!'").run();
    expect(code(removeEidPersonWithGift(executor, 'p1', LATER, 7000))).toBe('hlc.invalid');
    expect(readEidPeople(executor, 'plan-2027')).toHaveLength(1);
    expect(readDonation(executor, 'don_eid_p1')).not.toBeNull();
  });
});

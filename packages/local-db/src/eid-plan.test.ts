import type { Instant } from '@muslim-give/domain';
import type { SqlExecutor } from './executor.js';
import {
  addEidPerson,
  copyEidPeople,
  createEidPlan,
  readEidPeople,
  readEidPlan,
  readEidPlanByYear,
  readEidPlans,
  readPacketGroups,
  removeEidPerson,
  setEidBudget,
  setPacketGroup,
} from './eid-plan.js';
import { firstOpen, saveProfile } from './profile.js';
import { takeBatch } from './outbox.js';
import { openExecutor, type TestDb } from './test-support.js';

const NOW = '2027-03-05T00:00:00.000Z' as Instant;
const LATER = '2027-03-06T00:00:00.000Z' as Instant;

let db: TestDb;
let executor: SqlExecutor;
let counter = 0;
const newId = (): string => {
  counter += 1;
  return `id-${String(counter)}`;
};

beforeEach(() => {
  counter = 0;
  ({ db, executor } = openExecutor());
  firstOpen(executor, {
    installId: 'install-one',
    now: NOW,
    wallMillis: 1000,
    homeCountryCode: 'SG',
    homeCurrency: 'SGD',
  });
});

const plan = (year = 2027, budgetMinor = 50000) =>
  createEidPlan(executor, {
    id: `plan-${String(year)}`,
    year,
    budgetMinor,
    currency: 'SGD',
    now: NOW,
    wallMillis: 2000,
  });

const person = (id: string, planId = 'plan-2027', over: Record<string, unknown> = {}) =>
  addEidPerson(executor, {
    id,
    planId,
    now: NOW,
    wallMillis: 3000,
    draft: {
      name: 'Aiman',
      relationship: 'nephew',
      side: null,
      line: null,
      group: 'kids',
      amountMinor: 1000,
      ...over,
    },
  });

const queued = (collection: string) =>
  takeBatch(executor, NOW).filter((item) => item.collection === collection);

describe('spec 10.8 one plan per Eid year', () => {
  it('has no plans at first', () => {
    expect(readEidPlans(executor)).toEqual([]);
    expect(readEidPlan(executor, 'plan-2027')).toBeNull();
    expect(readEidPlanByYear(executor, 2027)).toBeNull();
  });

  it('creates a plan and queues it for upload', () => {
    expect(plan()).toEqual({
      ok: true,
      value: { id: 'plan-2027', year: 2027, budgetMinor: 50000, currency: 'SGD' },
    });
    expect(readEidPlanByYear(executor, 2027)).toEqual({
      id: 'plan-2027',
      year: 2027,
      budgetMinor: 50000,
      currency: 'SGD',
    });
    const [item] = queued('eidPlans');
    expect(item).toMatchObject({ recordId: 'plan-2027', op: 'upsert' });
    expect(JSON.parse(item?.payload ?? '{}')).toMatchObject({
      id: 'plan-2027',
      year: 2027,
      budgetMinor: 50000,
      currency: 'SGD',
      _deleted: false,
    });
  });

  it('lists plans earliest year first', () => {
    plan(2028);
    plan(2026);
    expect(readEidPlans(executor).map((p) => p.year)).toEqual([2026, 2028]);
  });

  it('refuses a second plan for the same year and a year or budget that is not valid', () => {
    plan();
    expect(plan()).toEqual({ ok: false, error: { code: 'eid.plan_exists' } });
    expect(plan(1899)).toEqual({ ok: false, error: { code: 'eid.year_invalid' } });
    expect(plan(2030, -1)).toEqual({ ok: false, error: { code: 'eid.budget_invalid' } });
    expect(readEidPlans(executor)).toHaveLength(1);
  });

  it('changes the budget and queues the whole plan again', () => {
    plan();
    expect(setEidBudget(executor, 'plan-2027', 80000, 'MYR', LATER, 4000)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(readEidPlan(executor, 'plan-2027')).toMatchObject({
      budgetMinor: 80000,
      currency: 'MYR',
    });
    const [item] = queued('eidPlans');
    expect(JSON.parse(item?.payload ?? '{}')).toMatchObject({
      year: 2027,
      budgetMinor: 80000,
      currency: 'MYR',
      updatedAt: LATER,
      createdAt: NOW,
    });
  });

  it('refuses a budget change for a missing plan or an invalid amount', () => {
    expect(setEidBudget(executor, 'nope', 1, 'SGD', NOW, 4000)).toEqual({
      ok: false,
      error: { code: 'eid.plan_not_found' },
    });
    plan();
    expect(setEidBudget(executor, 'plan-2027', -5, 'SGD', NOW, 4000)).toEqual({
      ok: false,
      error: { code: 'eid.budget_invalid' },
    });
  });
});

describe('R-EID-04 people in a plan', () => {
  it('adds a person unticked and queues them', () => {
    plan();
    expect(person('p1')).toEqual({ ok: true, value: undefined });
    expect(readEidPeople(executor, 'plan-2027')).toEqual([
      {
        id: 'p1',
        planId: 'plan-2027',
        name: 'Aiman',
        relationship: 'nephew',
        relationshipSide: null,
        relationshipLine: null,
        group: 'kids',
        amountMinor: 1000,
        donationId: null,
      },
    ]);
    const [item] = queued('eidPeople');
    const payload = JSON.parse(item?.payload ?? '{}') as Record<string, unknown>;
    expect(payload).toMatchObject({
      id: 'p1',
      planId: 'plan-2027',
      group: 'kids',
      donationId: null,
    });
    // The outbox never carries the helper column used to find a live gift.
    expect(Object.keys(payload)).not.toContain('liveDonationId');
  });

  it('keeps people in the order they were added', () => {
    plan();
    person('p1');
    person('p2', 'plan-2027', { name: 'Zara' });
    expect(readEidPeople(executor, 'plan-2027').map((p) => p.id)).toEqual(['p1', 'p2']);
  });

  it('refuses an invalid person, a missing plan, and a missing profile', () => {
    plan();
    expect(person('p1', 'plan-2027', { name: '' })).toEqual({
      ok: false,
      error: { code: 'eid.name_required' },
    });
    expect(person('p1', 'missing')).toEqual({ ok: false, error: { code: 'eid.plan_not_found' } });
    const fresh = openExecutor();
    expect(
      addEidPerson(fresh.executor, {
        id: 'p1',
        planId: 'plan-2027',
        now: NOW,
        wallMillis: 3000,
        draft: {
          name: 'A',
          relationship: 'kids',
          side: null,
          line: null,
          group: 'kids',
          amountMinor: 100,
        },
      }),
    ).toEqual({ ok: false, error: { code: 'profile.missing' } });
    expect(readEidPeople(executor, 'plan-2027')).toEqual([]);
  });

  it('uses the profile marital status for spouse and side', () => {
    plan();
    expect(person('p1', 'plan-2027', { relationship: 'spouse' })).toEqual({
      ok: false,
      error: { code: 'eid.relationship_not_allowed' },
    });
    saveProfile(executor, { name: 'Naeem', maritalStatus: 'married' }, NOW, 3500);
    expect(person('p1', 'plan-2027', { relationship: 'uncle', side: 'spouse' }).ok).toBe(true);
    expect(readEidPeople(executor, 'plan-2027')[0]).toMatchObject({
      relationshipSide: 'spouse',
      relationshipLine: 'paternal',
    });
  });

  it('removes an unticked person and queues the removal', () => {
    plan();
    person('p1');
    expect(removeEidPerson(executor, 'p1', LATER, 5000)).toEqual({ ok: true, value: undefined });
    expect(readEidPeople(executor, 'plan-2027')).toEqual([]);
    const [item] = queued('eidPeople');
    expect(item).toMatchObject({ recordId: 'p1', op: 'delete' });
    expect(JSON.parse(item?.payload ?? '{}')).toMatchObject({ _deleted: true, name: 'Aiman' });
    expect(removeEidPerson(executor, 'p1', LATER, 5000)).toEqual({
      ok: false,
      error: { code: 'eid.person_not_found' },
    });
  });
});

describe('R-EID-07 packet groups', () => {
  it('creates a group, then changes the same group instead of making a second', () => {
    plan();
    const first = setPacketGroup(executor, {
      id: 'g1',
      planId: 'plan-2027',
      draft: { groupKey: 'kids', count: 5, amountEachMinor: 200 },
      now: NOW,
      wallMillis: 3000,
    });
    expect(first).toEqual({
      ok: true,
      value: { id: 'g1', planId: 'plan-2027', groupKey: 'kids', count: 5, amountEachMinor: 200 },
    });
    const second = setPacketGroup(executor, {
      id: 'ignored',
      planId: 'plan-2027',
      draft: { groupKey: 'kids', count: 8, amountEachMinor: 300 },
      now: LATER,
      wallMillis: 4000,
    });
    expect(second).toEqual({
      ok: true,
      value: { id: 'g1', planId: 'plan-2027', groupKey: 'kids', count: 8, amountEachMinor: 300 },
    });
    expect(readPacketGroups(executor, 'plan-2027')).toEqual([
      { id: 'g1', planId: 'plan-2027', groupKey: 'kids', count: 8, amountEachMinor: 300 },
    ]);
    const [item] = queued('eidPacketGroups');
    expect(JSON.parse(item?.payload ?? '{}')).toMatchObject({ count: 8, amountEachMinor: 300 });
  });

  it('lists kids before elderly and refuses bad numbers or a missing plan', () => {
    plan();
    const set = (groupKey: 'kids' | 'elderly', count: number) =>
      setPacketGroup(executor, {
        id: `g-${groupKey}`,
        planId: 'plan-2027',
        draft: { groupKey, count, amountEachMinor: 500 },
        now: NOW,
        wallMillis: 3000,
      });
    set('elderly', 2);
    set('kids', 3);
    expect(readPacketGroups(executor, 'plan-2027').map((g) => g.groupKey)).toEqual([
      'elderly',
      'kids',
    ]);
    expect(set('kids', 1000)).toEqual({ ok: false, error: { code: 'eid.packet_count_invalid' } });
    expect(
      setPacketGroup(executor, {
        id: 'x',
        planId: 'missing',
        draft: { groupKey: 'kids', count: 1, amountEachMinor: 1 },
        now: NOW,
        wallMillis: 3000,
      }),
    ).toEqual({ ok: false, error: { code: 'eid.plan_not_found' } });
  });
});

describe('spec 10.8 copy people from last year', () => {
  it('copies names, relationships, groups and amounts, unticked, with new IDs', () => {
    plan(2026);
    plan(2027);
    person('old1', 'plan-2026', { name: 'Aiman', amountMinor: 1000 });
    person('old2', 'plan-2026', { name: 'Nenek', relationship: 'grandparents', group: 'families' });
    const copied = copyEidPeople(executor, {
      fromPlanId: 'plan-2026',
      toPlanId: 'plan-2027',
      newId,
      now: LATER,
      wallMillis: 5000,
    });
    expect(copied).toEqual({ ok: true, value: 2 });
    const people = readEidPeople(executor, 'plan-2027');
    expect(people.map((p) => p.name)).toEqual(['Aiman', 'Nenek']);
    expect(people.map((p) => p.id)).toEqual(['id-1', 'id-2']);
    expect(people.map((p) => p.donationId)).toEqual([null, null]);
    expect(people[1]).toMatchObject({ relationship: 'grandparents', group: 'families' });
    expect(readEidPeople(executor, 'plan-2026')).toHaveLength(2);
  });

  it('refuses a second copy, the same plan and missing plans, and copies nothing', () => {
    plan(2026);
    plan(2027);
    person('old1', 'plan-2026');
    const input = {
      fromPlanId: 'plan-2026',
      toPlanId: 'plan-2027',
      newId,
      now: NOW,
      wallMillis: 5000,
    };
    expect(copyEidPeople(executor, input).ok).toBe(true);
    expect(copyEidPeople(executor, input)).toEqual({
      ok: false,
      error: { code: 'eid.plan_not_empty' },
    });
    expect(
      copyEidPeople(executor, { ...input, fromPlanId: 'plan-2027', toPlanId: 'plan-2026' }),
    ).toEqual({
      ok: false,
      error: { code: 'eid.plan_not_empty' },
    });
    expect(copyEidPeople(executor, { ...input, toPlanId: 'plan-2026' })).toEqual({
      ok: false,
      error: { code: 'eid.copy_same_plan' },
    });
    expect(copyEidPeople(executor, { ...input, fromPlanId: 'missing' })).toEqual({
      ok: false,
      error: { code: 'eid.plan_not_found' },
    });
    expect(copyEidPeople(executor, { ...input, toPlanId: 'missing' })).toEqual({
      ok: false,
      error: { code: 'eid.plan_not_found' },
    });
    expect(readEidPeople(executor, 'plan-2027')).toHaveLength(1);
  });

  it('copies an empty plan as zero people', () => {
    plan(2026);
    plan(2027);
    expect(
      copyEidPeople(executor, {
        fromPlanId: 'plan-2026',
        toPlanId: 'plan-2027',
        newId,
        now: NOW,
        wallMillis: 5000,
      }),
    ).toEqual({ ok: true, value: 0 });
  });
});

describe('a clock that cannot be read', () => {
  const breakClock = (): void => {
    db.prepare("update device set install_id = 'not valid!'").run();
  };
  const clockError = (result: {
    readonly ok: boolean;
    readonly error?: { readonly code: string };
  }) => (result.ok ? '' : (result.error?.code ?? ''));

  it('writes nothing when a plan, budget, person, packet group or copy cannot be stamped', () => {
    plan(2026);
    plan(2027);
    person('old1', 'plan-2026');
    person('p1', 'plan-2027');
    const pending = takeBatch(executor, NOW).length;
    breakClock();
    expect(clockError(plan(2030))).toBe('hlc.invalid');
    expect(clockError(setEidBudget(executor, 'plan-2027', 1, 'SGD', NOW, 9000))).toBe(
      'hlc.invalid',
    );
    expect(clockError(person('p2', 'plan-2027'))).toBe('hlc.invalid');
    expect(clockError(removeEidPerson(executor, 'p1', NOW, 9000))).toBe('hlc.invalid');
    expect(
      clockError(
        setPacketGroup(executor, {
          id: 'g',
          planId: 'plan-2027',
          draft: { groupKey: 'kids', count: 1, amountEachMinor: 1 },
          now: NOW,
          wallMillis: 9000,
        }),
      ),
    ).toBe('hlc.invalid');
    expect(
      clockError(
        copyEidPeople(executor, {
          fromPlanId: 'plan-2026',
          toPlanId: 'plan-2030',
          newId,
          now: NOW,
          wallMillis: 9000,
        }),
      ),
    ).toBe('eid.plan_not_found');
    expect(takeBatch(executor, NOW)).toHaveLength(pending);
    expect(readEidPlanByYear(executor, 2030)).toBeNull();
    expect(readEidPeople(executor, 'plan-2027')).toHaveLength(1);
  });

  it('copies nothing when the clock fails part-way', () => {
    plan(2026);
    plan(2027);
    person('old1', 'plan-2026');
    breakClock();
    expect(
      clockError(
        copyEidPeople(executor, {
          fromPlanId: 'plan-2026',
          toPlanId: 'plan-2027',
          newId,
          now: NOW,
          wallMillis: 9000,
        }),
      ),
    ).toBe('hlc.invalid');
    expect(readEidPeople(executor, 'plan-2027')).toEqual([]);
  });
});

import type { CivilDate, Hlc, Instant, MonthKey } from '@muslim-give/domain';
import { answerPending, findPendingOccurrence, pendingMonths } from './confirmations.js';
import { ensureDevice } from './device.js';
import { allDonations, deleteDonation } from './donations.js';
import type { SqlExecutor } from './executor.js';
import { pendingCount, takeBatch } from './outbox.js';
import { createRule, generateDue, type RuleFields } from './recurring.js';
import { openExecutor, type TestDb } from './test-support.js';

const NOW = '2027-03-05T01:02:03.000Z' as Instant;
const HLC = '000001800000000-00000-dev' as Hlc;
const WALL = 1_800_000_000_000;

const fields = (over: Partial<RuleFields> = {}): RuleFields => ({
  amountMinor: 5000,
  currency: 'SGD',
  countryCode: 'SG',
  category: 'mosque',
  recipientName: 'Masjid Sultan',
  relationship: null,
  relationshipSide: null,
  relationshipLine: null,
  occasion: 'none',
  occasionOther: null,
  givingType: 'sadaqah',
  onBehalf: 'self',
  onBehalfName: null,
  note: null,
  dayOfMonth: 15,
  startMonth: '2027-01' as MonthKey,
  mode: 'confirm',
  ...over,
});

let db: TestDb;
let executor: SqlExecutor;
beforeEach(() => {
  ({ db, executor } = openExecutor());
  ensureDevice(executor, 'dev');
});

const addRule = (id: string, over: Partial<RuleFields> = {}): void => {
  createRule(executor, {
    id,
    now: NOW,
    hlc: HLC,
    rule: fields(over),
    resumeFromMonth: null,
    backfillDecided: false,
  });
};
const generate = (today: string): void => {
  generateDue(executor, today as CivilDate, NOW, WALL);
};

describe('R-REC-06 months waiting for "Did it go out?"', () => {
  it('shows the oldest waiting month of each rule, with the month’s own amount and date', () => {
    addRule('r1');
    addRule('r2', { recipientName: 'Masjid Omar', amountMinor: 2000, dayOfMonth: 10 });
    generate('2027-03-20');
    const pending = pendingMonths(executor);
    expect(pending.map((item) => [item.month, item.donation.recipientName])).toEqual([
      ['2027-01', 'Masjid Sultan'],
      ['2027-01', 'Masjid Omar'],
    ]);
    expect(pending[0]?.donation).toMatchObject({
      date: '2027-01-15',
      amountMinor: 5000,
      currency: 'SGD',
      source: 'recurring',
    });
  });

  it('keeps the amount a month was made with after the rule changes', () => {
    addRule('r1');
    generate('2027-03-20');
    executor.run('update recurring_rules set amount_minor = 9000 where id = ?', ['r1']);
    expect(pendingMonths(executor)[0]?.donation.amountMinor).toBe(5000);
  });

  it('shows nothing for automatic, stopped or deleted rules, or answered months', () => {
    addRule('auto', { mode: 'auto' });
    addRule('stopped');
    addRule('gone');
    executor.run("update recurring_rules set status = 'stopped' where id = 'stopped'");
    generate('2027-03-20');
    executor.run("update recurring_rules set deleted = 1 where id = 'gone'");
    executor.run("update recurring_occurrences set deleted = 1 where rule_id = 'stopped'");
    expect(pendingMonths(executor)).toEqual([]);
  });
});

describe('R-REC-06 answering', () => {
  const firstPending = (): string => pendingMonths(executor)[0]?.occurrenceId ?? '';

  it('"Yes, log it" logs the gift with the month’s amount, dated its due day', () => {
    addRule('r1');
    generate('2027-03-20');
    const outcome = answerPending(executor, firstPending(), true, NOW, WALL);
    expect(outcome).toEqual({ status: 'logged', amountMinor: 5000, currency: 'SGD' });
    expect(
      allDonations(executor).map((entry) => [entry.date, entry.amountMinor, entry.source]),
    ).toEqual([['2027-01-15', 5000, 'recurring']]);
    expect(pendingMonths(executor).map((item) => item.month)).toEqual(['2027-02']);
    const links = executor.all('select recurring_rule_id, occurrence_month from donations');
    expect(links.map((row) => [row.recurring_rule_id, row.occurrence_month])).toEqual([
      ['r1', '2027-01'],
    ]);
  });

  it('links the occurrence to the donation and queues both', () => {
    addRule('r1');
    generate('2027-03-20');
    takeBatch(executor, NOW);
    answerPending(executor, firstPending(), true, NOW, WALL);
    const rows = executor.all(
      "select status, donation_id from recurring_occurrences where month = '2027-01'",
    );
    expect(rows.map((row) => [row.status, row.donation_id])).toEqual([
      ['logged', 'don_occ_r1_2027-01'],
    ]);
    const collections = takeBatch(executor, NOW).map((item) => item.collection);
    expect(collections).toContain('donations');
    expect(collections).toContain('recurring_occurrences');
  });

  it('"It didn’t" declines the month, adds no donation and never asks again', () => {
    addRule('r1');
    generate('2027-03-20');
    expect(answerPending(executor, firstPending(), false, NOW, WALL)).toEqual({
      status: 'declined',
    });
    expect(allDonations(executor)).toEqual([]);
    expect(pendingMonths(executor).map((item) => item.month)).toEqual(['2027-02']);
    generate('2027-03-21');
    expect(
      executor
        .all("select status from recurring_occurrences where month = '2027-01'")
        .map((row) => row.status),
    ).toEqual(['declined']);
  });

  it('deleting a logged month afterwards keeps it declined', () => {
    addRule('r1');
    generate('2027-03-20');
    answerPending(executor, firstPending(), true, NOW, WALL);
    deleteDonation(executor, 'don_occ_r1_2027-01', NOW, WALL);
    expect(
      executor
        .all("select status from recurring_occurrences where month = '2027-01'")
        .map((row) => row.status),
    ).toEqual(['declined']);
  });

  it('cannot answer the same month twice, or one that does not exist', () => {
    addRule('r1');
    generate('2027-03-20');
    const id = firstPending();
    answerPending(executor, id, true, NOW, WALL);
    const before = pendingCount(executor);
    expect(answerPending(executor, id, true, NOW, WALL)).toEqual({ status: 'not_found' });
    expect(answerPending(executor, 'nope', false, NOW, WALL)).toEqual({ status: 'not_found' });
    expect(pendingCount(executor)).toBe(before);
    expect(allDonations(executor)).toHaveLength(1);
  });

  it('reports a month whose rule was deleted, and writes nothing', () => {
    addRule('r1');
    generate('2027-03-20');
    const id = firstPending();
    executor.run("update recurring_rules set deleted = 1 where id = 'r1'");
    expect(answerPending(executor, id, true, NOW, WALL)).toEqual({ status: 'not_found' });
    expect(allDonations(executor)).toEqual([]);
  });

  it('fails without writing when the install has no clock', () => {
    addRule('r1');
    generate('2027-03-20');
    const id = firstPending();
    db.prepare('delete from device').run();
    expect(answerPending(executor, id, true, NOW, WALL)).toEqual({
      status: 'failed',
      code: 'device.missing',
    });
    expect(allDonations(executor)).toEqual([]);
  });
});

describe('finding the month a notification button names', () => {
  it('finds a waiting month by rule and month, and nothing for another month or rule', () => {
    addRule('r1');
    generate('2027-03-20');
    const found = findPendingOccurrence(executor, 'r1', '2027-02' as MonthKey);
    expect(found).not.toBeNull();
    expect(findPendingOccurrence(executor, 'r1', '2026-12' as MonthKey)).toBeNull();
    expect(findPendingOccurrence(executor, 'nope', '2027-02' as MonthKey)).toBeNull();
  });

  it('finds nothing once the month is answered', () => {
    addRule('r1');
    generate('2027-03-20');
    const id = findPendingOccurrence(executor, 'r1', '2027-02' as MonthKey);
    expect(id).not.toBeNull();
    answerPending(executor, id ?? '', false, NOW, WALL);
    expect(findPendingOccurrence(executor, 'r1', '2027-02' as MonthKey)).toBeNull();
  });
});

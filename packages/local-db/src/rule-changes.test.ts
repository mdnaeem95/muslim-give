import type { CivilDate, Hlc, Instant, MonthKey } from '@muslim-give/domain';
import { pendingMonths } from './confirmations.js';
import { ensureDevice } from './device.js';
import { allDonations } from './donations.js';
import type { SqlExecutor } from './executor.js';
import { pendingCount, takeBatch } from './outbox.js';
import { createRule, generateDue, readRules, type RuleFields } from './recurring.js';
import { changeRuleAmount, pauseRule, resumeRule, stopRule } from './rule-changes.js';
import { openExecutor, type TestDb } from './test-support.js';

const NOW = '2027-03-05T01:02:03.000Z' as Instant;
const HLC = '000001800000000-00000-dev' as Hlc;
const WALL = 1_800_000_000_000;
const day = (text: string): CivilDate => text as CivilDate;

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
  mode: 'auto',
  ...over,
});

let db: TestDb;
let executor: SqlExecutor;
beforeEach(() => {
  ({ db, executor } = openExecutor());
  ensureDevice(executor, 'dev');
  createRule(executor, {
    id: 'r1',
    now: NOW,
    hlc: HLC,
    rule: fields(),
    resumeFromMonth: null,
    backfillDecided: false,
  });
});

const rule = () => readRules(executor)[0];
const generate = (today: string): void => {
  generateDue(executor, day(today), NOW, WALL);
};

describe('R-REC-07 pause and resume', () => {
  it('pausing stops anything new being made and queues the rule', () => {
    takeBatch(executor, NOW);
    expect(pauseRule(executor, 'r1', NOW, WALL)).toEqual({ status: 'saved' });
    expect(rule()?.status).toBe('paused');
    generate('2027-03-20');
    expect(allDonations(executor)).toEqual([]);
    const queued = takeBatch(executor, NOW).filter((item) => item.recordId === 'r1');
    expect(queued).toHaveLength(1);
    expect(JSON.parse(queued[0]?.payload ?? '{}')).toMatchObject({
      status: 'paused',
      amountMinor: 5000,
      _deleted: false,
    });
  });

  it('resuming after this month’s day starts next month, and skipped months stay skipped', () => {
    pauseRule(executor, 'r1', NOW, WALL);
    expect(resumeRule(executor, 'r1', day('2027-03-20'), NOW, WALL)).toEqual({ status: 'saved' });
    expect(rule()).toMatchObject({ status: 'active', resumeFromMonth: '2027-04' });
    generate('2027-04-20');
    expect(allDonations(executor).map((entry) => entry.date)).toEqual(['2027-04-15']);
  });

  it('resuming before this month’s day starts this month', () => {
    pauseRule(executor, 'r1', NOW, WALL);
    resumeRule(executor, 'r1', day('2027-03-10'), NOW, WALL);
    expect(rule()?.resumeFromMonth).toBe('2027-03');
  });

  it('only pauses an active rule and only resumes a paused one', () => {
    expect(resumeRule(executor, 'r1', day('2027-03-10'), NOW, WALL)).toEqual({
      status: 'not_found',
    });
    pauseRule(executor, 'r1', NOW, WALL);
    expect(pauseRule(executor, 'r1', NOW, WALL)).toEqual({ status: 'not_found' });
  });
});

describe('R-REC-08 stop', () => {
  it('stops the rule, declines waiting months and keeps past entries', () => {
    executor.run("update recurring_rules set mode = 'confirm' where id = 'r1'");
    generate('2027-03-20');
    expect(pendingMonths(executor)).toHaveLength(1);
    takeBatch(executor, NOW);
    expect(stopRule(executor, 'r1', NOW, WALL)).toEqual({ status: 'saved' });
    expect(rule()?.status).toBe('stopped');
    expect(pendingMonths(executor)).toEqual([]);
    const states = executor
      .all('select status from recurring_occurrences')
      .map((row) => row.status);
    expect(states).toEqual(['declined', 'declined', 'declined']);
    const collections = takeBatch(executor, NOW).map((item) => item.collection);
    expect(collections.filter((name) => name === 'recurring_occurrences')).toHaveLength(3);
    generate('2027-04-20');
    expect(executor.all('select * from recurring_occurrences')).toHaveLength(3);
  });

  it('keeps entries already logged', () => {
    generate('2027-03-20');
    stopRule(executor, 'r1', NOW, WALL);
    expect(allDonations(executor)).toHaveLength(3);
  });

  it('can stop a paused rule, but not twice', () => {
    pauseRule(executor, 'r1', NOW, WALL);
    expect(stopRule(executor, 'r1', NOW, WALL)).toEqual({ status: 'saved' });
    expect(stopRule(executor, 'r1', NOW, WALL)).toEqual({ status: 'not_found' });
  });
});

describe('R-REC-09 change amount', () => {
  it('applies to months made from now on, not to those already made', () => {
    generate('2027-03-20');
    expect(changeRuleAmount(executor, 'r1', 8000, NOW, WALL)).toEqual({ status: 'saved' });
    generate('2027-04-20');
    expect(allDonations(executor).map((entry) => [entry.date, entry.amountMinor])).toEqual([
      ['2027-04-15', 8000],
      ['2027-03-15', 5000],
      ['2027-02-15', 5000],
      ['2027-01-15', 5000],
    ]);
  });

  it('leaves a month waiting for an answer with its own amount', () => {
    executor.run("update recurring_rules set mode = 'confirm' where id = 'r1'");
    generate('2027-03-20');
    changeRuleAmount(executor, 'r1', 8000, NOW, WALL);
    expect(pendingMonths(executor)[0]?.donation.amountMinor).toBe(5000);
  });

  it('can change a paused rule', () => {
    pauseRule(executor, 'r1', NOW, WALL);
    expect(changeRuleAmount(executor, 'r1', 100, NOW, WALL)).toEqual({ status: 'saved' });
    expect(rule()?.amountMinor).toBe(100);
  });

  it('refuses an amount that is not a positive whole number of cents, writing nothing', () => {
    const before = pendingCount(executor);
    expect(changeRuleAmount(executor, 'r1', 0, NOW, WALL)).toEqual({ status: 'invalid_amount' });
    expect(changeRuleAmount(executor, 'r1', -5, NOW, WALL)).toEqual({ status: 'invalid_amount' });
    expect(changeRuleAmount(executor, 'r1', 1.5, NOW, WALL)).toEqual({ status: 'invalid_amount' });
    expect(pendingCount(executor)).toBe(before);
    expect(rule()?.amountMinor).toBe(5000);
  });

  it('does not change a stopped, deleted or unknown rule', () => {
    expect(changeRuleAmount(executor, 'nope', 100, NOW, WALL)).toEqual({ status: 'not_found' });
    stopRule(executor, 'r1', NOW, WALL);
    expect(changeRuleAmount(executor, 'r1', 100, NOW, WALL)).toEqual({ status: 'not_found' });
  });
});

describe('a clock that cannot tick writes nothing', () => {
  it('reports the failure for every change', () => {
    db.prepare('delete from device').run();
    const failed = { status: 'failed', code: 'device.missing' };
    expect(pauseRule(executor, 'r1', NOW, WALL)).toEqual(failed);
    expect(stopRule(executor, 'r1', NOW, WALL)).toEqual(failed);
    expect(changeRuleAmount(executor, 'r1', 100, NOW, WALL)).toEqual(failed);
    expect(rule()?.status).toBe('active');
  });
});

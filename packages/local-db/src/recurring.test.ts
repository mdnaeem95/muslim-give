import type { CivilDate, Hlc, Instant, MonthKey } from '@muslim-give/domain';
import { ensureDevice } from './device.js';
import { deleteDonation, readDonation } from './donations.js';
import type { SqlExecutor } from './executor.js';
import { declineOccurrence } from './occurrences.js';
import { pendingCount, takeBatch } from './outbox.js';
import { createRule, generateDue, readRules, type RuleFields } from './recurring.js';
import { openExecutor } from './test-support.js';

const NOW = '2027-03-05T01:02:03.000Z' as Instant;
const LATER = '2027-03-06T01:02:03.000Z' as Instant;
const HLC = '000001800000000-00000-dev' as Hlc;
const WALL = 1_800_000_000_000;
const MONTH = (value: string): MonthKey => value as MonthKey;
const DAY = (value: string): CivilDate => value as CivilDate;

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
  startMonth: MONTH('2027-01'),
  mode: 'auto',
  ...over,
});

let executor: SqlExecutor;
beforeEach(() => {
  ({ executor } = openExecutor());
  ensureDevice(executor, 'dev');
});

const add = (id: string, over: Partial<RuleFields> = {}): void => {
  createRule(executor, {
    id,
    now: NOW,
    hlc: HLC,
    rule: fields(over),
    resumeFromMonth: null,
    backfillDecided: false,
  });
};

const generate = (today: string) => generateDue(executor, DAY(today), NOW, WALL);

describe('R-REC-01 a monthly rule is saved with its upload', () => {
  it('stores the rule, reads it back and queues one upload', () => {
    add('r1', { note: 'Friday box' });
    expect(readRules(executor)).toEqual([
      {
        ...fields({ note: 'Friday box' }),
        id: 'r1',
        status: 'active',
        resumeFromMonth: null,
        backfillDecided: false,
      },
    ]);
    const queued = takeBatch(executor, NOW).filter((item) => item.recordId === 'r1');
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ collection: 'recurring_rules', op: 'upsert' });
  });

  it('keeps the back-fill answer and the resume month', () => {
    createRule(executor, {
      id: 'r2',
      now: NOW,
      hlc: HLC,
      rule: fields({ mode: 'confirm' }),
      resumeFromMonth: MONTH('2027-03'),
      backfillDecided: true,
    });
    expect(readRules(executor)[0]).toMatchObject({
      mode: 'confirm',
      resumeFromMonth: '2027-03',
      backfillDecided: true,
    });
  });

  it('lists rules oldest first', () => {
    add('r1');
    add('r2');
    expect(readRules(executor).map((rule) => rule.id)).toEqual(['r1', 'r2']);
  });
});

describe('R-REC-03 automatic months are logged when they fall due', () => {
  it('adds one donation and one occurrence per due month, dated the due day', () => {
    add('r1');
    const result = generate('2027-03-20');
    expect(result).toEqual({ ok: true, value: { logged: 3, pending: 0 } });
    const rows = executor.all(
      'select date, source, recurring_rule_id, occurrence_month from donations order by date',
    );
    expect(
      rows.map((row) => [row.date, row.source, row.recurring_rule_id, row.occurrence_month]),
    ).toEqual([
      ['2027-01-15', 'recurring', 'r1', '2027-01'],
      ['2027-02-15', 'recurring', 'r1', '2027-02'],
      ['2027-03-15', 'recurring', 'r1', '2027-03'],
    ]);
    expect(
      executor.all("select status from recurring_occurrences where status = 'logged'"),
    ).toHaveLength(3);
  });

  it('adds nothing the second time, so another device or run cannot double it', () => {
    add('r1');
    generate('2027-03-20');
    const before = pendingCount(executor);
    expect(generate('2027-03-20')).toEqual({ ok: true, value: { logged: 0, pending: 0 } });
    expect(pendingCount(executor)).toBe(before);
  });

  it('waits for a due date that is still ahead', () => {
    add('r1', { dayOfMonth: 25, startMonth: MONTH('2027-03') });
    expect(generate('2027-03-20')).toEqual({ ok: true, value: { logged: 0, pending: 0 } });
    expect(generate('2027-03-25')).toEqual({ ok: true, value: { logged: 1, pending: 0 } });
  });

  it('uses the last day for a short month', () => {
    add('r1', { dayOfMonth: 31, startMonth: MONTH('2027-02') });
    generate('2027-03-31');
    expect(executor.all('select date from donations order by date').map((row) => row.date)).toEqual(
      ['2027-02-28', '2027-03-31'],
    );
  });

  it('queues the donation and its occurrence for upload', () => {
    add('r1', { startMonth: MONTH('2027-03') });
    generate('2027-03-20');
    const queued = takeBatch(executor, NOW).map((item) => item.collection);
    expect(queued).toContain('donations');
    expect(queued).toContain('recurring_occurrences');
  });
});

describe('R-REC-04 confirm months wait for the person', () => {
  it('records a pending occurrence and no donation', () => {
    add('r1', { mode: 'confirm', startMonth: MONTH('2027-03') });
    expect(generate('2027-03-20')).toEqual({ ok: true, value: { logged: 0, pending: 1 } });
    expect(executor.all('select * from donations')).toEqual([]);
    expect(
      executor
        .all('select status, donation_id from recurring_occurrences')
        .map((row) => [row.status, row.donation_id]),
    ).toEqual([['pending', null]]);
  });
});

describe('R-REC-07 and R-REC-08 paused and stopped rules generate nothing', () => {
  it('skips a paused rule and a stopped one', () => {
    add('r1');
    add('r2');
    executor.run("update recurring_rules set status = 'paused' where id = 'r1'");
    executor.run("update recurring_rules set status = 'stopped' where id = 'r2'");
    expect(generate('2027-03-20')).toEqual({ ok: true, value: { logged: 0, pending: 0 } });
    expect(executor.all('select * from donations')).toEqual([]);
  });

  it('skips a deleted rule', () => {
    add('r1');
    executor.run('update recurring_rules set deleted = 1 where id = ?', ['r1']);
    expect(generate('2027-03-20')).toEqual({ ok: true, value: { logged: 0, pending: 0 } });
  });
});

describe('R-LOG-06 deleting an automatic entry means that month is not made again', () => {
  it('declines the month and never re-adds it', () => {
    add('r1', { startMonth: MONTH('2027-03') });
    generate('2027-03-20');
    const donationId = String(executor.all('select id from donations')[0]?.id);
    expect(deleteDonation(executor, donationId, LATER, WALL).ok).toBe(true);
    expect(readDonation(executor, donationId)).toBeNull();
    expect(
      executor.all('select status from recurring_occurrences').map((row) => row.status),
    ).toEqual(['declined']);
    expect(generate('2027-03-21')).toEqual({ ok: true, value: { logged: 0, pending: 0 } });
    expect(executor.all('select * from donations where deleted = 0')).toEqual([]);
  });

  it('queues the declined occurrence for upload', () => {
    add('r1', { startMonth: MONTH('2027-03') });
    generate('2027-03-20');
    takeBatch(executor, NOW);
    const donationId = String(executor.all('select id from donations')[0]?.id);
    deleteDonation(executor, donationId, LATER, WALL);
    const queued = takeBatch(executor, LATER).filter(
      (item) => item.collection === 'recurring_occurrences',
    );
    expect(queued).toHaveLength(1);
    expect(JSON.parse(queued[0]?.payload ?? '{}')).toMatchObject({
      status: 'declined',
      _deleted: false,
    });
  });

  it('does nothing for a month with no live occurrence', () => {
    add('r1', { startMonth: MONTH('2027-03') });
    const before = pendingCount(executor);
    declineOccurrence(executor, 'r1', MONTH('2027-03'), LATER, HLC);
    expect(pendingCount(executor)).toBe(before);
  });
});

describe('a clock that cannot tick writes nothing', () => {
  it('reports the failure and keeps the log as it was', () => {
    add('r1', { startMonth: MONTH('2027-03') });
    executor.run("delete from device where id = 'device'");
    const result = generate('2027-03-20');
    expect(result.ok ? '' : result.error.code).toBe('device.missing');
    expect(executor.all('select * from donations')).toEqual([]);
    expect(executor.all('select * from recurring_occurrences')).toEqual([]);
  });
});

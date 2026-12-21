import type {
  CivilDate,
  Hlc,
  Instant,
  MonthKey,
  NewDonation,
  OfficialDates,
} from '@muslim-give/domain';
import { ensureDevice } from './device.js';
import type { SqlExecutor } from './executor.js';
import { saveCachedOfficial } from './official-cache.js';
import { readNotificationSnapshot } from './notification-snapshot.js';
import { createRule, generateDue, type RuleFields } from './recurring.js';
import { upsertReminder } from './reminders.js';
import { donationRow, insert, openExecutor, type TestDb } from './test-support.js';

const NOW = '2027-03-05T01:02:03.000Z' as Instant;
const HLC = '000001800000000-00000-dev' as Hlc;
const WALL = 1_800_000_000_000;
const DAY = (value: string): CivilDate => value as CivilDate;
const SG_1448: OfficialDates = {
  key: 'SG_1448',
  countryCode: 'SG',
  hijriYear: 1448,
  version: 2,
  starts: [{ year: 1448, month: 9, start: DAY('2027-02-09') }],
};

const rule: RuleFields = {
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
  startMonth: '2027-03' as MonthKey,
  mode: 'confirm',
};

const gift: NewDonation = {
  date: DAY('2027-03-02'),
  amountMinor: 5000,
  currency: 'SGD',
  countryCode: 'SG',
  category: 'individual',
  recipientName: 'Mak',
  relationship: 'mother',
  relationshipSide: null,
  relationshipLine: null,
  occasion: 'birthday',
  occasionOther: null,
  givingType: 'sadaqah',
  onBehalf: 'self',
  onBehalfName: null,
  note: null,
  source: 'manual',
};

let db: TestDb;
let executor: SqlExecutor;
beforeEach(() => {
  ({ db, executor } = openExecutor());
  ensureDevice(executor, 'dev');
});

describe('the notification snapshot (spec 11.3)', () => {
  it('is empty on a phone with no records', () => {
    expect(readNotificationSnapshot(executor, DAY('2027-03-05'), 0, 'SG')).toEqual({
      reminders: [],
      rules: [],
      occurrences: [],
      hijriAdjustment: 0,
      officialStarts: [],
      hasEntryToday: false,
    });
  });

  it('carries the reminders and rules, with no amount anywhere', () => {
    upsertReminder(executor, {
      id: 'y1',
      label: "Mak's birthday",
      donation: gift,
      donationId: 'd1',
      now: NOW,
      wallMillis: 2000,
    });
    createRule(executor, {
      id: 'r1',
      now: NOW,
      hlc: HLC,
      rule,
      resumeFromMonth: null,
      backfillDecided: false,
    });
    const snapshot = readNotificationSnapshot(executor, DAY('2027-03-05'), 1, 'SG');
    expect(snapshot.reminders).toEqual([{ id: 'y1', label: "Mak's birthday", monthDay: '03-02' }]);
    expect(snapshot.rules).toEqual([
      {
        id: 'r1',
        dayOfMonth: 15,
        startMonth: '2027-03',
        resumeFromMonth: null,
        mode: 'confirm',
        status: 'active',
        recipientName: 'Masjid Sultan',
      },
    ]);
    expect(snapshot.hijriAdjustment).toBe(1);
    expect(JSON.stringify(snapshot)).not.toContain('5000');
  });

  it('carries the announced month starts for the home country only', () => {
    saveCachedOfficial(executor, SG_1448, NOW);
    saveCachedOfficial(executor, { ...SG_1448, key: 'MY_1448', countryCode: 'MY' }, NOW);
    const day = DAY('2027-03-05');
    expect(readNotificationSnapshot(executor, day, 0, 'SG').officialStarts).toEqual(SG_1448.starts);
    expect(readNotificationSnapshot(executor, day, 0, 'ID').officialStarts).toEqual([]);
  });

  it('lists the months that were made, with their status', () => {
    createRule(executor, {
      id: 'r1',
      now: NOW,
      hlc: HLC,
      rule,
      resumeFromMonth: null,
      backfillDecided: false,
    });
    generateDue(executor, DAY('2027-03-20'), NOW, WALL);
    expect(readNotificationSnapshot(executor, DAY('2027-03-20'), 0, 'SG').occurrences).toEqual([
      { ruleId: 'r1', month: '2027-03', status: 'pending' },
    ]);
  });

  it('knows whether an entry is dated today, and ignores deleted ones', () => {
    insert(db, 'donations', donationRow('d1', { date: '2027-03-05', deleted: 1 }));
    expect(readNotificationSnapshot(executor, DAY('2027-03-05'), 0, 'SG').hasEntryToday).toBe(
      false,
    );
    insert(db, 'donations', donationRow('d2', { date: '2027-03-05' }));
    expect(readNotificationSnapshot(executor, DAY('2027-03-05'), 0, 'SG').hasEntryToday).toBe(true);
    expect(readNotificationSnapshot(executor, DAY('2027-03-06'), 0, 'SG').hasEntryToday).toBe(
      false,
    );
  });
});

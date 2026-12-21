import type { CivilDate, Instant, NewDonation } from '@muslim-give/domain';
import type { SqlExecutor } from './executor.js';
import { firstOpen } from './profile.js';
import { takeBatch } from './outbox.js';
import {
  listReminders,
  readReminder,
  removeReminder,
  upsertReminder,
  type UpsertReminderInput,
} from './reminders.js';
import { donationRow, insert, openExecutor, syncRow, type TestDb } from './test-support.js';

const NOW = '2027-03-05T00:00:00.000Z' as Instant;
const LATER = '2027-03-06T00:00:00.000Z' as Instant;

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
});

const gift: NewDonation = {
  date: '2027-03-02' as CivilDate,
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

const upsert = (over: Partial<UpsertReminderInput> = {}, donation: NewDonation = gift) =>
  upsertReminder(executor, {
    id: 'r1',
    label: "Mak's birthday",
    donation,
    donationId: 'd1',
    now: NOW,
    wallMillis: 2000,
    ...over,
  });

const payloadOf = (item: { readonly payload: string } | undefined): Record<string, unknown> =>
  JSON.parse(item?.payload ?? '{}') as Record<string, unknown>;

const queued = () => takeBatch(executor, NOW).filter((item) => item.collection === 'reminders');

describe('R-YR-01 making a reminder', () => {
  it('has none at first', () => {
    expect(listReminders(executor)).toEqual([]);
    expect(readReminder(executor, 'r1')).toBeNull();
  });

  it('keeps the gift it was made from, and queues it for upload', () => {
    expect(upsert()).toEqual({ ok: true, value: 'created' });
    expect(readReminder(executor, 'r1')).toEqual({
      id: 'r1',
      label: "Mak's birthday",
      monthDay: '03-02',
      occasion: 'birthday',
      category: 'individual',
      recipientName: 'Mak',
      relationship: 'mother',
      relationshipSide: null,
      relationshipLine: null,
      lastAmountMinor: 5000,
      lastCurrency: 'SGD',
      lastDate: '2027-03-02',
      sourceDonationId: 'd1',
    });
    const [item] = queued();
    expect(item).toMatchObject({ recordId: 'r1', op: 'upsert' });
    expect(payloadOf(item)).toMatchObject({
      label: "Mak's birthday",
      monthDay: '03-02',
      lastAmountMinor: 5000,
      _deleted: false,
    });
  });

  it('keeps the side and line of a relative', () => {
    upsert(
      {},
      { ...gift, relationship: 'uncle', relationshipSide: 'mine', relationshipLine: 'maternal' },
    );
    expect(readReminder(executor, 'r1')).toMatchObject({
      relationship: 'uncle',
      relationshipSide: 'mine',
      relationshipLine: 'maternal',
    });
  });

  it('works for a mosque, which has a name and no relationship', () => {
    upsert(
      { label: 'Masjid Sultan' },
      {
        ...gift,
        category: 'mosque',
        recipientName: 'Masjid Sultan',
        relationship: null,
        occasion: 'none',
      },
    );
    expect(readReminder(executor, 'r1')).toMatchObject({
      category: 'mosque',
      recipientName: 'Masjid Sultan',
      relationship: null,
    });
  });

  it('refuses a blank, padded or too long name, and writes nothing', () => {
    for (const label of ['', ' Mak', 'Mak ', 'a'.repeat(41)]) {
      expect(upsert({ label })).toEqual({ ok: false, error: { code: 'reminder.label_invalid' } });
    }
    expect(listReminders(executor)).toEqual([]);
    expect(queued()).toEqual([]);
  });

  it('accepts a name of exactly 40 characters, counting an emoji as one', () => {
    expect(upsert({ label: `${'a'.repeat(39)}🎂` }).ok).toBe(true);
  });

  it('reports a missing device clock and writes nothing', () => {
    db.exec('delete from device');
    expect(upsert()).toEqual({ ok: false, error: { code: 'device.missing' } });
    expect(listReminders(executor)).toEqual([]);
  });
});

describe('R-YR-02 the same date and name is one reminder', () => {
  it('updates the existing one with the latest gift, ignoring capitals', () => {
    upsert();
    const outcome = upsert(
      { id: 'r2', label: "MAK'S BIRTHDAY", donationId: 'd2', now: LATER, wallMillis: 3000 },
      { ...gift, amountMinor: 8000, currency: 'MYR', date: '2028-03-02' as CivilDate },
    );
    expect(outcome).toEqual({ ok: true, value: 'updated' });
    expect(listReminders(executor)).toMatchObject([
      {
        id: 'r1',
        label: "MAK'S BIRTHDAY",
        lastAmountMinor: 8000,
        lastCurrency: 'MYR',
        lastDate: '2028-03-02',
        sourceDonationId: 'd2',
      },
    ]);
    const items = queued();
    expect(items.map((item) => item.recordId)).toEqual(['r1']);
    expect(payloadOf(items[0])).toMatchObject({
      createdAt: NOW,
      updatedAt: LATER,
      lastAmountMinor: 8000,
    });
  });

  it('keeps a different name on the same day as a second reminder', () => {
    upsert();
    upsert({ id: 'r2', label: "Dad's birthday" });
    expect(listReminders(executor).map((r) => r.id)).toEqual(['r2', 'r1']);
  });

  it('keeps the same name on another day as a second reminder', () => {
    upsert();
    upsert({ id: 'r2' }, { ...gift, date: '2027-04-02' as CivilDate });
    expect(listReminders(executor).map((r) => r.id)).toEqual(['r1', 'r2']);
  });

  it('brings back nothing that was removed: a removed name starts a new reminder', () => {
    upsert();
    removeReminder(executor, 'r1', NOW, 2500);
    expect(upsert({ id: 'r2', wallMillis: 3000 })).toEqual({ ok: true, value: 'created' });
    expect(listReminders(executor).map((r) => r.id)).toEqual(['r2']);
  });
});

describe('R-YR-06 listing and removing', () => {
  it('lists in calendar order, then by name', () => {
    upsert({ id: 'r1', label: 'Zainab' }, { ...gift, date: '2027-12-01' as CivilDate });
    upsert({ id: 'r2', label: 'bashir' }, { ...gift, date: '2027-03-02' as CivilDate });
    upsert({ id: 'r3', label: 'Aminah' }, { ...gift, date: '2027-03-02' as CivilDate });
    expect(listReminders(executor).map((r) => r.id)).toEqual(['r3', 'r2', 'r1']);
  });

  it('removes a reminder, queues the removal and leaves donations alone', () => {
    insert(db, 'donations', donationRow('d1'));
    upsert();
    expect(removeReminder(executor, 'r1', LATER, 3000)).toEqual({ ok: true, value: undefined });
    expect(listReminders(executor)).toEqual([]);
    expect(readReminder(executor, 'r1')).toBeNull();
    expect(db.prepare('select count(*) as n from donations where deleted = 0').all()[0]?.n).toBe(1);
    const items = queued();
    expect(items.at(-1)).toMatchObject({ recordId: 'r1', op: 'delete' });
    expect(payloadOf(items.at(-1))).toMatchObject({ _deleted: true, updatedAt: LATER });
  });

  it('says so when there is nothing to remove', () => {
    expect(removeReminder(executor, 'nope', NOW, 3000)).toEqual({
      ok: false,
      error: { code: 'reminder.not_found' },
    });
    upsert();
    removeReminder(executor, 'r1', NOW, 3000);
    expect(removeReminder(executor, 'r1', NOW, 4000).ok).toBe(false);
  });

  it('reports a missing device clock and removes nothing', () => {
    upsert();
    db.exec('delete from device');
    expect(removeReminder(executor, 'r1', NOW, 4000)).toEqual({
      ok: false,
      error: { code: 'device.missing' },
    });
    expect(listReminders(executor)).toHaveLength(1);
  });
});

describe('a damaged row is reported, not shown', () => {
  const insertRow = (over: Record<string, string | number | null>) => {
    insert(db, 'reminders', {
      ...syncRow('bad'),
      label: 'Bad',
      month_day: '03-02',
      occasion: 'birthday',
      category: 'individual',
      ...over,
    });
  };

  it('throws for a month-day that is not a date', () => {
    insertRow({ month_day: '13-01' });
    expect(() => listReminders(executor)).toThrow('row.corrupt');
  });

  it('throws for a last date that is not a date', () => {
    insertRow({ last_date: '2027-02-30' });
    expect(() => listReminders(executor)).toThrow('row.corrupt');
  });

  it('reads a reminder that has no last gift', () => {
    insertRow({});
    expect(readReminder(executor, 'bad')).toMatchObject({
      lastAmountMinor: null,
      lastCurrency: null,
      lastDate: null,
      sourceDonationId: null,
    });
  });

  it('throws for an amount that is not a number', () => {
    insertRow({ last_amount_minor: 'many' });
    expect(() => listReminders(executor)).toThrow('row.corrupt');
  });
});

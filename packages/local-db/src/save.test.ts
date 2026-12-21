import {
  changeCategory,
  initialDraft,
  initialMonthly,
  type CivilDate,
  type DonationDraft,
  type FormContext,
  type Instant,
  type MonthKey,
  type MonthlyDraft,
} from '@muslim-give/domain';
import type { SqlExecutor } from './executor.js';
import { ensureDevice } from './device.js';
import { latestDonations, readDonation } from './donations.js';
import { pendingCount, takeBatch } from './outbox.js';
import { readRules } from './recurring.js';
import { listReminders } from './reminders.js';
import {
  editDonation,
  saveDonation,
  saveMonthly,
  type EditDonationInput,
  type SaveDonationInput,
  type SaveMonthlyInput,
} from './save.js';
import { donationRow, insert, openExecutor, ruleRow, type TestDb } from './test-support.js';

const context: FormContext = {
  home: { homeCountry: 'SG', homeCurrency: 'SGD' },
  maritalStatus: 'single',
  today: '2027-03-05' as CivilDate,
};

const filled: DonationDraft = {
  ...initialDraft(context),
  amountText: '12.50',
  relationship: 'friends',
};

let executor: SqlExecutor;
let db: TestDb;
beforeEach(() => {
  ({ db, executor } = openExecutor());
  ensureDevice(executor, 'install-one');
});

const input = (draft: DonationDraft, over: Partial<SaveDonationInput> = {}): SaveDonationInput => ({
  draft,
  context,
  id: 'd1',
  now: '2027-03-05T00:00:00.000Z' as Instant,
  wallMillis: 1000,
  amountConfirmed: false,
  ...over,
});

describe('R-LOG-01 saving the Log form', () => {
  it('saves a valid form with its upload', () => {
    expect(saveDonation(executor, input(filled))).toEqual({
      status: 'saved',
      id: 'd1',
      amountMinor: 1250,
      currency: 'SGD',
      reminder: null,
    });
    expect(latestDonations(executor, 5).map((row) => row.id)).toEqual(['d1']);
    expect(pendingCount(executor)).toBe(1);
  });

  it('says what is wrong and writes nothing', () => {
    const outcome = saveDonation(executor, input({ ...filled, amountText: '' }));
    expect(outcome).toEqual({ status: 'invalid', errors: { amount: 'amount_required' } });
    expect(latestDonations(executor, 5)).toEqual([]);
    expect(pendingCount(executor)).toBe(0);
  });

  it('asks before saving a very large amount, and saves once confirmed', () => {
    const large = { ...filled, amountText: '1000001' };
    expect(saveDonation(executor, input(large))).toEqual({
      status: 'confirm_amount',
      amountMinor: 100000100,
      currency: 'SGD',
    });
    expect(latestDonations(executor, 5)).toEqual([]);
    expect(saveDonation(executor, input(large, { amountConfirmed: true })).status).toBe('saved');
    expect(latestDonations(executor, 5)).toHaveLength(1);
  });

  it('saves a mosque gift with its name', () => {
    const mosque = { ...changeCategory(filled, 'mosque'), recipientName: 'Masjid Sultan' };
    expect(saveDonation(executor, input(mosque)).status).toBe('saved');
    expect(latestDonations(executor, 1)[0]).toMatchObject({ recipientName: 'Masjid Sultan' });
  });

  it('fails without writing when the install has no clock yet', () => {
    ({ executor } = openExecutor());
    expect(saveDonation(executor, input(filled))).toEqual({
      status: 'failed',
      code: 'device.missing',
    });
    expect(latestDonations(executor, 5)).toEqual([]);
  });
});

describe('R-YR-01 and R-LOG-07 saving with a yearly reminder', () => {
  const birthday: DonationDraft = {
    ...filled,
    relationship: 'mother',
    occasion: 'birthday',
    date: '2027-03-02',
  };

  it('saves the entry and its reminder together, and queues both', () => {
    const outcome = saveDonation(
      executor,
      input(birthday, { reminder: { id: 'r1', label: "Mak's birthday" } }),
    );
    expect(outcome).toMatchObject({
      status: 'saved',
      reminder: { action: 'created', monthDay: '03-02' },
    });
    expect(listReminders(executor)).toMatchObject([
      { id: 'r1', label: "Mak's birthday", monthDay: '03-02', sourceDonationId: 'd1' },
    ]);
    expect(
      takeBatch(executor, '2027-03-05T00:00:00.000Z' as Instant).map((e) => e.collection),
    ).toEqual(['donations', 'reminders']);
  });

  it('R-YR-02 updates the same reminder instead of adding a second', () => {
    saveDonation(executor, input(birthday, { reminder: { id: 'r1', label: "Mak's birthday" } }));
    const again = saveDonation(
      executor,
      input(
        { ...birthday, amountText: '30', date: '2027-03-02' },
        { id: 'd2', wallMillis: 2000, reminder: { id: 'r2', label: "MAK'S BIRTHDAY" } },
      ),
    );
    expect(again).toMatchObject({ reminder: { action: 'updated', monthDay: '03-02' } });
    expect(listReminders(executor)).toMatchObject([
      { id: 'r1', label: "MAK'S BIRTHDAY", lastAmountMinor: 3000, sourceDonationId: 'd2' },
    ]);
  });

  it('saves nothing at all when the reminder cannot be saved', () => {
    expect(() =>
      saveDonation(executor, input(birthday, { reminder: { id: 'r1', label: '' } })),
    ).toThrow('reminder.label_invalid');
    expect(latestDonations(executor, 5)).toEqual([]);
    expect(listReminders(executor)).toEqual([]);
    expect(pendingCount(executor)).toBe(0);
  });

  it('R-LOG-07 records where an entry came from', () => {
    saveDonation(executor, input(filled, { source: 'reminder' }));
    expect(latestDonations(executor, 5)[0]?.source).toBe('reminder');
    saveDonation(executor, input(filled, { id: 'd2', wallMillis: 2000 }));
    expect(readDonation(executor, 'd2')?.source).toBe('manual');
  });
});

describe('R-LOG-05 saving an edit', () => {
  const LATER = '2027-03-09T00:00:00.000Z' as Instant;
  const edit = (
    draft: DonationDraft,
    over: Partial<EditDonationInput> = {},
  ): EditDonationInput => ({
    id: 'd1',
    draft,
    context,
    now: LATER,
    wallMillis: 5000,
    amountConfirmed: false,
    ...over,
  });
  beforeEach(() => {
    saveDonation(executor, input(filled));
  });

  it('changes the entry, keeps its id and creation time, and queues the whole record', () => {
    const outcome = editDonation(
      executor,
      edit({ ...filled, amountText: '20', note: 'for school', recipientName: 'Aisha' }),
    );
    expect(outcome).toEqual({ status: 'saved', id: 'd1', amountMinor: 2000, currency: 'SGD' });
    expect(readDonation(executor, 'd1')).toMatchObject({
      id: 'd1',
      amountMinor: 2000,
      note: 'for school',
      recipientName: 'Aisha',
    });
    const [row] = executor.all('select created_at, updated_at from donations');
    expect([row?.created_at, row?.updated_at]).toEqual(['2027-03-05T00:00:00.000Z', LATER]);
    const queued = takeBatch(executor, LATER).filter((item) => item.recordId === 'd1');
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ collection: 'donations', op: 'upsert' });
    const payload = JSON.parse(queued[0]?.payload ?? '{}') as Record<string, unknown>;
    expect(payload).toMatchObject({
      id: 'd1',
      createdAt: '2027-03-05T00:00:00.000Z',
      updatedAt: LATER,
      amountMinor: 2000,
      note: 'for school',
      source: 'manual',
      _deleted: false,
    });
  });

  it('keeps where an entry came from and its link to a monthly rule', () => {
    insert(db, 'recurring_rules', ruleRow('r1'));
    insert(
      db,
      'donations',
      donationRow('d2', {
        category: 'mosque',
        recipient_name: 'Masjid Sultan',
        relationship: null,
        source: 'recurring',
        recurring_rule_id: 'r1',
        occurrence_month: '2027-03',
      }),
    );
    const mosque = { ...changeCategory(filled, 'mosque'), recipientName: 'Masjid Sultan' };
    const outcome = editDonation(executor, edit({ ...mosque, amountText: '60' }, { id: 'd2' }));
    expect(outcome.status).toBe('saved');
    const [row] = executor.all(
      "select source, recurring_rule_id, occurrence_month, amount_minor from donations where id = 'd2'",
    );
    expect([row?.source, row?.recurring_rule_id, row?.occurrence_month, row?.amount_minor]).toEqual(
      ['recurring', 'r1', '2027-03', 6000],
    );
    const queued = takeBatch(executor, LATER).filter((item) => item.recordId === 'd2');
    const payload = JSON.parse(queued[0]?.payload ?? '{}') as Record<string, unknown>;
    expect(payload).toMatchObject({ source: 'recurring', recurringRuleId: 'r1' });
  });

  it('says what is wrong and changes nothing', () => {
    const before = pendingCount(executor);
    const outcome = editDonation(executor, edit({ ...filled, amountText: '' }));
    expect(outcome).toEqual({ status: 'invalid', errors: { amount: 'amount_required' } });
    expect(readDonation(executor, 'd1')?.amountMinor).toBe(1250);
    expect(pendingCount(executor)).toBe(before);
  });

  it('asks before saving a very large amount, and saves once confirmed', () => {
    const large = { ...filled, amountText: '1000001' };
    expect(editDonation(executor, edit(large)).status).toBe('confirm_amount');
    expect(readDonation(executor, 'd1')?.amountMinor).toBe(1250);
    expect(editDonation(executor, edit(large, { amountConfirmed: true })).status).toBe('saved');
    expect(readDonation(executor, 'd1')?.amountMinor).toBe(100000100);
  });

  it('reports an entry that is not there, or was deleted, and writes nothing', () => {
    const before = pendingCount(executor);
    expect(editDonation(executor, edit(filled, { id: 'nope' }))).toEqual({ status: 'not_found' });
    db.prepare('update donations set deleted = 1').run();
    expect(editDonation(executor, edit(filled))).toEqual({ status: 'not_found' });
    expect(pendingCount(executor)).toBe(before);
  });

  it('fails without writing when the install has no clock yet', () => {
    db.prepare('delete from device').run();
    expect(editDonation(executor, edit({ ...filled, amountText: '99' }))).toEqual({
      status: 'failed',
      code: 'device.missing',
    });
    expect(readDonation(executor, 'd1')?.amountMinor).toBe(1250);
  });
});

describe('R-REC-01 and R-REC-05 saving a monthly donation', () => {
  const mosque: DonationDraft = {
    ...initialDraft(context),
    amountText: '50',
    category: 'mosque',
    recipientName: 'Masjid Sultan',
  };
  const monthly = (over: Partial<MonthlyDraft> = {}): MonthlyDraft => ({
    ...initialMonthly(context.today),
    on: true,
    day: 15,
    ...over,
  });
  const monthlyInput = (over: Partial<SaveMonthlyInput> = {}): SaveMonthlyInput => ({
    draft: mosque,
    monthly: monthly(),
    context,
    id: 'r1',
    now: '2027-03-05T00:00:00.000Z' as Instant,
    wallMillis: 1000,
    amountConfirmed: false,
    backfill: null,
    ...over,
  });
  const started = (month: string): Partial<SaveMonthlyInput> => ({
    monthly: monthly({ startMonth: month as MonthKey }),
  });

  it('saves a rule starting this month; nothing is due yet, so it names the first date', () => {
    const outcome = saveMonthly(executor, monthlyInput());
    expect(outcome).toEqual({
      status: 'saved',
      id: 'r1',
      logged: 0,
      pending: 0,
      firstDate: '2027-03-15',
    });
    expect(readRules(executor)).toHaveLength(1);
    expect(readRules(executor)[0]).toMatchObject({ backfillDecided: false, resumeFromMonth: null });
    expect(latestDonations(executor, 5)).toEqual([]);
  });

  it('logs this month straight away when its day has already passed', () => {
    const outcome = saveMonthly(executor, monthlyInput({ monthly: monthly({ day: 2 }) }));
    expect(outcome).toMatchObject({ status: 'saved', logged: 1, firstDate: '2027-04-02' });
    expect(latestDonations(executor, 5).map((entry) => entry.date)).toEqual(['2027-03-02']);
  });

  it('asks about earlier months before writing anything', () => {
    const before = pendingCount(executor);
    const outcome = saveMonthly(executor, monthlyInput(started('2027-01')));
    expect(outcome).toEqual({ status: 'ask_backfill', startMonth: '2027-01', months: 2 });
    expect(readRules(executor)).toEqual([]);
    expect(pendingCount(executor)).toBe(before);
  });

  it('adds the earlier months when the answer is yes', () => {
    const outcome = saveMonthly(executor, monthlyInput({ ...started('2027-01'), backfill: true }));
    expect(outcome).toMatchObject({ status: 'saved', logged: 2 });
    expect(latestDonations(executor, 5).map((entry) => entry.date)).toEqual([
      '2027-02-15',
      '2027-01-15',
    ]);
    expect(readRules(executor)[0]).toMatchObject({ backfillDecided: true, resumeFromMonth: null });
  });

  it('starts from this month when the answer is no, and never asks again', () => {
    const outcome = saveMonthly(
      executor,
      monthlyInput({
        monthly: monthly({ startMonth: '2027-01' as MonthKey, day: 2 }),
        backfill: false,
      }),
    );
    expect(outcome).toMatchObject({ status: 'saved', logged: 1 });
    expect(latestDonations(executor, 5).map((entry) => entry.date)).toEqual(['2027-03-02']);
    expect(readRules(executor)[0]).toMatchObject({
      backfillDecided: true,
      resumeFromMonth: '2027-03',
    });
  });

  it('keeps confirm months waiting instead of logging them', () => {
    const outcome = saveMonthly(
      executor,
      monthlyInput({
        monthly: monthly({ startMonth: '2027-01' as MonthKey, mode: 'confirm' }),
        backfill: true,
      }),
    );
    expect(outcome).toMatchObject({ status: 'saved', logged: 0, pending: 2 });
    expect(latestDonations(executor, 5)).toEqual([]);
  });

  it('queues the rule and what it made for upload together', () => {
    saveMonthly(executor, monthlyInput({ ...started('2027-02'), backfill: true }));
    const collections = takeBatch(executor, '2027-03-06T00:00:00.000Z' as Instant).map(
      (item) => item.collection,
    );
    expect(collections).toContain('recurring_rules');
    expect(collections).toContain('donations');
    expect(collections).toContain('recurring_occurrences');
  });

  it('reports form problems, including a start month that has not come', () => {
    const outcome = saveMonthly(
      executor,
      monthlyInput({ monthly: monthly({ startMonth: '2027-04' as MonthKey }) }),
    );
    expect(outcome).toEqual({ status: 'invalid', errors: { startMonth: 'start_in_future' } });
    expect(readRules(executor)).toEqual([]);
  });

  it('asks for a very large amount to be confirmed, then saves it', () => {
    const large = { ...mosque, amountText: '2000000' };
    expect(saveMonthly(executor, monthlyInput({ draft: large }))).toEqual({
      status: 'confirm_amount',
      amountMinor: 200000000,
      currency: 'SGD',
    });
    expect(readRules(executor)).toEqual([]);
    expect(
      saveMonthly(executor, monthlyInput({ draft: large, amountConfirmed: true })).status,
    ).toBe('saved');
  });

  it('fails without writing when the install has no clock yet', () => {
    db.prepare('delete from device').run();
    expect(saveMonthly(executor, monthlyInput())).toEqual({
      status: 'failed',
      code: 'device.missing',
    });
    expect(readRules(executor)).toEqual([]);
  });

  it('undoes the whole save if adding the due months fails after the rule is written', () => {
    const breaking: SqlExecutor = {
      ...executor,
      run: (sql, params) => {
        executor.run(sql, params);
        if (sql.startsWith('update device set hlc_millis')) executor.run('delete from device');
      },
    };
    expect(() => saveMonthly(breaking, monthlyInput({ monthly: monthly({ day: 2 }) }))).toThrow(
      'device.missing',
    );
    expect(readRules(executor)).toEqual([]);
    expect(latestDonations(executor, 5)).toEqual([]);
  });
});

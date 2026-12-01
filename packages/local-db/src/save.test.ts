import {
  changeCategory,
  initialDraft,
  type CivilDate,
  type DonationDraft,
  type FormContext,
  type Instant,
} from '@muslim-give/domain';
import type { SqlExecutor } from './executor.js';
import { ensureDevice } from './device.js';
import { latestDonations, readDonation } from './donations.js';
import { pendingCount, takeBatch } from './outbox.js';
import {
  editDonation,
  saveDonation,
  type EditDonationInput,
  type SaveDonationInput,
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

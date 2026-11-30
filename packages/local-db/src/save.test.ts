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
import { latestDonations } from './donations.js';
import { pendingCount } from './outbox.js';
import { saveDonation, type SaveDonationInput } from './save.js';
import { openExecutor } from './test-support.js';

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
beforeEach(() => {
  ({ executor } = openExecutor());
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

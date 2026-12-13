import type { CivilDate, Hlc, Instant, NewDonation } from '@muslim-give/domain';
import { createDonation } from './donations.js';
import type { SqlExecutor } from './executor.js';
import { pendingCount, acknowledge, takeBatch } from './outbox.js';
import { firstOpen, readProfile, type FirstOpenInput } from './profile.js';
import { wipeForDelete, wipeForSignOut } from './sign-out.js';
import { openExecutor } from './test-support.js';

const NOW = '2027-03-05T01:02:03.000Z' as Instant;
const HLC = '000001800000000-00000-dev' as Hlc;

const gift: NewDonation = {
  date: '2027-03-05' as CivilDate,
  amountMinor: 1250,
  currency: 'SGD',
  countryCode: 'SG',
  category: 'individual',
  recipientName: 'Aisha',
  relationship: 'friends',
  relationshipSide: null,
  relationshipLine: null,
  occasion: 'none',
  occasionOther: null,
  givingType: 'sadaqah',
  onBehalf: 'self',
  onBehalfName: null,
  note: null,
  source: 'manual',
};

const input = (installId: string): FirstOpenInput => ({
  installId,
  now: NOW,
  wallMillis: 2000,
  homeCountryCode: 'SG',
  homeCurrency: 'SGD',
});

let executor: SqlExecutor;
beforeEach(() => {
  ({ executor } = openExecutor());
  const opened = firstOpen(executor, { ...input('install-one'), wallMillis: 1000 });
  if (!opened.ok) throw new Error(opened.error.code);
});

/** Marks everything as uploaded, as a finished sync would. */
function sent(): void {
  acknowledge(
    executor,
    takeBatch(executor, '9999-01-01T00:00:00.000Z' as Instant).map((row) => row.seq),
  );
}

const count = (table: string): number => {
  const [row] = executor.all(`select count(*) as n from ${table}`);
  return Number(row?.n);
};

describe('wipeForSignOut (spec 8.7)', () => {
  it('refuses while anything waits to upload, and changes nothing', () => {
    createDonation(executor, { id: 'a1', donation: gift, now: NOW, hlc: HLC });
    expect(wipeForSignOut(executor, input('install-two'))).toEqual({
      ok: false,
      error: { code: 'signout.unsent' },
    });
    expect(count('donations')).toBe(1);
    expect(pendingCount(executor)).toBeGreaterThan(0);
  });

  it('wipes the records and the local tables, then starts a new guest', () => {
    createDonation(executor, { id: 'a1', donation: gift, now: NOW, hlc: HLC });
    sent();
    executor.run("insert into sync_state (collection, cursor) values ('donations', '5')");
    executor.run("update profile set name = 'Aisha', welcome_seen = 1");
    expect(wipeForSignOut(executor, input('install-two')).ok).toBe(true);
    expect(count('donations')).toBe(0);
    expect(count('sync_state')).toBe(0);
    expect(count('prompt_state')).toBe(0);
    const profile = readProfile(executor);
    expect(profile?.name).toBe('');
    expect(profile?.welcomeSeen).toBe(false);
    const [device] = executor.all("select install_id from device where id = 'device'");
    expect(device?.install_id).toBe('install-two');
  });

  it('queues only the new guest profile for upload', () => {
    sent();
    wipeForSignOut(executor, input('install-two'));
    const queued = executor.all('select collection from outbox').map((row) => row.collection);
    expect(queued).toEqual(['profile']);
  });

  it('undoes everything when the new profile cannot be stored', () => {
    createDonation(executor, { id: 'a1', donation: gift, now: NOW, hlc: HLC });
    sent();
    const result = wipeForSignOut(executor, { ...input('install-two'), homeCountryCode: 'bad' });
    expect(result).toEqual({ ok: false, error: { code: 'signout.failed' } });
    expect(count('donations')).toBe(1);
  });
});

describe('wipeForDelete (spec 9.7)', () => {
  it('wipes even while changes wait to upload, because their account is gone', () => {
    createDonation(executor, { id: 'a1', donation: gift, now: NOW, hlc: HLC });
    executor.run("insert into sync_state (collection, cursor) values ('donations', '5')");
    expect(pendingCount(executor)).toBeGreaterThan(0);
    expect(wipeForDelete(executor, input('install-two')).ok).toBe(true);
    expect(count('donations')).toBe(0);
    expect(count('sync_state')).toBe(0);
    const [device] = executor.all("select install_id from device where id = 'device'");
    expect(device?.install_id).toBe('install-two');
    expect(executor.all('select collection from outbox').map((row) => row.collection)).toEqual([
      'profile',
    ]);
  });

  it('undoes everything when the new profile cannot be stored', () => {
    createDonation(executor, { id: 'a1', donation: gift, now: NOW, hlc: HLC });
    const result = wipeForDelete(executor, { ...input('install-two'), homeCountryCode: 'bad' });
    expect(result).toEqual({ ok: false, error: { code: 'delete.wipe_failed' } });
    expect(count('donations')).toBe(1);
  });
});

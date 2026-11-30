import type { Instant } from '@muslim-give/domain';
import type { SqlExecutor } from './executor.js';
import { pendingCount, takeBatch } from './outbox.js';
import { firstOpen, readProfile, type FirstOpenInput } from './profile.js';
import { openExecutor, type TestDb } from './test-support.js';

const NOW = '2027-03-05T00:00:00.000Z' as Instant;
const input: FirstOpenInput = {
  installId: 'install-one',
  now: NOW,
  wallMillis: 1000,
  homeCountryCode: 'SG',
  homeCurrency: 'SGD',
};

let db: TestDb;
let executor: SqlExecutor;
beforeEach(() => {
  ({ db, executor } = openExecutor());
});

describe('spec 9.1 first open', () => {
  it('has no profile before the first open', () => {
    expect(readProfile(executor)).toBeNull();
  });

  it('creates the device, the profile and its upload', () => {
    expect(firstOpen(executor, input).ok).toBe(true);
    expect(readProfile(executor)).toEqual({
      name: '',
      maritalStatus: null,
      homeCountryCode: 'SG',
      homeCurrency: 'SGD',
    });
    const [queued] = takeBatch(executor, NOW);
    expect(queued).toMatchObject({
      collection: 'profile',
      recordId: 'profile',
      op: 'upsert',
      hlc: '000000000001000-00000-install-one',
    });
    const payload: unknown = JSON.parse(queued?.payload ?? '{}');
    expect(payload).toEqual({
      id: 'profile',
      createdAt: NOW,
      updatedAt: NOW,
      name: '',
      maritalStatus: null,
      homeCountryCode: 'SG',
      homeCurrency: 'SGD',
      hijriAdjust: 0,
      fridayReminder: false,
      fridayDismissedDate: null,
      welcomeSeen: false,
      _hlc: '000000000001000-00000-install-one',
      _deleted: false,
    });
  });

  it('does nothing on later launches', () => {
    firstOpen(executor, input);
    const again = firstOpen(executor, { ...input, installId: 'other', homeCurrency: 'MYR' });
    expect(again.ok).toBe(true);
    expect(readProfile(executor)?.homeCurrency).toBe('SGD');
    expect(pendingCount(executor)).toBe(1);
    expect(executor.all('select install_id from device').map((row) => row.install_id)).toEqual([
      'install-one',
    ]);
  });

  it('reports an install ID the clock cannot carry, and creates no profile', () => {
    const result = firstOpen(executor, { ...input, installId: 'not valid!' });
    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.error.code).toBe('hlc.invalid');
    expect(readProfile(executor)).toBeNull();
    expect(pendingCount(executor)).toBe(0);
  });

  it('reads the marital status once it is set, and ignores a deleted profile', () => {
    firstOpen(executor, input);
    db.prepare("update profile set marital_status = 'married', name = 'Isa'").run();
    expect(readProfile(executor)).toMatchObject({ name: 'Isa', maritalStatus: 'married' });
    db.prepare('update profile set deleted = 1').run();
    expect(readProfile(executor)).toBeNull();
  });

  it('reports a profile with an unknown marital status', () => {
    const corrupt: SqlExecutor = {
      run: () => undefined,
      all: () => [
        { name: '', marital_status: 'widowed', home_country_code: 'SG', home_currency: 'SGD' },
      ],
      transaction: (work) => work(),
    };
    expect(() => readProfile(corrupt)).toThrow('row.corrupt');
  });
});

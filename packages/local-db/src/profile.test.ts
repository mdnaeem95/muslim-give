import type { CivilDate, Instant } from '@muslim-give/domain';
import type { SqlExecutor, SqlValue } from './executor.js';
import { pendingCount, takeBatch } from './outbox.js';
import { firstOpen, readProfile, saveProfile, type FirstOpenInput } from './profile.js';
import { openExecutor, type TestDb } from './test-support.js';

const NOW = '2027-03-05T00:00:00.000Z' as Instant;
const input: FirstOpenInput = {
  installId: 'install-one',
  now: NOW,
  wallMillis: 1000,
  homeCountryCode: 'SG',
  homeCurrency: 'SGD',
};

const storedRow: Record<string, SqlValue> = {
  created_at: NOW,
  name: '',
  marital_status: null,
  home_country_code: 'SG',
  home_currency: 'SGD',
  hijri_adjust: 0,
  friday_reminder: 0,
  friday_dismissed_date: null,
  welcome_seen: 0,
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
      welcomeSeen: false,
      hijriAdjust: 0,
      fridayReminder: false,
      fridayDismissedDate: null,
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
      all: () => [{ ...storedRow, marital_status: 'widowed' }],
      transaction: (work) => work(),
    };
    expect(() => readProfile(corrupt)).toThrow('row.corrupt');
  });

  it('reports a profile with an Islamic date adjustment outside -1 to 1', () => {
    const corrupt: SqlExecutor = {
      run: () => undefined,
      all: () => [{ ...storedRow, hijri_adjust: 2 }],
      transaction: (work) => work(),
    };
    expect(() => readProfile(corrupt)).toThrow('row.corrupt');
  });
});

describe('saveProfile (spec 10.12)', () => {
  const later = '2027-03-06T00:00:00.000Z' as Instant;

  beforeEach(() => {
    firstOpen(executor, input);
  });

  it('saves the named fields and leaves the rest', () => {
    const result = saveProfile(
      executor,
      { name: 'Isa', maritalStatus: 'married', welcomeSeen: true },
      later,
      2000,
    );
    expect(result.ok).toBe(true);
    expect(readProfile(executor)).toEqual({
      name: 'Isa',
      maritalStatus: 'married',
      homeCountryCode: 'SG',
      homeCurrency: 'SGD',
      welcomeSeen: true,
      hijriAdjust: 0,
      fridayReminder: false,
      fridayDismissedDate: null,
    });
  });

  it('changes the home country and currency', () => {
    saveProfile(executor, { homeCountryCode: 'MY', homeCurrency: 'MYR' }, later, 2000);
    expect(readProfile(executor)).toMatchObject({ homeCountryCode: 'MY', homeCurrency: 'MYR' });
  });

  it('can clear the marital status again', () => {
    saveProfile(executor, { maritalStatus: 'single' }, later, 2000);
    saveProfile(executor, { maritalStatus: null }, later, 3000);
    expect(readProfile(executor)?.maritalStatus).toBeNull();
  });

  it('queues the whole record with a later clock reading, replacing the waiting one', () => {
    saveProfile(executor, { name: 'Isa' }, later, 2000);
    const batch = takeBatch(executor, later);
    expect(batch).toHaveLength(1);
    expect(batch[0]).toMatchObject({
      collection: 'profile',
      recordId: 'profile',
      op: 'upsert',
      hlc: '000000000002000-00000-install-one',
    });
    const payload: unknown = JSON.parse(batch[0]?.payload ?? '{}');
    expect(payload).toEqual({
      id: 'profile',
      createdAt: NOW,
      updatedAt: later,
      name: 'Isa',
      maritalStatus: null,
      homeCountryCode: 'SG',
      homeCurrency: 'SGD',
      hijriAdjust: 0,
      fridayReminder: false,
      fridayDismissedDate: null,
      welcomeSeen: false,
      _hlc: '000000000002000-00000-install-one',
      _deleted: false,
    });
  });

  it('keeps neither the change nor the upload when the upload cannot be queued', () => {
    const broken: SqlExecutor = {
      ...executor,
      run: (sql, params) => {
        if (sql.startsWith('insert into outbox')) throw new Error('disk full');
        executor.run(sql, params);
      },
    };
    expect(() => saveProfile(broken, { name: 'Isa' }, later, 2000)).toThrow('disk full');
    expect(readProfile(executor)?.name).toBe('');
    expect(pendingCount(executor)).toBe(1);
  });

  it('reports a missing profile', () => {
    ({ db, executor } = openExecutor());
    const result = saveProfile(executor, { name: 'Isa' }, later, 2000);
    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.error.code).toBe('profile.missing');
  });

  it('reports a clock that cannot be read, and saves nothing', () => {
    db.prepare("update device set install_id = 'not valid!'").run();
    const result = saveProfile(executor, { name: 'Isa' }, later, 2000);
    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.error.code).toBe('hlc.invalid');
    expect(readProfile(executor)?.name).toBe('');
  });
});

describe('spec 10.9 the Islamic date adjustment', () => {
  const later = '2027-03-06T00:00:00.000Z' as Instant;

  it('is saved, read back and queued with the whole profile, and can be set back', () => {
    firstOpen(executor, input);
    for (const hijriAdjust of [1, -1, 0] as const) {
      expect(saveProfile(executor, { hijriAdjust }, later, 2000).ok).toBe(true);
      expect(readProfile(executor)?.hijriAdjust).toBe(hijriAdjust);
      const [queued] = takeBatch(executor, NOW).filter((item) => item.collection === 'profile');
      const payload: unknown = JSON.parse(queued?.payload ?? '{}');
      expect(payload).toMatchObject({ hijriAdjust, name: '', homeCurrency: 'SGD' });
    }
  });

  it('leaves the adjustment alone when something else is saved', () => {
    firstOpen(executor, input);
    saveProfile(executor, { hijriAdjust: 1 }, later, 2000);
    saveProfile(executor, { name: 'Isa' }, later, 3000);
    expect(readProfile(executor)).toMatchObject({ name: 'Isa', hijriAdjust: 1 });
  });
});

describe('spec 10.7 the Friday reminder setting', () => {
  const later = '2027-03-06T00:00:00.000Z' as Instant;

  it('is off at first, can be turned on and off, and is queued with the whole profile', () => {
    firstOpen(executor, input);
    for (const fridayReminder of [true, false]) {
      expect(saveProfile(executor, { fridayReminder }, later, 2000).ok).toBe(true);
      expect(readProfile(executor)?.fridayReminder).toBe(fridayReminder);
      const [queued] = takeBatch(executor, NOW).filter((item) => item.collection === 'profile');
      const payload: unknown = JSON.parse(queued?.payload ?? '{}');
      expect(payload).toMatchObject({ fridayReminder, name: '' });
    }
  });

  it('remembers the day the card was dismissed, and can forget it', () => {
    firstOpen(executor, input);
    saveProfile(executor, { fridayDismissedDate: '2027-03-05' as CivilDate }, later, 2000);
    expect(readProfile(executor)?.fridayDismissedDate).toBe('2027-03-05');
    saveProfile(executor, { name: 'Isa' }, later, 3000);
    expect(readProfile(executor)?.fridayDismissedDate).toBe('2027-03-05');
    saveProfile(executor, { fridayDismissedDate: null }, later, 4000);
    expect(readProfile(executor)?.fridayDismissedDate).toBeNull();
  });

  it('refuses a stored dismissal date that is not a real day', () => {
    firstOpen(executor, input);
    db.prepare("update profile set friday_dismissed_date = '2027-02-30'").run();
    expect(() => readProfile(executor)).toThrow('row.corrupt');
  });
});

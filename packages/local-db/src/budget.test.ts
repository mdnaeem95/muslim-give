import type { Instant } from '@muslim-give/domain';
import type { SqlExecutor } from './executor.js';
import { readBudget, saveBudget } from './budget.js';
import { firstOpen } from './profile.js';
import { pendingCount, takeBatch } from './outbox.js';
import { openExecutor, type TestDb } from './test-support.js';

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

describe('R-BUD-01 the monthly budget', () => {
  it('has no budget until one is saved', () => {
    expect(readBudget(executor)).toBeNull();
  });

  it('saves the amount with its currency and queues it for upload', () => {
    const result = saveBudget(executor, { monthlyAmountMinor: 20000, currency: 'SGD' }, NOW, 2000);
    expect(result.ok).toBe(true);
    expect(readBudget(executor)).toEqual({ monthlyAmountMinor: 20000, currency: 'SGD' });
    const queued = takeBatch(executor, NOW).find((item) => item.collection === 'budget');
    expect(queued).toMatchObject({ recordId: 'budget', op: 'upsert' });
    const payload: unknown = JSON.parse(queued?.payload ?? '{}');
    expect(payload).toEqual({
      id: 'budget',
      createdAt: NOW,
      updatedAt: NOW,
      monthlyAmountMinor: 20000,
      currency: 'SGD',
      _hlc: '000000000002000-00000-install-one',
      _deleted: false,
    });
  });

  it('replaces the amount and currency on a later save and keeps the creation time', () => {
    saveBudget(executor, { monthlyAmountMinor: 20000, currency: 'SGD' }, NOW, 2000);
    saveBudget(executor, { monthlyAmountMinor: 15000, currency: 'MYR' }, LATER, 3000);
    expect(readBudget(executor)).toEqual({ monthlyAmountMinor: 15000, currency: 'MYR' });
    expect(executor.all('select created_at, updated_at from budget')).toHaveLength(1);
    const [row] = executor.all('select created_at, updated_at from budget');
    expect(row?.created_at).toBe(NOW);
    expect(row?.updated_at).toBe(LATER);
    const queued = takeBatch(executor, LATER).filter((item) => item.collection === 'budget');
    expect(queued).toHaveLength(1);
    const payload = JSON.parse(queued[0]?.payload ?? '{}') as Record<string, unknown>;
    expect(payload).toMatchObject({ createdAt: NOW, monthlyAmountMinor: 15000, currency: 'MYR' });
  });

  it('treats 0 as no budget but still stores it', () => {
    saveBudget(executor, { monthlyAmountMinor: 0, currency: 'SGD' }, NOW, 2000);
    expect(readBudget(executor)).toEqual({ monthlyAmountMinor: 0, currency: 'SGD' });
  });

  it('refuses a negative or fractional amount and writes nothing', () => {
    const before = pendingCount(executor);
    for (const amount of [-1, 1.5, Number.NaN]) {
      const result = saveBudget(
        executor,
        { monthlyAmountMinor: amount, currency: 'SGD' },
        NOW,
        2000,
      );
      expect(result.ok ? '' : result.error.code).toBe('budget.invalid_amount');
    }
    expect(readBudget(executor)).toBeNull();
    expect(pendingCount(executor)).toBe(before);
  });

  it('reports a clock that cannot be read and writes nothing', () => {
    db.prepare("update device set install_id = 'not valid!'").run();
    const result = saveBudget(executor, { monthlyAmountMinor: 100, currency: 'SGD' }, NOW, 2000);
    expect(result.ok ? '' : result.error.code).toBe('hlc.invalid');
    expect(readBudget(executor)).toBeNull();
  });

  it('ignores a deleted budget and brings it back on the next save', () => {
    saveBudget(executor, { monthlyAmountMinor: 100, currency: 'SGD' }, NOW, 2000);
    db.prepare('update budget set deleted = 1').run();
    expect(readBudget(executor)).toBeNull();
    saveBudget(executor, { monthlyAmountMinor: 300, currency: 'SGD' }, LATER, 3000);
    expect(readBudget(executor)).toEqual({ monthlyAmountMinor: 300, currency: 'SGD' });
  });
});

import type { SqlExecutor } from './executor.js';
import { readScheduled, saveScheduled } from './notification-schedule.js';
import { pendingCount } from './outbox.js';
import { openExecutor } from './test-support.js';

let executor: SqlExecutor;
beforeEach(() => {
  ({ executor } = openExecutor());
});

describe('the schedule table (spec 7.5, 11.3)', () => {
  it('is empty at first', () => {
    expect(readScheduled(executor)).toEqual([]);
  });

  it('replaces what was there, so cancelled ones go', () => {
    saveScheduled(executor, [
      { key: 'fri:2027-03-05', notificationId: 'a', fireAt: '2027-03-05T11:00' },
      { key: 'isl:ashura:2027-06-15:day', notificationId: 'b', fireAt: '2027-06-15T08:00' },
    ]);
    saveScheduled(executor, [
      { key: 'fri:2027-03-12', notificationId: 'c', fireAt: '2027-03-12T11:00' },
    ]);
    expect(readScheduled(executor)).toEqual([
      { key: 'fri:2027-03-12', notificationId: 'c', fireAt: '2027-03-12T11:00' },
    ]);
  });

  it('is local only: nothing is queued for upload', () => {
    saveScheduled(executor, [{ key: 'k', notificationId: 'n', fireAt: '2027-03-05T11:00' }]);
    expect(pendingCount(executor)).toBe(0);
  });
});

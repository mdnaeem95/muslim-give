import type { SqlExecutor } from './executor.js';
import { text } from './row.js';

/** One notification this phone has handed to the system (spec 7.5, `notification_schedule`). */
export interface ScheduledEntry {
  /** The plan's key, which stays the same from one plan to the next (spec 11.3). */
  readonly key: string;
  /** The identifier the system knows it by. It changes when the words or the time change. */
  readonly notificationId: string;
  /** The local date and time it fires, for reading the table by eye. */
  readonly fireAt: string;
}

export function readScheduled(db: SqlExecutor): ScheduledEntry[] {
  return db
    .all('select key, notification_id, fire_at from notification_schedule order by key')
    .map((row) => ({
      key: text(row.key),
      notificationId: text(row.notification_id),
      fireAt: text(row.fire_at),
    }));
}

/** Replaces the whole table with what is now scheduled. Local only: nothing is queued for upload. */
export function saveScheduled(db: SqlExecutor, entries: readonly ScheduledEntry[]): void {
  db.transaction(() => {
    db.run('delete from notification_schedule');
    for (const entry of entries) {
      db.run('insert into notification_schedule (key, notification_id, fire_at) values (?, ?, ?)', [
        entry.key,
        entry.notificationId,
        entry.fireAt,
      ]);
    }
  });
}

import type { SqlExecutor, SqlValue } from '@muslim-give/local-db';

/** The few synchronous calls a SQLite driver must offer. `expo-sqlite` provides all three. */
export interface SyncSqlPort {
  exec(sql: string): void;
  run(sql: string, params: readonly SqlValue[]): void;
  all(sql: string, params: readonly SqlValue[]): readonly Record<string, SqlValue>[];
}

const OUTBOX_INSERT = /^\s*insert\s+into\s+outbox\b/i;

/**
 * Builds the data layer's SqlExecutor over a driver. The outermost `transaction` is a real
 * BEGIN/COMMIT; nested ones are savepoints, so a failure inside an inner call undoes only that
 * call (spec 7.7). An error always rolls back and is rethrown unchanged. `onOutboxWrite` runs after
 * a committed transaction that queued something for upload, so the sync can follow (spec 8.5).
 */
export function createSqlExecutor(port: SyncSqlPort, onOutboxWrite?: () => void): SqlExecutor {
  let depth = 0;
  let queued = false;
  return {
    run: (sql, params = []) => {
      port.run(sql, params);
      if (OUTBOX_INSERT.test(sql)) queued = true;
    },
    all: (sql, params = []) => port.all(sql, params),
    transaction: (work) => {
      const savepoint = `sp_${String(depth)}`;
      port.exec(depth === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${savepoint}`);
      depth++;
      try {
        const result = work();
        depth--;
        port.exec(depth === 0 ? 'COMMIT' : `RELEASE ${savepoint}`);
        if (depth === 0 && queued) {
          queued = false;
          onOutboxWrite?.();
        }
        return result;
      } catch (error) {
        depth--;
        if (depth === 0) queued = false;
        port.exec(depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`);
        throw error;
      }
    },
  };
}

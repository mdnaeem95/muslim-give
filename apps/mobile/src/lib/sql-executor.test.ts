import type { SqlValue } from '@muslim-give/local-db';
import { createSqlExecutor, type SyncSqlPort } from './sql-executor';

function fakePort(rows: readonly Record<string, SqlValue>[] = []): {
  readonly port: SyncSqlPort;
  readonly log: string[];
} {
  const log: string[] = [];
  const port: SyncSqlPort = {
    exec: (sql) => {
      log.push(sql);
    },
    run: (sql, params) => {
      log.push(`${sql} [${params.join(',')}]`);
    },
    all: (sql, params) => {
      log.push(`${sql} [${params.join(',')}]`);
      return rows;
    },
  };
  return { port, log };
}

describe('createSqlExecutor', () => {
  it('passes statements and parameters through, defaulting to none', () => {
    const { port, log } = fakePort([{ id: 'a' }]);
    const db = createSqlExecutor(port);
    db.run('insert into t values (?)', ['x']);
    db.run('delete from t');
    expect(db.all('select * from t where id = ?', ['a'])).toEqual([{ id: 'a' }]);
    expect(db.all('select * from t')).toEqual([{ id: 'a' }]);
    expect(log).toEqual([
      'insert into t values (?) [x]',
      'delete from t []',
      'select * from t where id = ? [a]',
      'select * from t []',
    ]);
  });

  it('wraps the outermost call in BEGIN and COMMIT and returns its result', () => {
    const { port, log } = fakePort();
    const db = createSqlExecutor(port);
    expect(db.transaction(() => 42)).toBe(42);
    expect(log).toEqual(['BEGIN IMMEDIATE', 'COMMIT']);
  });

  it('rolls the outermost call back and rethrows', () => {
    const { port, log } = fakePort();
    const db = createSqlExecutor(port);
    expect(() =>
      db.transaction(() => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(log).toEqual(['BEGIN IMMEDIATE', 'ROLLBACK']);
  });

  it('uses savepoints for nested calls and lets the outer call carry on after an inner failure', () => {
    const { port, log } = fakePort();
    const db = createSqlExecutor(port);
    db.transaction(() => {
      db.transaction(() => 1);
      try {
        db.transaction(() => {
          throw new Error('inner');
        });
      } catch {
        // The inner failure is handled; the outer transaction continues.
      }
    });
    expect(log).toEqual([
      'BEGIN IMMEDIATE',
      'SAVEPOINT sp_1',
      'RELEASE sp_1',
      'SAVEPOINT sp_1',
      'ROLLBACK TO sp_1; RELEASE sp_1',
      'COMMIT',
    ]);
  });

  it('starts a fresh BEGIN after a failed transaction', () => {
    const { port, log } = fakePort();
    const db = createSqlExecutor(port);
    expect(() =>
      db.transaction(() => {
        throw new Error('x');
      }),
    ).toThrow('x');
    db.transaction(() => 0);
    expect(log).toEqual(['BEGIN IMMEDIATE', 'ROLLBACK', 'BEGIN IMMEDIATE', 'COMMIT']);
  });
});

describe('createSqlExecutor: telling the sync that something was queued', () => {
  const queueing = (onWrite: () => void): ReturnType<typeof createSqlExecutor> =>
    createSqlExecutor(fakePort().port, onWrite);

  it('calls back once, after the outermost commit, when a record was queued', () => {
    const calls: string[] = [];
    const db = queueing(() => calls.push('queued'));
    db.transaction(() => {
      db.transaction(() => {
        db.run('insert into outbox (collection) values (?)', ['donations']);
        db.run('  INSERT   INTO outbox (collection) values (?)', ['donations']);
      });
      calls.push('inner done');
    });
    expect(calls).toEqual(['inner done', 'queued']);
  });

  it('stays quiet for other writes, including the sync deleting what it sent', () => {
    const calls: string[] = [];
    const db = queueing(() => calls.push('queued'));
    db.transaction(() => {
      db.run('delete from outbox where seq = ?', [1]);
      db.run('insert into donations values (?)', ['x']);
      db.run('insert into outbox_archive values (?)', ['x']);
    });
    expect(calls).toEqual([]);
  });

  it('does not call back for a rolled-back change, nor carry it to the next one', () => {
    const calls: string[] = [];
    const db = queueing(() => calls.push('queued'));
    expect(() =>
      db.transaction(() => {
        db.run('insert into outbox (collection) values (?)', ['donations']);
        throw new Error('boom');
      }),
    ).toThrow('boom');
    db.transaction(() => {
      db.run('update donations set note = ?', ['x']);
    });
    expect(calls).toEqual([]);
  });

  it('works without a listener', () => {
    const db = createSqlExecutor(fakePort().port);
    expect(() => {
      db.transaction(() => {
        db.run('insert into outbox (collection) values (?)', ['donations']);
      });
    }).not.toThrow();
  });
});

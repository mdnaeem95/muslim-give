import type { PullWindow, RemoteDoc, RemoteWrite } from '@muslim-give/local-db';
import {
  classifyFailure,
  CLOUD_SCHEMA,
  createFirestorePull,
  createFirestorePush,
  firestoreCode,
  withTimeout,
  prepareUser,
  serverMillisOf,
  timestampParts,
  type FirestoreAccess,
} from './firestore-port';

interface Written {
  readonly path: readonly string[];
  readonly data: Readonly<Record<string, unknown>>;
}

function fake(
  options: {
    readonly commitFails?: Error;
    readonly readFails?: Error;
    readonly touchFails?: Error;
    readonly stored?: string | null;
    readonly page?: readonly RemoteDoc[];
    readonly single?: RemoteDoc | null;
    readonly queryFails?: Error;
  } = {},
): {
  readonly access: FirestoreAccess;
  readonly written: Written[];
  readonly commits: number[];
  readonly asked: { collection: string; window: PullWindow }[];
  readonly readPaths: (readonly string[])[];
} {
  const written: Written[] = [];
  const commits: number[] = [];
  const asked: { collection: string; window: PullWindow }[] = [];
  const readPaths: (readonly string[])[] = [];
  const access: FirestoreAccess = {
    batch: () => {
      const pending: Written[] = [];
      return {
        set: (path, data) => {
          pending.push({ path, data });
        },
        commit: () => {
          commits.push(pending.length);
          if (options.commitFails !== undefined) return Promise.reject(options.commitFails);
          written.push(...pending);
          return Promise.resolve();
        },
      };
    },
    readHlc: () =>
      options.readFails === undefined
        ? Promise.resolve(options.stored ?? null)
        : Promise.reject(options.readFails),
    queryPage: (collection, window) => {
      asked.push({ collection, window });
      return options.queryFails === undefined
        ? Promise.resolve(options.page ?? [])
        : Promise.reject(options.queryFails);
    },
    readDocument: (path) => {
      readPaths.push(path);
      return Promise.resolve(options.single ?? null);
    },
    serverTimestamp: () => 'SERVER_TIME',
    touchUser: () =>
      options.touchFails === undefined ? Promise.resolve() : Promise.reject(options.touchFails),
  };
  return { access, written, commits, asked, readPaths };
}

const failure = (code: string): Error => Object.assign(new Error('x'), { code });

const write = (collection: string, recordId: string): RemoteWrite => ({
  collection,
  recordId,
  payload: { id: recordId, _hlc: 'h1', _deleted: false },
});

describe('firestoreCode', () => {
  it('drops the library prefix and falls back to unknown', () => {
    expect(firestoreCode({ code: 'firestore/permission-denied' })).toBe('permission-denied');
    expect(firestoreCode({ code: 'unavailable' })).toBe('unavailable');
    expect(firestoreCode({ code: '' })).toBe('unknown');
    expect(firestoreCode({ code: 42 })).toBe('unknown');
    expect(firestoreCode(new Error('secret message'))).toBe('unknown');
    expect(firestoreCode('text')).toBe('unknown');
    expect(firestoreCode(null)).toBe('unknown');
  });
});

describe('classifyFailure (spec 8.3 steps 4 and 5)', () => {
  it('treats a refusal by the rules or the data as rejected', () => {
    expect(classifyFailure({ code: 'firestore/permission-denied' })).toEqual({
      status: 'rejected',
    });
    expect(classifyFailure({ code: 'firestore/invalid-argument' })).toEqual({ status: 'rejected' });
  });

  it('treats everything else as worth another try, by code only', () => {
    expect(classifyFailure({ code: 'firestore/unavailable' })).toEqual({
      status: 'transient',
      code: 'unavailable',
    });
    expect(classifyFailure({ code: 'firestore/unauthenticated' })).toEqual({
      status: 'transient',
      code: 'unauthenticated',
    });
    expect(classifyFailure(new Error('offline'))).toEqual({ status: 'transient', code: 'unknown' });
  });
});

describe('createFirestorePush.writeBatch (spec 8.3 step 2)', () => {
  it('writes every record in one batch, stamped with device, schema and server time', async () => {
    const { access, written, commits } = fake();
    const port = createFirestorePush(access, 'install-1');
    const result = await port.writeBatch([
      write('donations', 'don_1'),
      write('recurring_rules', 'rule_1'),
      write('budget', 'budget'),
    ]);
    expect(result).toEqual({ status: 'ok' });
    expect(commits).toEqual([3]);
    expect(written.map((w) => w.path)).toEqual([
      ['donations', 'don_1'],
      ['recurringRules', 'rule_1'],
      ['singletons', 'budget'],
    ]);
    expect(written[0]?.data).toEqual({
      id: 'don_1',
      _hlc: 'h1',
      _deleted: false,
      _deviceId: 'install-1',
      _schema: CLOUD_SCHEMA,
      _serverUpdatedAt: 'SERVER_TIME',
    });
  });

  it('refuses a whole batch holding a collection the cloud does not know, without sending it', async () => {
    const { access, commits } = fake();
    const port = createFirestorePush(access, 'install-1');
    expect(await port.writeBatch([write('donations', 'a'), write('mystery', 'b')])).toEqual({
      status: 'rejected',
    });
    expect(commits).toEqual([]);
  });

  it('reports a refusal and an outage differently', async () => {
    const refused = createFirestorePush(
      fake({ commitFails: failure('firestore/permission-denied') }).access,
      'd',
    );
    expect(await refused.writeBatch([write('donations', 'a')])).toEqual({ status: 'rejected' });
    const offline = createFirestorePush(
      fake({ commitFails: failure('firestore/unavailable') }).access,
      'd',
    );
    expect(await offline.writeBatch([write('donations', 'a')])).toEqual({
      status: 'transient',
      code: 'unavailable',
    });
  });
});

describe('createFirestorePush.writeBatch: flags', () => {
  it('sends 0/1 columns as true/false, as the rules require', async () => {
    const { access, written } = fake();
    const port = createFirestorePush(access, 'install-1');
    await port.writeBatch([
      {
        collection: 'profile',
        recordId: 'profile',
        payload: { id: 'profile', fridayReminder: 0, welcomeSeen: 1 },
      },
    ]);
    expect(written[0]?.data).toMatchObject({ fridayReminder: false, welcomeSeen: true });
  });
});

describe('createFirestorePush.remoteHlc', () => {
  it('reads the stored clock, or null when there is no document', async () => {
    const stored = createFirestorePush(fake({ stored: 'h9' }).access, 'd');
    expect(await stored.remoteHlc('donations', 'a')).toEqual({ status: 'ok', hlc: 'h9' });
    const none = createFirestorePush(fake().access, 'd');
    expect(await none.remoteHlc('donations', 'a')).toEqual({ status: 'ok', hlc: null });
  });

  it('has nothing to read for an unknown collection', async () => {
    const port = createFirestorePush(fake({ stored: 'h9' }).access, 'd');
    expect(await port.remoteHlc('mystery', 'a')).toEqual({ status: 'ok', hlc: null });
  });

  it('reports a failed read as worth another try', async () => {
    const port = createFirestorePush(
      fake({ readFails: failure('firestore/unavailable') }).access,
      'd',
    );
    expect(await port.remoteHlc('donations', 'a')).toEqual({
      status: 'transient',
      code: 'unavailable',
    });
  });
});

describe('prepareUser', () => {
  it('is null when users/{uid} is ready and the code when it is not', async () => {
    expect(await prepareUser(fake().access)).toBeNull();
    expect(await prepareUser(fake({ touchFails: failure('firestore/unavailable') }).access)).toBe(
      'unavailable',
    );
  });
});

describe('withTimeout', () => {
  const clock = (): {
    readonly schedule: (run: () => void, delay: number) => () => void;
    readonly fire: () => void;
    readonly cancelled: () => boolean;
  } => {
    let fire: () => void = () => undefined;
    let cancelled = false;
    return {
      schedule: (run) => {
        fire = run;
        return () => {
          cancelled = true;
        };
      },
      fire: () => {
        fire();
      },
      cancelled: () => cancelled,
    };
  };

  it('passes the result through and cancels the timer', async () => {
    const timer = clock();
    expect(await withTimeout(Promise.resolve('done'), 1000, timer.schedule)).toBe('done');
    expect(timer.cancelled()).toBe(true);
  });

  it('passes a failure through with its code', async () => {
    const timer = clock();
    const failed = withTimeout(
      Promise.reject(failure('firestore/unavailable')),
      1000,
      timer.schedule,
    );
    await expect(failed).rejects.toMatchObject({ code: 'firestore/unavailable' });
    expect(timer.cancelled()).toBe(true);
  });

  it('wraps a failure that is not an Error without losing its code', async () => {
    const timer = clock();
    const thrown: unknown = { code: 'firestore/unavailable' };
    const failed = withTimeout(
      new Promise<string>((_resolve, reject) => {
        // A rejection that is not an Error is the case under test.
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
        reject(thrown);
      }),
      1000,
      timer.schedule,
    );
    await expect(failed).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('gives up with deadline-exceeded when nothing answers in time', async () => {
    const timer = clock();
    const hanging = withTimeout(new Promise<string>(() => undefined), 1000, timer.schedule);
    timer.fire();
    await expect(hanging).rejects.toMatchObject({ code: 'firestore/deadline-exceeded' });
  });
});

describe('serverMillisOf and timestampParts', () => {
  it('reads a Firestore timestamp as milliseconds with the microseconds kept', () => {
    expect(serverMillisOf({ seconds: 1_800_000_000, nanoseconds: 123_456_000 })).toBe(
      1_800_000_000_123.456,
    );
    expect(serverMillisOf({ seconds: 1, nanoseconds: 0 })).toBe(1000);
  });

  it('is 0 for anything else', () => {
    expect(serverMillisOf(null)).toBe(0);
    expect(serverMillisOf('2027')).toBe(0);
    expect(serverMillisOf({ seconds: 1 })).toBe(0);
    expect(serverMillisOf({ seconds: '1', nanoseconds: 0 })).toBe(0);
    expect(serverMillisOf({ seconds: 1, nanoseconds: '0' })).toBe(0);
  });

  it('turns milliseconds back into the same timestamp', () => {
    const original = { seconds: 1_800_000_000, nanoseconds: 123_456_000 };
    expect(timestampParts(serverMillisOf(original))).toEqual(original);
    expect(timestampParts(2500)).toEqual({ seconds: 2, nanoseconds: 500_000_000 });
  });
});

describe('createFirestorePull (spec 8.4)', () => {
  const doc = (id: string): RemoteDoc => ({ docId: id, fields: { id }, serverMillis: 1 });
  const window: PullWindow = { sinceMillis: 5, after: null };

  it('queries a collection by its Firestore name', async () => {
    const { access, asked } = fake({ page: [doc('a'), doc('b')] });
    const result = await createFirestorePull(access).fetchPage('recurring_rules', window, 500);
    expect(result).toEqual({ status: 'ok', docs: [doc('a'), doc('b')] });
    expect(asked).toEqual([{ collection: 'recurringRules', window }]);
  });

  it('reads a one-row table as one document, or none', async () => {
    const present = fake({ single: doc('profile') });
    expect(await createFirestorePull(present.access).fetchPage('profile', window, 500)).toEqual({
      status: 'ok',
      docs: [doc('profile')],
    });
    expect(present.readPaths).toEqual([['singletons', 'profile']]);
    const absent = fake();
    expect(await createFirestorePull(absent.access).fetchPage('prompt_state', window, 500)).toEqual(
      {
        status: 'ok',
        docs: [],
      },
    );
    expect(absent.readPaths).toEqual([['singletons', 'promptState']]);
  });

  it('finds nothing in a table the cloud does not know', async () => {
    const { access, asked } = fake();
    expect(await createFirestorePull(access).fetchPage('mystery', window, 500)).toEqual({
      status: 'ok',
      docs: [],
    });
    expect(asked).toEqual([]);
  });

  it('reports a failure by code only, as worth another try', async () => {
    const { access } = fake({ queryFails: failure('firestore/unavailable') });
    expect(await createFirestorePull(access).fetchPage('donations', window, 500)).toEqual({
      status: 'transient',
      code: 'unavailable',
    });
  });
});

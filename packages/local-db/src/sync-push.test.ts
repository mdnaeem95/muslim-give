import type { Hlc, Instant } from '@muslim-give/domain';
import type { SqlExecutor } from './executor.js';
import { enqueue, pendingCount, takeBatch, PARKED_UNTIL } from './outbox.js';
import {
  pushOutbox,
  type PushContext,
  type PushPort,
  type RemoteWrite,
  type StampResult,
  type WriteResult,
} from './sync-push.js';
import { openExecutor } from './test-support.js';

const NOW = '2027-03-05T01:02:03.000Z' as Instant;
const hlc = (n: number): Hlc => `00000180000000${String(n)}-00000-dev` as Hlc;
const context: PushContext = { now: () => NOW, random: () => 0 };

let executor: SqlExecutor;
beforeEach(() => {
  ({ executor } = openExecutor());
});

const queue = (recordId: string, stamp: Hlc, collection = 'donations'): void => {
  enqueue(executor, {
    collection,
    recordId,
    op: 'upsert',
    hlc: stamp,
    payload: { id: recordId, _hlc: stamp, _deleted: false },
  });
};

/** A stand-in for Firestore: refuses the records it is told to, and records every batch. */
function fakePort(options: {
  readonly refuse?: readonly string[];
  readonly failWith?: string;
  readonly remote?: Readonly<Record<string, string | null>>;
  readonly stampFails?: boolean;
  readonly failAfter?: number;
}): PushPort & { readonly batches: RemoteWrite[][] } {
  const batches: RemoteWrite[][] = [];
  let calls = 0;
  return {
    batches,
    writeBatch: (writes): Promise<WriteResult> => {
      batches.push([...writes]);
      calls += 1;
      if (options.failWith !== undefined && calls > (options.failAfter ?? 0)) {
        return Promise.resolve({ status: 'transient', code: options.failWith });
      }
      const refused = writes.some((write) => options.refuse?.includes(write.recordId) === true);
      return Promise.resolve(refused ? { status: 'rejected' } : { status: 'ok' });
    },
    remoteHlc: (_collection, recordId): Promise<StampResult> =>
      Promise.resolve(
        options.stampFails === true
          ? { status: 'transient', code: 'net.down' }
          : { status: 'ok', hlc: options.remote?.[recordId] ?? null },
      ),
  };
}

describe('spec 8.3 pushing the outbox', () => {
  it('sends everything in one batch and clears the outbox after the acknowledgement', async () => {
    queue('d1', hlc(1));
    queue('d2', hlc(2), 'recurring_rules');
    const port = fakePort({});
    expect(await pushOutbox(executor, port, context)).toEqual({
      sent: 2,
      stale: 0,
      parked: 0,
      retryLater: false,
    });
    expect(port.batches).toHaveLength(1);
    expect(port.batches[0]?.map((write) => [write.collection, write.recordId])).toEqual([
      ['donations', 'd1'],
      ['recurring_rules', 'd2'],
    ]);
    expect(port.batches[0]?.[0]?.payload).toEqual({ id: 'd1', _hlc: hlc(1), _deleted: false });
    expect(pendingCount(executor)).toBe(0);
  });

  it('does nothing when there is nothing to send', async () => {
    const port = fakePort({});
    expect(await pushOutbox(executor, port, context)).toEqual({
      sent: 0,
      stale: 0,
      parked: 0,
      retryLater: false,
    });
    expect(port.batches).toEqual([]);
  });

  it('sends more than 400 rows in several batches, in order', async () => {
    for (let n = 0; n < 401; n += 1) queue(`d${String(n).padStart(3, '0')}`, hlc(1));
    const port = fakePort({});
    const summary = await pushOutbox(executor, port, context);
    expect(summary.sent).toBe(401);
    expect(port.batches.map((batch) => batch.length)).toEqual([400, 1]);
    expect(pendingCount(executor)).toBe(0);
  });

  it('keeps the rows and backs off when the network fails, then sends them next time', async () => {
    queue('d1', hlc(1));
    const failing = fakePort({ failWith: 'net.offline' });
    expect(await pushOutbox(executor, failing, context)).toEqual({
      sent: 0,
      stale: 0,
      parked: 0,
      retryLater: true,
    });
    expect(pendingCount(executor)).toBe(1);
    const [row] = executor.all('select attempts, next_attempt_at, last_error_code from outbox');
    expect([row?.attempts, row?.last_error_code]).toEqual([1, 'net.offline']);
    expect(takeBatch(executor, NOW)).toEqual([]);
    const later = '2027-03-05T01:10:00.000Z' as Instant;
    const retry = await pushOutbox(executor, fakePort({}), { ...context, now: () => later });
    expect(retry.sent).toBe(1);
    expect(pendingCount(executor)).toBe(0);
  });

  it('parks a row whose retry would fall outside the supported years', async () => {
    queue('d1', hlc(1));
    const end = '9999-12-31T23:59:59.999Z' as Instant;
    await pushOutbox(executor, fakePort({ failWith: 'net.offline' }), {
      ...context,
      now: () => end,
    });
    const [row] = executor.all('select last_error_code from outbox');
    expect(row?.last_error_code).toBe('sync.retry_out_of_range');
  });
});

describe('spec 8.3 steps 4 and 5 a refused batch', () => {
  it('retries one by one and sends the rows that are accepted', async () => {
    queue('d1', hlc(1));
    queue('d2', hlc(2));
    queue('d3', hlc(3));
    const port = fakePort({ refuse: ['d2'], remote: { d2: hlc(9) } });
    expect(await pushOutbox(executor, port, context)).toEqual({
      sent: 2,
      stale: 1,
      parked: 0,
      retryLater: false,
    });
    expect(pendingCount(executor)).toBe(0);
    expect(port.batches.map((batch) => batch.length)).toEqual([3, 1, 1, 1]);
  });

  it('drops a row the remote copy has overtaken and leaves the rest of the outbox alone', async () => {
    queue('d1', hlc(1));
    queue('d2', hlc(2));
    await pushOutbox(executor, fakePort({ refuse: ['d1'], remote: { d1: hlc(5) } }), context);
    expect(pendingCount(executor)).toBe(0);
  });

  it('counts a row as sent when the remote copy is this very change (an earlier try landed late)', async () => {
    queue('d1', hlc(5));
    queue('d2', hlc(6));
    const port = fakePort({ refuse: ['d1'], remote: { d1: hlc(5) } });
    expect(await pushOutbox(executor, port, context)).toEqual({
      sent: 2,
      stale: 0,
      parked: 0,
      retryLater: false,
    });
    expect(pendingCount(executor)).toBe(0);
  });

  it('parks a row the rules refuse although nothing newer exists', async () => {
    queue('d1', hlc(5));
    queue('d2', hlc(6));
    const port = fakePort({ refuse: ['d1'], remote: { d1: hlc(4) } });
    expect(await pushOutbox(executor, port, context)).toMatchObject({ sent: 1, parked: 1 });
    const [row] = executor.all('select next_attempt_at, last_error_code from outbox');
    expect([row?.next_attempt_at, row?.last_error_code]).toEqual([PARKED_UNTIL, 'sync.rejected']);
    expect(await pushOutbox(executor, fakePort({}), context)).toMatchObject({ sent: 0 });
    expect(pendingCount(executor)).toBe(1);
  });

  it('parks a refused row that has no remote copy', async () => {
    queue('d1', hlc(5));
    expect(await pushOutbox(executor, fakePort({ refuse: ['d1'] }), context)).toMatchObject({
      parked: 1,
    });
  });

  it('parks a refused row whose remote stamp is not a valid clock reading', async () => {
    queue('d1', hlc(5));
    const port = fakePort({ refuse: ['d1'], remote: { d1: 'garbage' } });
    expect(await pushOutbox(executor, port, context)).toMatchObject({ parked: 1 });
  });

  it('stops and backs off when the network fails during the one-by-one retry', async () => {
    queue('d1', hlc(1));
    queue('d2', hlc(2));
    const port = fakePort({ refuse: ['d1'], failWith: 'net.offline', failAfter: 1 });
    const summary = await pushOutbox(executor, port, context);
    expect(summary).toMatchObject({ sent: 0, retryLater: true });
    expect(pendingCount(executor)).toBe(2);
  });

  it('stops and backs off when the remote copy cannot be looked up', async () => {
    queue('d1', hlc(1));
    const port = fakePort({ refuse: ['d1'], stampFails: true });
    expect(await pushOutbox(executor, port, context)).toMatchObject({ retryLater: true });
    const [row] = executor.all('select attempts, last_error_code from outbox');
    expect([row?.attempts, row?.last_error_code]).toEqual([1, 'net.down']);
  });
});

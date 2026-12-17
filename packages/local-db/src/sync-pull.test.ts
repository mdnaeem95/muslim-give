import { makeHlc, type Hlc } from '@muslim-give/domain';
import { ensureDevice, nextHlc } from './device.js';
import type { SqlExecutor } from './executor.js';
import {
  pullAll,
  PULL_ORDER,
  PULL_PAGE_SIZE,
  type PageResult,
  type PullPort,
  type PullWindow,
  type RemoteDoc,
} from './sync-pull.js';
import { openExecutor } from './test-support.js';

const WALL = 1_800_000_000_000;
const context = { wallMillis: () => WALL };

const hlcAt = (millis: number, counter = 0, device = 'other'): Hlc => {
  const made = makeHlc({ millis, counter }, device);
  if (!made.ok) throw new Error(made.error.code);
  return made.value;
};

const donationFields = (id: string, hlc: Hlc, over: Record<string, unknown> = {}) => ({
  id,
  createdAt: '2027-03-05T00:00:00.000Z',
  updatedAt: '2027-03-05T00:00:00.000Z',
  date: '2027-03-05',
  amountMinor: 1250,
  currency: 'SGD',
  countryCode: 'SG',
  category: 'individual',
  recipientName: 'Aisha',
  relationship: 'friends',
  occasion: 'none',
  givingType: 'sadaqah',
  onBehalf: 'self',
  source: 'manual',
  _hlc: hlc,
  _deleted: false,
  _deviceId: 'other',
  _schema: 1,
  _serverUpdatedAt: { seconds: 1 },
  ...over,
});

const doc = (
  id: string,
  hlc: Hlc,
  serverMillis: number,
  over: Record<string, unknown> = {},
): RemoteDoc => ({ docId: id, fields: donationFields(id, hlc, over), serverMillis });

/** A server holding fixed documents per table, answering the windows the engine asks for. */
function server(tables: Readonly<Record<string, readonly RemoteDoc[]>>): PullPort & {
  readonly asked: { readonly table: string; readonly window: PullWindow }[];
} {
  const asked: { table: string; window: PullWindow }[] = [];
  return {
    asked,
    fetchPage: (table, window, limit): Promise<PageResult> => {
      asked.push({ table, window });
      const docs = (tables[table] ?? [])
        .filter((d) => window.after === null || d.serverMillis > window.after.serverMillis)
        .slice(0, limit);
      return Promise.resolve({ status: 'ok', docs });
    },
  };
}

let executor: SqlExecutor;
beforeEach(() => {
  ({ executor } = openExecutor());
  ensureDevice(executor, 'me');
});

const row = (id: string): Record<string, unknown> | undefined =>
  executor.all('select * from donations where id = ?', [id])[0];
const outboxCount = (): unknown => executor.all('select count(*) as n from outbox')[0]?.n;

describe('spec 8.4 pull: the apply rule', () => {
  it('writes a new document, saves the cursor, and queues nothing for upload', async () => {
    const port = server({ donations: [doc('d1', hlcAt(5000), 7000)] });
    const summary = await pullAll(executor, port, context);
    expect(summary).toEqual({ applied: 1, ignored: 0, invalid: 0, retryLater: false });
    expect(row('d1')).toMatchObject({ amount_minor: 1250, deleted: 0, hlc: hlcAt(5000) });
    expect(
      executor.all("select cursor from sync_state where collection = 'donations'")[0]?.cursor,
    ).toBe('7000');
    expect(outboxCount()).toBe(0);
  });

  it('overwrites a local copy only when the remote clock is newer', async () => {
    const port = server({
      donations: [
        doc('newer', hlcAt(9000), 1000, { amountMinor: 999 }),
        doc('older', hlcAt(1000), 2000, { amountMinor: 999 }),
        doc('same', hlcAt(5000), 3000, { amountMinor: 999 }),
      ],
    });
    for (const [id, stamp] of [
      ['newer', hlcAt(5000)],
      ['older', hlcAt(5000)],
      ['same', hlcAt(5000)],
    ] as const) {
      executor.run(
        `insert into donations (id, created_at, updated_at, hlc, date, amount_minor, currency,
           country_code, category, occasion, giving_type, on_behalf, source)
         values (?, 'x', 'x', ?, '2027-03-05', 100, 'SGD', 'SG', 'individual', 'none', 'sadaqah', 'self', 'manual')`,
        [id, stamp],
      );
    }
    const summary = await pullAll(executor, port, context);
    expect(summary).toMatchObject({ applied: 1, ignored: 2 });
    expect(row('newer')).toMatchObject({ amount_minor: 999 });
    expect(row('older')).toMatchObject({ amount_minor: 100 });
    expect(row('same')).toMatchObject({ amount_minor: 100 });
  });

  it('keeps a delete as a tombstone', async () => {
    const port = server({ donations: [doc('d1', hlcAt(5000), 1000, { _deleted: true })] });
    await pullAll(executor, port, context);
    expect(row('d1')).toMatchObject({ deleted: 1 });
  });

  it('turns true/false back into 1/0 and ignores fields this version does not know', async () => {
    const profile: RemoteDoc = {
      docId: 'profile',
      serverMillis: 1000,
      fields: {
        id: 'profile',
        createdAt: 'x',
        updatedAt: 'x',
        name: 'Aisha',
        maritalStatus: null,
        homeCountryCode: 'SG',
        homeCurrency: 'SGD',
        hijriAdjust: 0,
        fridayReminder: true,
        fridayDismissedDate: null,
        welcomeSeen: false,
        fromTheFuture: 'ignored',
        _hlc: hlcAt(5000),
        _deleted: false,
      },
    };
    const summary = await pullAll(executor, server({ profile: [profile] }), context);
    expect(summary).toMatchObject({ applied: 1, invalid: 0 });
    expect(executor.all('select friday_reminder, welcome_seen from profile')[0]).toMatchObject({
      friday_reminder: 1,
      welcome_seen: 0,
    });
  });
});

describe('spec 8.4 pull: documents that cannot be stored', () => {
  it('counts them and carries on with the rest of the page', async () => {
    const bad = { ...donationFields('bad-amount', hlcAt(5000)), amountMinor: 0 };
    const port = server({
      donations: [
        { docId: 'bad-amount', fields: bad, serverMillis: 1000 },
        { docId: 'no-id', fields: { _hlc: hlcAt(5000), _deleted: false }, serverMillis: 2000 },
        doc('bad-clock', 'not-a-clock' as Hlc, 3000),
        {
          docId: 'no-flag',
          fields: { ...donationFields('no-flag', hlcAt(5000)), _deleted: undefined },
          serverMillis: 4000,
        },
        {
          docId: 'object',
          fields: { ...donationFields('object', hlcAt(5000)), note: { nested: true } },
          serverMillis: 5000,
        },
        doc('good', hlcAt(5000), 6000),
      ],
    });
    const summary = await pullAll(executor, port, context);
    expect(summary).toEqual({ applied: 1, ignored: 0, invalid: 5, retryLater: false });
    expect(executor.all('select id from donations').map((r) => r.id)).toEqual(['good']);
  });
});

describe('spec 8.4 pull: cursor, overlap and paging', () => {
  it('starts from the beginning, then 60 s before the saved cursor, and never moves the cursor back', async () => {
    const first = server({ donations: [doc('d1', hlcAt(5000), 100_000)] });
    await pullAll(executor, first, context);
    expect(first.asked.find((a) => a.table === 'donations')?.window).toEqual({
      sinceMillis: null,
      after: null,
    });
    const second = server({ donations: [doc('d1', hlcAt(5000), 90_000)] });
    await pullAll(executor, second, context);
    expect(second.asked.find((a) => a.table === 'donations')?.window.sinceMillis).toBe(40_000);
    expect(
      executor.all("select cursor from sync_state where collection = 'donations'")[0]?.cursor,
    ).toBe('100000');
  });

  it('does not let the window start before the beginning of time', async () => {
    await pullAll(executor, server({ donations: [doc('d1', hlcAt(5000), 10)] }), context);
    const again = server({});
    await pullAll(executor, again, context);
    expect(again.asked.find((a) => a.table === 'donations')?.window.sinceMillis).toBe(0);
  });

  it('asks for the next page after a full one, and stops after a short one', async () => {
    const many = Array.from({ length: PULL_PAGE_SIZE + 3 }, (_, index) =>
      doc(`d${String(index).padStart(4, '0')}`, hlcAt(5000, index), 1000 + index),
    );
    const port = server({ donations: many });
    const summary = await pullAll(executor, port, context);
    expect(summary.applied).toBe(PULL_PAGE_SIZE + 3);
    const asks = port.asked.filter((a) => a.table === 'donations');
    expect(asks).toHaveLength(2);
    expect(asks[1]?.window.after).toEqual({
      serverMillis: 1000 + PULL_PAGE_SIZE - 1,
      docId: `d${String(PULL_PAGE_SIZE - 1).padStart(4, '0')}`,
    });
  });

  it('reads the tables in parent-first order', async () => {
    const port = server({});
    await pullAll(executor, port, context);
    expect(port.asked.map((a) => a.table)).toEqual([...PULL_ORDER]);
  });

  it('stops at a transient failure and keeps what the earlier tables already saved', async () => {
    const real = server({
      recurring_rules: [],
      donations: [doc('d1', hlcAt(5000), 1000)],
    });
    const flaky: PullPort = {
      fetchPage: (table, window, limit) =>
        table === 'recurring_occurrences'
          ? Promise.resolve({ status: 'transient', code: 'unavailable' })
          : real.fetchPage(table, window, limit),
    };
    const summary = await pullAll(executor, flaky, context);
    expect(summary).toEqual({ applied: 1, ignored: 0, invalid: 0, retryLater: true });
    expect(row('d1')).toBeDefined();
  });
});

describe('spec 7.2 the change clock follows what was pulled', () => {
  it('makes the next local change later than a document from a phone whose clock runs 3 days ahead', async () => {
    const ahead = WALL + 3 * 24 * 3600 * 1000;
    await pullAll(executor, server({ donations: [doc('d1', hlcAt(ahead, 4), 1000)] }), context);
    const next = nextHlc(executor, WALL);
    expect(next.ok && next.value > hlcAt(ahead, 4)).toBe(true);
  });

  it('fails the page, and keeps nothing of it, when this install has no clock yet', async () => {
    const bare = openExecutor().executor;
    await expect(
      pullAll(bare, server({ donations: [doc('d1', hlcAt(5000), 1000)] }), context),
    ).rejects.toThrow('device.missing');
    expect(bare.all('select id from donations')).toEqual([]);
  });
});

describe('receipts that arrive from the account', () => {
  const receiptFields = (id: string, hlc: Hlc, over: Record<string, unknown> = {}) => ({
    id,
    createdAt: '2027-03-05T00:00:00.000Z',
    updatedAt: '2027-03-05T00:00:00.000Z',
    donationId: 'd1',
    fileName: 'scan.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 100,
    sha256: 'a'.repeat(64),
    width: null,
    height: null,
    _hlc: hlc,
    _deleted: false,
    ...over,
  });
  const receiptDoc = (hlc: Hlc, serverMillis: number, over: Record<string, unknown> = {}) => ({
    docId: 'r1',
    fields: receiptFields('r1', hlc, over),
    serverMillis,
  });
  const receiptRow = (): Record<string, unknown> | undefined =>
    executor.all('select * from receipts where id = ?', ['r1'])[0];

  it('are marked uploaded and have no file on this phone', async () => {
    const port = server({
      donations: [doc('d1', hlcAt(1_700_000_000_000), 1)],
      receipts: [receiptDoc(hlcAt(1_700_000_000_001), 2)],
    });
    await pullAll(executor, port, context);
    expect(receiptRow()).toMatchObject({ upload_state: 'uploaded', local_path: null });
  });

  it('do not change what this phone knows about its own upload when a newer copy arrives', async () => {
    const port = server({
      donations: [doc('d1', hlcAt(1_700_000_000_000), 1)],
      receipts: [receiptDoc(hlcAt(1_700_000_000_001), 2)],
    });
    await pullAll(executor, port, context);
    executor.run(
      "update receipts set upload_state = 'pending', local_path = 'file:///r/r1.pdf' where id = 'r1'",
    );
    const newer = server({
      donations: [doc('d1', hlcAt(1_700_000_000_000), 1)],
      receipts: [receiptDoc(hlcAt(1_700_000_000_005), 9, { fileName: 'renamed.pdf' })],
    });
    await pullAll(executor, newer, context);
    expect(receiptRow()).toMatchObject({
      file_name: 'renamed.pdf',
      upload_state: 'pending',
      local_path: 'file:///r/r1.pdf',
    });
  });
});

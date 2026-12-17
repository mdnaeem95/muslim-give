import {
  compareHlc,
  makeHlc,
  type CivilDate,
  type Hlc,
  type Instant,
  type NewDonation,
} from '@muslim-give/domain';
import { createDonation } from './donations.js';
import type { SqlExecutor } from './executor.js';
import {
  applyMerge,
  beginMerge,
  likelyDuplicates,
  localCounts,
  requeueAll,
  stageAccount,
  stagedCounts,
  type MergeChoice,
  type StagedAccount,
} from './merge.js';
import { pendingCount } from './outbox.js';
import { firstOpen, readProfile } from './profile.js';
import { PULL_PAGE_SIZE, type PageResult, type PullPort, type RemoteDoc } from './sync-pull.js';
import { openExecutor } from './test-support.js';

const NOW = '2027-03-05T01:02:03.000Z' as Instant;
const WALL = 1_800_000_000_000;

const hlcAt = (millis: number): Hlc => {
  const made = makeHlc({ millis, counter: 0 }, 'other');
  if (!made.ok) throw new Error(made.error.code);
  return made.value;
};

const gift = (recipientName: string | null, amountMinor = 1250): NewDonation => ({
  date: '2027-03-05' as CivilDate,
  amountMinor,
  currency: 'SGD',
  countryCode: 'SG',
  category: 'individual',
  recipientName,
  relationship: 'friends',
  relationshipSide: null,
  relationshipLine: null,
  occasion: 'none',
  occasionOther: null,
  givingType: 'sadaqah',
  onBehalf: 'self',
  onBehalfName: null,
  note: null,
  source: 'manual',
});

const remoteDonation = (id: string, over: Record<string, unknown> = {}): RemoteDoc => ({
  docId: id,
  serverMillis: 5,
  fields: {
    id,
    createdAt: NOW,
    updatedAt: NOW,
    date: '2027-03-06',
    amountMinor: 900,
    currency: 'SGD',
    countryCode: 'SG',
    category: 'individual',
    recipientName: 'Account gift',
    relationship: 'friends',
    occasion: 'none',
    givingType: 'sadaqah',
    onBehalf: 'self',
    source: 'manual',
    _hlc: hlcAt(1_900_000_000_000),
    _deleted: false,
    ...over,
  },
});

const remoteProfile = (): RemoteDoc => ({
  docId: 'profile',
  serverMillis: 6,
  fields: {
    id: 'profile',
    createdAt: NOW,
    updatedAt: NOW,
    name: 'Account Aisha',
    homeCountryCode: 'MY',
    homeCurrency: 'MYR',
    hijriAdjust: 0,
    fridayReminder: 0,
    welcomeSeen: 1,
    _hlc: hlcAt(1_900_000_000_001),
    _deleted: false,
  },
});

const staged = (tables: Readonly<Record<string, readonly RemoteDoc[]>>): StagedAccount => ({
  tables: Object.entries(tables).map(([table, docs]) => ({ table, docs })),
});

let executor: SqlExecutor;
beforeEach(() => {
  ({ executor } = openExecutor());
  const opened = firstOpen(executor, {
    installId: 'install-one',
    now: NOW,
    wallMillis: 1000,
    homeCountryCode: 'SG',
    homeCurrency: 'SGD',
  });
  if (!opened.ok) throw new Error(opened.error.code);
});

function addGift(id: string, recipientName: string | null, amountMinor = 1250): void {
  createDonation(executor, {
    id,
    donation: gift(recipientName, amountMinor),
    now: NOW,
    hlc: hlcAt(1_000_000_000_000 + id.length),
  });
}

const liveIds = (): string[] =>
  executor
    .all('select id from donations where deleted = 0 order by id')
    .map((row) => String(row.id));
const deletedIds = (): string[] =>
  executor
    .all('select id from donations where deleted = 1 order by id')
    .map((row) => String(row.id));
const outboxIds = (): string[] =>
  executor
    .all('select collection, record_id from outbox order by collection, record_id')
    .map((row) => `${String(row.collection)}/${String(row.record_id)}`);

describe('stageAccount', () => {
  const portOf = (pages: Readonly<Record<string, PageResult[]>>): PullPort => {
    const seen = new Map<string, number>();
    return {
      fetchPage: (table) => {
        const index = seen.get(table) ?? 0;
        seen.set(table, index + 1);
        return Promise.resolve(pages[table]?.[index] ?? { status: 'ok', docs: [] });
      },
    };
  };

  it('reads every table, following pages until a short one', async () => {
    const full = Array.from({ length: PULL_PAGE_SIZE }, (_, i) => remoteDonation(`d${String(i)}`));
    const result = await stageAccount(
      portOf({
        donations: [
          { status: 'ok', docs: full },
          { status: 'ok', docs: [remoteDonation('last')] },
        ],
        profile: [{ status: 'ok', docs: [remoteProfile()] }],
      }),
    );
    if (result.status !== 'ok') throw new Error('expected ok');
    const donations = result.staged.tables.find(({ table }) => table === 'donations');
    expect(donations?.docs).toHaveLength(PULL_PAGE_SIZE + 1);
    expect(result.staged.tables.map(({ table }) => table)).toContain('prompt_state');
    expect(stagedCounts(result.staged).donations).toBe(PULL_PAGE_SIZE + 1);
  });

  it('stops on a transient failure and reports its code', async () => {
    const result = await stageAccount(
      portOf({ donations: [{ status: 'transient', code: 'unavailable' }] }),
    );
    expect(result).toEqual({ status: 'transient', code: 'unavailable' });
  });
});

describe('counts', () => {
  it('counts live records on the phone and in the staged account', () => {
    addGift('a1', 'Aisha');
    addGift('a2', 'Bilal');
    const mine = localCounts(executor);
    expect(mine).toEqual({ donations: 2, recurringRules: 0, eidPlans: 0, receipts: 0 });
    const theirs = stagedCounts(
      staged({
        donations: [remoteDonation('r1'), remoteDonation('r2', { _deleted: true })],
        eid_plans: [],
      }),
    );
    expect(theirs).toEqual({ donations: 1, recurringRules: 0, eidPlans: 0, receipts: 0 });
  });
});

describe('applyMerge: combine', () => {
  it('keeps both sets, lets the account profile win, and queues the phone records', () => {
    addGift('a1', 'Aisha');
    const result = applyMerge(
      executor,
      'combine',
      staged({ donations: [remoteDonation('r1')], profile: [remoteProfile()] }),
      WALL,
    );
    expect(result.ok).toBe(true);
    expect(liveIds()).toEqual(['a1', 'r1']);
    expect(readProfile(executor)?.name).toBe('Account Aisha');
    expect(outboxIds()).toContain('donations/a1');
    expect(outboxIds()).toContain('donations/r1');
  });

  it('keeps the phone profile when the account has none', () => {
    addGift('a1', 'Aisha');
    applyMerge(executor, 'combine', staged({ donations: [remoteDonation('r1')] }), WALL);
    expect(readProfile(executor)?.homeCountryCode).toBe('SG');
  });

  it('moves the clock past what it pulled, so the next edit is later', () => {
    applyMerge(executor, 'combine', staged({ donations: [remoteDonation('r1')] }), WALL);
    const [device] = executor.all("select hlc_millis from device where id = 'device'");
    expect(Number(device?.hlc_millis)).toBeGreaterThanOrEqual(1_900_000_000_000);
  });

  it('fails without a device row and changes nothing', () => {
    executor.run('delete from device');
    const result = applyMerge(executor, 'combine', staged({ donations: [] }), WALL);
    expect(result).toEqual({ ok: false, error: { code: 'device.missing' } });
  });
});

describe('applyMerge: keep the account', () => {
  it('discards the phone records and takes the account as it is', () => {
    addGift('a1', 'Aisha');
    const result = applyMerge(
      executor,
      'keep_account',
      staged({ donations: [remoteDonation('r1')], profile: [remoteProfile()] }),
      WALL,
    );
    expect(result.ok).toBe(true);
    expect(liveIds()).toEqual(['r1']);
    expect(deletedIds()).toEqual([]);
    expect(readProfile(executor)?.name).toBe('Account Aisha');
    expect(pendingCount(executor)).toBe(0);
  });
});

describe('applyMerge: keep the phone', () => {
  it('keeps the phone records, tombstones the account-only ones, and queues everything', () => {
    addGift('a1', 'Aisha');
    const result = applyMerge(
      executor,
      'keep_phone',
      staged({
        donations: [remoteDonation('r1'), remoteDonation('a1', { amountMinor: 1 })],
        profile: [remoteProfile()],
      }),
      WALL,
    );
    expect(result.ok).toBe(true);
    expect(liveIds()).toEqual(['a1']);
    expect(deletedIds()).toEqual(['r1']);
    expect(readProfile(executor)?.homeCountryCode).toBe('SG');
    const amount = executor.all("select amount_minor from donations where id = 'a1'")[0];
    expect(amount?.amount_minor).toBe(1250);
    expect(outboxIds()).toContain('donations/r1');
    expect(outboxIds()).toContain('donations/a1');
  });

  it('gives the phone copies clocks newer than the account copies', () => {
    addGift('a1', 'Aisha');
    applyMerge(
      executor,
      'keep_phone',
      staged({ donations: [remoteDonation('a1')], profile: [remoteProfile()] }),
      WALL,
    );
    const row = executor.all("select hlc from donations where id = 'a1'")[0];
    expect(compareHlc(String(row?.hlc) as Hlc, hlcAt(1_900_000_000_000))).toBe(1);
    const profile = executor.all("select hlc from profile where id = 'profile'")[0];
    expect(compareHlc(String(profile?.hlc) as Hlc, hlcAt(1_900_000_000_001))).toBe(1);
  });

  it('fails without a device row: unreadable account records, or only records the phone holds', () => {
    addGift('a1', 'Aisha');
    executor.run('delete from device');
    const empty = applyMerge(executor, 'keep_phone', staged({ donations: [] }), WALL);
    expect(empty.ok).toBe(false);
    const known = applyMerge(
      executor,
      'keep_phone',
      staged({ donations: [remoteDonation('a1')] }),
      WALL,
    );
    expect(known).toEqual({ ok: false, error: { code: 'device.missing' } });
    const unknown = applyMerge(
      executor,
      'keep_phone',
      staged({ donations: [remoteDonation('r1')] }),
      WALL,
    );
    expect(unknown).toEqual({ ok: false, error: { code: 'merge.failed' } });
    expect(liveIds()).toEqual(['a1']);
  });

  it('skips staged documents with no readable clock when finding the newest', () => {
    addGift('a1', 'Aisha');
    const broken = remoteDonation('r1', { _hlc: 5 });
    const result = applyMerge(
      executor,
      'keep_phone',
      staged({ donations: [broken, remoteDonation('r2')] }),
      WALL,
    );
    expect(result.ok).toBe(true);
    expect(liveIds()).toEqual(['a1']);
  });
});

describe('beginMerge and requeueAll', () => {
  it('beginMerge forgets the pull positions only', () => {
    executor.run("insert into sync_state (collection, cursor) values ('donations', '5')");
    addGift('a1', 'Aisha');
    beginMerge(executor);
    expect(executor.all('select * from sync_state')).toHaveLength(0);
    expect(liveIds()).toEqual(['a1']);
  });

  it('requeueAll queues live rows as upserts and deleted rows as deletes, once each', () => {
    addGift('a1', 'Aisha');
    addGift('a2', 'Bilal');
    executor.run("update donations set deleted = 1 where id = 'a2'");
    executor.run('delete from outbox');
    requeueAll(executor);
    requeueAll(executor);
    const ops = executor
      .all("select record_id, op from outbox where collection = 'donations' order by record_id")
      .map((row) => `${String(row.record_id)}:${String(row.op)}`);
    expect(ops).toEqual(['a1:upsert', 'a2:delete']);
  });
});

describe('likelyDuplicates', () => {
  it('groups live entries with the same date, amount, currency and recipient', () => {
    addGift('a1', 'Aisha');
    addGift('a2', 'Aisha');
    addGift('a3', 'Aisha', 999);
    addGift('a4', null);
    addGift('a5', null);
    addGift('a6', 'Bilal');
    expect(likelyDuplicates(executor)).toEqual([
      ['a1', 'a2'],
      ['a4', 'a5'],
    ]);
  });

  it('ignores deleted entries', () => {
    addGift('a1', 'Aisha');
    addGift('a2', 'Aisha');
    executor.run("update donations set deleted = 1 where id = 'a2'");
    expect(likelyDuplicates(executor)).toEqual([]);
  });
});

const choices: readonly MergeChoice[] = ['combine', 'keep_account', 'keep_phone'];
describe('every choice', () => {
  it.each(choices)('%s with an empty account succeeds', (choice) => {
    addGift('a1', 'Aisha');
    expect(applyMerge(executor, choice, staged({}), WALL).ok).toBe(true);
  });
});

describe('applyMerge: receipt files', () => {
  const attachUploaded = (): void => {
    addGift('a1', 'Aisha');
    executor.run(
      `insert into receipts (id, created_at, updated_at, hlc, donation_id, file_name, mime_type,
         size_bytes, sha256, local_path, upload_state, attempts)
       values ('r1', '${NOW}', '${NOW}', '${hlcAt(1000)}', 'a1', 'a.pdf', 'application/pdf', 10,
         '${'a'.repeat(64)}', 'file:///r/r1.pdf', 'uploaded', 3)`,
    );
  };
  const receiptState = (): Record<string, unknown> | undefined =>
    executor.all('select upload_state, attempts from receipts where id = ?', ['r1'])[0];

  it.each(['combine', 'keep_phone'] as const)(
    'puts the phone files back in the upload queue after %s, for the account user',
    (choice) => {
      attachUploaded();
      applyMerge(executor, choice, staged({ donations: [remoteDonation('r1x')] }), WALL);
      expect(receiptState()).toMatchObject({ upload_state: 'pending', attempts: 0 });
    },
  );
});

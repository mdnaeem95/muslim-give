import type { CivilDate, Hlc, Instant, NewDonation } from '@muslim-give/domain';
import type { SqlExecutor, SqlValue } from './executor.js';
import {
  allDonations,
  createDonation,
  deleteDonation,
  latestDonations,
  readDonation,
  recipientNames,
  type CreateDonationInput,
} from './donations.js';
import { pendingCount, takeBatch } from './outbox.js';
import { firstOpen } from './profile.js';
import {
  donationRow,
  executorFor,
  failureOf,
  insert,
  openExecutor,
  type TestDb,
} from './test-support.js';

const NOW = '2027-03-05T01:02:03.000Z' as Instant;
const HLC = '000001800000000-00000-dev' as Hlc;

const donation = (over: Partial<NewDonation> = {}): NewDonation => ({
  date: '2027-03-05' as CivilDate,
  amountMinor: 1250,
  currency: 'SGD',
  countryCode: 'SG',
  category: 'individual',
  recipientName: null,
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
  ...over,
});

const input = (id: string, over: Partial<NewDonation> = {}): CreateDonationInput => ({
  id,
  now: NOW,
  hlc: HLC,
  donation: donation(over),
});

let db: TestDb;
let executor: SqlExecutor;
beforeEach(() => {
  ({ db, executor } = openExecutor());
});

describe('R-LOG-01 a donation and its upload are saved together', () => {
  it('writes the row and one outbox row', () => {
    createDonation(executor, input('d1', { recipientName: 'Aisha', note: 'for school' }));
    const [row] = executor.all('select * from donations');
    expect(row).toMatchObject({
      id: 'd1',
      created_at: NOW,
      updated_at: NOW,
      hlc: HLC,
      deleted: 0,
      date: '2027-03-05',
      amount_minor: 1250,
      currency: 'SGD',
      country_code: 'SG',
      category: 'individual',
      recipient_name: 'Aisha',
      recipient_ref_id: null,
      relationship: 'friends',
      note: 'for school',
      source: 'manual',
      recurring_rule_id: null,
      eid_plan_id: null,
    });
    const batch = takeBatch(executor, NOW);
    expect(batch).toHaveLength(1);
    expect(batch[0]).toMatchObject({
      collection: 'donations',
      recordId: 'd1',
      op: 'upsert',
      hlc: HLC,
    });
  });

  it('queues the whole record in camelCase with its clock reading', () => {
    createDonation(executor, input('d1', { recipientName: 'Aisha' }));
    const [queued] = takeBatch(executor, NOW);
    const payload: unknown = JSON.parse(queued?.payload ?? '{}');
    expect(payload).toEqual({
      id: 'd1',
      createdAt: NOW,
      updatedAt: NOW,
      date: '2027-03-05',
      amountMinor: 1250,
      currency: 'SGD',
      countryCode: 'SG',
      category: 'individual',
      recipientName: 'Aisha',
      recipientRefId: null,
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
      recurringRuleId: null,
      occurrenceMonth: null,
      eidPlanId: null,
      eidPersonId: null,
      eidPacketGroup: null,
      _hlc: HLC,
      _deleted: false,
    });
  });

  it('keeps neither the row nor the upload when the upload cannot be queued', () => {
    const broken: SqlExecutor = {
      ...executorFor(db),
      run: (sql, params = []) => {
        if (sql.startsWith('insert into outbox')) throw new Error('disk full');
        db.prepare(sql).run(...params);
      },
    };
    expect(
      failureOf(() => {
        createDonation(broken, input('d1'));
      }),
    ).toMatch(/disk full/);
    expect(executor.all('select id from donations')).toHaveLength(0);
    expect(pendingCount(executor)).toBe(0);
  });

  it('keeps neither when the database refuses the row', () => {
    const mosqueWithoutName = input('d1', { category: 'mosque', relationship: null });
    expect(
      failureOf(() => {
        createDonation(executor, mosqueWithoutName);
      }),
    ).toMatch(/recipient_rules/);
    expect(executor.all('select id from donations')).toHaveLength(0);
    expect(pendingCount(executor)).toBe(0);
  });

  it('refuses a second donation with the same id and leaves the first intact', () => {
    createDonation(executor, input('d1'));
    expect(
      failureOf(() => {
        createDonation(executor, input('d1', { amountMinor: 99 }));
      }),
    ).toMatch(/UNIQUE|constraint/i);
    expect(executor.all('select amount_minor from donations').map((r) => r.amount_minor)).toEqual([
      1250,
    ]);
    expect(pendingCount(executor)).toBe(1);
  });
});

describe('latestDonations', () => {
  it('returns every field of a saved donation', () => {
    createDonation(
      executor,
      input('d1', {
        category: 'individual',
        recipientName: 'Aisha',
        relationship: 'uncle',
        relationshipSide: 'spouse',
        relationshipLine: 'maternal',
        occasion: 'other',
        occasionOther: 'Wedding',
        givingType: 'hadiah',
        onBehalf: 'other',
        onBehalfName: 'Father',
        note: 'for school',
      }),
    );
    expect(latestDonations(executor, 5)).toEqual([
      {
        id: 'd1',
        date: '2027-03-05',
        amountMinor: 1250,
        currency: 'SGD',
        countryCode: 'SG',
        category: 'individual',
        recipientName: 'Aisha',
        relationship: 'uncle',
        relationshipSide: 'spouse',
        relationshipLine: 'maternal',
        occasion: 'other',
        occasionOther: 'Wedding',
        givingType: 'hadiah',
        onBehalf: 'other',
        onBehalfName: 'Father',
        note: 'for school',
        source: 'manual',
      },
    ]);
  });

  it('returns a mosque gift without relationship fields', () => {
    createDonation(
      executor,
      input('d1', { category: 'mosque', recipientName: 'Masjid Sultan', relationship: null }),
    );
    expect(latestDonations(executor, 5)[0]).toMatchObject({
      category: 'mosque',
      recipientName: 'Masjid Sultan',
      relationship: null,
      note: null,
    });
  });

  it('puts the newest gift date first, then the newest saved, then the higher id', () => {
    const later = '2027-04-01T00:00:00.000Z' as Instant;
    createDonation(executor, input('a', { date: '2027-03-01' as CivilDate }));
    createDonation(executor, input('b', { date: '2027-03-09' as CivilDate }));
    createDonation(executor, { ...input('c', { date: '2027-03-01' as CivilDate }), now: later });
    createDonation(executor, { ...input('d', { date: '2027-03-01' as CivilDate }), now: later });
    expect(latestDonations(executor, 10).map((row) => row.id)).toEqual(['b', 'd', 'c', 'a']);
  });

  it('stops at the limit', () => {
    createDonation(executor, input('a'));
    createDonation(executor, input('b'));
    createDonation(executor, input('c'));
    expect(latestDonations(executor, 2)).toHaveLength(2);
  });

  it('skips deleted donations', () => {
    insert(db, 'donations', donationRow('gone', { deleted: 1 }));
    insert(db, 'donations', donationRow('kept', { recipient_name: 'Aisyah' }));
    expect(latestDonations(executor, 5).map((row) => row.id)).toEqual(['kept']);
  });

  it('is empty before anything is saved', () => {
    expect(latestDonations(executor, 5)).toEqual([]);
  });
});

describe('allDonations', () => {
  it('returns everything newest first and skips deleted donations', () => {
    createDonation(executor, input('a', { date: '2027-03-01' as CivilDate }));
    createDonation(executor, input('b', { date: '2027-03-09' as CivilDate }));
    createDonation(executor, input('c', { date: '2026-12-31' as CivilDate }));
    insert(db, 'donations', donationRow('gone', { deleted: 1 }));
    expect(allDonations(executor).map((row) => row.id)).toEqual(['b', 'a', 'c']);
  });

  it('is empty before anything is saved', () => {
    expect(allDonations(executor)).toEqual([]);
  });
});

describe('recipientNames', () => {
  const named = (id: string, category: 'mosque' | 'charity', name: string, date: string) =>
    input(id, {
      category,
      recipientName: name,
      relationship: null,
      date: date as CivilDate,
    });

  it('lists the names for one category newest first, skipping other categories and deleted gifts', () => {
    createDonation(executor, named('a', 'charity', 'Old Fund', '2027-01-01'));
    createDonation(executor, named('b', 'charity', 'New Fund', '2027-03-01'));
    createDonation(executor, named('c', 'mosque', 'Masjid X', '2027-02-01'));
    createDonation(executor, input('d', { recipientName: 'Aisha' }));
    insert(
      db,
      'donations',
      donationRow('gone', {
        deleted: 1,
        category: 'charity',
        recipient_name: 'Gone',
        relationship: null,
      }),
    );
    expect(recipientNames(executor, 'charity')).toEqual(['New Fund', 'Old Fund']);
    expect(recipientNames(executor, 'mosque')).toEqual(['Masjid X']);
  });

  it('is empty before anything is saved', () => {
    expect(recipientNames(executor, 'charity')).toEqual([]);
  });
});

describe('readDonation', () => {
  it('returns one donation by id, and null for an unknown or deleted one', () => {
    createDonation(executor, input('d1', { recipientName: 'Aisha' }));
    expect(readDonation(executor, 'd1')).toMatchObject({ id: 'd1', recipientName: 'Aisha' });
    expect(readDonation(executor, 'nope')).toBeNull();
    insert(db, 'donations', donationRow('gone', { deleted: 1 }));
    expect(readDonation(executor, 'gone')).toBeNull();
  });
});

describe('R-LOG-06 deleting a donation', () => {
  const LATER = '2027-03-09T00:00:00.000Z' as Instant;
  beforeEach(() => {
    firstOpen(executor, {
      installId: 'install-one',
      now: NOW,
      wallMillis: 1000,
      homeCountryCode: 'SG',
      homeCurrency: 'SGD',
    });
  });

  it('keeps a tombstone, hides the donation everywhere and queues the delete', () => {
    createDonation(executor, input('d1', { recipientName: 'Aisha', note: 'for school' }));
    const result = deleteDonation(executor, 'd1', LATER, 5000);
    expect(result.ok).toBe(true);
    expect(readDonation(executor, 'd1')).toBeNull();
    expect(allDonations(executor)).toEqual([]);
    expect(latestDonations(executor, 5)).toEqual([]);
    const [row] = executor.all('select deleted, updated_at, created_at from donations');
    expect([row?.deleted, row?.updated_at, row?.created_at]).toEqual([1, LATER, NOW]);
    const queued = takeBatch(executor, LATER).filter((item) => item.recordId === 'd1');
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ collection: 'donations', op: 'delete' });
    const payload = JSON.parse(queued[0]?.payload ?? '{}') as Record<string, unknown>;
    expect(payload).toMatchObject({
      id: 'd1',
      createdAt: NOW,
      updatedAt: LATER,
      amountMinor: 1250,
      recipientName: 'Aisha',
      note: 'for school',
      recurringRuleId: null,
      _deleted: true,
    });
    expect('hlc' in payload).toBe(false);
    expect('deleted' in payload).toBe(false);
    expect(typeof payload._hlc).toBe('string');
  });

  it('reports a donation that is not there and writes nothing', () => {
    const before = pendingCount(executor);
    const result = deleteDonation(executor, 'nope', LATER, 5000);
    expect(result.ok ? '' : result.error.code).toBe('donation.not_found');
    expect(pendingCount(executor)).toBe(before);
  });

  it('cannot delete the same donation twice', () => {
    createDonation(executor, input('d1'));
    deleteDonation(executor, 'd1', LATER, 5000);
    const again = deleteDonation(executor, 'd1', LATER, 6000);
    expect(again.ok ? '' : again.error.code).toBe('donation.not_found');
  });

  it('reports a clock that cannot be read and keeps the donation', () => {
    createDonation(executor, input('d1'));
    db.prepare("update device set install_id = 'not valid!'").run();
    const result = deleteDonation(executor, 'd1', LATER, 5000);
    expect(result.ok ? '' : result.error.code).toBe('hlc.invalid');
    expect(readDonation(executor, 'd1') === null).toBe(false);
  });

  it('keeps the donation when the delete cannot be queued', () => {
    createDonation(executor, input('d1'));
    const broken: SqlExecutor = {
      ...executorFor(db),
      run: (sql, params = []) => {
        if (sql.startsWith('insert into outbox')) throw new Error('disk full');
        db.prepare(sql).run(...params);
      },
    };
    expect(
      failureOf(() => {
        deleteDonation(broken, 'd1', LATER, 5000);
      }),
    ).toMatch(/disk full/);
    expect(readDonation(executor, 'd1') === null).toBe(false);
  });
});

describe('corrupt rows are reported, never guessed at', () => {
  const good: Record<string, SqlValue> = {
    id: 'd1',
    date: '2027-03-05',
    amount_minor: 1250,
    currency: 'SGD',
    country_code: 'SG',
    category: 'individual',
    recipient_name: null,
    relationship: null,
    relationship_side: null,
    relationship_line: null,
    occasion: 'none',
    occasion_other: null,
    giving_type: 'sadaqah',
    on_behalf: 'self',
    on_behalf_name: null,
    note: null,
    source: 'manual',
  };
  const returning = (row: Record<string, SqlValue>): SqlExecutor => ({
    run: () => undefined,
    all: () => [row],
    transaction: (work) => work(),
  });

  it('reads a well-formed row', () => {
    expect(latestDonations(returning(good), 1)).toHaveLength(1);
  });

  it('rejects a wrong type, an unknown code, a bad date and a missing field', () => {
    const bad: Record<string, SqlValue>[] = [
      { ...good, id: 7 },
      { ...good, amount_minor: 'x' },
      { ...good, category: 'shop' },
      { ...good, relationship: 'boss' },
      { ...good, date: '2027-02-30' },
      { ...good, note: 5 },
    ];
    for (const row of bad) {
      expect(() => latestDonations(returning(row), 1)).toThrow('row.corrupt');
    }
    const missing = Object.fromEntries(Object.entries(good).filter(([key]) => key !== 'source'));
    expect(() => latestDonations(returning(missing), 1)).toThrow('row.corrupt');
  });
});

import type { Instant, ReconcileFix } from '@muslim-give/domain';
import { ensureDevice } from './device.js';
import type { SqlExecutor } from './executor.js';
import { reconcileLocal } from './reconcile-local.js';
import {
  insert,
  openExecutor,
  ruleRow,
  donationRow,
  syncRow,
  type TestDb,
} from './test-support.js';

const NOW = '2027-03-05T01:02:03.000Z' as Instant;
const WALL = 1_800_000_000_000;

let db: TestDb;
let executor: SqlExecutor;
beforeEach(() => {
  ({ db, executor } = openExecutor());
  ensureDevice(executor, 'me');
  insert(db, 'recurring_rules', ruleRow('r1'));
});

const occurrence = (
  id: string,
  month: string,
  over: Record<string, string | number | null> = {},
): void => {
  insert(db, 'recurring_occurrences', {
    ...syncRow(id),
    rule_id: 'r1',
    month,
    due_date: `${month}-15`,
    status: 'logged',
    amount_minor: 5000,
    currency: 'SGD',
    donation_id: null,
    ...over,
  });
};

const queued = (): { collection: unknown; hlc: unknown }[] =>
  executor
    .all('select collection, hlc from outbox order by seq')
    .map((r) => ({ collection: r.collection, hlc: r.hlc }));

describe('spec 8.6 reconcile after a pull: monthly giving', () => {
  it('declines a logged month whose donation was deleted elsewhere, and queues it', () => {
    insert(db, 'donations', donationRow('d1', { deleted: 1 }));
    occurrence('occ_r1_2027-03', '2027-03', { donation_id: 'd1' });
    const result = reconcileLocal(executor, NOW, WALL);
    expect(result).toEqual({ ok: true, value: 1 });
    expect(
      executor.all("select status from recurring_occurrences where id = 'occ_r1_2027-03'")[0],
    ).toMatchObject({ status: 'declined' });
    expect(queued().map((q) => q.collection)).toEqual(['recurring_occurrences']);
  });

  it('creates the missing occurrence of a live monthly donation, as logged', () => {
    insert(
      db,
      'donations',
      donationRow('don_occ_r1_2027-03', {
        recurring_rule_id: 'r1',
        occurrence_month: '2027-03',
        date: '2027-03-15',
        amount_minor: 5000,
      }),
    );
    const result = reconcileLocal(executor, NOW, WALL);
    expect(result).toEqual({ ok: true, value: 1 });
    expect(
      executor.all('select id, status, donation_id from recurring_occurrences')[0],
    ).toMatchObject({
      id: 'occ_r1_2027-03',
      status: 'logged',
      donation_id: 'don_occ_r1_2027-03',
    });
    expect(queued().map((q) => q.collection)).toEqual(['recurring_occurrences']);
  });

  it('has nothing to do when the links agree, and then does nothing again', () => {
    insert(db, 'donations', donationRow('d1'));
    occurrence('occ_r1_2027-03', '2027-03', { donation_id: 'd1' });
    expect(reconcileLocal(executor, NOW, WALL)).toEqual({ ok: true, value: 0 });
    expect(queued()).toEqual([]);
  });

  it('is finished after one pass: the fixes it wrote leave nothing more to fix', () => {
    insert(db, 'donations', donationRow('d1', { deleted: 1 }));
    occurrence('occ_r1_2027-03', '2027-03', { donation_id: 'd1' });
    insert(
      db,
      'donations',
      donationRow('don_occ_r1_2027-04', { recurring_rule_id: 'r1', occurrence_month: '2027-04' }),
    );
    reconcileLocal(executor, NOW, WALL);
    expect(reconcileLocal(executor, NOW, WALL)).toEqual({ ok: true, value: 0 });
  });

  it('reads Eid people and receipts into the snapshot, and leaves their repairs for later', () => {
    insert(db, 'donations', donationRow('gone', { deleted: 1 }));
    insert(db, 'eid_plans', {
      ...syncRow('plan1'),
      year: 2027,
      budget_minor: 10000,
      currency: 'SGD',
    });
    insert(db, 'eid_people', {
      ...syncRow('p1'),
      plan_id: 'plan1',
      name: 'Aisha',
      relationship: 'kids',
      group: 'kids',
      amount_minor: 500,
      donation_id: 'gone',
    });
    insert(db, 'receipts', {
      ...syncRow('rc1'),
      donation_id: 'gone',
      file_name: 'slip.jpg',
      mime_type: 'image/jpeg',
      size_bytes: 1000,
      sha256: 'a'.repeat(64),
    });
    expect(reconcileLocal(executor, NOW, WALL)).toEqual({ ok: true, value: 0 });
  });

  it('leaves the Eid and receipt repairs to the features that make such records', () => {
    const other: ReconcileFix[] = [
      { kind: 'clear_person_donation', personId: 'p1' },
      { kind: 'delete_receipt', receiptId: 'rc1' },
    ];
    expect(reconcileLocal(executor, NOW, WALL, () => other)).toEqual({ ok: true, value: 0 });
    expect(queued()).toEqual([]);
  });

  it('reports a fix for an occurrence that is not there, and a device without a clock', () => {
    const missing: ReconcileFix[] = [{ kind: 'decline_occurrence', occurrenceId: 'nope' }];
    expect(reconcileLocal(executor, NOW, WALL, () => missing)).toEqual({
      ok: false,
      error: { code: 'reconcile.occurrence_missing' },
    });
    const bare = openExecutor();
    insert(bare.db, 'recurring_rules', ruleRow('r1'));
    insert(bare.db, 'donations', donationRow('d1', { deleted: 1 }));
    insert(bare.db, 'recurring_occurrences', {
      ...syncRow('o1'),
      rule_id: 'r1',
      month: '2027-03',
      due_date: '2027-03-15',
      status: 'logged',
      amount_minor: 5000,
      currency: 'SGD',
      donation_id: 'd1',
    });
    expect(reconcileLocal(bare.executor, NOW, WALL)).toEqual({
      ok: false,
      error: { code: 'device.missing' },
    });
    insert(
      bare.db,
      'donations',
      donationRow('d2', { recurring_rule_id: 'r1', occurrence_month: '2027-04' }),
    );
    bare.db.exec("update recurring_occurrences set status = 'declined'");
    expect(reconcileLocal(bare.executor, NOW, WALL)).toEqual({
      ok: false,
      error: { code: 'device.missing' },
    });
  });
});

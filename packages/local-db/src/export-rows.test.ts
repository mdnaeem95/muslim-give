import type { CivilDate, Hlc, Instant, NewDonation } from '@muslim-give/domain';
import { createDonation } from './donations.js';
import type { SqlExecutor } from './executor.js';
import { exportDonations, exportReceipts, exportTables } from './export-rows.js';
import { PULL_ORDER } from './sync-pull.js';
import { firstOpen } from './profile.js';
import { openExecutor } from './test-support.js';

const NOW = '2027-03-05T01:02:03.000Z' as Instant;
const HLC = '000001800000000-00000-dev' as Hlc;

const gift = (date: string, recipientName: string): NewDonation => ({
  date: date as CivilDate,
  amountMinor: 1250,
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

const add = (id: string, date: string, recipientName: string): void => {
  createDonation(executor, { id, donation: gift(date, recipientName), now: NOW, hlc: HLC });
};

describe('exportDonations (R-EXP-02)', () => {
  it('lists live donations oldest first and leaves deleted ones out', () => {
    add('b', '2027-03-05', 'Bilal');
    add('a', '2027-01-02', 'Aisha');
    add('c', '2027-02-03', 'Chandra');
    executor.run("update donations set deleted = 1 where id = 'c'");
    expect(exportDonations(executor).map((row) => row.id)).toEqual(['a', 'b']);
  });

  it('flags monthly giving and Eid plan entries and counts live receipts', () => {
    add('a', '2027-01-02', 'Aisha');
    add('b', '2027-01-03', 'Bilal');
    executor.run('pragma foreign_keys = off');
    executor.run(
      `insert into eid_plans (id, created_at, updated_at, hlc, year, budget_minor, currency)
       values ('plan', '${NOW}', '${NOW}', '${HLC}', 2027, 10000, 'SGD')`,
    );
    executor.run("update donations set eid_plan_id = 'plan' where id = 'b'");
    executor.run(
      `insert into recurring_rules (id, created_at, updated_at, hlc, category, occasion, giving_type,
         on_behalf, amount_minor, currency, country_code, day_of_month, start_month, mode)
       values ('rule', '${NOW}', '${NOW}', '${HLC}', 'individual', 'none', 'sadaqah', 'self', 500,
         'SGD', 'SG', 5, '2027-01', 'auto')`,
    );
    executor.run(
      "update donations set recurring_rule_id = 'rule', occurrence_month = '2027-01' where id = 'a'",
    );
    const receipt = (id: string, deleted: number): string =>
      `insert into receipts (id, created_at, updated_at, hlc, deleted, donation_id, file_name,
         mime_type, size_bytes, sha256)
       values ('${id}', '${NOW}', '${NOW}', '${HLC}', ${String(deleted)}, 'a', 'r.jpg',
         'image/jpeg', 10, '${'a'.repeat(64)}')`;
    executor.run(receipt('r1', 0));
    executor.run(receipt('r2', 0));
    executor.run(receipt('r3', 1));
    const [first, second] = exportDonations(executor);
    expect(first).toMatchObject({ id: 'a', monthly: true, eidPlan: false, receipts: 2 });
    expect(second).toMatchObject({ id: 'b', monthly: false, eidPlan: true, receipts: 0 });
  });
});

describe('exportTables (R-EXP-04)', () => {
  it('lists every synced table, with the person’s columns and no bookkeeping', () => {
    const tables = exportTables(executor);
    expect(tables.map((table) => table.name)).toEqual([...PULL_ORDER]);
    for (const table of tables) {
      expect(table.columns).toContain('id');
      for (const hidden of ['hlc', 'deleted', 'local_path', 'upload_state', 'attempts']) {
        expect(table.columns).not.toContain(hidden);
      }
    }
    const receipts = tables.find((table) => table.name === 'receipts');
    expect(receipts?.columns).toContain('sha256');
    expect(receipts?.columns).not.toContain('last_error_code');
  });

  it('holds live rows only, oldest first, with just those columns', () => {
    add('b', '2027-03-05', 'Bilal');
    add('a', '2027-01-02', 'Aisha');
    add('c', '2027-02-03', 'Chandra');
    executor.run("update donations set deleted = 1 where id = 'c'");
    executor.run("update donations set created_at = '2027-01-01T00:00:00.000Z' where id = 'a'");
    const donations = exportTables(executor).find((table) => table.name === 'donations');
    expect(donations?.rows.map((row) => row.id)).toEqual(['a', 'b']);
    expect(donations?.rows[0]).toMatchObject({ recipient_name: 'Aisha', amount_minor: 1250 });
    expect(Object.keys(donations?.rows[0] ?? {})).toEqual(donations?.columns);
  });

  it('keeps the columns of a table with no rows, and the person’s profile', () => {
    const tables = exportTables(executor);
    const reminders = tables.find((table) => table.name === 'reminders');
    expect(reminders?.rows).toEqual([]);
    expect(reminders?.columns.length).toBeGreaterThan(1);
    expect(tables.find((table) => table.name === 'profile')?.rows).toHaveLength(1);
  });
});

describe('exportReceipts (R-EXP-04)', () => {
  const receipt = (id: string, donation: string, deleted: number, path: string | null): void => {
    executor.run(
      `insert into receipts (id, created_at, updated_at, hlc, deleted, donation_id, file_name,
         mime_type, size_bytes, sha256, local_path)
       values (?, '${NOW}', '${NOW}', '${HLC}', ?, ?, ?, 'image/jpeg', 10, '${'a'.repeat(64)}', ?)`,
      [id, deleted, donation, `${id}.jpg`, path],
    );
  };

  it('lists live receipts of live donations in date order, with where each file is', () => {
    add('late', '2027-03-05', 'Bilal');
    add('early', '2027-01-02', 'Aisha');
    add('gone', '2027-02-03', 'Chandra');
    receipt('r1', 'late', 0, 'file:///receipts/r1.jpg');
    receipt('r2', 'early', 0, null);
    receipt('r3', 'late', 1, 'file:///receipts/r3.jpg');
    receipt('r4', 'gone', 0, null);
    executor.run("update donations set deleted = 1 where id = 'gone'");
    expect(exportReceipts(executor)).toEqual([
      {
        id: 'r2',
        donationId: 'early',
        donationDate: '2027-01-02',
        fileName: 'r2.jpg',
        mimeType: 'image/jpeg',
        sha256: 'a'.repeat(64),
        localPath: null,
      },
      {
        id: 'r1',
        donationId: 'late',
        donationDate: '2027-03-05',
        fileName: 'r1.jpg',
        mimeType: 'image/jpeg',
        sha256: 'a'.repeat(64),
        localPath: 'file:///receipts/r1.jpg',
      },
    ]);
  });

  it('is empty with no receipts', () => {
    expect(exportReceipts(executor)).toEqual([]);
  });
});

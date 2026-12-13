import type { CivilDate, Hlc, Instant, NewDonation } from '@muslim-give/domain';
import { createDonation } from './donations.js';
import type { SqlExecutor } from './executor.js';
import { exportDonations } from './export-rows.js';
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

import {
  compareHlc,
  type CivilDate,
  type Hlc,
  type Instant,
  type NewDonation,
} from '@muslim-give/domain';
import { hasUserRecords, resetForAccount } from './account-switch.js';
import { createDonation, deleteDonation } from './donations.js';
import type { SqlExecutor } from './executor.js';
import { pendingCount } from './outbox.js';
import { firstOpen, readProfile } from './profile.js';
import { recordPromptShown } from './prompt.js';
import { openExecutor, type TestDb } from './test-support.js';

const NOW = '2027-03-05T01:02:03.000Z' as Instant;
const HLC = '000001800000000-00000-dev' as Hlc;
const REMOTE = '000001900000000-00000-other' as Hlc;

const gift: NewDonation = {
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
};

let db: TestDb;
let executor: SqlExecutor;
beforeEach(() => {
  ({ db, executor } = openExecutor());
  firstOpen(executor, {
    installId: 'install-one',
    now: NOW,
    wallMillis: 1000,
    homeCountryCode: 'SG',
    homeCurrency: 'SGD',
  });
});

const hlcOf = (table: string): unknown => executor.all(`select hlc from ${table}`)[0]?.hlc;

describe('hasUserRecords (spec 9.5)', () => {
  it('is false on a new install: settings are not records', () => {
    recordPromptShown(executor, NOW, 2000);
    expect(hasUserRecords(executor)).toBe(false);
  });

  it('is true once there is a donation, and false again after it is deleted', () => {
    createDonation(executor, { id: 'a', now: NOW, hlc: HLC, donation: gift });
    expect(hasUserRecords(executor)).toBe(true);
    deleteDonation(executor, 'a', NOW, 5000);
    expect(hasUserRecords(executor)).toBe(false);
  });

  const ROWS: Record<string, string> = {
    recurring_rules: `insert into recurring_rules (id, created_at, updated_at, hlc, category, occasion,
      giving_type, on_behalf, amount_minor, currency, country_code, day_of_month, start_month, mode)
      values ('x', '${NOW}', '${NOW}', '${HLC}', 'individual', 'none', 'sadaqah', 'self', 500, 'SGD',
      'SG', 5, '2027-03', 'auto')`,
    eid_plans: `insert into eid_plans (id, created_at, updated_at, hlc, year, budget_minor, currency)
      values ('x', '${NOW}', '${NOW}', '${HLC}', 2027, 10000, 'SGD')`,
    receipts: `insert into receipts (id, created_at, updated_at, hlc, donation_id, file_name, mime_type,
      size_bytes, sha256) values ('x', '${NOW}', '${NOW}', '${HLC}', 'a', 'r.jpg', 'image/jpeg', 10, '${'a'.repeat(64)}')`,
  };

  it.each(['recurring_rules', 'eid_plans', 'receipts'])('is true for a %s row', (table) => {
    expect(hasUserRecords(executor)).toBe(false);
    db.exec('pragma foreign_keys = off');
    db.exec(ROWS[table] ?? '');
    expect(hasUserRecords(executor)).toBe(true);
  });
});

describe('resetForAccount (spec 9.5)', () => {
  it('gives the settings the oldest time, so an account copy always wins the next pull', () => {
    recordPromptShown(executor, NOW, 2000);
    const result = resetForAccount(executor);
    expect(result.ok).toBe(true);
    for (const table of ['profile', 'prompt_state']) {
      expect(compareHlc(REMOTE, hlcOf(table) as Hlc)).toBeGreaterThan(0);
    }
    expect(readProfile(executor)?.homeCurrency).toBe('SGD');
  });

  it('empties the upload queue and the pull cursors, but keeps the device', () => {
    db.exec("insert into sync_state (collection, cursor) values ('donations', 'abc')");
    expect(pendingCount(executor)).toBeGreaterThan(0);
    resetForAccount(executor);
    expect(pendingCount(executor)).toBe(0);
    expect(executor.all('select * from sync_state')).toHaveLength(0);
    expect(executor.all('select install_id from device')).toHaveLength(1);
  });

  it('refuses when there is no device row', () => {
    db.exec('delete from device');
    const result = resetForAccount(executor);
    expect(result.ok ? '' : result.error.code).toBe('device.missing');
  });

  it('refuses a device ID that cannot be used in a change stamp, and changes nothing', () => {
    const before = hlcOf('profile');
    db.exec("update device set install_id = 'not valid!'");
    const result = resetForAccount(executor);
    expect(result.ok).toBe(false);
    expect(hlcOf('profile')).toBe(before);
    expect(pendingCount(executor)).toBeGreaterThan(0);
  });
});

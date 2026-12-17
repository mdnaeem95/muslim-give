import type { CivilDate, Hlc, Instant, NewDonation } from '@muslim-give/domain';
import { createDonation } from './donations.js';
import type { SqlExecutor } from './executor.js';
import { enqueue } from './outbox.js';
import { firstOpen } from './profile.js';
import { markUploaded, uploadJobs } from './receipt-queue.js';
import { addReceipt } from './receipts.js';
import { restartAsNewUser } from './session.js';
import { openExecutor } from './test-support.js';

const NOW = '2027-03-05T01:02:03.000Z' as Instant;
const HLC = '000001800000000-00000-dev' as Hlc;

const gift: NewDonation = {
  date: '2027-03-05' as CivilDate,
  amountMinor: 1250,
  currency: 'SGD',
  countryCode: 'SG',
  category: 'individual',
  recipientName: 'Aisha',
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
  createDonation(executor, { id: 'd1', donation: gift, now: NOW, hlc: HLC });
  addReceipt(executor, {
    receipt: {
      id: 'r1',
      donationId: 'd1',
      fileName: 'a.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 10,
      sha256: 'a'.repeat(64),
      width: null,
      height: null,
      localPath: 'file:///r/r1.pdf',
    },
    now: NOW,
    hlc: HLC,
  });
  markUploaded(executor, 'r1');
});

const queued = (): string[] =>
  executor
    .all('select collection, record_id from outbox order by collection, record_id')
    .map((row) => `${String(row.collection)}/${String(row.record_id)}`);

describe('restartAsNewUser (spec 9.6)', () => {
  it('queues every record of the phone again and forgets what was queued for the old user', () => {
    executor.run('delete from outbox');
    enqueue(executor, {
      collection: 'donations',
      recordId: 'ghost',
      op: 'upsert',
      hlc: HLC,
      payload: {},
    });
    executor.run("insert into sync_state (collection, cursor) values ('donations', 'x')");
    restartAsNewUser(executor);
    expect(queued()).toContain('donations/d1');
    expect(queued()).toContain('receipts/r1');
    expect(queued()).not.toContain('donations/ghost');
    expect(executor.all('select count(*) as n from sync_state')[0]?.n).toBe(0);
  });

  it('puts the receipt files back in the upload queue for the new user', () => {
    expect(uploadJobs(executor, 10)).toEqual([]);
    restartAsNewUser(executor);
    expect(uploadJobs(executor, 10).map((job) => job.id)).toEqual(['r1']);
  });

  it('leaves the records themselves as they were', () => {
    restartAsNewUser(executor);
    expect(executor.all('select amount_minor from donations')[0]?.amount_minor).toBe(1250);
    expect(executor.all('select count(*) as n from receipts where deleted = 0')[0]?.n).toBe(1);
  });
});

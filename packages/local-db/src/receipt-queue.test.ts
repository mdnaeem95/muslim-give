import type { CivilDate, Hlc, Instant, NewDonation } from '@muslim-give/domain';
import { createDonation } from './donations.js';
import type { SqlExecutor } from './executor.js';
import { firstOpen } from './profile.js';
import {
  markRejected,
  markRemovalDone,
  markUploaded,
  markUploadFailed,
  markUploading,
  removalJobs,
  requeueReceiptUploads,
  setReceiptFile,
  uploadJobs,
} from './receipt-queue.js';
import { addReceipt, receiptsOf, removeReceipt } from './receipts.js';
import { pendingCount } from './outbox.js';
import { openExecutor } from './test-support.js';

const NOW = '2027-03-05T01:02:03.000Z' as Instant;
const LATER = '2027-03-06T01:02:03.000Z' as Instant;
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
});

const attach = (id: string, now: Instant = NOW): void => {
  const added = addReceipt(executor, {
    receipt: {
      id,
      donationId: 'd1',
      fileName: `${id}.pdf`,
      mimeType: 'application/pdf',
      sizeBytes: 100,
      sha256: 'a'.repeat(64),
      width: null,
      height: null,
      localPath: `file:///r/${id}.pdf`,
    },
    now,
    hlc: HLC,
  });
  if (!added.ok) throw new Error(added.error.code);
};

const stateOf = (id: string): Record<string, unknown> | undefined =>
  executor.all(
    'select upload_state, attempts, last_error_code, local_path from receipts where id = ?',
    [id],
  )[0];

describe('uploadJobs (R-RCP-04)', () => {
  it('lists receipts with a file that is not in the cloud, oldest first', () => {
    attach('b', LATER);
    attach('a');
    expect(uploadJobs(executor, 10)).toEqual([
      { id: 'a', localPath: 'file:///r/a.pdf', mimeType: 'application/pdf', attempts: 0 },
      { id: 'b', localPath: 'file:///r/b.pdf', mimeType: 'application/pdf', attempts: 0 },
    ]);
    expect(uploadJobs(executor, 1)).toHaveLength(1);
  });

  it('leaves out uploaded receipts, removed ones and those with no file here', () => {
    attach('done');
    attach('gone');
    attach('remote');
    markUploaded(executor, 'done');
    removeReceipt(executor, 'gone', LATER, 2000);
    executor.run("update receipts set local_path = null where id = 'remote'");
    expect(uploadJobs(executor, 10)).toEqual([]);
  });

  it('keeps a failed receipt, and one left uploading by a closed app, in the queue', () => {
    attach('f');
    attach('u', LATER);
    markUploadFailed(executor, 'f', 'storage/network');
    markUploading(executor, 'u');
    expect(uploadJobs(executor, 10).map((job) => job.id)).toEqual(['f', 'u']);
  });
});

describe('markRejected: the cloud deleted an uploaded file', () => {
  it('keeps the receipt here, remembers why, and stops uploading it', () => {
    attach('r');
    markUploaded(executor, 'r');
    const queued = pendingCount(executor);
    markRejected(executor, 'r', 'over_quota');
    expect(stateOf('r')).toMatchObject({
      upload_state: 'failed',
      last_error_code: 'rejected/over_quota',
    });
    expect(receiptsOf(executor, 'd1')[0]).toMatchObject({
      uploadState: 'failed',
      rejection: 'over_quota',
      localPath: 'file:///r/r.pdf',
    });
    expect(uploadJobs(executor, 10)).toEqual([]);
    expect(pendingCount(executor)).toBe(queued);
  });

  it('reads the same record again without change, and leaves other receipts alone', () => {
    attach('r');
    attach('waiting', LATER);
    markUploaded(executor, 'r');
    markRejected(executor, 'r', 'too_big');
    markRejected(executor, 'r', 'over_quota');
    markRejected(executor, 'waiting', 'over_quota');
    markRejected(executor, 'missing', 'over_quota');
    expect(receiptsOf(executor, 'd1').map((receipt) => receipt.rejection)).toEqual([
      'too_big',
      null,
    ]);
    expect(uploadJobs(executor, 10).map((job) => job.id)).toEqual(['waiting']);
  });

  it('does not touch a receipt that was removed', () => {
    attach('r');
    markUploaded(executor, 'r');
    removeReceipt(executor, 'r', LATER, 2000);
    markRejected(executor, 'r', 'over_quota');
    expect(stateOf('r')).toMatchObject({ upload_state: 'uploaded', last_error_code: null });
  });

  it('is forgotten when every receipt is queued again after an account merge', () => {
    attach('r');
    markUploaded(executor, 'r');
    markRejected(executor, 'r', 'over_quota');
    requeueReceiptUploads(executor);
    expect(receiptsOf(executor, 'd1')[0]).toMatchObject({
      uploadState: 'pending',
      rejection: null,
    });
    expect(uploadJobs(executor, 10).map((job) => job.id)).toEqual(['r']);
  });
});

describe('the upload states stay on the phone', () => {
  it('moves through uploading, failed and uploaded without queuing anything', () => {
    attach('r1');
    const before = pendingCount(executor);
    markUploading(executor, 'r1');
    expect(stateOf('r1')?.upload_state).toBe('uploading');
    markUploadFailed(executor, 'r1', 'storage/network');
    markUploadFailed(executor, 'r1', 'storage/unknown');
    expect(stateOf('r1')).toMatchObject({
      upload_state: 'failed',
      attempts: 2,
      last_error_code: 'storage/unknown',
    });
    expect(uploadJobs(executor, 10)[0]?.attempts).toBe(2);
    markUploaded(executor, 'r1');
    expect(stateOf('r1')).toMatchObject({
      upload_state: 'uploaded',
      attempts: 0,
      last_error_code: null,
    });
    expect(pendingCount(executor)).toBe(before);
  });

  it('does not start uploading a receipt that was removed meanwhile', () => {
    attach('r1');
    removeReceipt(executor, 'r1', LATER, 2000);
    markUploading(executor, 'r1');
    expect(stateOf('r1')?.upload_state).toBe('pending');
  });
});

describe('removalJobs (R-RCP-07)', () => {
  it('lists removed receipts that were uploaded or mid-upload, with their phone file', () => {
    attach('up');
    attach('mid');
    attach('never');
    markUploaded(executor, 'up');
    markUploading(executor, 'mid');
    for (const id of ['up', 'mid', 'never']) removeReceipt(executor, id, LATER, 2000);
    expect(removalJobs(executor, 10).map((job) => job.id)).toEqual(['mid', 'up']);
    expect(removalJobs(executor, 1)).toHaveLength(1);
  });

  it('knows a removal that arrived from the account has no file here', () => {
    attach('r1');
    markUploaded(executor, 'r1');
    removeReceipt(executor, 'r1', LATER, 2000);
    executor.run("update receipts set local_path = null where id = 'r1'");
    expect(removalJobs(executor, 10)).toEqual([{ id: 'r1', localPath: null }]);
  });

  it('stops listing a removal once it is done', () => {
    attach('r1');
    markUploaded(executor, 'r1');
    removeReceipt(executor, 'r1', LATER, 2000);
    expect(removalJobs(executor, 10)[0]?.localPath).toBe('file:///r/r1.pdf');
    markRemovalDone(executor, 'r1');
    expect(removalJobs(executor, 10)).toEqual([]);
    expect(uploadJobs(executor, 10)).toEqual([]);
    expect(stateOf('r1')).toMatchObject({ local_path: null, upload_state: 'pending' });
  });
});

describe('requeueReceiptUploads (spec 9.5)', () => {
  it('puts every live receipt with a file back in the queue and forgets old failures', () => {
    attach('up');
    attach('bad', LATER);
    attach('remote');
    markUploaded(executor, 'up');
    markUploadFailed(executor, 'bad', 'storage/network');
    executor.run(
      "update receipts set local_path = null, upload_state = 'uploaded' where id = 'remote'",
    );
    requeueReceiptUploads(executor);
    expect(uploadJobs(executor, 10).map((job) => job.id)).toEqual(['up', 'bad']);
    expect(stateOf('bad')).toMatchObject({ attempts: 0, last_error_code: null });
    expect(stateOf('remote')?.upload_state).toBe('uploaded');
  });
});

describe('setReceiptFile (R-RCP-06)', () => {
  it('records the downloaded file without queuing anything or touching the upload state', () => {
    attach('r1');
    markUploaded(executor, 'r1');
    executor.run("update receipts set local_path = null where id = 'r1'");
    const before = pendingCount(executor);
    setReceiptFile(executor, 'r1', 'file:///r/new.pdf');
    expect(stateOf('r1')).toMatchObject({
      local_path: 'file:///r/new.pdf',
      upload_state: 'uploaded',
    });
    expect(pendingCount(executor)).toBe(before);
    expect(uploadJobs(executor, 10)).toEqual([]);
  });

  it('leaves a removed receipt alone', () => {
    attach('r1');
    removeReceipt(executor, 'r1', LATER, 2000);
    setReceiptFile(executor, 'r1', 'file:///r/other.pdf');
    expect(stateOf('r1')?.local_path).toBe('file:///r/r1.pdf');
  });
});

import type { CivilDate, Hlc, Instant, NewDonation } from '@muslim-give/domain';
import { createDonation, deleteDonation } from './donations.js';
import type { SqlExecutor } from './executor.js';
import { pendingCount, takeBatch } from './outbox.js';
import { payloadFields } from './payload.js';
import { firstOpen } from './profile.js';
import {
  MAX_RECEIPTS,
  addReceipt,
  receiptCounts,
  receiptFilesOf,
  receiptsOf,
  removeReceipt,
  removeReceiptsOf,
  type NewReceipt,
} from './receipts.js';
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

const receipt = (id: string, donationId = 'd1'): NewReceipt => ({
  id,
  donationId,
  fileName: `${id}.jpg`,
  mimeType: 'image/jpeg',
  sizeBytes: 2048,
  sha256: 'a'.repeat(64),
  width: 800,
  height: 600,
  localPath: `file:///receipts/${id}.jpg`,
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
  createDonation(executor, { id: 'd1', donation: gift, now: NOW, hlc: HLC });
  createDonation(executor, { id: 'd2', donation: gift, now: NOW, hlc: HLC });
});

const attach = (id: string, donationId = 'd1'): void => {
  const added = addReceipt(executor, { receipt: receipt(id, donationId), now: NOW, hlc: HLC });
  if (!added.ok) throw new Error(added.error.code);
};

const outbox = (): { collection: string; recordId: string; op: string; payload: string }[] =>
  takeBatch(executor, LATER, 1000)
    .filter((row) => row.collection === 'receipts')
    .map((row) => ({
      collection: row.collection,
      recordId: row.recordId,
      op: row.op,
      payload: row.payload,
    }));

describe('addReceipt (R-RCP-04)', () => {
  it('saves the receipt with its local file and queues it, without the local columns', () => {
    attach('r1');
    expect(receiptsOf(executor, 'd1')).toEqual([
      {
        id: 'r1',
        donationId: 'd1',
        fileName: 'r1.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 2048,
        sha256: 'a'.repeat(64),
        width: 800,
        height: 600,
        localPath: 'file:///receipts/r1.jpg',
        uploadState: 'pending',
        rejection: null,
      },
    ]);
    const [queued] = outbox();
    expect(queued).toMatchObject({ collection: 'receipts', recordId: 'r1', op: 'upsert' });
    const payload = JSON.parse(queued?.payload ?? '{}') as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual(
      [
        '_deleted',
        '_hlc',
        'createdAt',
        'donationId',
        'fileName',
        'height',
        'id',
        'mimeType',
        'sha256',
        'sizeBytes',
        'updatedAt',
        'width',
      ].sort(),
    );
  });

  it('keeps a file with no known size in pixels', () => {
    const added = addReceipt(executor, {
      receipt: { ...receipt('r1'), width: null, height: null, mimeType: 'application/pdf' },
      now: NOW,
      hlc: HLC,
    });
    expect(added.ok).toBe(true);
    expect(receiptsOf(executor, 'd1')[0]).toMatchObject({ width: null, height: null });
  });

  it('refuses a donation that does not exist or was deleted, and queues nothing', () => {
    const before = pendingCount(executor);
    const missing = addReceipt(executor, { receipt: receipt('r1', 'nope'), now: NOW, hlc: HLC });
    expect(missing).toEqual({ ok: false, error: { code: 'receipt.donation_missing' } });
    executor.run("update donations set deleted = 1 where id = 'd2'");
    const gone = addReceipt(executor, { receipt: receipt('r2', 'd2'), now: NOW, hlc: HLC });
    expect(gone).toEqual({ ok: false, error: { code: 'receipt.donation_missing' } });
    expect(pendingCount(executor)).toBe(before);
  });

  it('refuses the eleventh receipt on a donation (R-RCP-03)', () => {
    for (let i = 0; i < MAX_RECEIPTS; i += 1) attach(`r${String(i)}`);
    const before = pendingCount(executor);
    const eleventh = addReceipt(executor, { receipt: receipt('extra'), now: NOW, hlc: HLC });
    expect(eleventh).toEqual({ ok: false, error: { code: 'receipt.too_many' } });
    expect(receiptsOf(executor, 'd1')).toHaveLength(MAX_RECEIPTS);
    expect(pendingCount(executor)).toBe(before);
  });

  it('counts only live receipts toward the limit and per donation', () => {
    for (let i = 0; i < MAX_RECEIPTS; i += 1) attach(`r${String(i)}`);
    expect(removeReceipt(executor, 'r0', LATER, 2000).ok).toBe(true);
    attach('again');
    attach('other', 'd2');
    expect(receiptsOf(executor, 'd1')).toHaveLength(MAX_RECEIPTS);
  });
});

describe('receiptsOf and receiptCounts', () => {
  it('lists oldest first and counts live receipts per donation', () => {
    attach('b');
    attach('a');
    attach('c', 'd2');
    expect(receiptsOf(executor, 'd1').map((r) => r.id)).toEqual(['a', 'b']);
    expect(receiptCounts(executor)).toEqual(
      new Map([
        ['d1', 2],
        ['d2', 1],
      ]),
    );
    expect(receiptsOf(executor, 'nope')).toEqual([]);
  });

  it('reads a receipt that was pulled from the account and has no file here yet', () => {
    executor.run(
      `insert into receipts (id, created_at, updated_at, hlc, donation_id, file_name, mime_type,
         size_bytes, sha256, upload_state)
       values ('pulled', '${NOW}', '${NOW}', '${HLC}', 'd1', 'p.pdf', 'application/pdf', 10,
         '${'b'.repeat(64)}', 'uploaded')`,
    );
    expect(receiptsOf(executor, 'd1')[0]).toMatchObject({
      id: 'pulled',
      localPath: null,
      uploadState: 'uploaded',
    });
    expect(receiptFilesOf(executor, 'd1')).toEqual([]);
  });
});

describe('removeReceipt (R-RCP-07)', () => {
  it('marks it removed, queues a delete and hands back the file path', () => {
    attach('r1');
    expect(removeReceipt(executor, 'r1', LATER, 2000)).toEqual({
      ok: true,
      value: 'file:///receipts/r1.jpg',
    });
    expect(receiptsOf(executor, 'd1')).toEqual([]);
    const deletes = outbox().filter((row) => row.op === 'delete');
    expect(deletes).toHaveLength(1);
    const payload = JSON.parse(deletes[0]?.payload ?? '{}') as Record<string, unknown>;
    expect(payload).toMatchObject({ id: 'r1', _deleted: true, updatedAt: LATER });
    expect(Object.keys(payload)).not.toContain('localPath');
    expect(Object.keys(payload)).not.toContain('uploadState');
  });

  it('hands back null for a receipt that was never downloaded on this phone', () => {
    attach('r1');
    executor.run("update receipts set local_path = null where id = 'r1'");
    expect(removeReceipt(executor, 'r1', LATER, 2000)).toEqual({ ok: true, value: null });
  });

  it('says so for a receipt that is missing or already removed', () => {
    expect(removeReceipt(executor, 'nope', LATER, 2000)).toEqual({
      ok: false,
      error: { code: 'receipt.not_found' },
    });
    attach('r1');
    removeReceipt(executor, 'r1', LATER, 2000);
    expect(removeReceipt(executor, 'r1', LATER, 3000).ok).toBe(false);
  });
});

describe('removeReceipt without a clock', () => {
  it('fails and keeps the receipt when the clock cannot advance', () => {
    attach('r1');
    executor.run('delete from device');
    expect(removeReceipt(executor, 'r1', LATER, 2000).ok).toBe(false);
    expect(receiptsOf(executor, 'd1')).toHaveLength(1);
  });
});

describe('deleting a donation takes its receipts with it (R-LOG-06)', () => {
  it('removes every receipt, queues each delete and lists the files to clean up first', () => {
    attach('r1');
    attach('r2');
    attach('keep', 'd2');
    expect(receiptFilesOf(executor, 'd1')).toEqual([
      'file:///receipts/r1.jpg',
      'file:///receipts/r2.jpg',
    ]);
    expect(deleteDonation(executor, 'd1', LATER, 2000).ok).toBe(true);
    expect(receiptsOf(executor, 'd1')).toEqual([]);
    expect(receiptsOf(executor, 'd2')).toHaveLength(1);
    expect(
      outbox()
        .filter((row) => row.op === 'delete')
        .map((row) => row.recordId)
        .sort(),
    ).toEqual(['r1', 'r2']);
  });

  it('stops and keeps the donation if a receipt cannot be marked removed', () => {
    attach('r1');
    executor.run('delete from device');
    expect(() => removeReceiptsOf(executor, 'd1', LATER, 2000)).not.toThrow();
    expect(removeReceiptsOf(executor, 'd1', LATER, 2000).ok).toBe(false);
  });
});

describe('payloadFields', () => {
  it('leaves out the clock, the flag and every column that stays on the phone', () => {
    attach('r1');
    const [raw] = executor.all("select * from receipts where id = 'r1'");
    const fields = payloadFields(raw ?? {});
    for (const name of [
      'hlc',
      'deleted',
      'localPath',
      'uploadState',
      'attempts',
      'lastErrorCode',
    ]) {
      expect(Object.keys(fields)).not.toContain(name);
    }
    expect(fields).toMatchObject({ id: 'r1', donationId: 'd1', sha256: 'a'.repeat(64) });
  });
});

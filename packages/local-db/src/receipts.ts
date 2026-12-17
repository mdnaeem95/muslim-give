import { type AppError, type Hlc, type Instant, type Result, err, ok } from '@muslim-give/domain';
import { nextHlc } from './device.js';
import type { SqlExecutor } from './executor.js';
import { recordChange } from './outbox.js';
import { payloadFields } from './payload.js';
import { REJECTED_PREFIX } from './receipt-queue.js';
import { choice, nullableText, text, whole } from './row.js';

/** R-RCP-03: at most this many receipts on one donation. */
export const MAX_RECEIPTS = 10;

/** R-RCP-03: the largest a receipt file may be, after processing. */
export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

export const UPLOAD_STATES = ['pending', 'uploading', 'uploaded', 'failed'] as const;

export type UploadState = (typeof UPLOAD_STATES)[number];

/** A receipt file already saved in the app's private storage (R-RCP-04). */
export interface NewReceipt {
  readonly id: string;
  readonly donationId: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  /** Lower-case hex SHA-256 of the saved file. */
  readonly sha256: string;
  readonly width: number | null;
  readonly height: number | null;
  /** Where the file is on this phone. */
  readonly localPath: string;
}

export interface StoredReceipt {
  readonly id: string;
  readonly donationId: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  /** Lower-case hex SHA-256 of the file, to check a download against. */
  readonly sha256: string;
  readonly width: number | null;
  readonly height: number | null;
  /** Null on a phone that has not downloaded this receipt yet (R-RCP-06). */
  readonly localPath: string | null;
  readonly uploadState: UploadState;
  /** Why the cloud refused this receipt's file (`over_quota`, `too_big`, ...), or null. */
  readonly rejection: string | null;
}

export interface AddReceiptInput {
  readonly receipt: NewReceipt;
  readonly now: Instant;
  readonly hlc: Hlc;
}

function rejectionOf(code: string | null): string | null {
  return code !== null && code.startsWith(REJECTED_PREFIX)
    ? code.slice(REJECTED_PREFIX.length)
    : null;
}

function toReceipt(raw: Record<string, number | string | null>): StoredReceipt {
  return {
    id: text(raw.id),
    donationId: text(raw.donation_id),
    fileName: text(raw.file_name),
    mimeType: text(raw.mime_type),
    sizeBytes: whole(raw.size_bytes),
    sha256: text(raw.sha256),
    width: raw.width === null ? null : whole(raw.width),
    height: raw.height === null ? null : whole(raw.height),
    localPath: nullableText(raw.local_path),
    uploadState: choice(UPLOAD_STATES, raw.upload_state),
    rejection: rejectionOf(nullableText(raw.last_error_code)),
  };
}

/** The live receipts of a donation, oldest first. */
export function receiptsOf(db: SqlExecutor, donationId: string): StoredReceipt[] {
  return db
    .all('select * from receipts where donation_id = ? and deleted = 0 order by created_at, id', [
      donationId,
    ])
    .map(toReceipt);
}

/** How many live receipts each donation has, for the "attached" marks in the log. */
export function receiptCounts(db: SqlExecutor): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const raw of db.all(
    'select donation_id, count(*) as n from receipts where deleted = 0 group by donation_id',
  )) {
    counts.set(text(raw.donation_id), whole(raw.n));
  }
  return counts;
}

/**
 * Attaches a saved file to a donation and queues the record for upload, together (spec 8.2). Refuses
 * a donation that does not exist or already has ten receipts (R-RCP-03). The file's own upload to
 * Cloud Storage is separate and comes from the upload queue.
 */
export function addReceipt(db: SqlExecutor, input: AddReceiptInput): Result<void, AppError> {
  const { receipt } = input;
  return db.transaction(() => {
    const [donation] = db.all('select 1 as live from donations where id = ? and deleted = 0', [
      receipt.donationId,
    ]);
    if (donation === undefined) return err({ code: 'receipt.donation_missing' });
    const attached = db.all('select id from receipts where donation_id = ? and deleted = 0', [
      receipt.donationId,
    ]);
    if (attached.length >= MAX_RECEIPTS) return err({ code: 'receipt.too_many' });
    const fields = {
      id: receipt.id,
      createdAt: input.now,
      updatedAt: input.now,
      donationId: receipt.donationId,
      fileName: receipt.fileName,
      mimeType: receipt.mimeType,
      sizeBytes: receipt.sizeBytes,
      sha256: receipt.sha256,
      width: receipt.width,
      height: receipt.height,
    };
    recordChange(
      db,
      {
        collection: 'receipts',
        recordId: receipt.id,
        op: 'upsert',
        hlc: input.hlc,
        payload: { ...fields, _hlc: input.hlc, _deleted: false },
      },
      () => {
        db.run(
          `insert into receipts (id, created_at, updated_at, hlc, donation_id, file_name, mime_type,
             size_bytes, sha256, width, height, local_path)
           values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            receipt.id,
            input.now,
            input.now,
            input.hlc,
            receipt.donationId,
            receipt.fileName,
            receipt.mimeType,
            receipt.sizeBytes,
            receipt.sha256,
            receipt.width,
            receipt.height,
            receipt.localPath,
          ],
        );
      },
    );
    return ok(undefined);
  });
}

/** Marks one live receipt as removed and queues that for upload. */
function tombstone(
  db: SqlExecutor,
  raw: Record<string, number | string | null>,
  now: Instant,
  wallMillis: number,
): Result<void, AppError> {
  const hlc = nextHlc(db, wallMillis);
  if (!hlc.ok) return hlc;
  const id = text(raw.id);
  recordChange(
    db,
    {
      collection: 'receipts',
      recordId: id,
      op: 'delete',
      hlc: hlc.value,
      payload: { ...payloadFields(raw), updatedAt: now, _hlc: hlc.value, _deleted: true },
    },
    () => {
      db.run('update receipts set deleted = 1, updated_at = ?, hlc = ? where id = ?', [
        now,
        hlc.value,
        id,
      ]);
    },
  );
  return ok(undefined);
}

/**
 * R-RCP-07: removes one receipt. Returns the path of its file on this phone (or null when it was
 * never downloaded here) so the caller can delete the file once the record is safely marked.
 */
export function removeReceipt(
  db: SqlExecutor,
  id: string,
  now: Instant,
  wallMillis: number,
): Result<string | null, AppError> {
  return db.transaction(() => {
    const [raw] = db.all('select * from receipts where id = ? and deleted = 0', [id]);
    if (raw === undefined) return err({ code: 'receipt.not_found' });
    const removed = tombstone(db, raw, now, wallMillis);
    return removed.ok ? ok(nullableText(raw.local_path)) : removed;
  });
}

/** The paths of a donation's receipt files on this phone, read before the donation is deleted (R-LOG-06). */
export function receiptFilesOf(db: SqlExecutor, donationId: string): string[] {
  return receiptsOf(db, donationId).flatMap((receipt) =>
    receipt.localPath === null ? [] : [receipt.localPath],
  );
}

/** R-LOG-06 and R-RCP-07: marks every live receipt of a donation as removed. Call inside the donation's delete. */
export function removeReceiptsOf(
  db: SqlExecutor,
  donationId: string,
  now: Instant,
  wallMillis: number,
): Result<void, AppError> {
  for (const raw of db.all('select * from receipts where donation_id = ? and deleted = 0', [
    donationId,
  ])) {
    const removed = tombstone(db, raw, now, wallMillis);
    if (!removed.ok) return removed;
  }
  return ok(undefined);
}

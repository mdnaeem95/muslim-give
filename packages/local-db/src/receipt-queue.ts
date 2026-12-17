import type { SqlExecutor } from './executor.js';
import { nullableText, text, whole } from './row.js';

/** A receipt whose file still has to reach Cloud Storage (R-RCP-04). */
export interface UploadJob {
  readonly id: string;
  readonly localPath: string;
  readonly mimeType: string;
  /** How many tries have failed so far; the back-off grows with it. */
  readonly attempts: number;
}

/** A removed receipt whose cloud copy, and any file left on this phone, still has to go (R-RCP-07). */
export interface RemovalJob {
  readonly id: string;
  readonly localPath: string | null;
}

/**
 * Receipts with a file on this phone that is not in the cloud yet: live, not `uploaded`. A receipt
 * left `uploading` by a closed app is tried again like any other. One the cloud refused (see
 * `markRejected`) is not tried again: the same file would be refused again.
 */
export function uploadJobs(db: SqlExecutor, limit: number): UploadJob[] {
  return db
    .all(
      `select id, local_path, mime_type, attempts from receipts
       where deleted = 0 and local_path is not null and upload_state <> 'uploaded'
         and (last_error_code is null or last_error_code not like 'rejected/%')
       order by created_at, id limit ?`,
      [limit],
    )
    .map((raw) => ({
      id: text(raw.id),
      localPath: text(raw.local_path),
      mimeType: text(raw.mime_type),
      attempts: whole(raw.attempts),
    }));
}

/**
 * Removed receipts that may have a cloud copy: those that were `uploaded`, or were mid-upload when
 * they were removed. A removal that is done is marked `pending` with no local file, which no queue
 * reads again (an uploaded removal row is only ever read here). One that never started uploading
 * has nothing in the cloud and is not listed.
 */
export function removalJobs(db: SqlExecutor, limit: number): RemovalJob[] {
  return db
    .all(
      `select id, local_path from receipts
       where deleted = 1 and upload_state in ('uploaded', 'uploading')
       order by updated_at, id limit ?`,
      [limit],
    )
    .map((raw) => ({ id: text(raw.id), localPath: nullableText(raw.local_path) }));
}

/** The upload state is phone-only: none of these writes touch the clock or the outbox. */
export function markUploading(db: SqlExecutor, id: string): void {
  db.run("update receipts set upload_state = 'uploading' where id = ? and deleted = 0", [id]);
}

export function markUploaded(db: SqlExecutor, id: string): void {
  db.run(
    "update receipts set upload_state = 'uploaded', attempts = 0, last_error_code = null where id = ?",
    [id],
  );
}

/** Prefix of `last_error_code` for a file the cloud refused after receiving it. */
export const REJECTED_PREFIX = 'rejected/';

/**
 * The server deleted an uploaded file (too big, wrong type, or the user's 500 MB is used up). The
 * receipt stays on this phone but is no longer in the cloud, and its reason is kept for the screen.
 * Only a receipt this phone believes is `uploaded` changes, so reading the same record again does
 * nothing. Phone-only, like the rest of the upload state.
 */
export function markRejected(db: SqlExecutor, id: string, reason: string): void {
  db.run(
    "update receipts set upload_state = 'failed', last_error_code = ? where id = ? and deleted = 0 and upload_state = 'uploaded'",
    [`${REJECTED_PREFIX}${reason}`, id],
  );
}

/** Counts a failed try. The error is a code, never a message (spec 13). */
export function markUploadFailed(db: SqlExecutor, id: string, code: string): void {
  db.run(
    "update receipts set upload_state = 'failed', attempts = attempts + 1, last_error_code = ? where id = ?",
    [code, id],
  );
}

/** The cloud copy is gone and the phone's file was deleted: nothing is left to do for this row. */
export function markRemovalDone(db: SqlExecutor, id: string): void {
  db.run(
    "update receipts set upload_state = 'pending', local_path = null, attempts = 0, last_error_code = null where id = ?",
    [id],
  );
}

/**
 * After the user changed (a merge, spec 9.5), files uploaded under the old user are gone with it
 * (`deleteGuest`), so every receipt with a file on this phone goes back in the queue.
 */
export function requeueReceiptUploads(db: SqlExecutor): void {
  db.run(
    `update receipts set upload_state = 'pending', attempts = 0, last_error_code = null
     where deleted = 0 and local_path is not null`,
  );
}

/**
 * R-RCP-06: a receipt that arrived from the account now has its file on this phone. Phone-only,
 * like the upload state: nothing is queued. A receipt removed meanwhile is left as it is.
 */
export function setReceiptFile(db: SqlExecutor, id: string, localPath: string): void {
  db.run('update receipts set local_path = ? where id = ? and deleted = 0', [localPath, id]);
}

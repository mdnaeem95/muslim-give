import type { SqlExecutor, SqlValue } from './executor.js';
import { toDonation, type StoredDonation } from './donations.js';
import { nullableText, text, whole } from './row.js';
import { PULL_ORDER } from './sync-pull.js';

/** A donation with what the export adds: whether it came from monthly giving or an Eid plan, and its receipts. */
export interface ExportDonation extends StoredDonation {
  readonly monthly: boolean;
  readonly eidPlan: boolean;
  /** How many live receipts are attached. */
  readonly receipts: number;
}

/** Every live donation, oldest first, for "Export my data" (spec 10.13). Nothing is uploaded. */
export function exportDonations(db: SqlExecutor): ExportDonation[] {
  return db
    .all(
      `select d.*,
         (select count(*) from receipts r where r.donation_id = d.id and r.deleted = 0) as receipt_count
       from donations d where d.deleted = 0
       order by d.date asc, d.created_at asc, d.id asc`,
    )
    .map((raw) => ({
      ...toDonation(raw),
      monthly: raw.recurring_rule_id !== null,
      eidPlan: raw.eid_plan_id !== null,
      receipts: whole(raw.receipt_count),
    }));
}

/** One table as "Export everything" writes it (spec 10.13, R-EXP-04). */
export interface ExportTable {
  /** The table's name, which is also the name of its files. */
  readonly name: string;
  readonly columns: readonly string[];
  /** Live rows, oldest first, each holding only `columns`. */
  readonly rows: readonly Record<string, SqlValue>[];
}

/** Sync and device bookkeeping that is not the person's data, so it is left out of the export. */
const HIDDEN_COLUMNS = new Set([
  'hlc',
  'deleted',
  'local_path',
  'upload_state',
  'attempts',
  'last_error_code',
]);

/**
 * Every synced table with its live rows and the columns that hold the person's data (R-EXP-04).
 * Deleted rows, clocks and upload bookkeeping are left out. Tables without rows still have their
 * columns, so the files have headers.
 */
export function exportTables(db: SqlExecutor): ExportTable[] {
  return PULL_ORDER.map((name) => {
    const columns = db
      .all(`pragma table_info(${name})`)
      .map((column) => text(column.name))
      .filter((column) => !HIDDEN_COLUMNS.has(column));
    // Quoted, because a column can be called like a keyword (`group` in `eid_people`).
    const names = columns.map((column) => `"${column}"`).join(', ');
    const rows = db.all(`select ${names} from ${name} where deleted = 0 order by created_at, id`);
    return { name, columns, rows };
  });
}

/** A live receipt that "Export everything" puts in the ZIP. */
export interface ExportReceipt {
  readonly id: string;
  readonly donationId: string;
  /** The date of the donation it belongs to. */
  readonly donationDate: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly sha256: string;
  /** Null on a phone that has not downloaded this receipt yet. */
  readonly localPath: string | null;
}

/** Every live receipt of a live donation, in date order, for the ZIP (R-EXP-04). */
export function exportReceipts(db: SqlExecutor): ExportReceipt[] {
  return db
    .all(
      `select r.id, r.donation_id, d.date as donation_date, r.file_name, r.mime_type, r.sha256,
         r.local_path
       from receipts r join donations d on d.id = r.donation_id
       where r.deleted = 0 and d.deleted = 0
       order by d.date asc, r.created_at asc, r.id asc`,
    )
    .map((raw) => ({
      id: text(raw.id),
      donationId: text(raw.donation_id),
      donationDate: text(raw.donation_date),
      fileName: text(raw.file_name),
      mimeType: text(raw.mime_type),
      sha256: text(raw.sha256),
      localPath: nullableText(raw.local_path),
    }));
}

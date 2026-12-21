import type { Hlc } from '@muslim-give/domain';
import type { SqlValue } from './executor.js';

/** `created_at` becomes `createdAt`: the camelCase name of a SQLite column. */
const fieldOf = (column: string): string =>
  column.replaceAll(/_([a-z])/g, (_match, letter: string) => letter.toUpperCase());

/** `amountMinor` becomes `amount_minor`: the SQLite column for a camelCase field. */
export const columnOf = (field: string): string =>
  field.replaceAll(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/**
 * Columns that never leave the phone: the internal clock and flag, and a receipt's local file path
 * and upload bookkeeping (spec 7.2, 10.11). Firestore's rules refuse any field outside the record's
 * own key list, so sending one would reject the whole receipt.
 */
const NOT_UPLOADED = new Set([
  'hlc',
  'deleted',
  'local_path',
  'upload_state',
  'attempts',
  'last_error_code',
  'live_donation_id',
]);

/** A stored row as the upload payload's fields: camelCase, without the columns that stay on the phone. */
export function payloadFields(raw: Record<string, SqlValue>): Record<string, SqlValue> {
  const fields: Record<string, SqlValue> = {};
  for (const [column, value] of Object.entries(raw)) {
    if (!NOT_UPLOADED.has(column)) fields[fieldOf(column)] = value;
  }
  return fields;
}

/** The upload payload of a row: its fields plus `_hlc` and `_deleted` (spec 7.2). */
export function uploadPayload(
  fields: Record<string, SqlValue>,
  hlc: Hlc,
  deleted: boolean,
): Record<string, unknown> {
  return { ...fields, _hlc: hlc, _deleted: deleted };
}

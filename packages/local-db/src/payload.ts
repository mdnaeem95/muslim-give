import type { SqlValue } from './executor.js';

/** `created_at` becomes `createdAt`: the camelCase name of a SQLite column. */
const fieldOf = (column: string): string =>
  column.replaceAll(/_([a-z])/g, (_match, letter: string) => letter.toUpperCase());

/** `amountMinor` becomes `amount_minor`: the SQLite column for a camelCase field. */
export const columnOf = (field: string): string =>
  field.replaceAll(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** A stored row as the upload payload's fields: camelCase, without the internal clock and flag. */
export function payloadFields(raw: Record<string, SqlValue>): Record<string, SqlValue> {
  const fields: Record<string, SqlValue> = {};
  for (const [column, value] of Object.entries(raw)) {
    if (column !== 'hlc' && column !== 'deleted') fields[fieldOf(column)] = value;
  }
  return fields;
}

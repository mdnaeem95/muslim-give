import type { SqlValue } from './executor.js';

/** Typed readers for rows that come back from SQLite as plain values. A wrong type means a corrupt row. */
export const text = (value: SqlValue | undefined): string => {
  if (typeof value !== 'string') throw new Error('row.corrupt');
  return value;
};

export const whole = (value: SqlValue | undefined): number => {
  if (typeof value !== 'number') throw new Error('row.corrupt');
  return value;
};

export const nullableText = (value: SqlValue | undefined): string | null =>
  value === null ? null : text(value);

/** The value, if it is one of the allowed codes. */
export function choice<T extends string>(allowed: readonly T[], value: SqlValue | undefined): T {
  const found = allowed.find((code) => code === value);
  if (found === undefined) throw new Error('row.corrupt');
  return found;
}

export const nullableChoice = <T extends string>(
  allowed: readonly T[],
  value: SqlValue | undefined,
): T | null => (value === null ? null : choice(allowed, value));

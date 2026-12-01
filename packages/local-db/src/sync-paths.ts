import { REMOTE_BOOLEAN_FIELDS } from '@muslim-give/domain';

/** Local table name → Firestore collection under `users/{uid}` (spec 7.6). */
const COLLECTIONS = new Map<string, string>([
  ['donations', 'donations'],
  ['receipts', 'receipts'],
  ['recurring_rules', 'recurringRules'],
  ['recurring_occurrences', 'recurringOccurrences'],
  ['reminders', 'reminders'],
  ['eid_plans', 'eidPlans'],
  ['eid_people', 'eidPeople'],
  ['eid_packet_groups', 'eidPacketGroups'],
]);

/** The three one-row tables live together under `singletons/` (spec 7.6). */
const SINGLETONS = new Map<string, string>([
  ['profile', 'profile'],
  ['budget', 'budget'],
  ['prompt_state', 'promptState'],
]);

/**
 * Where a record lives in Firestore, as path segments below `users/{uid}`, or null for a collection
 * the cloud does not know (a bug; the push parks such a row instead of guessing a path).
 */
export function remotePath(collection: string, recordId: string): readonly string[] | null {
  const single = SINGLETONS.get(collection);
  if (single !== undefined) return ['singletons', single];
  const name = COLLECTIONS.get(collection);
  return name === undefined ? null : [name, recordId];
}

const FLAGS = new Map<string, readonly string[]>(Object.entries(REMOTE_BOOLEAN_FIELDS));

/**
 * The record as Firestore stores it: the 0/1 columns become true/false, which is what the rules
 * demand. Everything else is passed through unchanged.
 */
export function remoteFields(
  collection: string,
  payload: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const names = FLAGS.get(collection);
  if (names === undefined) return payload;
  const fields: Record<string, unknown> = { ...payload };
  for (const name of names) {
    if (name in fields) fields[name] = fields[name] === 1 || fields[name] === true;
  }
  return fields;
}

/**
 * Where a table is read from when pulling: the Firestore collection to query, or, for the three
 * one-row tables, the document under `singletons/` to read directly. Null for an unknown table.
 */
export function remoteTable(
  collection: string,
): { readonly name: string; readonly single: boolean } | null {
  const single = SINGLETONS.get(collection);
  if (single !== undefined) return { name: single, single: true };
  const name = COLLECTIONS.get(collection);
  return name === undefined ? null : { name, single: false };
}

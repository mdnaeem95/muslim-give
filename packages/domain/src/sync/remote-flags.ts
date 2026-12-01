/**
 * Fields SQLite keeps as 0 or 1 but Firestore stores, and its security rules require, as true or
 * false (spec 7.6). Keyed by local table name; `firebase/test/drift.test.ts` keeps this list equal
 * to the `flag(...)` checks in `firestore.rules`.
 */
export const REMOTE_BOOLEAN_FIELDS: Readonly<Record<string, readonly string[]>> = {
  recurring_rules: ['backfillDecided'],
  profile: ['fridayReminder', 'welcomeSeen'],
};

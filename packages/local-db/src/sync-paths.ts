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

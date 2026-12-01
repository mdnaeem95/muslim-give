import { remotePath } from './sync-paths.js';

describe('remotePath (spec 7.6)', () => {
  it('puts each collection under its camelCase name, keyed by record ID', () => {
    expect(remotePath('donations', 'don_1')).toEqual(['donations', 'don_1']);
    expect(remotePath('receipts', 'r1')).toEqual(['receipts', 'r1']);
    expect(remotePath('recurring_rules', 'rule_1')).toEqual(['recurringRules', 'rule_1']);
    expect(remotePath('recurring_occurrences', 'occ_1')).toEqual(['recurringOccurrences', 'occ_1']);
    expect(remotePath('reminders', 'rem_1')).toEqual(['reminders', 'rem_1']);
    expect(remotePath('eid_plans', 'p1')).toEqual(['eidPlans', 'p1']);
    expect(remotePath('eid_people', 'e1')).toEqual(['eidPeople', 'e1']);
    expect(remotePath('eid_packet_groups', 'g1')).toEqual(['eidPacketGroups', 'g1']);
  });

  it('keeps the one-row tables under singletons, whatever ID was passed', () => {
    expect(remotePath('profile', 'profile')).toEqual(['singletons', 'profile']);
    expect(remotePath('budget', 'budget')).toEqual(['singletons', 'budget']);
    expect(remotePath('prompt_state', 'prompt_state')).toEqual(['singletons', 'promptState']);
  });

  it('knows nothing of other names', () => {
    expect(remotePath('mystery', 'x')).toBeNull();
    expect(remotePath('constructor', 'x')).toBeNull();
  });
});

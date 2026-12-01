import { remoteFields, remotePath, remoteTable } from './sync-paths.js';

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

describe('remoteFields (the rules want true and false, SQLite keeps 0 and 1)', () => {
  it('turns the profile flags into booleans and leaves other fields alone', () => {
    expect(
      remoteFields('profile', { name: 'Aisha', fridayReminder: 0, welcomeSeen: 1, hijriAdjust: 1 }),
    ).toEqual({ name: 'Aisha', fridayReminder: false, welcomeSeen: true, hijriAdjust: 1 });
  });

  it('handles the monthly rule flag, a flag that is already a boolean and a missing flag', () => {
    expect(remoteFields('recurring_rules', { id: 'r', backfillDecided: 1 })).toEqual({
      id: 'r',
      backfillDecided: true,
    });
    expect(remoteFields('recurring_rules', { backfillDecided: true })).toEqual({
      backfillDecided: true,
    });
    expect(remoteFields('profile', { name: 'x' })).toEqual({ name: 'x' });
  });

  it('does not touch a collection without flags', () => {
    const payload = { id: 'd', amountMinor: 1 };
    expect(remoteFields('donations', payload)).toBe(payload);
  });
});

describe('remoteTable (what the pull reads)', () => {
  it('names the collection to query, or the singleton to read', () => {
    expect(remoteTable('recurring_rules')).toEqual({ name: 'recurringRules', single: false });
    expect(remoteTable('donations')).toEqual({ name: 'donations', single: false });
    expect(remoteTable('prompt_state')).toEqual({ name: 'promptState', single: true });
    expect(remoteTable('profile')).toEqual({ name: 'profile', single: true });
  });

  it('knows nothing of other names', () => {
    expect(remoteTable('mystery')).toBeNull();
  });
});

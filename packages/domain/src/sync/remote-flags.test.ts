import { REMOTE_BOOLEAN_FIELDS } from './remote-flags.js';

describe('REMOTE_BOOLEAN_FIELDS (spec 7.6)', () => {
  it('names the 0/1 columns the rules require as true/false, by table', () => {
    expect(REMOTE_BOOLEAN_FIELDS).toEqual({
      recurring_rules: ['backfillDecided'],
      profile: ['fridayReminder', 'welcomeSeen'],
    });
  });
});

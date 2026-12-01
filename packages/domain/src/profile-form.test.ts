import { NAME_MAX, checkName } from './profile-form.js';

describe('spec 10.12 profile name', () => {
  it('keeps a name as typed, without the spaces around it', () => {
    const result = checkName('  Isa ');
    expect(result.ok ? result.value : null).toBe('Isa');
  });

  it('accepts no name at all', () => {
    const result = checkName('   ');
    expect(result.ok ? result.value : null).toBe('');
  });

  it('accepts exactly 30 characters and refuses 31', () => {
    expect(checkName('a'.repeat(NAME_MAX)).ok).toBe(true);
    const result = checkName('a'.repeat(NAME_MAX + 1));
    expect(result.ok ? '' : result.error.code).toBe('profile.name_too_long');
  });
});

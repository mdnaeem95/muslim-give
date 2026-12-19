import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (relative: string): string =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

/** The `NAME=value` lines of a functions env file; blank lines and comments are skipped. */
function parseEnv(name: string): Readonly<Record<string, string>> {
  const values: Record<string, string> = {};
  for (const line of read(`../${name}`).split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const equals = trimmed.indexOf('=');
    values[trimmed.slice(0, equals)] = trimmed.slice(equals + 1);
  }
  return values;
}

const APPLE_SETTINGS = [
  'APPLE_ANDROID_PACKAGE',
  'APPLE_APP_ID',
  'APPLE_KEY_ID',
  'APPLE_SERVICES_ID',
  'APPLE_TEAM_ID',
];

describe('functions env files (spec 9.4, 12.1)', () => {
  const staging = parseEnv('.env.staging');
  const prod = parseEnv('.env.prod');

  it('are not ignored by Git: a missing file deploys the functions with no Apple settings', () => {
    const ignore = read('../../.gitignore').split('\n');
    expect(ignore).toContain('!functions/.env.staging');
    expect(ignore).toContain('!functions/.env.prod');
  });

  it('give each project every Apple setting the functions read', () => {
    for (const settings of [staging, prod]) {
      const names = Object.keys(settings).filter((name) => name !== 'ENFORCE_APP_CHECK');
      expect(names.sort()).toEqual(APPLE_SETTINGS);
      for (const name of APPLE_SETTINGS) expect(settings[name]).toMatch(/^\S+$/);
    }
  });

  it('name the staging app and Services ID in staging, which does not enforce App Check', () => {
    expect(staging.APPLE_APP_ID).toBe('sg.muslimgive.app.staging');
    expect(staging.APPLE_SERVICES_ID).toBe('sg.muslimgive.app.staging.signin');
    expect(staging.APPLE_ANDROID_PACKAGE).toBe('sg.muslimgive.app.staging');
    expect(staging.ENFORCE_APP_CHECK).toBe('false');
  });

  it('name the production app and Services ID in production, which enforces App Check', () => {
    expect(prod.APPLE_TEAM_ID).toBe('RF3P52KUZA');
    expect(prod.APPLE_APP_ID).toBe('sg.muslimgive.app');
    expect(prod.APPLE_SERVICES_ID).toBe('sg.muslimgive.app.signin');
    expect(prod.APPLE_ANDROID_PACKAGE).toBe('sg.muslimgive.app');
    expect(prod.ENFORCE_APP_CHECK).toBeUndefined();
  });

  it('use a key of its own in production, not staging’s', () => {
    expect(prod.APPLE_KEY_ID).not.toBe(staging.APPLE_KEY_ID);
  });
});

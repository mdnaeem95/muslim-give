import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRIVACY_POLICY_URL } from './legal';

const read = (relative: string): string => readFileSync(join(process.cwd(), relative), 'utf8');
const WORDS = JSON.parse(read('src/i18n/en.json')) as Record<string, string>;
const PAGE = join(
  process.cwd(),
  '..',
  '..',
  'firebase',
  'hosting',
  'public',
  'privacy',
  'index.html',
);

describe('the privacy policy link (spec 14.2)', () => {
  it("points at the live policy page on the app's own domain, over https", () => {
    expect(PRIVACY_POLICY_URL).toBe('https://muslimgive.app/privacy');
  });

  it('is a page the website really serves', () => {
    expect(existsSync(PAGE)).toBe(true);
    expect(readFileSync(PAGE, 'utf8')).toContain('<h1>');
  });

  it('has its wording in the copy file, and the Welcome line says what the policy says', () => {
    for (const key of [
      'privacy.title',
      'privacy.hint',
      'privacy.link',
      'privacy.openFailed',
      'welcome.privacy',
    ]) {
      expect(typeof WORDS[key]).toBe('string');
    }
    // The policy states that data is not sold and not used for advertising (spec 14.2).
    expect(WORDS['welcome.privacy']).toMatch(/never sell/u);
    expect(readFileSync(PAGE, 'utf8')).toMatch(/do not sell your data/u);
  });
});

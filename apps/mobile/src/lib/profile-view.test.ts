import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CopyKey } from './log-view';
import { homeChangeMessage, homeFor, welcomeToast } from './profile-view';

const catalog = JSON.parse(
  readFileSync(join(process.cwd(), 'src', 'i18n', 'en.json'), 'utf8'),
) as Record<string, string>;

describe('welcomeToast (spec 10.12)', () => {
  it('greets by name first', () => {
    expect(welcomeToast('Isa', 'married')).toEqual({
      key: 'welcome.toast.name',
      params: { name: 'Isa' },
    });
  });

  it('says "All set" when only marital status was given', () => {
    expect(welcomeToast('', 'single')).toEqual({ key: 'welcome.toast.done' });
  });

  it('reminds the person that Profile is there when nothing was given', () => {
    expect(welcomeToast('', null)).toEqual({ key: 'welcome.toast.skipped' });
  });
});

describe('homeFor', () => {
  it('pairs a country with its own currency', () => {
    expect(homeFor('MY')).toEqual({ homeCountryCode: 'MY', homeCurrency: 'MYR' });
  });

  it('is null for an unknown country', () => {
    expect(homeFor('ZZ')).toBeNull();
  });
});

describe('Welcome copy (spec 10.12)', () => {
  it('has the three toasts, worded as the spec gives them', () => {
    expect(catalog[welcomeToast('Isa', null).key]).toBe('Salam, {name}!');
    expect(catalog[welcomeToast('', 'single').key]).toBe('All set');
    expect(catalog[welcomeToast('', null).key]).toBe('You can fill this in any time under Profile');
  });
});

describe('homeChangeMessage (R-CTY-03)', () => {
  const tell = (key: CopyKey, params?: Readonly<Record<string, string | number>>): string =>
    (catalog[key] ?? `MISSING ${key}`).replace(/\{(\w+)\}/g, (_m, name: string) =>
      String(params?.[name] ?? `{${name}}`),
    );

  it('says new donations will be in the new currency', () => {
    expect(homeChangeMessage('country', 'SAR', null, tell)).toBe(
      'Country updated. New donations will be in SAR.',
    );
    expect(homeChangeMessage('currency', 'MYR', 'MYR', tell)).toBe(
      'Currency updated. New donations will be in MYR.',
    );
  });

  it('adds the budget reminder when the budget is in another currency', () => {
    expect(homeChangeMessage('country', 'SAR', 'SGD', tell)).toBe(
      'Country updated. New donations will be in SAR. Please check your monthly budget is in SAR too.',
    );
  });
});

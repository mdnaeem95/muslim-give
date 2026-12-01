import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { monthlyAddedMessage } from './monthly-view';

const catalog = JSON.parse(
  readFileSync(join(process.cwd(), 'src', 'i18n', 'en.json'), 'utf8'),
) as Record<string, string>;
const tell = (key: string, params?: Readonly<Record<string, string | number>>): string =>
  (catalog[key] ?? `MISSING ${key}`).replace(/\{(\w+)\}/g, (_, name: string) =>
    String(params?.[name]),
  );

describe('R-REC-04 the toast after automatic months are added', () => {
  it('says nothing when no month was added', () => {
    expect(monthlyAddedMessage(0, tell)).toBeNull();
  });

  it('says one monthly donation was added', () => {
    expect(monthlyAddedMessage(1, tell)).toBe('1 monthly donation added to your log automatically');
  });

  it('counts several', () => {
    expect(monthlyAddedMessage(3, tell)).toBe(
      '3 monthly donations added to your log automatically',
    );
  });
});

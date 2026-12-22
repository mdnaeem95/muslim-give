import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (path: string): string =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

/**
 * The functions are deployed on their own and cannot import the domain package, so the Umm al-Qura
 * table the official-dates guard measures against is a copy. This keeps the two the same.
 */
describe('the calendar table used by the official-dates functions (spec 10.9)', () => {
  it('is the same file as the domain package has', () => {
    const domain = read('../../packages/domain/src/hijri/umalqura-data.ts');
    const functions = read('../../functions/src/umalqura-data.ts');
    expect(functions).toBe(domain);
    expect(domain).toContain('UMALQURA_MONTH_LENGTHS');
  });
});

describe('official dates in the rules', () => {
  it('keeps drafts, history and audit closed to clients, and says so', () => {
    const rules = read('../firestore.rules');
    expect(rules).toContain('officialDrafts, officialHistory');
    expect(rules).not.toMatch(/match \/officialDrafts/u);
    expect(rules).not.toMatch(/match \/officialHistory/u);
  });
});

describe('the staff console page', () => {
  it('has every element its script looks for, and no id twice', () => {
    const script = read('../web/src/staff-page.ts');
    const html = read('../hosting/public/staff/index.html');
    const wanted = [...script.matchAll(/required\('([a-z-]+)'/gu)].map((m) => m[1] ?? '');
    const present = [...html.matchAll(/ id="([a-z-]+)"/gu)].map((m) => m[1] ?? '');
    expect(wanted.length).toBeGreaterThan(30);
    for (const id of wanted) expect(present).toContain(id);
    expect(new Set(present).size).toBe(present.length);
  });
});

describe('the ids of the lists that ship in the app (spec 12.6)', () => {
  it('are the same in the functions as in the bundled lists the console loads', () => {
    const bundled = JSON.parse(read('../hosting/public/staff/bundled-lists.json')) as Record<
      string,
      { items: { id: string }[] }
    >;
    const expected = Object.entries(bundled).flatMap(([listId, list]) => [
      listId,
      ...list.items.map((item) => item.id),
    ]);
    const source = read('../../functions/src/bundled-item-ids.ts');
    const found = [...source.matchAll(/^\s*'([^']+)':? ?\[?,?$/gmu)].map((m) => m[1]);
    expect(expected.length).toBeGreaterThan(80);
    expect(found).toEqual(expected);
  });
});

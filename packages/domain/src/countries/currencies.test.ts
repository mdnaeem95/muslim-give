import { exponentOf } from '../money/money.js';
import { COUNTRIES, foldForSearch } from './countries.js';
import {
  COMMON_CURRENCY_CODES,
  CURRENCIES,
  currencyListSections,
  searchCurrencies,
} from './currencies.js';

const codes = (currencies: readonly { code: string }[]) => currencies.map((c) => c.code);

describe('R-CTY-01 currency data', () => {
  it('lists every currency a country defaults to, once, by code', () => {
    const listed = codes(CURRENCIES);
    expect(new Set(listed)).toEqual(new Set(COUNTRIES.map((country) => country.currency)));
    expect(new Set(listed).size).toBe(listed.length);
    expect([...listed].sort()).toEqual(listed);
    for (const currency of CURRENCIES) {
      expect(currency.code).toMatch(/^[A-Z]{3}$/);
      expect(currency.name.trim()).not.toBe('');
    }
  });

  it('knows how many decimals every listed currency has', () => {
    for (const currency of CURRENCIES) {
      expect(exponentOf(currency.code)).toBeGreaterThanOrEqual(0);
    }
  });

  it('folds every currency name to plain letters, so search can find it', () => {
    for (const currency of CURRENCIES) {
      expect(foldForSearch(currency.name)).toMatch(/^[a-z &().,'-]+$/);
    }
  });

  it('keeps the Common group to currencies that are in the list', () => {
    const listed = new Set(codes(CURRENCIES));
    expect(COMMON_CURRENCY_CODES.every((code) => listed.has(code))).toBe(true);
    expect(COMMON_CURRENCY_CODES).toEqual(['SGD', 'MYR', 'IDR', 'BND', 'SAR', 'USD', 'EUR', 'GBP']);
  });
});

describe('R-CTY-01 searchCurrencies', () => {
  it('matches a code by its start, in any case', () => {
    expect(codes(searchCurrencies('sg'))).toContain('SGD');
    expect(codes(searchCurrencies('SGD'))[0]).toBe('SGD');
    expect(codes(searchCurrencies('xyz'))).toEqual([]);
  });

  it('matches a name by its start, then by what it contains', () => {
    const result = codes(searchCurrencies('ringgit'));
    expect(result).toEqual(['MYR']);
    const dollars = codes(searchCurrencies('dollar'));
    expect(dollars).toContain('SGD');
    expect(dollars).toContain('USD');
  });

  it('puts starts before contains', () => {
    const result = searchCurrencies('an');
    const startsWith = (c: { code: string; name: string }) =>
      c.code.toLowerCase().startsWith('an') || foldForSearch(c.name).startsWith('an');
    const firstInside = result.findIndex((c) => !startsWith(c));
    expect(firstInside).toBeGreaterThan(0);
    expect(result.slice(0, firstInside).every(startsWith)).toBe(true);
    expect(result.slice(firstInside).some(startsWith)).toBe(false);
  });

  it('ignores accents, case and surrounding spaces', () => {
    expect(codes(searchCurrencies('  ALBANIAN LEKE '))).toEqual(['ALL']);
    expect(codes(searchCurrencies('lekë'))).toEqual(['ALL']);
    expect(codes(searchCurrencies('paanga'))).toEqual(['TOP']);
  });

  it('matches everything for an empty search', () => {
    expect(searchCurrencies('')).toHaveLength(CURRENCIES.length);
    expect(searchCurrencies('   ')).toHaveLength(CURRENCIES.length);
  });
});

describe('R-CTY-01 currencyListSections', () => {
  it('shows the Common group first, then every other currency, with nothing typed', () => {
    const sections = currencyListSections('');
    expect(sections.map((section) => section.id)).toEqual(['common', 'all']);
    expect(codes(sections[0]?.currencies ?? [])).toEqual([...COMMON_CURRENCY_CODES]);
    const rest = sections[1]?.currencies ?? [];
    expect(rest.some((currency) => COMMON_CURRENCY_CODES.includes(currency.code))).toBe(false);
    expect(COMMON_CURRENCY_CODES.length + rest.length).toBe(CURRENCIES.length);
  });

  it('shows one list of matches once something is typed', () => {
    const sections = currencyListSections('euro');
    expect(sections.map((section) => section.id)).toEqual(['results']);
    expect(codes(sections[0]?.currencies ?? [])).toContain('EUR');
  });

  it('gives no sections when nothing matches', () => {
    expect(currencyListSections('zzzz')).toEqual([]);
  });
});

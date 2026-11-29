import { foldForSearch } from './countries.js';
import { CURRENCY_NAMES } from './currency-names.js';

/** A currency the currency picker offers: ISO 4217 code and its English name. */
export interface Currency {
  readonly code: string;
  readonly name: string;
}

/**
 * The "Common" group of the currency picker, in the order the prototype lists them (spec 10.1:
 * "Common currencies first"): Singapore, Malaysia, Indonesia, Brunei, Saudi Arabia, then the
 * three currencies people most often give in from abroad.
 */
export const COMMON_CURRENCY_CODES: readonly string[] = [
  'SGD',
  'MYR',
  'IDR',
  'BND',
  'SAR',
  'USD',
  'EUR',
  'GBP',
];

/**
 * Every currency a country defaults to (the same set as `CURRENCY_NAMES`), by code. A person
 * giving in a currency no country defaults to is not supported yet (ADR 020).
 */
export const CURRENCIES: readonly Currency[] = Object.entries(CURRENCY_NAMES)
  .map(([code, name]): Currency => ({ code, name }))
  .sort((a, b) => a.code.localeCompare(b.code));

/**
 * Currencies matching what was typed: a code or name that starts with it first, then names that
 * contain it. Accents and case are ignored, as in the country search. Order within each group is
 * the list's own (by code). An empty search matches everything.
 */
export function searchCurrencies(query: string): readonly Currency[] {
  const needle = foldForSearch(query);
  const prefix: Currency[] = [];
  const inside: Currency[] = [];
  for (const currency of CURRENCIES) {
    const name = foldForSearch(currency.name);
    if (currency.code.toLowerCase().startsWith(needle) || name.startsWith(needle)) {
      prefix.push(currency);
    } else if (name.includes(needle)) inside.push(currency);
  }
  return [...prefix, ...inside];
}

export type CurrencyListSectionId = 'common' | 'all' | 'results';

export interface CurrencyListSection {
  readonly id: CurrencyListSectionId;
  readonly currencies: readonly Currency[];
}

/**
 * What the currency picker shows. With nothing typed: the "Common" group, then every other
 * currency. Once something is typed: a single list of matches. A search with no match gives no
 * sections, so the screen can say so.
 */
export function currencyListSections(query: string): readonly CurrencyListSection[] {
  if (foldForSearch(query) !== '') {
    const currencies = searchCurrencies(query);
    return currencies.length === 0 ? [] : [{ id: 'results', currencies }];
  }
  const everyone = searchCurrencies('');
  const common = COMMON_CURRENCY_CODES.flatMap((code) =>
    everyone.filter((currency) => currency.code === code),
  );
  const rest = everyone.filter((currency) => !COMMON_CURRENCY_CODES.includes(currency.code));
  return [
    { id: 'common', currencies: common },
    { id: 'all', currencies: rest },
  ];
}

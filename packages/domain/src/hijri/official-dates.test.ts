import { fromHijri } from './hijri.js';
import {
  OFFICIAL_SANITY_DAYS,
  heldOfficialVersions,
  officialDatesJson,
  officialDatesToFetch,
  officialKey,
  parseOfficialDates,
  startsFor,
} from './official-dates.js';

const RAMADAN = fromHijri({ year: 1448, month: 9, day: 1 }) ?? '';
const doc = (over: Record<string, unknown> = {}): unknown => ({
  version: 2,
  source: 'MUIS announcement',
  monthStarts: { '9': RAMADAN, '10': fromHijri({ year: 1448, month: 10, day: 1 }) },
  ...over,
});

describe('reading an official-dates document (spec 12.6)', () => {
  it('takes a good document', () => {
    const parsed = parseOfficialDates('SG_1448', doc());
    expect(parsed).toMatchObject({
      key: 'SG_1448',
      countryCode: 'SG',
      hijriYear: 1448,
      version: 2,
    });
    expect(parsed?.starts.map((s) => [s.year, s.month])).toEqual([
      [1448, 9],
      [1448, 10],
    ]);
    expect(officialKey('SG', 1448)).toBe('SG_1448');
  });

  it('takes a start a day or two from the table, and not one far from it', () => {
    const calc = fromHijri({ year: 1448, month: 9, day: 1 });
    const at = (offset: number): string => {
      const base = new Date(`${calc ?? ''}T00:00:00Z`).getTime() + offset * 86_400_000;
      return new Date(base).toISOString().slice(0, 10);
    };
    expect(parseOfficialDates('SG_1448', doc({ monthStarts: { '9': at(2) } }))).not.toBeNull();
    expect(
      parseOfficialDates('SG_1448', doc({ monthStarts: { '9': at(OFFICIAL_SANITY_DAYS) } })),
    ).not.toBeNull();
    expect(
      parseOfficialDates('SG_1448', doc({ monthStarts: { '9': at(OFFICIAL_SANITY_DAYS + 1) } })),
    ).toBeNull();
    expect(parseOfficialDates('SG_1448', doc({ monthStarts: { '9': at(-6) } }))).toBeNull();
  });

  it('refuses anything wrong, whole', () => {
    const bad = (key: string, raw: unknown): unknown => parseOfficialDates(key, raw);
    expect(bad('sg_1448', doc())).toBeNull();
    expect(bad('SG1448', doc())).toBeNull();
    expect(bad('SG_1448', null)).toBeNull();
    expect(bad('SG_1448', [])).toBeNull();
    expect(bad('SG_1448', doc({ version: 0 }))).toBeNull();
    expect(bad('SG_1448', doc({ version: 1.5 }))).toBeNull();
    expect(bad('SG_1448', doc({ version: '2' }))).toBeNull();
    expect(bad('SG_1448', doc({ monthStarts: 'x' }))).toBeNull();
    expect(bad('SG_1448', doc({ monthStarts: {} }))).toBeNull();
    expect(bad('SG_1448', doc({ monthStarts: { '0': RAMADAN } }))).toBeNull();
    expect(bad('SG_1448', doc({ monthStarts: { '13': RAMADAN } }))).toBeNull();
    expect(bad('SG_1448', doc({ monthStarts: { '9.5': RAMADAN } }))).toBeNull();
    expect(bad('SG_1448', doc({ monthStarts: { '09': RAMADAN } }))).toBeNull();
    expect(bad('SG_1448', doc({ monthStarts: { '9': 20270208 } }))).toBeNull();
    expect(bad('SG_1448', doc({ monthStarts: { '9': '2027-02-30' } }))).toBeNull();
    expect(bad('SG_1448', doc({ monthStarts: { '9': RAMADAN, '10': 'soon' } }))).toBeNull();
    expect(bad('SG_1600', doc())).toBeNull();
  });

  it('keeps what it reads back, and reads it back the same', () => {
    const parsed = parseOfficialDates('SG_1448', doc());
    if (parsed === null) throw new Error('fixture');
    const json = officialDatesJson(parsed);
    expect(parseOfficialDates('SG_1448', JSON.parse(json) as unknown)).toEqual(parsed);
  });
});

describe('which documents are used and fetched', () => {
  const sg = parseOfficialDates('SG_1448', doc());
  const my = parseOfficialDates('MY_1448', doc({ version: 5 }));
  if (sg === null || my === null) throw new Error('fixture');

  it('uses only the home country starts', () => {
    expect(startsFor([sg, my], 'SG')).toHaveLength(2);
    expect(startsFor([sg, my], 'ID')).toEqual([]);
    expect(heldOfficialVersions([sg, my])).toEqual({ SG_1448: 2, MY_1448: 5 });
    expect(heldOfficialVersions([])).toEqual({});
  });

  it('fetches newer documents for the home country, this Hijri year and the ones next to it', () => {
    const served = {
      SG_1448: 3,
      SG_1447: 1,
      SG_1449: 1,
      SG_1450: 1,
      SG_1446: 1,
      MY_1448: 9,
      sg_1448: 9,
      SG_1448X: 9,
    };
    expect(officialDatesToFetch({ SG_1448: 2 }, served, 'SG', 1448)).toEqual([
      'SG_1448',
      'SG_1447',
      'SG_1449',
    ]);
  });

  it('does not fetch what is held, or a version that is not a whole number', () => {
    expect(officialDatesToFetch({ SG_1448: 3 }, { SG_1448: 3 }, 'SG', 1448)).toEqual([]);
    expect(officialDatesToFetch({}, { SG_1448: 'x', SG_1447: 1.5 }, 'SG', 1448)).toEqual([]);
    expect(officialDatesToFetch({}, null, 'SG', 1448)).toEqual([]);
    expect(officialDatesToFetch({}, [], 'SG', 1448)).toEqual([]);
  });
});

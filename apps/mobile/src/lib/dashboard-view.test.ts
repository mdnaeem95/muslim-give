import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type CivilDate, type DashboardView } from '@muslim-give/domain';
import type { StoredDonation } from '@muslim-give/local-db';
import {
  categoryRows,
  countKey,
  currentMonthIndex,
  greetingKey,
  historyRows,
  monthNameKey,
  monthRows,
  occasionRows,
  overseasDetail,
  recipientRows,
  relationshipRows,
  toDashboardEntry,
  yearTotalKey,
  type Tell,
} from './dashboard-view';

const catalog = JSON.parse(
  readFileSync(join(process.cwd(), 'src', 'i18n', 'en.json'), 'utf8'),
) as Record<string, string>;
const say = (key: string): string => catalog[key] ?? `MISSING ${key}`;
const tell: Tell = (key, params) =>
  (catalog[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(params?.[name]));

const donation = (over: Partial<StoredDonation> = {}): StoredDonation => ({
  id: 'd1',
  date: '2027-03-05' as CivilDate,
  amountMinor: 1250,
  currency: 'SGD',
  countryCode: 'SG',
  category: 'individual',
  recipientName: null,
  relationship: 'friends',
  relationshipSide: null,
  relationshipLine: null,
  occasion: 'none',
  occasionOther: null,
  givingType: 'sadaqah',
  onBehalf: 'self',
  onBehalfName: null,
  note: null,
  source: 'manual',
  ...over,
});

const view: DashboardView = {
  years: [2027],
  year: 2027,
  yearTotalMinor: 0,
  yearCount: 0,
  hasOtherCurrencies: false,
  allTimeTotalMinor: 0,
  allTimeCount: 0,
  overseas: [],
  months: [],
  byCategory: [{ category: 'mosque', amountMinor: 5000, count: 2 }],
  byOccasion: [{ occasion: 'wedding', amountMinor: 2000, count: 1 }],
  byRelationship: [
    { label: { base: 'uncle', qualifiers: ['maternal'] }, amountMinor: 700, count: 1 },
  ],
  topRecipients: [{ name: 'Masjid Sultan', amountMinor: 5000, count: 2 }],
};

describe('copy used by the Dashboard exists', () => {
  it('has every month name, letter and heading', () => {
    for (let month = 1; month <= 12; month += 1) {
      const code = String(month).padStart(2, '0');
      expect(typeof catalog[`month.${code}`]).toBe('string');
      expect(typeof catalog[`month.short.${code}`]).toBe('string');
    }
    for (const key of Object.keys(catalog).filter((k) => k.startsWith('dashboard.'))) {
      expect(catalog[key]).not.toBe('');
    }
  });
});

describe('toDashboardEntry', () => {
  it('keeps what the totals need and nothing else', () => {
    expect(toDashboardEntry(donation({ recipientName: 'Aisha', occasion: 'wedding' }))).toEqual({
      date: '2027-03-05',
      money: { amountMinor: 1250, currency: 'SGD' },
      countryCode: 'SG',
      source: 'manual',
      category: 'individual',
      recipientName: 'Aisha',
      relationship: 'friends',
      relationshipSide: null,
      relationshipLine: null,
      occasion: 'wedding',
    });
  });
});

describe('greeting and counts (spec 10.3)', () => {
  it('greets by name only when there is one', () => {
    expect(tell(greetingKey(''))).toBe('Salam');
    expect(tell(greetingKey('Aisha'), { name: 'Aisha' })).toBe('Salam, Aisha');
  });

  it('says "1 entry" for one and "n entries" otherwise', () => {
    expect(tell(countKey(1), { count: 1 })).toBe('1 entry');
    expect(tell(countKey(0), { count: 0 })).toBe('0 entries');
    expect(tell(countKey(12), { count: 12 })).toBe('12 entries');
  });
});

describe('monthRows', () => {
  it('gives twelve columns, January first, with spoken amounts and letters', () => {
    const rows = monthRows([0, 1250], 'SGD', say);
    expect(rows).toHaveLength(12);
    expect(rows[0]).toMatchObject({ label: 'January', shortLabel: 'J', value: 0 });
    expect(rows[1]).toMatchObject({
      label: 'February',
      value: 1250,
      valueLabel: 'S$12.50',
      spokenValue: '12.50 Singapore dollars',
    });
  });

  it('counts a month that is missing as zero', () => {
    expect(monthRows([], 'SGD', say)[11]).toMatchObject({ label: 'December', value: 0 });
  });
});

describe('breakdown rows', () => {
  it('label recipient types, occasions, relationships and recipients', () => {
    expect(categoryRows(view, 'SGD', say)[0]).toMatchObject({
      label: 'Mosque',
      valueLabel: 'S$50.00',
    });
    expect(occasionRows(view, 'SGD', say)[0]).toMatchObject({ label: 'Wedding', value: 2000 });
    expect(relationshipRows(view, 'SGD', say)[0]).toMatchObject({
      label: 'Uncle (maternal)',
      value: 700,
    });
    expect(recipientRows(view, 'SGD')[0]).toMatchObject({ label: 'Masjid Sultan', value: 5000 });
  });
});

describe('overseasDetail', () => {
  it('says how many entries and in which countries', () => {
    expect(
      overseasDetail(
        { currency: 'SAR', amountMinor: 5000, count: 2, countries: ['SA', 'EG'] },
        tell,
      ),
    ).toBe('2 entries · Saudi Arabia, Egypt');
  });

  it('shows an unknown country code as it is', () => {
    expect(
      overseasDetail({ currency: 'XXX', amountMinor: 1, count: 1, countries: ['ZZ'] }, tell),
    ).toBe('1 entry · ZZ');
  });
});

describe('historyRows (spec 10.3)', () => {
  const all = [
    donation({ id: 'a', category: 'mosque' }),
    donation({ id: 'b', category: 'individual' }),
    donation({ id: 'c', category: 'mosque' }),
  ];

  it('keeps everything under "All", up to the limit', () => {
    expect(historyRows(all, 'all', 2).map((d) => d.id)).toEqual(['a', 'b']);
  });

  it('filters by who it was given to, keeping the order', () => {
    expect(historyRows(all, 'mosque', 10).map((d) => d.id)).toEqual(['a', 'c']);
    expect(historyRows(all, 'charity', 10)).toEqual([]);
  });
});

describe('currentMonthIndex', () => {
  it('marks the current month only in the current year', () => {
    expect(currentMonthIndex('2027-03-05' as CivilDate, 2027)).toBe(2);
    expect(currentMonthIndex('2027-12-31' as CivilDate, 2027)).toBe(11);
    expect(currentMonthIndex('2027-03-05' as CivilDate, 2026)).toBeNull();
  });
});

describe('yearTotalKey (R-TOT-04)', () => {
  it('adds the currency code when other currencies are in the year', () => {
    expect(tell(yearTotalKey(false), { year: 2027, currency: 'SGD' })).toBe('2027 total');
    expect(tell(yearTotalKey(true), { year: 2027, currency: 'SGD' })).toBe('2027 total (SGD)');
  });
});

describe('monthNameKey', () => {
  it('names the month a date falls in', () => {
    expect(say(monthNameKey('2027-01-31' as CivilDate))).toBe('January');
    expect(say(monthNameKey('2027-12-01' as CivilDate))).toBe('December');
  });
});

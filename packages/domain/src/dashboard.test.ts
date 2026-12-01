import type {
  Category,
  Occasion,
  Relationship,
  RelationshipSide,
  RelationshipLine,
} from './codes.js';
import { BREAKDOWN_ROWS, buildDashboard, type DashboardEntry } from './dashboard.js';
import type { HomeContext } from './ledger.js';
import { d } from './test-support.js';

const home: HomeContext = { homeCountry: 'SG', homeCurrency: 'SGD' };
const today = d('2027-06-15');

interface Spec {
  date?: string;
  amount?: number;
  currency?: string;
  country?: string;
  category?: Category;
  name?: string | null;
  relationship?: Relationship | null;
  side?: RelationshipSide | null;
  line?: RelationshipLine | null;
  occasion?: Occasion;
  source?: 'manual' | 'eid_person';
}

function gift(spec: Spec = {}): DashboardEntry {
  return {
    date: d(spec.date ?? '2027-03-10'),
    money: { amountMinor: spec.amount ?? 1000, currency: spec.currency ?? 'SGD' },
    countryCode: spec.country ?? 'SG',
    source: spec.source ?? 'manual',
    category: spec.category ?? 'individual',
    recipientName: spec.name ?? null,
    relationship: spec.relationship ?? null,
    relationshipSide: spec.side ?? null,
    relationshipLine: spec.line ?? null,
    occasion: spec.occasion ?? 'none',
  };
}

const view = (entries: DashboardEntry[], year = 2027): ReturnType<typeof buildDashboard> =>
  buildDashboard(entries, home, today, year);

describe('spec 10.3 an empty Dashboard', () => {
  it('has zero totals, twelve empty months and only the current year', () => {
    const result = view([]);
    expect(result.years).toEqual([2027]);
    expect(result.year).toBe(2027);
    expect(result.yearTotalMinor).toBe(0);
    expect(result.yearCount).toBe(0);
    expect(result.allTimeTotalMinor).toBe(0);
    expect(result.allTimeCount).toBe(0);
    expect(result.hasOtherCurrencies).toBe(false);
    expect(result.months).toEqual(Array.from({ length: 12 }, () => 0));
    expect(result.overseas).toEqual([]);
    expect(result.byCategory).toEqual([]);
    expect(result.byOccasion).toEqual([]);
    expect(result.byRelationship).toEqual([]);
    expect(result.topRecipients).toEqual([]);
  });
});

describe('years (spec 10.3 year selector)', () => {
  it('lists years with entries and the current year, newest first, once each', () => {
    const entries = [
      gift({ date: '2025-01-01' }),
      gift({ date: '2027-02-02' }),
      gift({ date: '2025-12-31' }),
    ];
    expect(view(entries).years).toEqual([2027, 2025]);
    expect(buildDashboard([gift({ date: '2030-01-01' })], home, today, 2030).years).toEqual([
      2030, 2027,
    ]);
  });
});

describe('R-TOT-01, R-TOT-04 KPIs', () => {
  const entries = [
    gift({ date: '2027-01-05', amount: 1000 }),
    gift({ date: '2027-02-05', amount: 2500, source: 'eid_person' }),
    gift({ date: '2026-12-31', amount: 4000 }),
    gift({ date: '2027-03-05', amount: 9000, currency: 'MYR', country: 'MY' }),
  ];

  it('totals the year in home currency, Eid entries included', () => {
    expect(view(entries).yearTotalMinor).toBe(3500);
  });

  it('counts the year in every currency and all time in every currency', () => {
    const result = view(entries);
    expect(result.yearCount).toBe(3);
    expect(result.allTimeCount).toBe(4);
  });

  it('totals all time in home currency only', () => {
    expect(view(entries).allTimeTotalMinor).toBe(7500);
  });

  it('shows another year when asked', () => {
    const result = view(entries, 2026);
    expect(result.yearTotalMinor).toBe(4000);
    expect(result.yearCount).toBe(1);
    expect(result.hasOtherCurrencies).toBe(false);
  });
});

describe('overseas tiles (spec 10.3)', () => {
  it('keeps each other currency apart with its count and countries, never converted', () => {
    const result = view([
      gift({ amount: 5000, currency: 'MYR', country: 'MY' }),
      gift({ amount: 2000, currency: 'MYR', country: 'MY' }),
      gift({ amount: 1000, currency: 'MYR', country: 'ID' }),
      gift({ amount: 700, currency: 'IDR', country: 'ID' }),
      gift({ amount: 300 }),
    ]);
    expect(result.hasOtherCurrencies).toBe(true);
    expect(result.overseas).toEqual([
      { currency: 'IDR', amountMinor: 700, count: 1, countries: ['ID'] },
      { currency: 'MYR', amountMinor: 8000, count: 3, countries: ['ID', 'MY'] },
    ]);
    expect(result.yearTotalMinor).toBe(300);
  });

  it('counts a home-currency gift made abroad as a home gift', () => {
    const result = view([gift({ amount: 400, country: 'MY' })]);
    expect(result.yearTotalMinor).toBe(400);
    expect(result.overseas).toEqual([]);
  });

  it('leaves out other years', () => {
    expect(view([gift({ date: '2026-05-05', currency: 'MYR', country: 'MY' })]).overseas).toEqual(
      [],
    );
  });
});

describe('month by month', () => {
  it('adds home entries into their calendar month', () => {
    const result = view([
      gift({ date: '2027-01-01', amount: 100 }),
      gift({ date: '2027-01-31', amount: 200 }),
      gift({ date: '2027-12-31', amount: 400 }),
      gift({ date: '2027-06-01', amount: 999, currency: 'MYR', country: 'MY' }),
      gift({ date: '2026-06-01', amount: 999 }),
    ]);
    expect(result.months).toEqual([300, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 400]);
  });
});

describe('breakdowns (top 6, home currency)', () => {
  it('splits by who it was given to, biggest first', () => {
    const result = view([
      gift({ category: 'mosque', amount: 500, name: 'Masjid A' }),
      gift({ category: 'individual', amount: 900, relationship: 'friends' }),
      gift({ category: 'individual', amount: 100, relationship: 'friends' }),
      gift({ category: 'charity', amount: 50, name: 'Red' }),
    ]);
    expect(result.byCategory).toEqual([
      { category: 'individual', amountMinor: 1000, count: 2 },
      { category: 'mosque', amountMinor: 500, count: 1 },
      { category: 'charity', amountMinor: 50, count: 1 },
    ]);
  });

  it('splits by occasion and leaves out "no specific occasion"', () => {
    const result = view([
      gift({ occasion: 'none', amount: 9000 }),
      gift({ occasion: 'ramadan', amount: 300 }),
      gift({ occasion: 'ramadan', amount: 200 }),
      gift({ occasion: 'wedding', amount: 100 }),
    ]);
    expect(result.byOccasion).toEqual([
      { occasion: 'ramadan', amountMinor: 500, count: 2 },
      { occasion: 'wedding', amountMinor: 100, count: 1 },
    ]);
  });

  it('splits individuals by relationship label, so spouse-side and line stay apart (R-REL-04)', () => {
    const result = view([
      gift({ relationship: 'uncle', line: 'maternal', amount: 300 }),
      gift({ relationship: 'uncle', line: 'maternal', amount: 100 }),
      gift({ relationship: 'uncle', line: 'paternal', amount: 350 }),
      gift({ relationship: 'father', side: 'spouse', amount: 50 }),
      gift({ category: 'mosque', relationship: null, name: 'Masjid A', amount: 9999 }),
      gift({ relationship: null, amount: 8888 }),
    ]);
    expect(result.byRelationship).toEqual([
      { label: { base: 'uncle', qualifiers: ['maternal'] }, amountMinor: 400, count: 2 },
      { label: { base: 'uncle', qualifiers: ['paternal'] }, amountMinor: 350, count: 1 },
      { label: { base: 'father_in_law', qualifiers: [] }, amountMinor: 50, count: 1 },
    ]);
  });

  it('lists mosques and organisations by name, ignoring case, accents and spaces', () => {
    const result = view([
      gift({ category: 'mosque', name: 'Café Fund', amount: 100 }),
      gift({ category: 'mosque', name: ' CAFE fund ', amount: 100 }),
      gift({ category: 'charity', name: 'Red Crescent', amount: 150 }),
      gift({ category: 'charity', name: null, amount: 7777 }),
      gift({ category: 'individual', name: 'Aisha', relationship: 'friends', amount: 7777 }),
    ]);
    expect(result.topRecipients).toEqual([
      { name: 'Café Fund', amountMinor: 200, count: 2 },
      { name: 'Red Crescent', amountMinor: 150, count: 1 },
    ]);
  });

  it('breaks ties by number of entries, then by name', () => {
    const result = view([
      gift({ category: 'charity', name: 'B', amount: 100 }),
      gift({ category: 'charity', name: 'A', amount: 50 }),
      gift({ category: 'charity', name: 'A', amount: 50 }),
      gift({ category: 'charity', name: 'D', amount: 100 }),
      gift({ category: 'charity', name: 'C', amount: 100 }),
    ]);
    expect(result.topRecipients.map((row) => row.name)).toEqual(['A', 'B', 'C', 'D']);
  });

  it('shows at most six rows', () => {
    const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const entries = names.map((name, index) =>
      gift({ category: 'charity', name, amount: 100 + index }),
    );
    const rows = view(entries).topRecipients;
    expect(rows).toHaveLength(BREAKDOWN_ROWS);
    expect(rows[0]?.name).toBe('H');
  });

  it('uses only the chosen year and only home currency', () => {
    const result = view([
      gift({ date: '2026-01-01', category: 'mosque', name: 'Old', amount: 5000 }),
      gift({ category: 'mosque', name: 'Foreign', amount: 5000, currency: 'MYR', country: 'MY' }),
    ]);
    expect(result.topRecipients).toEqual([]);
    expect(result.byCategory).toEqual([]);
  });
});

describe('spec 3.2 speed', () => {
  it('handles 5,000 entries', () => {
    const entries = Array.from({ length: 5000 }, (_, index) =>
      gift({ amount: 100 + index, category: 'charity', name: `Org ${String(index % 40)}` }),
    );
    const result = view(entries);
    expect(result.yearCount).toBe(5000);
    expect(result.topRecipients).toHaveLength(BREAKDOWN_ROWS);
  });
});

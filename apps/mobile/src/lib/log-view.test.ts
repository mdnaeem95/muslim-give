import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CATEGORIES,
  FORM_ERROR_CODES,
  GIVING_TYPES,
  OCCASIONS,
  OCCASION_GROUPS,
  ON_BEHALF,
  RELATIONSHIPS,
  type CivilDate,
} from '@muslim-give/domain';
import type { StoredDonation } from '@muslim-give/local-db';
import {
  AMOUNT_CHIPS,
  describeDonation,
  errorKey,
  filterGroups,
  occasionGroups,
  pick,
  plainGroup,
  pickedDate,
  pickerParts,
  shiftDate,
  relationshipText,
  type ChoiceGroup,
} from './log-view';

const catalog = JSON.parse(
  readFileSync(join(process.cwd(), 'src', 'i18n', 'en.json'), 'utf8'),
) as Record<string, string>;
const say = (key: string): string => catalog[key] ?? `MISSING ${key}`;

describe('copy for every code (spec 6.7, 7.4)', () => {
  it('has text for each category, relationship, occasion, giving type and on-behalf choice', () => {
    const keys = [
      ...CATEGORIES.map((code) => `log.category.${code}`),
      ...RELATIONSHIPS.map((code) => `relationship.${code}`),
      ...['father_in_law', 'mother_in_law', 'parents_in_law', 'siblings_in_law'].map(
        (code) => `relationship.${code}`,
      ),
      ...['paternal', 'maternal', 'spouse_side'].map((code) => `relationship.qualifier.${code}`),
      ...OCCASIONS.map((code) => `occasion.${code}`),
      ...Object.keys(OCCASION_GROUPS).map((code) => `occasion.group.${code}`),
      ...GIVING_TYPES.map((code) => `givingType.${code}`),
      ...ON_BEHALF.map((code) => `onBehalf.${code}`),
      ...FORM_ERROR_CODES.map(errorKey),
    ];
    for (const key of keys) expect(typeof catalog[key]).toBe('string');
  });

  it('uses the spec 10.1 wording for the messages it names', () => {
    expect(say(errorKey('amount_required'))).toBe('Enter an amount');
    expect(say(errorKey('charity_required'))).toBe('Type the organisation name');
    expect(say(errorKey('on_behalf_required'))).toBe("Enter who it's on behalf of");
  });
});

describe('AMOUNT_CHIPS (spec 10.1)', () => {
  it('are 2, 5, 10, 20, 50 and 100', () => {
    expect([...AMOUNT_CHIPS]).toEqual([2, 5, 10, 20, 50, 100]);
  });
});

describe('relationshipText (R-REL-04)', () => {
  it('is the plain name with no qualifiers', () => {
    expect(relationshipText({ base: 'uncle', qualifiers: [] }, say)).toBe('Uncle');
  });

  it('puts qualifiers in brackets', () => {
    const label = { base: 'uncle', qualifiers: ['maternal', 'spouse_side'] } as const;
    expect(relationshipText(label, say)).toBe("Uncle (maternal, spouse's side)");
  });

  it('names an in-law', () => {
    expect(relationshipText({ base: 'father_in_law', qualifiers: [] }, say)).toBe('Father-in-law');
  });
});

describe('filterGroups', () => {
  const groups: ChoiceGroup[] = [
    {
      title: 'Prayers',
      rows: [
        { key: 'friday_prayer', label: 'Friday prayer' },
        { key: 'eid_prayer', label: 'Eid prayer' },
      ],
    },
    { title: 'Dates', rows: [{ key: 'eid_al_fitr', label: 'Eid al-Fitr' }] },
  ];

  it('shows everything, with titles, for a blank search', () => {
    expect(filterGroups(groups, '  ')).toEqual(groups);
  });

  it('keeps matching rows, ignoring capitals and accents, and drops empty groups', () => {
    const result = filterGroups(groups, 'FRIDAY');
    expect(result).toEqual([
      { title: null, rows: [{ key: 'friday_prayer', label: 'Friday prayer' }] },
    ]);
    expect(filterGroups(groups, 'fítr')).toHaveLength(1);
  });

  it('is empty when nothing matches', () => {
    expect(filterGroups(groups, 'zzz')).toEqual([]);
  });
});

describe('describeDonation (R-LOG-04)', () => {
  const base: StoredDonation = {
    id: 'd1',
    date: '2027-03-05' as CivilDate,
    amountMinor: 1250,
    currency: 'SGD',
    countryCode: 'SG',
    category: 'individual',
    recipientName: null,
    relationship: null,
    relationshipSide: null,
    relationshipLine: null,
    occasion: 'none',
    occasionOther: null,
    givingType: 'sadaqah',
    onBehalf: 'self',
    onBehalfName: null,
    note: null,
    source: 'manual',
  };

  it('uses the recipient name when there is one', () => {
    const line = describeDonation({ ...base, recipientName: 'Aisha', occasion: 'birthday' }, say);
    expect(line).toEqual({ title: 'Aisha', subtitle: '5 Mar 2027 · Birthday' });
  });

  it('falls back to the relationship, with its qualifiers', () => {
    const line = describeDonation(
      { ...base, relationship: 'uncle', relationshipSide: 'spouse', relationshipLine: 'maternal' },
      say,
    );
    expect(line.title).toBe("Uncle (maternal, spouse's side)");
    expect(line.subtitle).toBe('5 Mar 2027');
  });

  it('falls back to the category when nothing else is known', () => {
    expect(describeDonation({ ...base, category: 'mosque' }, say).title).toBe('Mosque');
    expect(describeDonation(base, say).title).toBe('Individual');
  });
});

describe('choice groups', () => {
  it('lists codes with their copy and no heading', () => {
    expect(plainGroup(['sadaqah', 'wakaf'] as const, (code) => `givingType.${code}`, say)).toEqual([
      {
        title: null,
        rows: [
          { key: 'sadaqah', label: 'Sadaqah' },
          { key: 'wakaf', label: 'Wakaf' },
        ],
      },
    ]);
  });

  it('lists every occasion once, in its group', () => {
    const groups = occasionGroups(say);
    expect(groups.map((group) => group.title)).toEqual([
      'Life events',
      'Doa and gatherings',
      'Prayers',
      'Islamic dates',
      'Other',
    ]);
    expect(groups).toHaveLength(Object.keys(OCCASION_GROUPS).length);
    expect(groups.flatMap((group) => group.rows.map((row) => row.key))).toEqual([...OCCASIONS]);
    expect(groups[2]?.rows[0]).toEqual({ key: 'friday_prayer', label: 'Friday prayer' });
  });
});

describe('shiftDate', () => {
  const today = '2027-03-05' as CivilDate;

  it('moves a day back or forward', () => {
    expect(shiftDate('2027-03-05', -1, today)).toBe('2027-03-04');
    expect(shiftDate('2027-03-01', 1, today)).toBe('2027-03-02');
    expect(shiftDate('2027-03-01', -1, today)).toBe('2027-02-28');
  });

  it('never goes past today', () => {
    expect(shiftDate('2027-03-05', 1, today)).toBe('2027-03-05');
    expect(shiftDate('2027-03-04', 1, today)).toBe('2027-03-05');
  });

  it('starts again from today when the date cannot be read', () => {
    expect(shiftDate('nonsense', -1, today)).toBe('2027-03-05');
  });
});

describe('pick', () => {
  it('returns the matching code, and nothing for an unknown key', () => {
    expect(pick(GIVING_TYPES, 'wakaf')).toBe('wakaf');
    expect(pick(GIVING_TYPES, 'loan')).toBeUndefined();
  });
});

describe('pickerParts', () => {
  const today = '2027-03-05' as CivilDate;

  it('splits a date into year, month and day', () => {
    expect(pickerParts('2026-12-24', today)).toEqual({ year: 2026, month: 12, day: 24 });
  });

  it('uses today when the date cannot be read', () => {
    expect(pickerParts('nonsense', today)).toEqual({ year: 2027, month: 3, day: 5 });
  });
});

describe('pickedDate', () => {
  const today = '2027-03-05' as CivilDate;

  it('returns the chosen date', () => {
    expect(pickedDate(2026, 12, 24, today)).toBe('2026-12-24');
    expect(pickedDate(2027, 3, 5, today)).toBe('2027-03-05');
    expect(pickedDate(2024, 2, 29, today)).toBe('2024-02-29');
  });

  it('never goes past today', () => {
    expect(pickedDate(2027, 3, 6, today)).toBe('2027-03-05');
    expect(pickedDate(2028, 1, 1, today)).toBe('2027-03-05');
  });

  it('uses today for a choice that is not a real date', () => {
    expect(pickedDate(2027, 2, 30, today)).toBe('2027-03-05');
    expect(pickedDate(2027, 13, 1, today)).toBe('2027-03-05');
  });
});

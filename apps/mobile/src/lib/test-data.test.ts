import { CATEGORIES, GIVING_TYPES, parseCivilDate, type CivilDate } from '@muslim-give/domain';
import { pick, TEST_NOTE, testDonations } from './test-data';

const today = '2026-12-02' as CivilDate;

describe('testDonations', () => {
  const donations = testDonations(5000, today);

  it('makes the number asked for, and none for zero', () => {
    expect(donations).toHaveLength(5000);
    expect(testDonations(0, today)).toEqual([]);
  });

  it('gives every entry a real date, newest first, from today back about three years', () => {
    const dates = donations.map((donation) => donation.date);
    expect(dates.every((date) => parseCivilDate(date).ok)).toBe(true);
    expect(dates[0]).toBe(today);
    expect(dates).toEqual([...dates].sort().reverse());
    expect((dates.at(-1) ?? '') >= '2023-12-01').toBe(true);
    expect((dates.at(-1) ?? '') <= '2023-12-31').toBe(true);
  });

  it('handles the turn of a year and a leap day', () => {
    const early = testDonations(1100, '2028-03-01' as CivilDate).map((donation) => donation.date);
    expect(early).toContain('2028-02-29');
    expect(early.every((date) => parseCivilDate(date).ok)).toBe(true);
  });

  it('uses positive whole amounts in Singapore dollars and marks every entry as a test', () => {
    for (const donation of donations) {
      expect(Number.isInteger(donation.amountMinor) && donation.amountMinor > 0).toBe(true);
      expect(donation.currency).toBe('SGD');
      expect(donation.countryCode).toBe('SG');
      expect(donation.note).toBe(TEST_NOTE);
      expect(donation.source).toBe('manual');
    }
  });

  it('uses every category and giving type, and a limited set of recipients', () => {
    expect(new Set(donations.map((donation) => donation.category))).toEqual(new Set(CATEGORIES));
    expect(new Set(donations.map((donation) => donation.givingType))).toEqual(
      new Set(GIVING_TYPES),
    );
    expect(new Set(donations.map((donation) => donation.recipientName)).size).toBe(40);
  });

  it('gives the same history every time', () => {
    expect(testDonations(5000, today)).toEqual(donations);
  });
});

describe('pick', () => {
  it('wraps round the list', () => {
    expect(pick(['a', 'b'], 0)).toBe('a');
    expect(pick(['a', 'b'], 3)).toBe('b');
  });

  it('throws on an empty list', () => {
    expect(() => pick([], 0)).toThrow('test-data.empty_list');
  });
});

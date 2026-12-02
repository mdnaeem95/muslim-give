import {
  CATEGORIES,
  GIVING_TYPES,
  makeCivilDate,
  type CivilDate,
  type NewDonation,
} from '@muslim-give/domain';

/** Amounts in cents, used in turn. */
const AMOUNTS_MINOR = [500, 1000, 2000, 5000, 10_000, 2550] as const;
/** The history the test entries are spread over, ending today. */
const SPAN_DAYS = 3 * 365;
const MS_PER_DAY = 86_400_000;
/** How many different recipient names the test entries use. */
const RECIPIENTS = 40;

/** The text every test entry carries in its note, so they can be told apart from real ones. */
export const TEST_NOTE = 'Test entry';

/** The item at `index`, wrapping round the list. Throws on an empty list. */
export function pick<T>(items: readonly T[], index: number): T {
  const item = items[index % items.length];
  if (item === undefined) throw new Error('test-data.empty_list');
  return item;
}

/** The calendar day `daysBack` days before `today`. */
function daysBefore(today: CivilDate, daysBack: number): CivilDate {
  const base = Date.UTC(
    Number(today.slice(0, 4)),
    Number(today.slice(5, 7)) - 1,
    Number(today.slice(8, 10)),
  );
  const day = new Date(base - daysBack * MS_PER_DAY);
  return makeCivilDate(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate());
}

/**
 * `count` home-currency donations spread evenly over the last three years, newest first, for the
 * speed checks on a phone (spec 16: 5,000 entries). Nothing is random, so two runs give the same
 * history. Staging builds only; the entries are marked in the note.
 */
export function testDonations(count: number, today: CivilDate): NewDonation[] {
  return Array.from({ length: count }, (_, index): NewDonation => {
    return {
      date: daysBefore(today, Math.floor((index * SPAN_DAYS) / count)),
      amountMinor: pick(AMOUNTS_MINOR, index),
      currency: 'SGD',
      countryCode: 'SG',
      category: pick(CATEGORIES, index),
      recipientName: `Test recipient ${String(index % RECIPIENTS)}`,
      relationship: null,
      relationshipSide: null,
      relationshipLine: null,
      occasion: 'none',
      occasionOther: null,
      givingType: pick(GIVING_TYPES, index),
      onBehalf: 'self',
      onBehalfName: null,
      note: TEST_NOTE,
      source: 'manual',
    };
  });
}

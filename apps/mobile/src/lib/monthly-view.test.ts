import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CivilDate, MonthKey } from '@muslim-give/domain';
import type { StoredDonation } from '@muslim-give/local-db';
import {
  backfillQuestion,
  confirmQuestion,
  confirmSpoken,
  dayText,
  monthYearText,
  monthlyAddedMessage,
  setupMessage,
} from './monthly-view';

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

const month = (text: string): MonthKey => text as MonthKey;
const date = (text: string): CivilDate => text as CivilDate;

describe('R-REC-01 the monthly form wording', () => {
  it('names the start month with its year', () => {
    expect(monthYearText(month('2027-03'), tell)).toBe('March 2027');
  });

  it('says "or last day" only from the 29th', () => {
    expect(dayText(28, tell)).toBe('Day 28');
    expect(dayText(29, tell)).toBe('Day 29 or last day');
    expect(dayText(31, tell)).toBe('Day 31 or last day');
  });
});

describe('R-REC-05 the back-fill question and the setup message', () => {
  it('asks about one or several earlier months', () => {
    expect(backfillQuestion(month('2027-02'), 1, tell)).toEqual({
      title: 'Add the earlier months too?',
      message:
        'You said this started in February 2027. Add the earlier month to your log so your totals are complete?',
    });
    expect(backfillQuestion(month('2027-01'), 3, tell).message).toBe(
      'You said this started in January 2027. Add the 3 earlier months to your log so your totals are complete?',
    );
  });

  it('counts the months added', () => {
    const base = { pending: 0, firstDate: date('2027-04-15') };
    expect(setupMessage({ ...base, logged: 1 }, tell)).toBe(
      'Monthly giving set up. 1 month added to your log.',
    );
    expect(setupMessage({ ...base, logged: 3 }, tell)).toBe(
      'Monthly giving set up. 3 months added to your log.',
    );
  });

  it('counts the months waiting to be confirmed', () => {
    const base = { logged: 0, firstDate: date('2027-04-15') };
    expect(setupMessage({ ...base, pending: 1 }, tell)).toBe(
      'Monthly giving set up. 1 month is waiting for you to confirm.',
    );
    expect(setupMessage({ ...base, pending: 2 }, tell)).toBe(
      'Monthly giving set up. 2 months are waiting for you to confirm.',
    );
  });

  it('names the first entry when nothing is due yet', () => {
    expect(setupMessage({ logged: 0, pending: 0, firstDate: date('2027-04-15') }, tell)).toBe(
      'Monthly giving set up. First entry on 15 Apr 2027.',
    );
  });
});

const gift = (over: Partial<StoredDonation> = {}): StoredDonation => ({
  id: 'don_occ_r1_2027-01',
  date: date('2027-01-15'),
  amountMinor: 5000,
  currency: 'SGD',
  countryCode: 'SG',
  category: 'mosque',
  recipientName: 'Masjid Sultan',
  relationship: null,
  relationshipSide: null,
  relationshipLine: null,
  occasion: 'none',
  occasionOther: null,
  givingType: 'sadaqah',
  onBehalf: 'self',
  onBehalfName: null,
  note: null,
  source: 'recurring',
  ...over,
});

describe('R-REC-06 the confirm question', () => {
  it('names the amount, the recipient and the due date', () => {
    expect(confirmQuestion(gift(), tell)).toBe(
      'Did your S$50.00 to Masjid Sultan go out on 15 Jan 2027?',
    );
  });

  it('names a person by relationship when no name was given', () => {
    expect(
      confirmQuestion(
        gift({ category: 'individual', recipientName: null, relationship: 'friends' }),
        tell,
      ),
    ).toBe('Did your S$50.00 to Friends go out on 15 Jan 2027?');
  });

  it('reads the amount as money for screen readers', () => {
    expect(confirmSpoken(gift(), tell)).toBe(
      'Did your 50.00 Singapore dollars to Masjid Sultan go out on 15 Jan 2027?',
    );
  });
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CivilDate, MonthKey } from '@muslim-give/domain';
import type { StoredDonation, StoredRule } from '@muslim-give/local-db';
import {
  amountChangedMessage,
  backfillQuestion,
  committedLine,
  confirmQuestion,
  confirmSpoken,
  dayText,
  monthYearText,
  monthlyTotalText,
  parseRuleAmount,
  ruleRows,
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

const rule = (over: Partial<StoredRule> = {}): StoredRule => ({
  id: 'r1',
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
  dayOfMonth: 15,
  startMonth: month('2027-01'),
  mode: 'auto',
  status: 'active',
  resumeFromMonth: null,
  backfillDecided: false,
  ...over,
});
const today = date('2027-03-20');

describe('R-REC-10 the Monthly giving card', () => {
  it('shows each rule with its amount, day and mode', () => {
    expect(ruleRows([rule()], today, tell)).toEqual([
      {
        id: 'r1',
        title: 'Masjid Sultan',
        detail: 'S$50.00 · Day 15 · Automatically',
        detailSpoken: '50.00 Singapore dollars · Day 15 · Automatically',
        status: 'active',
        amountMinor: 5000,
        currency: 'SGD',
      },
    ]);
  });

  it('says when a rule is paused, names a person by relationship, and hides stopped rules', () => {
    const rows = ruleRows(
      [
        rule({ status: 'paused', mode: 'confirm', dayOfMonth: 31 }),
        rule({
          id: 'r2',
          category: 'individual',
          recipientName: null,
          relationship: 'friends',
        }),
        rule({ id: 'r3', status: 'stopped' }),
      ],
      today,
      tell,
    );
    expect(rows.map((row) => row.detail)).toEqual([
      'S$50.00 · Day 31 or last day · Ask me each month · Paused',
      'S$50.00 · Day 15 · Automatically',
    ]);
    expect(rows[1]?.title).toBe('Friends');
  });

  it('totals active rules, home currency first and other currencies after', () => {
    const rules = [
      rule({ amountMinor: 5000 }),
      rule({ id: 'r2', amountMinor: 2000, currency: 'MYR' }),
      rule({ id: 'r3', amountMinor: 10000 }),
      rule({ id: 'r4', amountMinor: 99900, status: 'paused' }),
    ];
    expect(monthlyTotalText(rules, 'SGD', tell)).toBe('Every month: S$150.00 + RM20.00');
    expect(monthlyTotalText(rules, 'MYR', tell)).toBe('Every month: RM20.00 + S$150.00');
  });

  it('shows no total when nothing is active', () => {
    expect(monthlyTotalText([rule({ status: 'paused' })], 'SGD', tell)).toBeNull();
    expect(monthlyTotalText([], 'SGD', tell)).toBeNull();
  });
});

describe('R-BUD-04 monthly giving already committed', () => {
  it('says how much of the budget it takes, counting active home-currency rules only', () => {
    const rules = [
      rule({ amountMinor: 5000 }),
      rule({ id: 'r2', amountMinor: 2500 }),
      rule({ id: 'r3', amountMinor: 9000, currency: 'MYR' }),
      rule({ id: 'r4', amountMinor: 9000, status: 'paused' }),
    ];
    expect(committedLine(rules, 30000, 'SGD', tell)).toBe(
      'S$75.00 a month is already set as monthly giving (25% of your budget).',
    );
  });

  it('still says the amount when there is no budget', () => {
    expect(committedLine([rule()], 0, 'SGD', tell)).toBe(
      'S$50.00 a month is already set as monthly giving.',
    );
  });

  it('says nothing when no home-currency rule is active', () => {
    expect(committedLine([], 30000, 'SGD', tell)).toBeNull();
    expect(committedLine([rule({ currency: 'MYR' })], 30000, 'SGD', tell)).toBeNull();
  });
});

describe('R-REC-09 changing the amount', () => {
  it('reads a positive amount in the rule’s currency', () => {
    expect(parseRuleAmount('80', 'SGD')).toBe(8000);
    expect(parseRuleAmount('12.5', 'SGD')).toBe(1250);
  });

  it('refuses nothing, zero and nonsense', () => {
    expect(parseRuleAmount('', 'SGD')).toBeNull();
    expect(parseRuleAmount('0', 'SGD')).toBeNull();
    expect(parseRuleAmount('abc', 'SGD')).toBeNull();
  });

  it('says the new amount applies from next time', () => {
    expect(amountChangedMessage(8000, 'SGD', tell)).toBe('Now S$80.00 a month from next time');
  });
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CivilDate, DashboardEntry } from '@muslim-give/domain';
import type { Tell } from './dashboard-view';
import {
  SHARE_PRESET_STEPS,
  amountFieldText,
  budgetMessage,
  liveBudgetHint,
  buildBudgetView,
  moveShare,
  parseBudgetText,
  savedToast,
  sharePercentText,
  suggestedBudget,
} from './budget-view';

const catalog = JSON.parse(
  readFileSync(join(process.cwd(), 'src', 'i18n', 'en.json'), 'utf8'),
) as Record<string, string>;
const tell: Tell = (key, params) =>
  (catalog[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(params?.[name]));

const home = { homeCountry: 'SG', homeCurrency: 'SGD' };
const today = '2027-03-15' as CivilDate;

const entry = (over: Partial<DashboardEntry> = {}): DashboardEntry => ({
  date: '2027-03-05' as CivilDate,
  money: { amountMinor: 5000, currency: 'SGD' },
  countryCode: 'SG',
  source: 'manual',
  category: 'individual',
  recipientName: null,
  relationship: 'friends',
  relationshipSide: null,
  relationshipLine: null,
  occasion: 'none',
  ...over,
});

describe('buildBudgetView (R-BUD-01, R-TOT-03, R-BUD-06)', () => {
  const budget = { monthlyAmountMinor: 10000, currency: 'SGD' };

  it('counts home gifts of this month only, not Eid Planner gifts, other months or currencies', () => {
    const view = buildBudgetView(
      [
        entry(),
        entry({ date: '2027-02-28' as CivilDate }),
        entry({ money: { amountMinor: 900, currency: 'SAR' }, countryCode: 'SA' }),
        entry({ source: 'eid_person' }),
      ],
      budget,
      home,
      today,
    );
    expect(view).toMatchObject({ spentMinor: 5000, budgetMinor: 10000, paused: false });
    expect(view.status.level).toBe('ok');
  });

  it('has no budget when none is saved or it is 0', () => {
    expect(buildBudgetView([entry()], null, home, today).status.level).toBe('none');
    const zero = buildBudgetView(
      [entry()],
      { monthlyAmountMinor: 0, currency: 'SGD' },
      home,
      today,
    );
    expect(zero).toMatchObject({ budgetMinor: 0, paused: false });
  });

  it('pauses a budget set in another currency and does not count it', () => {
    const view = buildBudgetView(
      [entry()],
      { monthlyAmountMinor: 10000, currency: 'MYR' },
      home,
      today,
    );
    expect(view).toMatchObject({ paused: true, budgetMinor: 0 });
    expect(view.status.level).toBe('none');
  });
});

describe('budgetMessage (R-BUD-03)', () => {
  const view = (spent: number, budget: number) =>
    buildBudgetView(
      spent === 0 ? [] : [entry({ money: { amountMinor: spent, currency: 'SGD' } })],
      { monthlyAmountMinor: budget, currency: 'SGD' },
      home,
      today,
    );

  it('says what is left when on track', () => {
    expect(budgetMessage(view(5000, 10000), 'SGD', tell)).toBe('S$50.00 left to give this month.');
  });

  it('warns when near, with the percentage and what is left', () => {
    expect(budgetMessage(view(8500, 10000), 'SGD', tell)).toBe(
      "Nearing your budget. You've used 85% — S$15.00 left this month.",
    );
  });

  it('is glad when the budget is reached', () => {
    expect(budgetMessage(view(10000, 10000), 'SGD', tell)).toBe(
      'Budget reached this month. Alhamdulillah.',
    );
  });

  it('says how far over, never scolding', () => {
    expect(budgetMessage(view(12500, 10000), 'SGD', tell)).toBe(
      "S$25.00 over budget this month (125% of S$100.00). Giving more is never wrong — just make sure it's still comfortable for you, or adjust your budget.",
    );
  });

  it('invites a budget when there is none', () => {
    expect(budgetMessage(view(0, 0), 'SGD', tell)).toBe(
      'No budget set. Set one below to see how this month is going.',
    );
  });
});

describe('budget field text', () => {
  it('shows whole amounts plainly and keeps cents when there are some', () => {
    expect(amountFieldText(20000, 'SGD')).toBe('200');
    expect(amountFieldText(20050, 'SGD')).toBe('200.50');
    expect(amountFieldText(20005, 'SGD')).toBe('200.05');
    expect(amountFieldText(500, 'JPY')).toBe('500');
  });

  it('reads what was typed, with empty as no budget and nonsense as null', () => {
    expect(parseBudgetText('200', 'SGD')).toBe(20000);
    expect(parseBudgetText('200.5', 'SGD')).toBe(20050);
    expect(parseBudgetText('  ', 'SGD')).toBe(0);
    expect(parseBudgetText('abc', 'SGD')).toBeNull();
    expect(parseBudgetText('1.234', 'SGD')).toBeNull();
  });
});

describe('the calculator (R-BUD-05)', () => {
  it('offers the shares 0, 2.5, 5, 10, 15 and 20 percent', () => {
    expect(SHARE_PRESET_STEPS.map(sharePercentText)).toEqual(['0', '2.5', '5', '10', '15', '20']);
  });

  it('moves half a percent at a time and stays between 0 and 20 percent', () => {
    expect(moveShare(5, 1)).toBe(6);
    expect(moveShare(5, -1)).toBe(4);
    expect(moveShare(0, -1)).toBe(0);
    expect(moveShare(40, 1)).toBe(40);
  });

  it('suggests income times share, rounded to a whole amount', () => {
    expect(suggestedBudget('4000', 5, 'SGD')).toBe(10000);
    expect(suggestedBudget('3333', 5, 'SGD')).toBe(8300);
    expect(suggestedBudget('4000', 0, 'SGD')).toBe(0);
  });

  it('suggests nothing while the income is empty, not an amount, or the share is out of range', () => {
    expect(suggestedBudget('', 5, 'SGD')).toBeNull();
    expect(suggestedBudget('abc', 5, 'SGD')).toBeNull();
    expect(suggestedBudget('4000', 99, 'SGD')).toBeNull();
  });
});

describe('copy used by the Budget tab exists', () => {
  it('has text for every budget key and the verbatim calculator note', () => {
    const keys = Object.keys(catalog).filter((key) => key.startsWith('budget.'));
    expect(keys.length).toBeGreaterThan(20);
    for (const key of keys) expect(catalog[key]).not.toBe('');
    expect(catalog['budget.calc.note']).toBe(
      'We do not store this entry. It is merely a calculator — your income stays on this screen and is cleared as soon as you leave this page. Only a budget you choose to save is kept.',
    );
  });
});

describe('savedToast (R-LOG-01)', () => {
  const at = (spent: number, budget = 10000) =>
    buildBudgetView(
      spent === 0 ? [] : [entry({ money: { amountMinor: spent, currency: 'SGD' } })],
      budget === 0 ? null : { monthlyAmountMinor: budget, currency: 'SGD' },
      home,
      today,
    );
  const toast = (before: number, after: number, budget = 10000) =>
    savedToast('S$10.00', at(before, budget), at(after, budget), 'SGD', tell);

  it('says "May it be accepted" while on track', () => {
    expect(toast(1000, 2000)).toEqual({
      message: 'S$10.00 recorded. May it be accepted.',
      tone: 'default',
    });
  });

  it('says how far over when the month is over budget, every time', () => {
    expect(toast(9500, 11000)).toEqual({
      message: "S$10.00 recorded. You're now S$10.00 over this month's budget.",
      tone: 'over',
    });
    expect(toast(11000, 12000).tone).toBe('over');
  });

  it('warns once, when 80% is first crossed', () => {
    expect(toast(7000, 8500)).toEqual({
      message: "S$10.00 recorded. Heads up: 85% of this month's budget used.",
      tone: 'near',
    });
    expect(toast(8500, 9000).message).toBe('S$10.00 recorded. May it be accepted.');
  });

  it('is glad when the budget is first reached', () => {
    expect(toast(9000, 10000)).toEqual({
      message: 'S$10.00 recorded. Budget reached this month — Alhamdulillah.',
      tone: 'default',
    });
  });

  it('says only thanks when the gift does not count towards the budget or there is no budget', () => {
    expect(toast(9000, 9000).message).toBe('S$10.00 recorded. May it be accepted.');
    expect(toast(9000, 12000, 0).message).toBe('S$10.00 recorded. May it be accepted.');
  });
});

describe('liveBudgetHint (R-LOG-02)', () => {
  const view = buildBudgetView(
    [entry({ money: { amountMinor: 8000, currency: 'SGD' } })],
    { monthlyAmountMinor: 10000, currency: 'SGD' },
    home,
    today,
  );
  const base = {
    view,
    amountText: '',
    currency: 'SGD',
    countsTowardsBudget: true,
    date: '2027-03-10',
    today,
    tell,
  };

  it('shows what is left before an amount is typed', () => {
    expect(liveBudgetHint(base)).toBe("S$20.00 left of this month's budget.");
    expect(liveBudgetHint({ ...base, amountText: 'abc' })).toBe(
      "S$20.00 left of this month's budget.",
    );
  });

  it('shows what is left after the typed amount', () => {
    expect(liveBudgetHint({ ...base, amountText: '5' })).toBe(
      'S$15.00 left this month after this gift.',
    );
    expect(liveBudgetHint({ ...base, amountText: '20' })).toBe(
      'S$0.00 left this month after this gift.',
    );
  });

  it('shows how far over the gift takes the month', () => {
    expect(liveBudgetHint({ ...base, amountText: '25.50' })).toBe(
      "This gift takes you S$5.50 over this month's budget.",
    );
  });

  it('says other currencies are kept separately', () => {
    expect(liveBudgetHint({ ...base, currency: 'SAR', countsTowardsBudget: false })).toBe(
      "Gifts in SAR are kept separately and don't count towards your budget.",
    );
  });

  it('says nothing for a gift dated outside this month, or when there is no budget', () => {
    expect(liveBudgetHint({ ...base, date: '2027-02-27' })).toBeNull();
    const none = buildBudgetView([], null, home, today);
    expect(liveBudgetHint({ ...base, view: none })).toBeNull();
  });
});

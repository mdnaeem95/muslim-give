import { initialDraft, type DonationDraft, type FormContext } from './donation-form.js';
import {
  EARLIEST_START_MONTH,
  checkMonthly,
  firstDueDate,
  initialMonthly,
  shiftDay,
  shiftStartMonth,
  turnMonthly,
  type MonthlyDraft,
} from './monthly-form.js';
import { d, mk } from './test-support.js';

const context: FormContext = {
  home: { homeCountry: 'SG', homeCurrency: 'SGD' },
  maritalStatus: 'single',
  today: d('2027-03-20'),
};

const valid = (over: Partial<DonationDraft> = {}): DonationDraft => ({
  ...initialDraft(context),
  amountText: '50',
  category: 'mosque',
  recipientName: 'Masjid Sultan',
  ...over,
});

const monthly = (over: Partial<MonthlyDraft> = {}): MonthlyDraft => ({
  ...initialMonthly(context.today),
  on: true,
  ...over,
});

describe('R-REC-01 the monthly part of the Log form', () => {
  it('starts off, on today’s day, in this month, automatic', () => {
    expect(initialMonthly(d('2027-03-20'))).toEqual({
      on: false,
      day: 20,
      startMonth: '2027-03',
      mode: 'auto',
    });
  });

  it('steps the day within 1 to 31', () => {
    expect(shiftDay(15, 1)).toBe(16);
    expect(shiftDay(31, 1)).toBe(31);
    expect(shiftDay(1, -1)).toBe(1);
  });

  it('steps the start month back freely but never past this month', () => {
    expect(shiftStartMonth(mk('2027-01'), -1, context.today)).toBe('2026-12');
    expect(shiftStartMonth(mk('2027-02'), 1, context.today)).toBe('2027-03');
    expect(shiftStartMonth(mk('2027-03'), 1, context.today)).toBe('2027-03');
    expect(shiftStartMonth(EARLIEST_START_MONTH, -1, context.today)).toBe('2000-01');
  });

  it('resets a Friday-prayer occasion when switched on, and only then', () => {
    const friday = valid({ occasion: 'friday_prayer' });
    expect(turnMonthly(friday, monthly({ on: false }), true).draft.occasion).toBe('none');
    expect(turnMonthly(friday, monthly(), false).draft.occasion).toBe('friday_prayer');
    expect(
      turnMonthly(valid({ occasion: 'birthday' }), monthly({ on: false }), true).draft.occasion,
    ).toBe('birthday');
    expect(turnMonthly(friday, monthly({ on: false }), true).monthly.on).toBe(true);
  });
});

describe('R-REC-01 checking a monthly rule', () => {
  it('builds the rule from the form and the monthly choices', () => {
    const result = checkMonthly(
      valid(),
      monthly({ day: 15, mode: 'confirm', startMonth: mk('2027-01') }),
      context,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.confirmAmount).toBe(false);
    expect(result.value.rule).toEqual({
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
      startMonth: '2027-01',
      mode: 'confirm',
    });
  });

  it('ignores the hidden date, even an old one', () => {
    expect(checkMonthly(valid({ date: '2020-01-01' }), monthly(), context).ok).toBe(true);
  });

  it('never keeps a Friday-prayer occasion', () => {
    const result = checkMonthly(valid({ occasion: 'friday_prayer' }), monthly(), context);
    expect(result.ok && result.value.rule.occasion).toBe('none');
  });

  it('refuses a start month after this month', () => {
    const result = checkMonthly(valid(), monthly({ startMonth: mk('2027-04') }), context);
    expect(result.ok ? {} : result.error).toEqual({ startMonth: 'start_in_future' });
  });

  it('reports form problems and a late start month together', () => {
    const result = checkMonthly(
      valid({ amountText: '' }),
      monthly({ startMonth: mk('2027-04') }),
      context,
    );
    expect(result.ok ? {} : result.error).toEqual({
      amount: 'amount_required',
      startMonth: 'start_in_future',
    });
  });

  it('reports form problems on their own', () => {
    const result = checkMonthly(valid({ amountText: '' }), monthly(), context);
    expect(result.ok ? {} : result.error).toEqual({ amount: 'amount_required' });
  });

  it('asks for confirmation of a very large amount', () => {
    const result = checkMonthly(valid({ amountText: '2000000' }), monthly(), context);
    expect(result.ok && result.value.confirmAmount).toBe(true);
  });
});

describe('R-REC-05 the first entry date', () => {
  it('is this month when the day is still ahead', () => {
    expect(firstDueDate(25, d('2027-03-20'))).toBe('2027-03-25');
  });

  it('is next month when the day has come', () => {
    expect(firstDueDate(20, d('2027-03-20'))).toBe('2027-04-20');
    expect(firstDueDate(31, d('2027-01-31'))).toBe('2027-02-28');
  });
});

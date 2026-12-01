import type { RecurringMode } from './codes.js';
import { monthKeyOf, type CivilDate, type MonthKey } from './dates/civil-date.js';
import { addMonths, dueDateIn } from './dates/month-key.js';
import {
  checkDraft,
  type DonationDraft,
  type FormContext,
  type FormErrors,
  type NewDonation,
} from './donation-form.js';
import { err, ok, type Result } from './result.js';

/** The "Repeats every month" part of the Log form (spec 10.1, R-REC-01). */
export interface MonthlyDraft {
  readonly on: boolean;
  /** 1..31; 29, 30 and 31 mean "or the last day" in shorter months (R-REC-02). */
  readonly day: number;
  /** "Started in": not after the current month. */
  readonly startMonth: MonthKey;
  readonly mode: RecurringMode;
}

/** What a monthly rule gives: the recipient and gift fields, and when it repeats. */
export interface RuleFields extends Omit<NewDonation, 'date' | 'source'> {
  readonly dayOfMonth: number;
  readonly startMonth: MonthKey;
  readonly mode: RecurringMode;
}

/** The earliest start month the form offers; far enough back for any real standing gift. */
export const EARLIEST_START_MONTH = '2000-01' as MonthKey;

export const initialMonthly = (today: CivilDate): MonthlyDraft => ({
  on: false,
  day: Number(today.slice(8, 10)),
  startMonth: monthKeyOf(today),
  mode: 'auto',
});

/** The "Started in" stepper: one month earlier or later, never after this month. */
export function shiftStartMonth(month: MonthKey, delta: number, today: CivilDate): MonthKey {
  const shifted = addMonths(month, delta);
  const latest = monthKeyOf(today);
  if (shifted > latest) return latest;
  return shifted < EARLIEST_START_MONTH ? EARLIEST_START_MONTH : shifted;
}

/** The day-of-month stepper, kept within 1 to 31. */
export const shiftDay = (day: number, delta: number): number =>
  Math.min(31, Math.max(1, day + delta));

/**
 * Turns "Repeats every month" on or off. A Friday-prayer occasion is reset to "No specific
 * occasion" when it goes on, because a monthly rule cannot be a Friday gift (spec 10.1).
 */
export function turnMonthly(
  draft: DonationDraft,
  monthly: MonthlyDraft,
  on: boolean,
): { readonly draft: DonationDraft; readonly monthly: MonthlyDraft } {
  return {
    draft: on && draft.occasion === 'friday_prayer' ? { ...draft, occasion: 'none' } : draft,
    monthly: { ...monthly, on },
  };
}

export interface CheckedRule {
  readonly rule: RuleFields;
  /** R-MON-5: ask "Is this amount right?" before saving. */
  readonly confirmAmount: boolean;
}

/**
 * Checks the Log form as a monthly rule: every rule of an ordinary donation applies except the
 * date, which is hidden, and the start month is checked instead (spec 10.1).
 */
export function checkMonthly(
  draft: DonationDraft,
  monthly: MonthlyDraft,
  context: FormContext,
): Result<CheckedRule, FormErrors> {
  const checked = checkDraft({ ...draft, date: context.today }, context);
  const errors: FormErrors = checked.ok ? {} : { ...checked.error };
  if (monthly.startMonth > monthKeyOf(context.today)) errors.startMonth = 'start_in_future';
  if (!checked.ok || errors.startMonth !== undefined) return err(errors);
  const { donation } = checked.value;
  return ok({
    rule: {
      amountMinor: donation.amountMinor,
      currency: donation.currency,
      countryCode: donation.countryCode,
      category: donation.category,
      recipientName: donation.recipientName,
      relationship: donation.relationship,
      relationshipSide: donation.relationshipSide,
      relationshipLine: donation.relationshipLine,
      occasion: donation.occasion === 'friday_prayer' ? 'none' : donation.occasion,
      occasionOther: donation.occasionOther,
      givingType: donation.givingType,
      onBehalf: donation.onBehalf,
      onBehalfName: donation.onBehalfName,
      note: donation.note,
      dayOfMonth: monthly.day,
      startMonth: monthly.startMonth,
      mode: monthly.mode,
    },
    confirmAmount: checked.value.confirmAmount,
  });
}

/** R-REC-05: "First entry on {date}": this month's due date if it is still ahead, else next month's. */
export function firstDueDate(dayOfMonth: number, today: CivilDate): CivilDate {
  const thisMonth = monthKeyOf(today);
  const due = dueDateIn(thisMonth, dayOfMonth);
  return due > today ? due : dueDateIn(addMonths(thisMonth, 1), dayOfMonth);
}

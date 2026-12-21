import {
  backfillMonths,
  checkDraft,
  checkMonthly,
  firstDueDate,
  monthKeyOf,
  reminderMonthDay,
  type CivilDate,
  type DonationDraft,
  type DonationSource,
  type FormContext,
  type FormErrors,
  type Instant,
  type MonthDay,
  type MonthKey,
  type MonthlyDraft,
} from '@muslim-give/domain';
import { createDonation, updateDonation } from './donations.js';
import { nextHlc } from './device.js';
import type { SqlExecutor } from './executor.js';
import { createRule, generateDue } from './recurring.js';
import { upsertReminder } from './reminders.js';

export interface SaveDonationInput {
  readonly draft: DonationDraft;
  readonly context: FormContext;
  /** The new record's ID, made by the caller from a secure random source. */
  readonly id: string;
  readonly now: Instant;
  readonly wallMillis: number;
  /** The person has already answered "Is this amount right?" with yes. */
  readonly amountConfirmed: boolean;
  /** Where the entry came from when it is not typed in fresh, e.g. a reminder (R-LOG-07). */
  readonly source?: Extract<DonationSource, 'repeat_friday' | 'reminder'>;
  /**
   * "Remind me every year on this date" (R-YR-01): the reminder to make, or to update when one
   * with the same month-day and name exists (R-YR-02). Its ID is used only for a new reminder.
   */
  readonly reminder?: { readonly id: string; readonly label: string };
}

export type SaveOutcome =
  | {
      readonly status: 'saved';
      readonly id: string;
      readonly amountMinor: number;
      readonly currency: string;
      /** Set when a reminder was made or updated with the entry, with the date it repeats on. */
      readonly reminder: {
        readonly action: 'created' | 'updated';
        readonly monthDay: MonthDay;
      } | null;
    }
  | { readonly status: 'invalid'; readonly errors: FormErrors }
  | {
      readonly status: 'confirm_amount';
      readonly amountMinor: number;
      readonly currency: string;
    }
  | { readonly status: 'failed'; readonly code: string };

/**
 * The Log form's Save button (spec 10.1, R-LOG-01): checks the form, asks for the amount to be
 * confirmed when it is very large, then writes the donation and its upload together. Nothing is
 * written unless the outcome is `saved`.
 */
export function saveDonation(db: SqlExecutor, input: SaveDonationInput): SaveOutcome {
  const checked = checkDraft(input.draft, input.context);
  if (!checked.ok) return { status: 'invalid', errors: checked.error };
  const { donation } = checked.value;
  if (checked.value.confirmAmount && !input.amountConfirmed) {
    return {
      status: 'confirm_amount',
      amountMinor: donation.amountMinor,
      currency: donation.currency,
    };
  }
  return db.transaction((): SaveOutcome => {
    const hlc = nextHlc(db, input.wallMillis);
    if (!hlc.ok) return { status: 'failed', code: hlc.error.code };
    const saved = input.source === undefined ? donation : { ...donation, source: input.source };
    createDonation(db, { id: input.id, now: input.now, hlc: hlc.value, donation: saved });
    let reminder: { readonly action: 'created' | 'updated'; readonly monthDay: MonthDay } | null =
      null;
    if (input.reminder !== undefined) {
      const made = upsertReminder(db, {
        id: input.reminder.id,
        label: input.reminder.label,
        donation: saved,
        donationId: input.id,
        now: input.now,
        wallMillis: input.wallMillis,
      });
      // Undo the donation too, so the entry and its reminder are saved together or not at all.
      if (!made.ok) throw new Error(made.error.code);
      reminder = { action: made.value, monthDay: reminderMonthDay(saved.date) };
    }
    return {
      status: 'saved',
      id: input.id,
      amountMinor: donation.amountMinor,
      currency: donation.currency,
      reminder,
    };
  });
}

export interface EditDonationInput {
  readonly id: string;
  readonly draft: DonationDraft;
  readonly context: FormContext;
  readonly now: Instant;
  readonly wallMillis: number;
  readonly amountConfirmed: boolean;
}

export type EditOutcome =
  | {
      readonly status: 'saved';
      readonly id: string;
      readonly amountMinor: number;
      readonly currency: string;
    }
  | { readonly status: 'invalid'; readonly errors: FormErrors }
  | {
      readonly status: 'confirm_amount';
      readonly amountMinor: number;
      readonly currency: string;
    }
  | { readonly status: 'not_found' }
  | { readonly status: 'failed'; readonly code: string };

/**
 * The Edit form's Save button (R-LOG-05): the same checks as a new entry, then the change and its
 * upload are written together. Nothing is written unless the outcome is `saved`.
 */
export function editDonation(db: SqlExecutor, input: EditDonationInput): EditOutcome {
  const checked = checkDraft(input.draft, input.context);
  if (!checked.ok) return { status: 'invalid', errors: checked.error };
  const { donation } = checked.value;
  if (checked.value.confirmAmount && !input.amountConfirmed) {
    return {
      status: 'confirm_amount',
      amountMinor: donation.amountMinor,
      currency: donation.currency,
    };
  }
  return db.transaction((): EditOutcome => {
    const hlc = nextHlc(db, input.wallMillis);
    if (!hlc.ok) return { status: 'failed', code: hlc.error.code };
    const found = updateDonation(db, { id: input.id, now: input.now, hlc: hlc.value, donation });
    if (!found) return { status: 'not_found' };
    return {
      status: 'saved',
      id: input.id,
      amountMinor: donation.amountMinor,
      currency: donation.currency,
    };
  });
}

export interface SaveMonthlyInput {
  readonly draft: DonationDraft;
  readonly monthly: MonthlyDraft;
  readonly context: FormContext;
  /** The new rule's ID, made by the caller from a secure random source. */
  readonly id: string;
  readonly now: Instant;
  readonly wallMillis: number;
  readonly amountConfirmed: boolean;
  /** The answer to the back-fill question (R-REC-05), or null when it has not been asked. */
  readonly backfill: boolean | null;
}

export type SaveMonthlyOutcome =
  | {
      readonly status: 'saved';
      readonly id: string;
      /** Automatic months added to the log, counting the earlier ones back-filled. */
      readonly logged: number;
      /** Confirm-mode months waiting for the person. */
      readonly pending: number;
      /** When nothing was due yet, the date of the first entry. */
      readonly firstDate: CivilDate;
    }
  | { readonly status: 'invalid'; readonly errors: FormErrors }
  | {
      readonly status: 'confirm_amount';
      readonly amountMinor: number;
      readonly currency: string;
    }
  | {
      /** R-REC-05: earlier months are due, so ask whether to add them. Nothing was written. */
      readonly status: 'ask_backfill';
      readonly startMonth: MonthKey;
      readonly months: number;
    }
  | { readonly status: 'failed'; readonly code: string };

/**
 * The Log form's "Save monthly donation" (R-REC-01, R-REC-05): checks the form, asks for a very
 * large amount to be confirmed and the back-fill question to be answered, then writes the rule and
 * adds the months that are already due, all in one transaction. A failure after the rule is
 * written throws, so the whole save is undone.
 */
export function saveMonthly(db: SqlExecutor, input: SaveMonthlyInput): SaveMonthlyOutcome {
  const checked = checkMonthly(input.draft, input.monthly, input.context);
  if (!checked.ok) return { status: 'invalid', errors: checked.error };
  const { rule } = checked.value;
  if (checked.value.confirmAmount && !input.amountConfirmed) {
    return { status: 'confirm_amount', amountMinor: rule.amountMinor, currency: rule.currency };
  }
  const { today } = input.context;
  const earlier = backfillMonths(rule.startMonth, today).length;
  if (earlier > 0 && input.backfill === null) {
    return { status: 'ask_backfill', startMonth: rule.startMonth, months: earlier };
  }
  return db.transaction((): SaveMonthlyOutcome => {
    const hlc = nextHlc(db, input.wallMillis);
    if (!hlc.ok) return { status: 'failed', code: hlc.error.code };
    createRule(db, {
      id: input.id,
      now: input.now,
      hlc: hlc.value,
      rule,
      resumeFromMonth: input.backfill === false ? monthKeyOf(today) : null,
      backfillDecided: earlier > 0,
    });
    const generated = generateDue(db, today, input.now, input.wallMillis);
    if (!generated.ok) throw new Error(generated.error.code);
    return {
      status: 'saved',
      id: input.id,
      logged: generated.value.logged,
      pending: generated.value.pending,
      firstDate: firstDueDate(rule.dayOfMonth, today),
    };
  });
}

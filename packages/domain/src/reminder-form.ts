import type { CivilDate, MonthDay } from './dates/civil-date.js';

/** The longest reminder name (spec 7.5, R-YR-01). The same number the database enforces. */
export const REMINDER_LABEL_MAX = 40;

/** The "Remind me every year on this date" part of the Log form (spec 10.1, R-YR-01). */
export interface ReminderDraft {
  readonly on: boolean;
  /** What the person typed. Blank means "use the name the app suggests". */
  readonly label: string;
}

export const initialReminder: ReminderDraft = { on: false, label: '' };

/** Cuts text to `REMINDER_LABEL_MAX` characters without splitting a character in two. */
function clip(text: string): string {
  return Array.from(text).slice(0, REMINDER_LABEL_MAX).join('').trim();
}

/**
 * R-YR-01: the name a reminder is saved under. What the person typed wins; a blank box falls back
 * to the suggested name. Either is cut to the longest allowed name.
 */
export function resolveReminderLabel(typed: string, suggested: string): string {
  const own = clip(typed.trim());
  return own === '' ? clip(suggested) : own;
}

/** R-YR-03: a reminder repeats on the gift's month and day. */
export function reminderMonthDay(date: CivilDate): MonthDay {
  return date.slice(5) as MonthDay;
}

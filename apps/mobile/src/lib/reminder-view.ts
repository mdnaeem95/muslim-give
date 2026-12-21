import {
  changeCategory,
  dueReminders,
  initialDraft,
  majorText,
  reminderMonthDay,
  weekdayOf,
  type Category,
  type CivilDate,
  type DonationDraft,
  type FormContext,
  type MonthDay,
  type Occasion,
  type Relationship,
  type ReminderDraft,
} from '@muslim-give/domain';
import type { StoredReminder } from '@muslim-give/local-db';
import type { Tell } from './dashboard-view';
import { formatMinor, spokenMinor } from './money-format';

/** What the suggested name is built from: the part of the Log form that says who and why. */
export interface LabelFields {
  readonly category: Category;
  readonly recipientName: string;
  readonly relationship: Relationship | null;
  readonly occasion: Occasion;
  readonly occasionOther: string;
}

/**
 * R-YR-01: the name offered for a reminder. A birthday or anniversary reads "{who}'s birthday";
 * anything else reads "{occasion} · {who}". With no occasion it is just the person.
 */
export function suggestedLabel(fields: LabelFields, tell: Tell): string {
  const name = fields.recipientName.trim();
  const who =
    name === '' && fields.relationship !== null
      ? tell(`relationship.${fields.relationship}`)
      : name;
  if (fields.occasion === 'birthday') {
    return who === '' ? tell('occasion.birthday') : tell('reminder.label.birthday', { who });
  }
  if (fields.occasion === 'anniversary') {
    return fields.category === 'individual' && name !== ''
      ? tell('reminder.label.anniversary', { who: name })
      : tell('occasion.anniversary');
  }
  if (fields.occasion === 'none') return who;
  const other = fields.occasionOther.trim();
  const occasion =
    fields.occasion === 'other' && other !== '' ? other : tell(`occasion.${fields.occasion}`);
  return who === '' ? occasion : tell('reminder.label.other', { occasion, who });
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/** "2 March": a yearly date has no year (R-YR-03). */
export function monthDayText(monthDay: MonthDay): string {
  const month = Number(monthDay.slice(0, 2));
  return `${String(Number(monthDay.slice(3, 5)))} ${MONTHS.slice(month - 1, month).join('')}`;
}

/** "Tue, 2 March" (R-YR-04). */
export function weekdayAndDate(date: CivilDate): string {
  const day = weekdayOf(date);
  return `${WEEKDAYS.slice(day, day + 1).join('')}, ${monthDayText(reminderMonthDay(date))}`;
}

/** "Today", "Tomorrow" or "in {n} days" (R-YR-04). */
export function whenText(inDays: number, tell: Tell): string {
  if (inDays === 0) return tell('reminder.when.today');
  if (inDays === 1) return tell('reminder.when.tomorrow');
  return tell('reminder.when.days', { count: inDays });
}

/** One row of "Dates to remember" on the Dashboard (R-YR-04). */
export interface DueCard {
  readonly id: string;
  readonly title: string;
  readonly dateText: string;
  /** "Last time you gave S$50.00", or null when no amount is kept. */
  readonly lastText: string | null;
  readonly lastSpoken: string | null;
  readonly when: string;
  /** Today's reminders get the strong button style. */
  readonly isToday: boolean;
}

/** Reminders due from today to a week ahead, soonest first (R-YR-04). */
export function dueCards(
  reminders: readonly StoredReminder[],
  today: CivilDate,
  tell: Tell,
): DueCard[] {
  return dueReminders(reminders, today).map(({ reminder, date, inDays }) => {
    const gave =
      reminder.lastAmountMinor !== null && reminder.lastCurrency !== null
        ? { minor: reminder.lastAmountMinor, currency: reminder.lastCurrency }
        : null;
    return {
      id: reminder.id,
      title: reminder.label,
      dateText: weekdayAndDate(date),
      lastText:
        gave === null
          ? null
          : tell('reminder.last', { amount: formatMinor(gave.minor, gave.currency) }),
      lastSpoken:
        gave === null
          ? null
          : tell('reminder.last', { amount: spokenMinor(gave.minor, gave.currency) }),
      when: whenText(inDays, tell),
      isToday: inDays === 0,
    };
  });
}

/** One row of the Profile list (R-YR-06): the name, and its date with the last gift. */
export interface ProfileReminderRow {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
}

export function profileRows(reminders: readonly StoredReminder[]): ProfileReminderRow[] {
  return reminders.map((reminder) => ({
    id: reminder.id,
    title: reminder.label,
    subtitle: monthDayText(reminder.monthDay),
  }));
}

/**
 * R-LOG-07: the Log form filled in from a reminder (who, why, and last time's amount when it was in
 * the home currency), with the reminder ticked under its own name so saving updates it (R-YR-02).
 * The date is today, because the gift is being made now.
 */
export function presetFromReminder(
  reminder: StoredReminder,
  context: FormContext,
): { readonly draft: DonationDraft; readonly reminder: ReminderDraft } {
  const base = changeCategory(initialDraft(context), reminder.category);
  const sameCurrency =
    reminder.lastAmountMinor !== null && reminder.lastCurrency === context.home.homeCurrency;
  return {
    draft: {
      ...base,
      relationship: reminder.relationship,
      side: reminder.relationshipSide,
      line: reminder.relationshipLine,
      recipientName: reminder.recipientName ?? '',
      occasion: reminder.occasion,
      amountText: sameCurrency
        ? majorText(reminder.lastAmountMinor, context.home.homeCurrency)
        : '',
    },
    reminder: { on: true, label: reminder.label },
  };
}

/** The reminder's ID in a route parameter; a list takes its first entry, blanks are ignored. */
export function reminderIdFromParam(
  param: string | readonly string[] | undefined,
): string | undefined {
  const first = typeof param === 'string' || param === undefined ? param : param[0];
  return first === undefined || first === '' ? undefined : first;
}

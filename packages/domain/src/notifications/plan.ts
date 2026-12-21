import type { OccurrenceStatus, RecurringMode, RecurringStatus } from '../codes.js';
import {
  addDays,
  monthKeyOf,
  type CivilDate,
  type MonthDay,
  type MonthKey,
} from '../dates/civil-date.js';
import { dueDateIn, monthsInclusive } from '../dates/month-key.js';
import { isFriday } from '../friday.js';
import { hijriEventsBetween, type DatedEvent } from './islamic-dates.js';
import type { HijriAdjustment, OfficialMonthStart } from '../hijri/hijri.js';
import { nextOccurrence } from '../reminders.js';

/** Spec 11.3: how far ahead the plan looks. Later ones are added as earlier ones fire. */
export const PLAN_DAYS = 60;

/** Spec 11.3: iOS keeps at most 64 pending local notifications; 50 leaves headroom. */
export const MAX_PLANNED = 50;

/** Minutes after local midnight (spec 11.2). */
const AT = {
  islamicDay: 8 * 60,
  islamicEveningBefore: 20 * 60,
  yearly: 9 * 60,
  monthly: 10 * 60,
} as const;

/** The Android channels (spec 11.2); iOS has none and ignores this. */
export type NotificationChannel =
  'islamic_days' | 'dates_to_remember' | 'friday' | 'monthly_giving';

/**
 * What a notification says, as facts. The phone turns it into words, so the planner holds no
 * copy. An amount never appears here, and a name is null unless the person allowed names on the
 * lock screen (spec 11.2).
 */
export type NotificationMessage =
  | {
      readonly type: 'islamic_day';
      /** The event's code, which is also the occasion the Log opens with. */
      readonly eventCode: string;
      readonly phase: 'on_the_day' | 'evening_before';
      /** True until an official date is known (spec 10.9). */
      readonly expected: boolean;
    }
  | {
      readonly type: 'yearly';
      readonly reminderId: string;
      readonly label: string | null;
      readonly when: 'in_7_days' | 'today';
    }
  | { readonly type: 'friday' }
  | {
      readonly type: 'monthly_confirm';
      readonly ruleId: string;
      readonly month: MonthKey;
      readonly name: string | null;
    };

export interface PlannedNotification {
  /** Deterministic, so the phone can tell what is already scheduled (spec 11.3). */
  readonly key: string;
  readonly date: CivilDate;
  readonly minutes: number;
  readonly channel: NotificationChannel;
  readonly message: NotificationMessage;
}

export interface PlanReminder {
  readonly id: string;
  readonly label: string;
  readonly monthDay: MonthDay;
}

export interface PlanRule {
  readonly id: string;
  readonly dayOfMonth: number;
  readonly startMonth: MonthKey;
  readonly resumeFromMonth: MonthKey | null;
  readonly mode: RecurringMode;
  readonly status: RecurringStatus;
  /** Who the gift goes to, used only when names are allowed. */
  readonly recipientName: string | null;
}

export interface PlanOccurrence {
  readonly ruleId: string;
  readonly month: MonthKey;
  readonly status: OccurrenceStatus;
}

/** What the plan is made from. Nothing here is an amount. */
export interface NotificationSnapshot {
  readonly reminders: readonly PlanReminder[];
  readonly rules: readonly PlanRule[];
  readonly occurrences: readonly PlanOccurrence[];
  readonly hijriAdjustment: HijriAdjustment;
  /** The home country's announced month starts (spec 10.9), empty when none are known. */
  readonly officialStarts: readonly OfficialMonthStart[];
  /** Any entry is dated today: the Friday note is then skipped (R-FRI-04). */
  readonly hasEntryToday: boolean;
}

export interface NotificationSettings {
  /** "Show names in notifications" (spec 11.2), off by default. */
  readonly showNames: boolean;
  readonly islamicDays: boolean;
  readonly yearly: boolean;
  /** The Profile's Friday reminder switch (R-FRI-01). */
  readonly friday: boolean;
  /** Minutes after local midnight; 11:00 unless the person chose another time (R-FRI-04). */
  readonly fridayMinutes: number;
  readonly monthly: boolean;
}

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  showNames: false,
  islamicDays: true,
  yearly: true,
  friday: false,
  fridayMinutes: 11 * 60,
  monthly: true,
};

/** The phone's local date and time of day, read once for a plan. */
export interface LocalMoment {
  readonly date: CivilDate;
  readonly minutes: number;
}

/** The events that also get a note the evening before (spec 11.2). */
const EVENING_BEFORE = new Set(['ramadan', 'eid_al_fitr', 'eid_al_adha']);

function islamicDayItems(events: readonly DatedEvent[]): PlannedNotification[] {
  return events.flatMap(({ date, event, official }): PlannedNotification[] => {
    const expected = event.officiallyAnnounced && !official;
    const onTheDay: PlannedNotification = {
      key: `isl:${event.code}:${date}:day`,
      date,
      minutes: AT.islamicDay,
      channel: 'islamic_days',
      message: { type: 'islamic_day', eventCode: event.code, phase: 'on_the_day', expected },
    };
    if (!EVENING_BEFORE.has(event.code)) return [onTheDay];
    const before = addDays(date, -1);
    return [
      {
        key: `isl:${event.code}:${date}:eve`,
        date: before,
        minutes: AT.islamicEveningBefore,
        channel: 'islamic_days',
        message: { type: 'islamic_day', eventCode: event.code, phase: 'evening_before', expected },
      },
      onTheDay,
    ];
  });
}

function yearlyItems(
  reminders: readonly PlanReminder[],
  today: CivilDate,
  showNames: boolean,
): PlannedNotification[] {
  return reminders.flatMap((reminder): PlannedNotification[] => {
    const date = nextOccurrence(reminder.monthDay, today);
    const label = showNames ? reminder.label : null;
    return [
      {
        key: `yr:${reminder.id}:${date}:before`,
        date: addDays(date, -7),
        minutes: AT.yearly,
        channel: 'dates_to_remember',
        message: { type: 'yearly', reminderId: reminder.id, label, when: 'in_7_days' },
      },
      {
        key: `yr:${reminder.id}:${date}:day`,
        date,
        minutes: AT.yearly,
        channel: 'dates_to_remember',
        message: { type: 'yearly', reminderId: reminder.id, label, when: 'today' },
      },
    ];
  });
}

function fridayItems(
  today: CivilDate,
  snapshot: NotificationSnapshot,
  minutes: number,
): PlannedNotification[] {
  const items: PlannedNotification[] = [];
  for (let offset = 0; offset <= PLAN_DAYS; offset += 1) {
    const date = addDays(today, offset);
    if (!isFriday(date) || (offset === 0 && snapshot.hasEntryToday)) continue;
    items.push({
      key: `fri:${date}`,
      date,
      minutes,
      channel: 'friday',
      message: { type: 'friday' },
    });
  }
  return items;
}

function monthlyItems(
  snapshot: NotificationSnapshot,
  today: CivilDate,
  end: CivilDate,
  showNames: boolean,
): PlannedNotification[] {
  const items: PlannedNotification[] = [];
  for (const rule of snapshot.rules) {
    if (rule.mode !== 'confirm' || rule.status !== 'active') continue;
    const from =
      rule.resumeFromMonth !== null && rule.resumeFromMonth > rule.startMonth
        ? rule.resumeFromMonth
        : rule.startMonth;
    const thisMonth = monthKeyOf(today);
    for (const month of monthsInclusive(from > thisMonth ? from : thisMonth, monthKeyOf(end))) {
      const date = dueDateIn(month, rule.dayOfMonth);
      if (date < today || date > end) continue;
      const answered = snapshot.occurrences.some(
        (occurrence) =>
          occurrence.ruleId === rule.id &&
          occurrence.month === month &&
          occurrence.status !== 'pending',
      );
      if (answered) continue;
      items.push({
        key: `mon:${rule.id}:${month}`,
        date,
        minutes: AT.monthly,
        channel: 'monthly_giving',
        message: {
          type: 'monthly_confirm',
          ruleId: rule.id,
          month,
          name: showNames ? rule.recipientName : null,
        },
      });
    }
  }
  return items;
}

const isLater = (item: PlannedNotification, now: LocalMoment): boolean =>
  item.date > now.date || (item.date === now.date && item.minutes > now.minutes);

const byTime = (a: PlannedNotification, b: PlannedNotification): number =>
  a.date.localeCompare(b.date) || a.minutes - b.minutes || a.key.localeCompare(b.key);

/**
 * Spec 11.3: every notification due in the next 60 days, soonest first, each with a key that
 * stays the same from one plan to the next so the phone only adds or cancels what changed. At most
 * 50 are kept (the soonest), as iOS holds 64 pending ones. Anything whose time has passed today is
 * left out. Pure: it reads no clock and writes nothing.
 */
export function planNotifications(
  snapshot: NotificationSnapshot,
  now: LocalMoment,
  settings: NotificationSettings,
): PlannedNotification[] {
  const today = now.date;
  const end = addDays(today, PLAN_DAYS);
  const all: PlannedNotification[] = [
    ...(settings.islamicDays
      ? islamicDayItems(
          hijriEventsBetween(
            today,
            addDays(end, 1),
            snapshot.hijriAdjustment,
            snapshot.officialStarts,
          ),
        )
      : []),
    ...(settings.yearly ? yearlyItems(snapshot.reminders, today, settings.showNames) : []),
    ...(settings.friday ? fridayItems(today, snapshot, settings.fridayMinutes) : []),
    ...(settings.monthly ? monthlyItems(snapshot, today, end, settings.showNames) : []),
  ];
  return all
    .filter((item) => item.date <= end && isLater(item, now))
    .sort(byTime)
    .slice(0, MAX_PLANNED);
}

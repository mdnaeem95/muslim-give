import {
  OCCURRENCE_STATUSES,
  type CivilDate,
  type HijriAdjustment,
  type MonthKey,
  type NotificationSnapshot,
  startsFor,
} from '@muslim-give/domain';
import type { SqlExecutor } from './executor.js';
import { readCachedOfficial } from './official-cache.js';
import { listReminders } from './reminders.js';
import { readRules } from './recurring.js';
import { choice, text } from './row.js';

/**
 * What the notification plan is made from (spec 11.3), read from the phone's records. Nothing
 * here is an amount, so nothing in a notification can show one (spec 11.2). The announced month
 * starts are those fetched for the home country, if any (spec 10.9).
 */
export function readNotificationSnapshot(
  db: SqlExecutor,
  today: CivilDate,
  hijriAdjustment: HijriAdjustment,
  homeCountry: string,
): NotificationSnapshot {
  return {
    reminders: listReminders(db).map((reminder) => ({
      id: reminder.id,
      label: reminder.label,
      monthDay: reminder.monthDay,
    })),
    rules: readRules(db).map((rule) => ({
      id: rule.id,
      dayOfMonth: rule.dayOfMonth,
      startMonth: rule.startMonth,
      resumeFromMonth: rule.resumeFromMonth,
      mode: rule.mode,
      status: rule.status,
      recipientName: rule.recipientName,
    })),
    occurrences: db
      .all('select rule_id, month, status from recurring_occurrences where deleted = 0')
      .map((row) => ({
        ruleId: text(row.rule_id),
        month: text(row.month) as MonthKey,
        status: choice(OCCURRENCE_STATUSES, row.status),
      })),
    hijriAdjustment,
    officialStarts: startsFor(readCachedOfficial(db), homeCountry),
    hasEntryToday:
      db.all('select 1 from donations where date = ? and deleted = 0 limit 1', [today]).length > 0,
  };
}

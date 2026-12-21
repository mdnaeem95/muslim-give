import {
  DEFAULT_NOTIFICATION_SETTINGS,
  makeCivilDate,
  planNotifications,
} from '@muslim-give/domain';
import {
  readNotificationSnapshot,
  readScheduled,
  saveScheduled,
  type SqlExecutor,
  type StoredProfile,
} from '@muslim-give/local-db';
import { t } from '../i18n';
import {
  syncSchedule,
  wantedFrom,
  type PermissionState,
  type WantedNotification,
} from '../lib/notification-view';
import { logger } from '../observability/logger';
import { systemSchedule } from '../platform/notifications';
import { readSystemDay, readSystemMinutes } from '../platform/system-clock';

/**
 * Spec 11.3: makes what the phone has scheduled equal to the plan, from the records on this phone.
 * The app calls it when something changes and the daily background task calls it too, so a phone
 * that is not opened for days still has the next 60 days planned. Nothing is cancelled until the
 * phone has said whether notifications are allowed, and not allowed means nothing is wanted.
 */
export async function planAndSchedule(
  db: SqlExecutor,
  input: {
    readonly permission: PermissionState | null;
    readonly showNames: boolean;
    /** Minutes after midnight the Friday note comes (R-FRI-04). */
    readonly fridayMinutes: number;
    readonly profile: StoredProfile | null;
  },
): Promise<void> {
  const { permission, showNames, fridayMinutes, profile } = input;
  if (permission === null || profile === null) return;
  let wanted: WantedNotification[] = [];
  if (permission === 'granted') {
    const day = readSystemDay();
    const date = makeCivilDate(day.year, day.month, day.day);
    const snapshot = readNotificationSnapshot(
      db,
      date,
      profile.hijriAdjust,
      profile.homeCountryCode,
    );
    const plan = planNotifications(
      snapshot,
      { date, minutes: readSystemMinutes() },
      {
        ...DEFAULT_NOTIFICATION_SETTINGS,
        showNames,
        friday: profile.fridayReminder,
        fridayMinutes,
      },
    );
    wanted = wantedFrom(plan, t);
  }
  const outcome = await syncSchedule(wanted, readScheduled(db), systemSchedule);
  saveScheduled(db, outcome.entries);
  if (outcome.failed > 0) logger.error('notify.schedule_failed', { failed: outcome.failed });
}

import { makeCivilDate } from '@muslim-give/domain';
import {
  generateDue,
  readCachedLists,
  readCachedOfficial,
  readProfile,
  saveCachedList,
  saveCachedOfficial,
} from '@muslim-give/local-db';
import * as BackgroundTask from 'expo-background-task';
import { openDatabaseAsync } from 'expo-sqlite';
import * as TaskManager from 'expo-task-manager';
import { createExpoPort } from '../data/expo-port';
import { planAndSchedule } from '../data/notification-plan';
import { refreshQuietly } from '../lib/background-refresh';
import { runSteps, taskSucceeded } from '../lib/background-run';
import { refreshOfficialDates } from '../lib/official-sync';
import { refreshReferenceLists } from '../lib/reference-sync';
import { createSqlExecutor } from '../lib/sql-executor';
import { logger } from '../observability/logger';
import { officialPort, referencePort } from '../sync/firestore-native';
import { readFridayMinutes, readPermission, readShowNames } from './notifications';
import { readSystemDay, readSystemInstant, readSystemMillis } from './system-clock';

/** The one background task (spec 11.5). */
export const BACKGROUND_TASK = 'muslim-give-daily';

/** Spec 11.5: at most once in 24 hours. The system may run it later, or not at all. */
const MINIMUM_INTERVAL_MINUTES = 24 * 60;

/**
 * Spec 11.5: generates the monthly gifts that have fallen due, then plans the notifications again,
 * so a phone that is not opened for days still has its next 60 days scheduled. After that it looks
 * for newer announced Hijri dates and newer mosque and charity lists (spec 10.9, 12.6), and plans
 * again if there are new dates. It opens the database on its own, because no screen is running,
 * and writes only what the app writes. It does not sync the donations: that stays with the app,
 * which syncs when it opens. Nothing relies on this running.
 */
async function runDaily(): Promise<boolean> {
  const raw = await openDatabaseAsync('muslim-give.db');
  try {
    await raw.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    // No outbox signal: no sync is listening, and the app sends the queue when it next opens.
    const db = createSqlExecutor(createExpoPort(raw));
    const replan = async (): Promise<void> => {
      await planAndSchedule(db, {
        permission: await readPermission(),
        showNames: readShowNames(),
        fridayMinutes: readFridayMinutes(),
        profile: readProfile(db),
      });
    };
    const report = await runSteps(
      [
        {
          name: 'generate',
          run: () => {
            const day = readSystemDay();
            const result = generateDue(
              db,
              makeCivilDate(day.year, day.month, day.day),
              readSystemInstant(),
              readSystemMillis(),
            );
            if (!result.ok) throw new Error(result.error.code);
            return Promise.resolve();
          },
        },
        { name: 'replan', run: replan },
        {
          // After the plan is made, so a slow or missing connection cannot cost the plan.
          name: 'official',
          run: async () => {
            const profile = readProfile(db);
            if (profile === null) return;
            const day = readSystemDay();
            const kept = await refreshQuietly(
              'background.official',
              () =>
                refreshOfficialDates(
                  officialPort,
                  readCachedOfficial(db),
                  profile.homeCountryCode,
                  makeCivilDate(day.year, day.month, day.day),
                  (document) => {
                    saveCachedOfficial(db, document, readSystemInstant());
                  },
                ),
              logger,
            );
            if (kept > 0) await replan();
          },
        },
        {
          name: 'reference',
          run: async () => {
            await refreshQuietly(
              'background.reference',
              () =>
                refreshReferenceLists(referencePort, readCachedLists(db), (list) => {
                  saveCachedList(db, list, readSystemInstant());
                }),
              logger,
            );
          },
        },
      ],
      readSystemMillis,
    );
    if (report.failed.length > 0) logger.error('background.step_failed', { failed: report.failed });
    return taskSucceeded(report);
  } finally {
    await raw.closeAsync();
  }
}

// Defined when this file loads, at the top of the app, because no screen exists when the system
// starts the app in the background.
TaskManager.defineTask(BACKGROUND_TASK, async () => {
  try {
    return (await runDaily())
      ? BackgroundTask.BackgroundTaskResult.Success
      : BackgroundTask.BackgroundTaskResult.Failed;
  } catch (error: unknown) {
    logger.failure('background.failed', error);
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** Asks the system to run the task about daily. Safe to call at every start. */
export async function registerBackgroundTask(): Promise<void> {
  const status = await BackgroundTask.getStatusAsync();
  if (status !== BackgroundTask.BackgroundTaskStatus.Available) return;
  await BackgroundTask.registerTaskAsync(BACKGROUND_TASK, {
    minimumInterval: MINIMUM_INTERVAL_MINUTES,
  });
}

import { makeCivilDate } from '@muslim-give/domain';
import { generateDue, readProfile } from '@muslim-give/local-db';
import * as BackgroundTask from 'expo-background-task';
import { openDatabaseAsync } from 'expo-sqlite';
import * as TaskManager from 'expo-task-manager';
import { createExpoPort } from '../data/expo-port';
import { planAndSchedule } from '../data/notification-plan';
import { runSteps, taskSucceeded } from '../lib/background-run';
import { createSqlExecutor } from '../lib/sql-executor';
import { logger } from '../observability/logger';
import { readPermission, readShowNames } from './notifications';
import { readSystemDay, readSystemInstant, readSystemMillis } from './system-clock';

/** The one background task (spec 11.5). */
export const BACKGROUND_TASK = 'muslim-give-daily';

/** Spec 11.5: at most once in 24 hours. The system may run it later, or not at all. */
const MINIMUM_INTERVAL_MINUTES = 24 * 60;

/**
 * Spec 11.5: generates the monthly gifts that have fallen due, then plans the notifications again,
 * so a phone that is not opened for days still has its next 60 days scheduled. It opens the
 * database on its own, because no screen is running, and writes only what the app writes. It does
 * not sync: that stays with the app, which syncs when it opens. Nothing relies on this running.
 */
async function runDaily(): Promise<boolean> {
  const raw = await openDatabaseAsync('muslim-give.db');
  try {
    await raw.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    // No outbox signal: no sync is listening, and the app sends the queue when it next opens.
    const db = createSqlExecutor(createExpoPort(raw));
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
        {
          name: 'replan',
          run: async () => {
            await planAndSchedule(db, {
              permission: await readPermission(),
              showNames: readShowNames(),
              profile: readProfile(db),
            });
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

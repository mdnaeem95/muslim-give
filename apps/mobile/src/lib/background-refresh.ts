import type { Logger } from '@muslim-give/observability';
import type { ReferenceRefresh } from './reference-sync';

/**
 * Spec 11.5, 12.6: one fetch of server data for the daily background task. A phone with no signal
 * is the usual reason it fails, so a failure is a warning and not an error, and the step still
 * counts as done: the next run, or the next time the app opens, tries again. Answers how many
 * documents were kept, so the caller can plan the notifications again when there are new ones.
 */
export async function refreshQuietly(
  event: string,
  work: () => Promise<ReferenceRefresh>,
  log: Pick<Logger, 'warn'>,
): Promise<number> {
  try {
    const result = await work();
    if (result.skipped.length > 0) log.warn(`${event}_skipped`, { count: result.skipped.length });
    return result.saved.length;
  } catch {
    log.warn(`${event}_unavailable`);
    return 0;
  }
}

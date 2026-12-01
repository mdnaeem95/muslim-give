import { instantMillis, type Instant } from '@muslim-give/domain';

/** Spec 8.5: a sync starts 2 seconds after the last local write. */
export const WRITE_DEBOUNCE_MS = 2_000;
/** When a whole sync run itself fails unexpectedly, try again after this long. */
export const CRASH_RETRY_MS = 30_000;
/** After a pull stopped early (offline, a server hiccup), try again after this long. */
export const PULL_RETRY_MS = 30_000;
/** Never wake sooner than this, so a due-now row cannot spin the app. */
const MIN_RETRY_MS = 1_000;

export type SyncReason = 'start' | 'foreground' | 'write' | 'network' | 'remote';

export interface SyncOutcome {
  /** Run again after this many milliseconds (a back-off is running), or null when nothing waits. */
  readonly retryInMs: number | null;
}

export interface SyncRunnerDeps {
  readonly sync: () => Promise<SyncOutcome>;
  /** Runs `run` after `delayMs`; returns a function that cancels it. */
  readonly schedule: (run: () => void, delayMs: number) => () => void;
  /** Reports an unexpected failure by code only (spec 13). */
  readonly report: (event: 'sync.failed', code: string) => void;
}

export interface SyncRunner {
  request(reason: SyncReason): void;
  stop(): void;
}

/** How long until the back-off ends, from the earliest waiting row; null when none waits. */
export function retryDelayMs(retryAt: Instant | null, nowMillis: number): number | null {
  return retryAt === null ? null : Math.max(MIN_RETRY_MS, instantMillis(retryAt) - nowMillis);
}

/**
 * Spec 8.5: one sync at a time (a request that arrives meanwhile makes exactly one more run),
 * writes debounced by 2 s, and a timer for the next back-off. Other reasons run at once.
 */
export function createSyncRunner(deps: SyncRunnerDeps): SyncRunner {
  let running = false;
  let again = false;
  let stopped = false;
  let cancelDebounce: (() => void) | null = null;
  let cancelRetry: (() => void) | null = null;

  const wantsAnother = (): boolean => again;
  const isStopped = (): boolean => stopped;

  const clearTimers = (): void => {
    cancelDebounce?.();
    cancelDebounce = null;
    cancelRetry?.();
    cancelRetry = null;
  };

  const go = async (): Promise<void> => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    let retryInMs: number | null = null;
    do {
      again = false;
      try {
        retryInMs = (await deps.sync()).retryInMs;
      } catch (error: unknown) {
        deps.report('sync.failed', codeOf(error));
        retryInMs = CRASH_RETRY_MS;
      }
    } while (wantsAnother() && !isStopped());
    running = false;
    if (retryInMs !== null && !isStopped()) {
      cancelRetry = deps.schedule(() => {
        cancelRetry = null;
        void go();
      }, retryInMs);
    }
  };

  return {
    request: (reason) => {
      if (stopped) return;
      if (reason === 'write') {
        cancelDebounce?.();
        cancelDebounce = deps.schedule(() => {
          cancelDebounce = null;
          void go();
        }, WRITE_DEBOUNCE_MS);
        return;
      }
      clearTimers();
      void go();
    },
    stop: () => {
      stopped = true;
      clearTimers();
    },
  };
}

function codeOf(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const { code } = error as { readonly code: unknown };
    if (typeof code === 'string' && code !== '') return code;
  }
  return 'sync.unknown';
}

/** Spec 8.5: when to run again, from the push's back-off and whether the pull had to stop early. */
export function nextRetryMs(pushRetryMs: number | null, pullFailed: boolean): number | null {
  if (!pullFailed) return pushRetryMs;
  return pushRetryMs === null ? PULL_RETRY_MS : Math.min(pushRetryMs, PULL_RETRY_MS);
}

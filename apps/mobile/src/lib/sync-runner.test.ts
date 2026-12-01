import type { Instant } from '@muslim-give/domain';
import {
  CRASH_RETRY_MS,
  createSyncRunner,
  nextRetryMs,
  PULL_RETRY_MS,
  retryDelayMs,
  WRITE_DEBOUNCE_MS,
  type SyncOutcome,
} from './sync-runner';

interface Timer {
  readonly delay: number;
  readonly run: () => void;
  cancelled: boolean;
}

function setup(outcomes: (() => Promise<SyncOutcome>)[]) {
  const timers: Timer[] = [];
  const reports: string[] = [];
  let calls = 0;
  const runner = createSyncRunner({
    sync: () => {
      const next = outcomes[Math.min(calls, outcomes.length - 1)];
      calls += 1;
      return (next ?? (() => Promise.resolve({ retryInMs: null })))();
    },
    schedule: (run, delay) => {
      const timer: Timer = {
        delay,
        run: () => {
          timer.cancelled = true;
          run();
        },
        cancelled: false,
      };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    report: (event, code) => {
      reports.push(`${event}:${code}`);
    },
  });
  const live = (): Timer[] => timers.filter((t) => !t.cancelled);
  return { runner, timers, live, reports, calls: () => calls };
}

const done =
  (retryInMs: number | null = null) =>
  (): Promise<SyncOutcome> =>
    Promise.resolve({ retryInMs });
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe('retryDelayMs', () => {
  const at = (text: string): Instant => text as Instant;
  it('is null when nothing waits, else the time left, at least a second', () => {
    expect(retryDelayMs(null, 0)).toBeNull();
    const base = Date.parse('2027-01-01T00:00:10.000Z');
    expect(retryDelayMs(at('2027-01-01T00:00:10.000Z'), base - 5_000)).toBe(5_000);
    expect(retryDelayMs(at('2027-01-01T00:00:10.000Z'), base + 60_000)).toBe(1_000);
  });
});

describe('createSyncRunner (spec 8.5)', () => {
  it('runs at once for a start, a return to the foreground and regained network', async () => {
    const { runner, calls } = setup([done()]);
    runner.request('start');
    await settle();
    runner.request('foreground');
    await settle();
    runner.request('network');
    await settle();
    expect(calls()).toBe(3);
  });

  it('waits 2 s after the last write, and a newer write restarts the wait', async () => {
    const { runner, timers, live, calls } = setup([done()]);
    runner.request('write');
    runner.request('write');
    expect(timers.map((t) => t.delay)).toEqual([WRITE_DEBOUNCE_MS, WRITE_DEBOUNCE_MS]);
    expect(live()).toHaveLength(1);
    expect(calls()).toBe(0);
    live()[0]?.run();
    await settle();
    expect(calls()).toBe(1);
    expect(live()).toHaveLength(0);
  });

  it('does not wait out the debounce when something else asks to run', async () => {
    const { runner, live, calls } = setup([done()]);
    runner.request('write');
    runner.request('foreground');
    await settle();
    expect(calls()).toBe(1);
    expect(live()).toHaveLength(0);
  });

  it('runs one sync at a time, and a request meanwhile makes exactly one more run', async () => {
    let release: () => void = () => undefined;
    const first = (): Promise<SyncOutcome> =>
      new Promise((resolve) => {
        release = () => {
          resolve({ retryInMs: null });
        };
      });
    const { runner, calls } = setup([first, done()]);
    runner.request('start');
    runner.request('foreground');
    runner.request('network');
    await settle();
    expect(calls()).toBe(1);
    release();
    await settle();
    expect(calls()).toBe(2);
  });

  it('schedules the next run when a back-off is waiting', async () => {
    const { runner, live, calls } = setup([done(4_000), done()]);
    runner.request('start');
    await settle();
    expect(live().map((t) => t.delay)).toEqual([4_000]);
    live()[0]?.run();
    await settle();
    expect(calls()).toBe(2);
    expect(live()).toHaveLength(0);
  });

  it('replaces a waiting retry when something else runs the sync first', async () => {
    const { runner, live } = setup([done(4_000), done()]);
    runner.request('start');
    await settle();
    runner.request('foreground');
    await settle();
    expect(live()).toHaveLength(0);
  });

  it('reports an unexpected failure by code only and tries again later', async () => {
    const boom = (): Promise<SyncOutcome> =>
      Promise.reject(Object.assign(new Error('x'), { code: 'outbox.corrupt_row' }));
    const odd = (): Promise<SyncOutcome> => Promise.reject(new Error('secret'));
    const blank = (): Promise<SyncOutcome> =>
      Promise.reject(Object.assign(new Error('x'), { code: '' }));
    const { runner, live, reports } = setup([boom, odd, blank]);
    runner.request('start');
    await settle();
    expect(live().map((t) => t.delay)).toEqual([CRASH_RETRY_MS]);
    runner.request('foreground');
    await settle();
    runner.request('foreground');
    await settle();
    expect(reports).toEqual([
      'sync.failed:outbox.corrupt_row',
      'sync.failed:sync.unknown',
      'sync.failed:sync.unknown',
    ]);
  });

  it('does nothing after stop, and a run in flight schedules nothing', async () => {
    let release: () => void = () => undefined;
    const slow = (): Promise<SyncOutcome> =>
      new Promise((resolve) => {
        release = () => {
          resolve({ retryInMs: 5_000 });
        };
      });
    const { runner, live, calls } = setup([slow]);
    runner.request('start');
    runner.request('write');
    runner.stop();
    expect(live()).toHaveLength(0);
    release();
    await settle();
    expect(live()).toHaveLength(0);
    runner.request('start');
    runner.request('write');
    await settle();
    expect(calls()).toBe(1);
  });

  it('does not rerun after stop even when a request was queued', async () => {
    let release: () => void = () => undefined;
    const slow = (): Promise<SyncOutcome> =>
      new Promise((resolve) => {
        release = () => {
          resolve({ retryInMs: null });
        };
      });
    const { runner, calls } = setup([slow, done()]);
    runner.request('start');
    runner.request('foreground');
    runner.stop();
    release();
    await settle();
    expect(calls()).toBe(1);
  });
});

describe('nextRetryMs', () => {
  it('follows the push back-off, or a fixed wait when the pull stopped early', () => {
    expect(nextRetryMs(null, false)).toBeNull();
    expect(nextRetryMs(4_000, false)).toBe(4_000);
    expect(nextRetryMs(null, true)).toBe(PULL_RETRY_MS);
    expect(nextRetryMs(4_000, true)).toBe(4_000);
    expect(nextRetryMs(900_000, true)).toBe(PULL_RETRY_MS);
  });
});

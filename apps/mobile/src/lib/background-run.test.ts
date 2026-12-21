import {
  BACKGROUND_BUDGET_MS,
  runSteps,
  taskSucceeded,
  type BackgroundStep,
} from './background-run';

const step = (
  name: string,
  run: () => Promise<void> = () => Promise.resolve(),
): BackgroundStep => ({
  name,
  run,
});

/** A clock that moves only when a step says so. */
const clock = (): { now: () => number; advance: (ms: number) => void } => {
  let value = 1_000;
  return {
    now: () => value,
    advance: (ms) => {
      value += ms;
    },
  };
};

describe('spec 11.5: the daily background task', () => {
  it('runs the steps in order', async () => {
    const order: string[] = [];
    const time = clock();
    const report = await runSteps(
      [
        step('generate', () => {
          order.push('generate');
          return Promise.resolve();
        }),
        step('replan', () => {
          order.push('replan');
          return Promise.resolve();
        }),
      ],
      time.now,
    );
    expect(order).toEqual(['generate', 'replan']);
    expect(report).toEqual({ done: ['generate', 'replan'], failed: [], skipped: [] });
  });

  it('keeps going after a failing step, and says which failed', async () => {
    const time = clock();
    const report = await runSteps(
      [step('generate', () => Promise.reject(new Error('locked'))), step('replan')],
      time.now,
    );
    expect(report).toEqual({ done: ['replan'], failed: ['generate'], skipped: [] });
  });

  it('skips what is left once the 25 seconds are used up', async () => {
    const time = clock();
    const report = await runSteps(
      [
        step('generate', () => {
          time.advance(BACKGROUND_BUDGET_MS);
          return Promise.resolve();
        }),
        step('replan'),
      ],
      time.now,
    );
    expect(report).toEqual({ done: ['generate'], failed: [], skipped: ['replan'] });
  });

  it('still starts a step with a second to spare', async () => {
    const time = clock();
    const report = await runSteps(
      [
        step('generate', () => {
          time.advance(BACKGROUND_BUDGET_MS - 1);
          return Promise.resolve();
        }),
        step('replan'),
      ],
      time.now,
    );
    expect(report.done).toEqual(['generate', 'replan']);
  });

  it('takes the budget as a parameter', async () => {
    const time = clock();
    const report = await runSteps(
      [
        step('a', () => {
          time.advance(10);
          return Promise.resolve();
        }),
        step('b'),
      ],
      time.now,
      10,
    );
    expect(report.skipped).toEqual(['b']);
  });

  it('reports failure to the system only when nothing got done', () => {
    expect(taskSucceeded({ done: ['a'], failed: ['b'], skipped: [] })).toBe(true);
    expect(taskSucceeded({ done: [], failed: ['a'], skipped: [] })).toBe(false);
    expect(taskSucceeded({ done: [], failed: [], skipped: ['a'] })).toBe(true);
  });
});

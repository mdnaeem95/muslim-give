import { refreshQuietly } from './background-refresh';

function logs(): {
  warn: (event: string, fields?: Readonly<Record<string, unknown>>) => void;
  seen: unknown[];
} {
  const seen: unknown[] = [];
  return {
    seen,
    warn: (event, fields) => {
      seen.push(fields === undefined ? [event] : [event, fields]);
    },
  };
}

describe('spec 11.5, 12.6: fetching in the background', () => {
  it('answers how many documents were kept, and says nothing when all went well', async () => {
    const log = logs();
    const saved = await refreshQuietly(
      'background.official',
      () => Promise.resolve({ saved: ['SG_1448', 'SG_1449'], skipped: [] }),
      log,
    );
    expect(saved).toBe(2);
    expect(log.seen).toEqual([]);
  });

  it('warns about documents it did not keep, and still counts the ones it did', async () => {
    const log = logs();
    const saved = await refreshQuietly(
      'background.official',
      () => Promise.resolve({ saved: ['SG_1448'], skipped: ['SG_1447', 'SG_1449'] }),
      log,
    );
    expect(saved).toBe(1);
    expect(log.seen).toEqual([['background.official_skipped', { count: 2 }]]);
  });

  it('turns a failure, such as no signal, into a warning and keeps nothing', async () => {
    const log = logs();
    const saved = await refreshQuietly(
      'background.reference',
      () => Promise.reject(new Error('offline')),
      log,
    );
    expect(saved).toBe(0);
    expect(log.seen).toEqual([['background.reference_unavailable']]);
  });
});

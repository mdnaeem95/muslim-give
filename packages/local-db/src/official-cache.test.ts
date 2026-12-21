import type { CivilDate, Instant, OfficialDates } from '@muslim-give/domain';
import type { SqlExecutor } from './executor.js';
import { readCachedOfficial, saveCachedOfficial } from './official-cache.js';
import { insert, openExecutor, type TestDb } from './test-support.js';

const NOW = '2027-03-05T01:02:03.000Z' as Instant;
const DAY = (value: string): CivilDate => value as CivilDate;
const SG: OfficialDates = {
  key: 'SG_1448',
  countryCode: 'SG',
  hijriYear: 1448,
  version: 2,
  starts: [
    { year: 1448, month: 9, start: DAY('2027-02-09') },
    { year: 1448, month: 10, start: DAY('2027-03-10') },
  ],
};

let db: TestDb;
let executor: SqlExecutor;
beforeEach(() => {
  ({ db, executor } = openExecutor());
});

describe('the official-dates cache (spec 12.6)', () => {
  it('is empty before anything is fetched', () => {
    expect(readCachedOfficial(executor)).toEqual([]);
  });

  it('keeps a document and reads it back', () => {
    saveCachedOfficial(executor, SG, NOW);
    expect(readCachedOfficial(executor)).toEqual([SG]);
  });

  it('replaces the document held for the same key', () => {
    saveCachedOfficial(executor, SG, NOW);
    const newer = {
      ...SG,
      version: 3,
      starts: [{ year: 1448, month: 9, start: DAY('2027-02-08') }],
    };
    saveCachedOfficial(executor, newer, NOW);
    expect(readCachedOfficial(executor)).toEqual([newer]);
  });

  it('keeps several documents, in key order', () => {
    saveCachedOfficial(executor, { ...SG, key: 'SG_1448' }, NOW);
    saveCachedOfficial(executor, { ...SG, key: 'MY_1448', countryCode: 'MY' }, NOW);
    expect(readCachedOfficial(executor).map((doc) => doc.key)).toEqual(['MY_1448', 'SG_1448']);
  });

  it('skips a row that is not a valid document', () => {
    insert(db, 'official_dates_cache', { key: 'SG_1447', events: '{', updated_at: NOW });
    insert(db, 'official_dates_cache', {
      key: 'SG_1449',
      events: JSON.stringify({ version: 0, monthStarts: {} }),
      updated_at: NOW,
    });
    saveCachedOfficial(executor, SG, NOW);
    expect(readCachedOfficial(executor)).toEqual([SG]);
  });
});

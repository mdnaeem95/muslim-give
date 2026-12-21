import type { Instant, ReferenceList } from '@muslim-give/domain';
import type { SqlExecutor } from './executor.js';
import { readCachedLists, saveCachedList } from './ref-cache.js';
import { insert, openExecutor, type TestDb } from './test-support.js';

const NOW = '2027-03-05T01:02:03.000Z' as Instant;
const LIST: ReferenceList = {
  id: 'mosques-SG',
  version: 2,
  items: [
    { id: 'a', name: 'Masjid A', active: true },
    { id: 'b', name: 'Masjid B', active: false },
  ],
};

let db: TestDb;
let executor: SqlExecutor;
beforeEach(() => {
  ({ db, executor } = openExecutor());
});

describe('the reference list cache (spec 12.6)', () => {
  it('is empty before anything is fetched', () => {
    expect(readCachedLists(executor)).toEqual([]);
  });

  it('keeps a list, retired items included, and reads it back', () => {
    saveCachedList(executor, LIST, NOW);
    expect(readCachedLists(executor)).toEqual([LIST]);
  });

  it('replaces the list held for the same ID', () => {
    saveCachedList(executor, LIST, NOW);
    saveCachedList(executor, { ...LIST, version: 3, items: [] }, NOW);
    expect(readCachedLists(executor)).toEqual([{ ...LIST, version: 3, items: [] }]);
  });

  it('keeps several lists, in ID order', () => {
    saveCachedList(executor, { ...LIST, id: 'mosques-SG' }, NOW);
    saveCachedList(executor, { ...LIST, id: 'charities-SG' }, NOW);
    expect(readCachedLists(executor).map((list) => list.id)).toEqual([
      'charities-SG',
      'mosques-SG',
    ]);
  });

  it('skips a row that is not a valid list', () => {
    insert(db, 'ref_cache', { list_id: 'bad-json', version: 1, items: '{', updated_at: NOW });
    insert(db, 'ref_cache', { list_id: 'bad-list', version: 0, items: '[]', updated_at: NOW });
    saveCachedList(executor, LIST, NOW);
    expect(readCachedLists(executor)).toEqual([LIST]);
  });
});

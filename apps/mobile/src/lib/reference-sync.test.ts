import type { ReferenceList } from '@muslim-give/domain';
import { refreshReferenceLists, type ReferencePort } from './reference-sync';

const doc = (version: number, name = 'Masjid New'): unknown => ({
  version,
  items: [{ id: 'n', name, active: true }],
});

function port(
  versions: unknown,
  docs: Record<string, unknown>,
): ReferencePort & { readonly asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    readVersions: () => Promise.resolve(versions),
    readList: (id) => {
      asked.push(id);
      const found = docs[id];
      if (found instanceof Error) return Promise.reject(found);
      return Promise.resolve(found ?? null);
    },
  };
}

const kept = (): { list: ReferenceList[]; keep: (l: ReferenceList) => void } => {
  const list: ReferenceList[] = [];
  return {
    list,
    keep: (l) => {
      list.push(l);
    },
  };
};

describe('refreshing the reference lists (spec 12.6)', () => {
  it('fetches only the lists the server has on a newer version, and keeps them', async () => {
    const source = port({ 'mosques-SG': 2, 'charities-SG': 1 }, { 'mosques-SG': doc(2) });
    const store = kept();
    const result = await refreshReferenceLists(source, [], store.keep);
    expect(source.asked).toEqual(['mosques-SG']);
    expect(result).toEqual({ saved: ['mosques-SG'], skipped: [] });
    expect(store.list).toEqual([
      { id: 'mosques-SG', version: 2, items: [{ id: 'n', name: 'Masjid New', active: true }] },
    ]);
  });

  it('does not fetch what is already held, from the cache or the bundle', async () => {
    const held: ReferenceList = { id: 'mosques-SG', version: 5, items: [] };
    const source = port({ 'mosques-SG': 5, 'charities-SG': 1 }, {});
    const result = await refreshReferenceLists(source, [held], kept().keep);
    expect(source.asked).toEqual([]);
    expect(result).toEqual({ saved: [], skipped: [] });
  });

  it('skips a list that is missing, broken, not newer than held, or fails to read', async () => {
    const source = port(
      { 'mosques-SG': 3, 'charities-SG': 3, 'mosques-SA-symbolic': 3 },
      {
        'mosques-SG': doc(1),
        'charities-SG': { version: 'x' },
        'mosques-SA-symbolic': new Error('offline'),
      },
    );
    const store = kept();
    const result = await refreshReferenceLists(source, [], store.keep);
    expect(result.saved).toEqual([]);
    expect(result.skipped.slice().sort()).toEqual([
      'charities-SG',
      'mosques-SA-symbolic',
      'mosques-SG',
    ]);
    expect(store.list).toEqual([]);
  });

  it('skips a list with no document, and keeps going with the next', async () => {
    const source = port({ 'mosques-SG': 2, 'charities-SG': 2 }, { 'charities-SG': doc(2) });
    const result = await refreshReferenceLists(source, [], kept().keep);
    expect(result).toEqual({ saved: ['charities-SG'], skipped: ['mosques-SG'] });
  });

  it('counts a failing keep as skipped, not as saved', async () => {
    const source = port({ 'mosques-SG': 2 }, { 'mosques-SG': doc(2) });
    const result = await refreshReferenceLists(source, [], () => {
      throw new Error('disk full');
    });
    expect(result).toEqual({ saved: [], skipped: ['mosques-SG'] });
  });

  it('lets a failure to read the versions through', async () => {
    const failing: ReferencePort = {
      readVersions: () => Promise.reject(new Error('offline')),
      readList: () => Promise.resolve(null),
    };
    await expect(refreshReferenceLists(failing, [], kept().keep)).rejects.toThrow('offline');
  });

  it('ignores a versions document that is not a map', async () => {
    const result = await refreshReferenceLists(port(null, {}), [], kept().keep);
    expect(result).toEqual({ saved: [], skipped: [] });
  });
});

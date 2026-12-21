import { fromHijri, parseCivilDate, type CivilDate, type OfficialDates } from '@muslim-give/domain';
import { refreshOfficialDates, type OfficialPort } from './official-sync';

const TODAY = fromHijri({ year: 1448, month: 8, day: 10 }) ?? ('' as CivilDate);
const RAMADAN = fromHijri({ year: 1448, month: 9, day: 1 }) ?? '';
const doc = (version: number, month = '9'): unknown => ({
  version,
  monthStarts: { [month]: RAMADAN },
});

function port(
  versions: unknown,
  docs: Record<string, unknown>,
): OfficialPort & { readonly asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    readVersions: () => Promise.resolve(versions),
    readDocument: (key) => {
      asked.push(key);
      const found = docs[key];
      if (found instanceof Error) return Promise.reject(found);
      return Promise.resolve(found ?? null);
    },
  };
}

const kept = (): { list: OfficialDates[]; keep: (d: OfficialDates) => void } => {
  const list: OfficialDates[] = [];
  return {
    list,
    keep: (d) => {
      list.push(d);
    },
  };
};

const held = (key: string, version: number): OfficialDates => ({
  key,
  countryCode: key.slice(0, 2),
  hijriYear: Number(key.slice(3)),
  version,
  starts: [],
});

describe('refreshing the announced dates (spec 10.9, 12.6)', () => {
  it('fetches the home country documents the server has on a newer version, and keeps them', async () => {
    const source = port({ SG_1448: 1, MY_1448: 4 }, { SG_1448: doc(1) });
    const store = kept();
    const result = await refreshOfficialDates(source, [], 'SG', TODAY, store.keep);
    expect(source.asked).toEqual(['SG_1448']);
    expect(result).toEqual({ saved: ['SG_1448'], skipped: [] });
    expect(store.list.map((d) => [d.key, d.version])).toEqual([['SG_1448', 1]]);
  });

  it('does not fetch what is already held', async () => {
    const source = port({ SG_1448: 2 }, { SG_1448: doc(2) });
    const store = kept();
    const result = await refreshOfficialDates(
      source,
      [held('SG_1448', 2)],
      'SG',
      TODAY,
      store.keep,
    );
    expect(source.asked).toEqual([]);
    expect(result).toEqual({ saved: [], skipped: [] });
  });

  it('replaces a held document with a newer one', async () => {
    const source = port({ SG_1448: 3 }, { SG_1448: doc(3) });
    const store = kept();
    const result = await refreshOfficialDates(
      source,
      [held('SG_1448', 2)],
      'SG',
      TODAY,
      store.keep,
    );
    expect(result.saved).toEqual(['SG_1448']);
  });

  it('skips a missing, failing, invalid or not-newer document and goes on with the others', async () => {
    const source = port(
      { SG_1447: 1, SG_1448: 5, SG_1449: 1 },
      { SG_1447: new Error('offline'), SG_1448: doc(3), SG_1449: null },
    );
    const store = kept();
    const result = await refreshOfficialDates(
      source,
      [held('SG_1448', 3)],
      'SG',
      TODAY,
      store.keep,
    );
    expect(result).toEqual({ saved: [], skipped: ['SG_1447', 'SG_1448', 'SG_1449'] });
    expect(store.list).toEqual([]);
  });

  it('keeps nothing when the document is for the wrong month numbers', async () => {
    const source = port({ SG_1448: 1 }, { SG_1448: doc(1, '13') });
    const result = await refreshOfficialDates(source, [], 'SG', TODAY, kept().keep);
    expect(result.skipped).toEqual(['SG_1448']);
  });

  it('lets a failure to read the versions through, for the caller to log', async () => {
    const failing: OfficialPort = {
      readVersions: () => Promise.reject(new Error('offline')),
      readDocument: () => Promise.resolve(null),
    };
    await expect(refreshOfficialDates(failing, [], 'SG', TODAY, kept().keep)).rejects.toThrow(
      'offline',
    );
  });

  it('has nothing to fetch outside the Hijri table, and asks nothing', async () => {
    const parsed = parseCivilDate('1937-01-01');
    const before = parsed.ok ? parsed.value : TODAY;
    const source = port({ SG_1448: 1 }, { SG_1448: doc(1) });
    const result = await refreshOfficialDates(source, [], 'SG', before, kept().keep);
    expect(result).toEqual({ saved: [], skipped: [] });
    expect(source.asked).toEqual([]);
  });
});

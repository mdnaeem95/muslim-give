import {
  BUNDLED_LISTS,
  bundledList,
  defaultRecipient,
  referenceListId,
  searchReference,
  usedBefore,
  type ReferenceList,
} from './lists.js';

describe('which list a recipient comes from (spec 10.1, R-CTY-05)', () => {
  it('uses the Singapore lists for a gift in Singapore', () => {
    expect(referenceListId('mosque', 'SG', 'home')).toBe('mosques-SG');
    expect(referenceListId('charity', 'SG', 'home')).toBe('charities-SG');
    expect(referenceListId('mosque', 'SG', 'overseas')).toBe('mosques-SG');
  });

  it('uses the symbolic mosques only for a mosque overseas in Saudi Arabia', () => {
    expect(referenceListId('mosque', 'SA', 'overseas')).toBe('mosques-SA-symbolic');
    expect(referenceListId('mosque', 'SA', 'home')).toBeNull();
    expect(referenceListId('charity', 'SA', 'overseas')).toBeNull();
  });

  it('has no list anywhere else, so the person types the name', () => {
    expect(referenceListId('mosque', 'MY', 'home')).toBeNull();
    expect(referenceListId('charity', null, 'overseas')).toBeNull();
  });

  it('every list it names is bundled', () => {
    for (const id of ['mosques-SG', 'charities-SG', 'mosques-SA-symbolic']) {
      expect(bundledList(id)?.id).toBe(id);
    }
    expect(bundledList('mosques-MY')).toBeNull();
    expect(bundledList(null)).toBeNull();
  });
});

describe('the bundled snapshot (spec 12.6)', () => {
  it('holds the 70 mosques in the Muis directory, each as a Masjid', () => {
    const list = BUNDLED_LISTS['mosques-SG'];
    expect(list?.items).toHaveLength(70);
    expect(list?.items.every((item) => item.name.startsWith('Masjid '))).toBe(true);
    expect(list?.items.some((item) => item.name === 'Masjid Sultan')).toBe(true);
    expect(list?.items.some((item) => item.name === "Masjid Ba'alwie")).toBe(true);
  });

  it('gives every item a stable, unique ID within its list and is all active at first', () => {
    for (const list of Object.values(BUNDLED_LISTS)) {
      const ids = list.items.map((item) => item.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(list.items.every((item) => item.active)).toBe(true);
      expect(list.version).toBe(1);
    }
    expect(BUNDLED_LISTS['mosques-SG']?.items.find((i) => i.name === "Masjid Ba'alwie")?.id).toBe(
      'sg-mosque-masjid-ba-alwie',
    );
  });

  it('starts the symbolic list with Masjid al-Haram', () => {
    expect(BUNDLED_LISTS['mosques-SA-symbolic']?.items[0]?.name).toBe('Masjid al-Haram');
  });
});

describe('Masjid al-Haram is preselected overseas in Saudi Arabia', () => {
  it('only for a mosque there', () => {
    expect(defaultRecipient('mosque', 'SA')).toBe('Masjid al-Haram');
    expect(defaultRecipient('mosque', 'SG')).toBe('');
    expect(defaultRecipient('mosque', null)).toBe('');
    expect(defaultRecipient('charity', 'SA')).toBe('');
  });
});

const sample: ReferenceList = {
  id: 'sample',
  version: 2,
  items: [
    { id: 'a', name: 'Masjid Sultan', active: true },
    { id: 'b', name: 'Masjid Al-Falah', active: true },
    { id: 'c', name: 'Sultan Trust', active: true },
    { id: 'd', name: 'Masjid Retired', active: false },
  ],
};

describe('searching a list (spec 6.5)', () => {
  it('keeps the list order for an empty search, and leaves out retired items', () => {
    expect(searchReference(sample, '  ').map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });

  it('puts names that start with the text before names with a word that does', () => {
    expect(searchReference(sample, 'sul').map((item) => item.id)).toEqual(['c', 'a']);
  });

  it('ignores case and accents, and finds a word inside a name', () => {
    expect(searchReference(sample, 'FALAH').map((item) => item.id)).toEqual(['b']);
    expect(searchReference(sample, 'masjid s').map((item) => item.id)).toEqual(['a']);
    expect(searchReference(sample, 'xyz')).toEqual([]);
  });

  it('does not offer a retired item', () => {
    expect(searchReference(sample, 'retired')).toEqual([]);
  });
});

describe('"Used before" (spec 10.1)', () => {
  it('lists past names that are not in the list, each once, in the order given', () => {
    expect(
      usedBefore(['Local Fund', 'masjid sultan', ' local fund ', null, '', 'Zakat Aid'], sample),
    ).toEqual(['Local Fund', 'Zakat Aid']);
  });

  it('lists everything when there is no list', () => {
    expect(usedBefore(['A', 'a', 'B'], null)).toEqual(['A', 'B']);
  });
});

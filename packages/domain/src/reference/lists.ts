import { foldForSearch } from '../countries/countries.js';

/** Spec 12.6: one entry of a reference list. Retired entries stay, inactive, so old entries resolve. */
export interface ReferenceItem {
  readonly id: string;
  readonly name: string;
  readonly active: boolean;
}

export interface ReferenceList {
  readonly id: string;
  readonly version: number;
  readonly items: readonly ReferenceItem[];
}

export type RecipientKind = 'mosque' | 'charity';

/**
 * Which list a gift's recipient comes from (spec 10.1, R-CTY-05), or null when there is none and
 * the person types the name. Singapore has mosque and charity lists; overseas in Saudi Arabia has
 * the symbolic mosques. Everywhere else it is free text.
 */
export function referenceListId(
  kind: RecipientKind,
  countryCode: string | null,
  where: 'home' | 'overseas',
): string | null {
  if (countryCode === 'SG') return kind === 'mosque' ? 'mosques-SG' : 'charities-SG';
  if (countryCode === 'SA' && where === 'overseas' && kind === 'mosque') {
    return 'mosques-SA-symbolic';
  }
  return null;
}

/** "Masjid al-Haram" is filled in for a gift to a mosque overseas in Saudi Arabia (spec 10.1). */
export function defaultRecipient(category: string, countryCode: string | null): string {
  return category === 'mosque' && countryCode === 'SA' ? 'Masjid al-Haram' : '';
}

/** A stable ID from a prefix and a name: lower case, letters and digits, joined by hyphens. */
function slug(prefix: string, name: string): string {
  const words = foldForSearch(name)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${prefix}-${words}`;
}

function list(id: string, prefix: string, names: readonly string[]): ReferenceList {
  return {
    id,
    version: 1,
    items: names.map((name) => ({ id: slug(prefix, name), name, active: true })),
  };
}

/**
 * The mosques in the Muis directory (muis.gov.sg/mosque/Our-Mosques/Mosque-Directory), 70 of them,
 * under the names Muis uses.
 */
const SINGAPORE_MOSQUES = [
  'Abdul Aleem Siddique',
  'Abdul Gafoor',
  'Abdul Hamid Kampung Pasiran',
  'Ahmad',
  'Ahmad Ibrahim',
  'Al-Abdul Razak',
  'Al-Abrar',
  'Al-Amin',
  'Al-Ansar',
  'Al-Falah',
  'Al-Firdaus',
  'Al-Huda',
  'Al-Iman',
  'Al-Islah',
  'Al-Istighfar',
  'Al-Istiqamah',
  'Alkaff Kampung Melayu',
  'Alkaff Upper Serangoon',
  'Al-Khair',
  'Al-Mawaddah',
  'Al-Mukminin',
  'Al-Muttaqin',
  'Al-Taqua',
  'Angullia',
  'An-Nahdhah',
  'An-Nur',
  'Ar-Raudhah',
  'Assyafaah',
  'Assyakirin',
  "Ba'alwie",
  'Bencoolen',
  'Burhani',
  'Darul Aman',
  'Darul Ghufran',
  'Darul Makmur',
  'Darussalam',
  'En-Naeem',
  'Haji Mohd Salleh (G)',
  'Haji Muhammad Salleh (P)',
  'Haji Yusoff',
  'Hajjah Fatimah',
  'Hajjah Rahimabi',
  'Hang Jebat',
  'Hasanah',
  'Hussain Sulaiman',
  'Jamae Chulia',
  'Jamek Queenstown',
  'Jamiyah Ar-Rabitah',
  'Kampong Delta',
  'Kampung Siglap',
  'Kassim',
  'Khadijah',
  'Khalid',
  'Maarof',
  'Malabar',
  'Moulana Mohd Ali',
  'Muhajirin',
  'Mujahidin',
  'Mydin',
  'Omar Kg Melaka',
  'Omar Salmah',
  'Petempatan Melayu Sembawang',
  'Pulau Bukom',
  'Pusara Aman',
  'Sallim Mattar',
  'Sultan',
  'Tasek Utara',
  'Tentera Di Raja',
  'Wak Tanjong',
  'Yusof Ishak',
] as const;

/**
 * A starting list of Singapore Muslim organisations. The server list (spec 12.6) replaces it
 * without a release, so it can be corrected and extended.
 */
const SINGAPORE_CHARITIES = [
  'Association of Muslim Professionals (AMP)',
  'Jamiyah Singapore',
  'Mercy Relief',
  'Muhammadiyah Association of Singapore',
  'Muslim Kidney Action Association (MKAC)',
  'Muslimin Trust Fund Association',
  'Persatuan Pemudi Islam Singapura (PPIS)',
  'Pertapis Education and Welfare Centre',
  'Rahmatan Lil Alamin Foundation (RLAF)',
  'Yayasan MENDAKI',
  'Young Women Muslim Association (YWMA)',
] as const;

const SYMBOLIC_MOSQUES = [
  'Masjid al-Haram',
  'Masjid an-Nabawi',
  'Masjid Quba',
  'Masjid al-Qiblatayn',
] as const;

/** Spec 12.6: the app bundles a snapshot of every list, so the first open, even offline, has them. */
export const BUNDLED_LISTS: Readonly<Record<string, ReferenceList>> = {
  'mosques-SG': list(
    'mosques-SG',
    'sg-mosque',
    SINGAPORE_MOSQUES.map((name) => `Masjid ${name}`),
  ),
  'charities-SG': list('charities-SG', 'sg-charity', SINGAPORE_CHARITIES),
  'mosques-SA-symbolic': list('mosques-SA-symbolic', 'sa-mosque', SYMBOLIC_MOSQUES),
};

/** The bundled list with this ID, or null. */
export function bundledList(id: string | null): ReferenceList | null {
  return id === null ? null : (BUNDLED_LISTS[id] ?? null);
}

/**
 * The active entries that match what was typed, best first: names that start with the text, then
 * names where a word starts with it. Accents and case are ignored, and an empty search keeps the
 * list's own order (spec 6.5).
 */
export function searchReference(source: ReferenceList, query: string): readonly ReferenceItem[] {
  const active = source.items.filter((item) => item.active);
  const needle = foldForSearch(query);
  if (needle === '') return active;
  const starts: ReferenceItem[] = [];
  const words: ReferenceItem[] = [];
  for (const item of active) {
    const name = foldForSearch(item.name);
    if (name.startsWith(needle)) starts.push(item);
    else if (name.split(/[^a-z0-9']+/).some((word) => word.startsWith(needle))) words.push(item);
  }
  return [...starts, ...words];
}

/**
 * The organisations the person gave to before that are not in the list, newest first, each once
 * (spec 10.1, "Used before"). Names are compared ignoring case and spaces at the ends.
 */
export function usedBefore(
  pastNames: readonly (string | null)[],
  source: ReferenceList | null,
): readonly string[] {
  const known = new Set<string>((source?.items ?? []).map((item) => foldForSearch(item.name)));
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of pastNames) {
    const name = raw?.trim() ?? '';
    const key = foldForSearch(name);
    if (name === '' || known.has(key) || seen.has(key)) continue;
    seen.add(key);
    result.push(name);
  }
  return result;
}

/** Limits on a list from the server, so a bad document cannot fill the phone (spec 12.6). */
export const REFERENCE_LIMITS = { items: 1000, id: 100, name: 120 } as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseItem(value: unknown): ReferenceItem | null {
  if (!isRecord(value)) return null;
  const { id, name, active } = value;
  if (typeof id !== 'string' || id === '' || id.length > REFERENCE_LIMITS.id) return null;
  if (typeof name !== 'string' || name.trim() === '' || name.length > REFERENCE_LIMITS.name) {
    return null;
  }
  if (typeof active !== 'boolean') return null;
  return { id, name: name.trim(), active };
}

/**
 * A list as the server or the phone's cache holds it, or null when anything is wrong with it: the
 * app then keeps the list it has. A list is taken whole or not at all.
 */
export function parseReferenceList(id: string, raw: unknown): ReferenceList | null {
  if (!isRecord(raw)) return null;
  const { version, items } = raw;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return null;
  if (!Array.isArray(items) || items.length > REFERENCE_LIMITS.items) return null;
  const parsed: ReferenceItem[] = [];
  const seen = new Set<string>();
  for (const value of items as unknown[]) {
    const item = parseItem(value);
    if (item === null || seen.has(item.id)) return null;
    seen.add(item.id);
    parsed.push(item);
  }
  return { id, version, items: parsed };
}

/** The version of each list the app already holds: the bundled one, or a newer one from the cache. */
export function heldVersions(cached: readonly ReferenceList[]): Readonly<Record<string, number>> {
  const held: Record<string, number> = {};
  for (const [id, bundled] of Object.entries(BUNDLED_LISTS)) held[id] = bundled.version;
  for (const list of cached) {
    const current = held[list.id];
    if (current !== undefined && list.version > current) held[list.id] = list.version;
  }
  return held;
}

/** Every list in use: the bundled one, replaced by the cached one when that is newer. */
export function currentLists(
  cached: readonly ReferenceList[],
): Readonly<Record<string, ReferenceList>> {
  const lists: Record<string, ReferenceList> = { ...BUNDLED_LISTS };
  for (const list of cached) {
    const current = lists[list.id];
    if (current !== undefined && list.version > current.version) lists[list.id] = list;
  }
  return lists;
}

/**
 * The lists to fetch: those the server says are on a newer version than the app holds. It reads
 * `config/app.referenceVersions` (spec 12.6); lists the app does not know are ignored, and so is a
 * version that is not a whole number.
 */
export function listsToFetch(
  held: Readonly<Record<string, number>>,
  served: unknown,
): readonly string[] {
  if (!isRecord(served)) return [];
  return Object.entries(held)
    .filter(([id, have]) => {
      const version = served[id];
      return typeof version === 'number' && Number.isInteger(version) && version > have;
    })
    .map(([id]) => id);
}

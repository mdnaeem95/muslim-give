import { parseCivilDate, toEpochDay } from '../dates/civil-date.js';
import { fromHijri, type OfficialMonthStart } from './hijri.js';

/**
 * Spec 12.6: `officialDates/{countryCode}_{hijriYear}` holds `monthStarts` (Hijri month number to
 * the Gregorian date the authority announced), a `version` and the source. These are the checks
 * the phone applies to what it fetched; the publish function applies stricter ones first.
 */
export interface OfficialDates {
  /** `SG_1448`: the document ID, and the key in `config/app.officialDatesVersions`. */
  readonly key: string;
  readonly countryCode: string;
  readonly hijriYear: number;
  readonly version: number;
  readonly starts: readonly OfficialMonthStart[];
}

/** A start further than this from the table's is not taken: it is more likely a typing error. */
export const OFFICIAL_SANITY_DAYS = 5;

const KEY = /^[A-Z]{2}_[0-9]{4}$/;

export const officialKey = (countryCode: string, hijriYear: number): string =>
  `${countryCode}_${String(hijriYear)}`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The announced month starts in a document, or null when anything is wrong with it (the phone then
 * keeps what it has). Every month number must be 1 to 12, every date a real date, and every date
 * within `OFFICIAL_SANITY_DAYS` of the calculated start of that month. At least one start is needed.
 */
export function parseOfficialDates(key: string, raw: unknown): OfficialDates | null {
  if (!KEY.test(key) || !isRecord(raw)) return null;
  const countryCode = key.slice(0, 2);
  const hijriYear = Number(key.slice(3));
  const { version, monthStarts } = raw;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return null;
  if (!isRecord(monthStarts)) return null;
  const starts: OfficialMonthStart[] = [];
  for (const [name, value] of Object.entries(monthStarts)) {
    const month = Number(name);
    if (!Number.isInteger(month) || month < 1 || month > 12 || String(month) !== name) return null;
    const parsed = typeof value === 'string' ? parseCivilDate(value) : null;
    const calculated = fromHijri({ year: hijriYear, month, day: 1 });
    if (parsed === null || !parsed.ok || calculated === null) return null;
    if (Math.abs(toEpochDay(parsed.value) - toEpochDay(calculated)) > OFFICIAL_SANITY_DAYS) {
      return null;
    }
    starts.push({ year: hijriYear, month, start: parsed.value });
  }
  return starts.length === 0 ? null : { key, countryCode, hijriYear, version, starts };
}

/** What the phone keeps for one document: only what it reads back (spec 12.6 `monthStarts`). */
export function officialDatesJson(dates: OfficialDates): string {
  const monthStarts: Record<string, string> = {};
  for (const { month, start } of dates.starts) monthStarts[String(month)] = start;
  return JSON.stringify({ version: dates.version, monthStarts });
}

/** The announced month starts for one country, from every document held. */
export function startsFor(
  documents: readonly OfficialDates[],
  countryCode: string,
): readonly OfficialMonthStart[] {
  return documents.filter((doc) => doc.countryCode === countryCode).flatMap((doc) => doc.starts);
}

/** The version of each document held, by key. */
export function heldOfficialVersions(
  documents: readonly OfficialDates[],
): Readonly<Record<string, number>> {
  const held: Record<string, number> = {};
  for (const doc of documents) held[doc.key] = doc.version;
  return held;
}

/**
 * The documents to fetch: those the server names in `config/app.officialDatesVersions` for the home
 * country, for the Hijri year before, this year or the year after, on a version newer than held. A
 * document for another country or a far-off year is not needed on this phone.
 */
export function officialDatesToFetch(
  held: Readonly<Record<string, number>>,
  served: unknown,
  countryCode: string,
  hijriYear: number,
): readonly string[] {
  if (!isRecord(served)) return [];
  return Object.entries(served)
    .filter(([key, version]) => {
      if (!KEY.test(key) || key.slice(0, 2) !== countryCode) return false;
      if (Math.abs(Number(key.slice(3)) - hijriYear) > 1) return false;
      return typeof version === 'number' && Number.isInteger(version) && version > (held[key] ?? 0);
    })
    .map(([key]) => key);
}

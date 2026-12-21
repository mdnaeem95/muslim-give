import {
  heldOfficialVersions,
  officialDatesToFetch,
  parseOfficialDates,
  toHijri,
  type CivilDate,
  type OfficialDates,
} from '@muslim-give/domain';
import type { ReferenceRefresh } from './reference-sync';

/** Where the announced dates come from: `config/app` and `officialDates/{key}` (spec 12.6). */
export interface OfficialPort {
  /** The `officialDatesVersions` map in `config/app`, as the server sent it. */
  readonly readVersions: () => Promise<unknown>;
  /** One `officialDates/{key}` document, as the server sent it, or null when there is none. */
  readonly readDocument: (key: string) => Promise<unknown>;
}

/**
 * Brings the phone's announced month starts up to date (spec 10.9, R-HIJ-07): asks the server which
 * documents are current, fetches those for the home country, for this Hijri year and the ones next
 * to it, that are newer than what is held, and keeps each one that passes the checks. A document
 * that fails does not stop the others, and one that is not newer than the version the server named
 * is not kept. Failing to read the versions throws, for the caller to log; the phone keeps what it
 * has. Outside the Hijri table there is nothing to fetch.
 */
export async function refreshOfficialDates(
  port: OfficialPort,
  cached: readonly OfficialDates[],
  countryCode: string,
  today: CivilDate,
  keep: (document: OfficialDates) => void,
): Promise<ReferenceRefresh> {
  const hijri = toHijri(today, 0);
  if (hijri === null) return { saved: [], skipped: [] };
  const held = heldOfficialVersions(cached);
  const wanted = officialDatesToFetch(held, await port.readVersions(), countryCode, hijri.year);
  const saved: string[] = [];
  const skipped: string[] = [];
  for (const key of wanted) {
    try {
      const document = parseOfficialDates(key, await port.readDocument(key));
      if (document === null || document.version <= (held[key] ?? 0)) {
        skipped.push(key);
        continue;
      }
      keep(document);
      saved.push(key);
    } catch {
      skipped.push(key);
    }
  }
  return { saved, skipped };
}

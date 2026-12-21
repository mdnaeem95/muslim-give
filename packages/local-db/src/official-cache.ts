import {
  officialDatesJson,
  parseOfficialDates,
  type Instant,
  type OfficialDates,
} from '@muslim-give/domain';
import type { SqlExecutor } from './executor.js';
import { text } from './row.js';

/**
 * The official-dates documents last fetched from the server (spec 12.6), kept on this phone only:
 * they are the same for everyone, so they are never uploaded and need no sync columns. A row that
 * cannot be read back as a valid document is skipped, so the calculated dates are used instead.
 */
export function readCachedOfficial(db: SqlExecutor): OfficialDates[] {
  const documents: OfficialDates[] = [];
  for (const raw of db.all('select key, events from official_dates_cache order by key', [])) {
    let stored: unknown;
    try {
      stored = JSON.parse(text(raw.events));
    } catch {
      continue;
    }
    const document = parseOfficialDates(text(raw.key), stored);
    if (document !== null) documents.push(document);
  }
  return documents;
}

/** Keeps a fetched document, replacing the one held for the same key. */
export function saveCachedOfficial(db: SqlExecutor, document: OfficialDates, now: Instant): void {
  db.run(
    `insert into official_dates_cache (key, events, updated_at) values (?, ?, ?)
     on conflict(key) do update set
       events = excluded.events, updated_at = excluded.updated_at`,
    [document.key, officialDatesJson(document), now],
  );
}

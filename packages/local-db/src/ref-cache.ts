import { parseReferenceList, type Instant, type ReferenceList } from '@muslim-give/domain';
import type { SqlExecutor } from './executor.js';
import { text } from './row.js';

/**
 * The reference lists last fetched from the server (spec 12.6), kept on this phone only: they are
 * the same for everyone, so they are never uploaded and need no sync columns. A row that cannot be
 * read back as a valid list is skipped; the bundled list is used instead.
 */
export function readCachedLists(db: SqlExecutor): ReferenceList[] {
  const lists: ReferenceList[] = [];
  for (const raw of db.all('select list_id, version, items from ref_cache order by list_id', [])) {
    let items: unknown;
    try {
      items = JSON.parse(text(raw.items));
    } catch {
      continue;
    }
    const list = parseReferenceList(text(raw.list_id), {
      version: raw.version,
      items,
    });
    if (list !== null) lists.push(list);
  }
  return lists;
}

/** Keeps a fetched list, replacing the one held for the same ID. */
export function saveCachedList(db: SqlExecutor, list: ReferenceList, now: Instant): void {
  db.run(
    `insert into ref_cache (list_id, version, items, updated_at) values (?, ?, ?, ?)
     on conflict(list_id) do update set
       version = excluded.version, items = excluded.items, updated_at = excluded.updated_at`,
    [list.id, list.version, JSON.stringify(list.items), now],
  );
}

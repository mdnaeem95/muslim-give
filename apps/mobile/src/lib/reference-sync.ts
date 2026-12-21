import {
  heldVersions,
  listsToFetch,
  parseReferenceList,
  type ReferenceList,
} from '@muslim-give/domain';

/** Where the lists come from: `config/app` and `reference/{listId}` on the server (spec 12.6). */
export interface ReferencePort {
  /** The `referenceVersions` map in `config/app`, as the server sent it. */
  readonly readVersions: () => Promise<unknown>;
  /** One `reference/{listId}` document, as the server sent it, or null when there is none. */
  readonly readList: (id: string) => Promise<unknown>;
}

export interface ReferenceRefresh {
  /** The lists that were fetched, checked and kept. */
  readonly saved: readonly string[];
  /** The lists that were not kept: a failed read, a missing document, or a list that did not pass. */
  readonly skipped: readonly string[];
}

/**
 * Brings the phone's lists up to date: asks the server which versions are current, fetches only the
 * lists that are newer than what is held, and keeps each one that passes the checks. A list that
 * fails does not stop the others, and a list that is not newer than the version the server named
 * is not kept, so a mixed-up document cannot take the place of a good one. Failing to read the
 * versions throws, for the caller to log; the phone keeps what it has.
 */
export async function refreshReferenceLists(
  port: ReferencePort,
  cached: readonly ReferenceList[],
  keep: (list: ReferenceList) => void,
): Promise<ReferenceRefresh> {
  const held = heldVersions(cached);
  const served = await port.readVersions();
  const saved: string[] = [];
  const skipped: string[] = [];
  const newer = new Set(listsToFetch(held, served));
  for (const [id, have] of Object.entries(held)) {
    if (!newer.has(id)) continue;
    try {
      const list = parseReferenceList(id, await port.readList(id));
      if (list === null || list.version <= have) {
        skipped.push(id);
        continue;
      }
      keep(list);
      saved.push(id);
    } catch {
      skipped.push(id);
    }
  }
  return { saved, skipped };
}

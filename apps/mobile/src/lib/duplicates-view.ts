import type { StoredDonation } from '@muslim-give/local-db';
import { formatCivilDate } from './format';
import { describeDonation, type Say } from './log-view';
import { formatMinor, spokenMinor } from './money-format';

/** One entry of a group of entries that look the same (spec 9.5). */
export interface DuplicateEntry {
  readonly id: string;
  /** "Entry 2": the entries of a group are told apart by number, note and where they came from. */
  readonly title: string;
  readonly detail: string;
}

/** One group of likely duplicates, ready to show. */
export interface DuplicateCard {
  /** Stable for as long as the group has the same entries; used to remember "Keep all". */
  readonly key: string;
  /** Who the gift went to. */
  readonly title: string;
  /** "S$12.50 · 5 Mar 2027". */
  readonly subtitle: string;
  /** What a screen reader says for the amount line. */
  readonly spoken: string;
  readonly entries: readonly DuplicateEntry[];
}

/** The key of a group of entries. It changes when an entry leaves the group. */
export const duplicateKey = (ids: readonly string[]): string => ids.join('|');

/**
 * The groups to show: those the person has not chosen to keep, with at least two entries still
 * on the phone (`donations` is every live entry; an ID not in it is skipped).
 */
export function duplicateCards(
  groups: readonly (readonly string[])[],
  donations: readonly StoredDonation[],
  kept: ReadonlySet<string>,
  say: Say,
): DuplicateCard[] {
  const byId = new Map<string, StoredDonation>(
    donations.map((donation) => [donation.id, donation]),
  );
  const cards: DuplicateCard[] = [];
  for (const ids of groups) {
    const key = duplicateKey(ids);
    if (kept.has(key)) continue;
    const rows = ids.flatMap((id) => byId.get(id) ?? []);
    const [first] = rows;
    if (first === undefined || rows.length < 2) continue;
    const amount = formatMinor(first.amountMinor, first.currency);
    cards.push({
      key,
      title: describeDonation(first, say).title,
      subtitle: `${amount} · ${formatCivilDate(first.date)}`,
      spoken: `${spokenMinor(first.amountMinor, first.currency)}, ${formatCivilDate(first.date)}`,
      entries: rows.map((row, index) => ({
        id: row.id,
        title: `${say('duplicates.entry')} ${String(index + 1)}`,
        detail: `${row.note ?? say('duplicates.noNote')} · ${say(`duplicates.source.${row.source}`)}`,
      })),
    });
  }
  return cards;
}

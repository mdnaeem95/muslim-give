import {
  OCCASION_GROUPS,
  addDays,
  foldForSearch,
  parseCivilDate,
  relationshipLabel,
  type CivilDate,
  type FormErrorCode,
  type RelationshipLabel,
} from '@muslim-give/domain';
import type { StoredDonation } from '@muslim-give/local-db';
import type en from '../i18n/en.json';
import { formatCivilDate } from './format';

/** Spec 10.1: the quick amounts under the amount box. */
export const AMOUNT_CHIPS = [2, 5, 10, 20, 50, 100] as const;

/** A key in the copy catalog; a misspelt or missing one is a compile error. */
export type CopyKey = Extract<keyof typeof en, string>;

export type Say = (key: CopyKey) => string;

/** The copy key for a validation message (spec 10.1). */
export const errorKey = (code: FormErrorCode): CopyKey => `log.error.${code}`;

/** "Uncle (maternal, spouse's side)" (R-REL-04), from the label parts and a translator. */
export function relationshipText(label: RelationshipLabel, say: Say): string {
  const base = say(`relationship.${label.base}`);
  if (label.qualifiers.length === 0) return base;
  const qualifiers = label.qualifiers.map((qualifier) =>
    say(`relationship.qualifier.${qualifier}`),
  );
  return `${base} (${qualifiers.join(', ')})`;
}

export interface ChoiceRow {
  readonly key: string;
  readonly label: string;
}

export interface ChoiceGroup {
  readonly title: string | null;
  readonly rows: readonly ChoiceRow[];
}

/**
 * Narrows a grouped list by what was typed: accents and capitals ignored, groups with no match
 * dropped. A blank search shows everything.
 */
export function filterGroups(groups: readonly ChoiceGroup[], query: string): ChoiceGroup[] {
  const needle = foldForSearch(query.trim());
  return groups
    .map((group) => ({
      title: needle === '' ? group.title : null,
      rows: group.rows.filter((row) => foldForSearch(row.label).includes(needle)),
    }))
    .filter((group) => group.rows.length > 0);
}

/** One line of "Latest entries" (R-LOG-04): who, when and why. */
export interface DonationLine {
  readonly title: string;
  readonly subtitle: string;
}

export function describeDonation(donation: StoredDonation, say: Say): DonationLine {
  const who =
    donation.recipientName ??
    (donation.relationship === null
      ? say(`log.category.${donation.category}`)
      : relationshipText(
          relationshipLabel(
            donation.relationship,
            donation.relationshipSide,
            donation.relationshipLine,
          ),
          say,
        ));
  const when = formatCivilDate(donation.date);
  const why = donation.occasion === 'none' ? null : say(`occasion.${donation.occasion}`);
  return { title: who, subtitle: why === null ? when : `${when} · ${why}` };
}

/** One group of rows with no heading, each labelled with the copy for its code. */
export function plainGroup<K extends string>(
  codes: readonly K[],
  keyOf: (code: K) => CopyKey,
  say: Say,
): ChoiceGroup[] {
  return [{ title: null, rows: codes.map((code) => ({ key: code, label: say(keyOf(code)) })) }];
}

const OCCASION_GROUP_IDS = [
  'life_events',
  'doa_gatherings',
  'prayers',
  'islamic_dates',
  'other',
] as const satisfies readonly (keyof typeof OCCASION_GROUPS)[];

/** The occasions as the Log form groups them (spec 10.1). */
export function occasionGroups(say: Say): ChoiceGroup[] {
  return OCCASION_GROUP_IDS.map((group) => ({
    title: say(`occasion.group.${group}`),
    rows: OCCASION_GROUPS[group].map((code) => ({ key: code, label: say(`occasion.${code}`) })),
  }));
}
/**
 * The date one day earlier or later, never after today (spec 10.1: a gift cannot be dated in the
 * future). A date that cannot be read starts again from today.
 */
export function shiftDate(date: string, days: number, today: CivilDate): CivilDate {
  const parsed = parseCivilDate(date);
  if (!parsed.ok) return today;
  const shifted = addDays(parsed.value, days);
  return shifted > today ? today : shifted;
}

/** The code a picker's chosen key stands for, or undefined if the key is not one of the codes. */
export function pick<T extends string>(codes: readonly T[], key: string): T | undefined {
  return codes.find((code) => code === key);
}

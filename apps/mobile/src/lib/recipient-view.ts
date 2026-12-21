import {
  foldForSearch,
  referenceListId,
  searchReference,
  usedBefore,
  type Category,
  type RecipientKind,
  type ReferenceList,
} from '@muslim-give/domain';
import type { Say } from './log-view';

/** What the recipient field offers for a gift (spec 10.1): a list to choose from, or typing only. */
export interface RecipientSetup {
  readonly kind: RecipientKind;
  /** The list for this country, or null where the person types the name (R-CTY-05). */
  readonly list: ReferenceList | null;
}

/** A row in the recipient list, shaped for the shared picker sheet. */
export interface RecipientRow {
  readonly key: string;
  readonly label: string;
  readonly detail: string;
  readonly accessibilityLabel: string;
  readonly selected: boolean;
}

export interface RecipientSection {
  readonly title: string | null;
  readonly data: readonly RecipientRow[];
}

export type RecipientChoice =
  | { readonly kind: 'name'; readonly name: string }
  | { readonly kind: 'other' };

const OTHER_KEY = 'other';

/**
 * The recipient field for a gift, or null for an individual, who is always typed. A mosque or
 * charity gets the list of the country it was given in, when there is one: the home country for a
 * gift at home, the chosen country overseas (spec 10.1, R-CTY-05). `lists` are the ones in use, the
 * bundled ones or newer ones from the server (spec 12.6).
 */
export function recipientSetup(
  category: Category,
  where: 'home' | 'overseas',
  homeCountry: string,
  overseasCountry: string | null,
  lists: Readonly<Record<string, ReferenceList>>,
): RecipientSetup | null {
  if (category === 'individual') return null;
  const country = where === 'home' ? homeCountry : overseasCountry;
  const id = referenceListId(category, country, where);
  return { kind: category, list: id === null ? null : (lists[id] ?? null) };
}

/**
 * The picker's sections: the list, then "Used before" (the person's own earlier names for a
 * charity, narrowed by the search too), then "Other (type name)", which is always last.
 */
export function recipientSections(
  setup: RecipientSetup,
  query: string,
  used: readonly string[],
  chosen: string,
  say: Say,
): readonly RecipientSection[] {
  const row = (key: string, label: string): RecipientRow => ({
    key,
    label,
    detail: '',
    accessibilityLabel: label,
    selected: label === chosen,
  });
  const listed = setup.list === null ? [] : searchReference(setup.list, query);
  const needle = foldForSearch(query);
  const earlier =
    setup.kind === 'charity'
      ? usedBefore(used, setup.list).filter((name) => foldForSearch(name).includes(needle))
      : [];
  const sections: RecipientSection[] = [
    { title: null, data: listed.map((item) => row(`item:${item.id}`, item.name)) },
  ];
  if (earlier.length > 0) {
    sections.push({
      title: say('recipient.section.used'),
      data: earlier.map((name) => row(`used:${name}`, name)),
    });
  }
  sections.push({
    title: null,
    data: [{ ...row(OTHER_KEY, say('recipient.other')), selected: false }],
  });
  return sections;
}

/** What a tapped row means: a name to fill in, or "Other", which opens the text box. */
export function recipientChoice(
  setup: RecipientSetup,
  key: string,
  used: readonly string[],
): RecipientChoice | null {
  if (key === OTHER_KEY) return { kind: 'other' };
  if (key.startsWith('used:')) {
    const name = key.slice('used:'.length);
    return used.includes(name) ? { kind: 'name', name } : null;
  }
  const item = setup.list?.items.find((candidate) => `item:${candidate.id}` === key);
  return item === undefined ? null : { kind: 'name', name: item.name };
}

/**
 * Whether the typed name is one of the person's own, not one from the list or "Used before", so
 * the text box opens with it. An empty name starts on the list (spec 10.1).
 */
export function isTypedName(setup: RecipientSetup, name: string, used: readonly string[]): boolean {
  if (name === '') return false;
  const inList = setup.list?.items.some((item) => item.name === name) === true;
  const inUsed = setup.kind === 'charity' && used.includes(name);
  return !inList && !inUsed;
}

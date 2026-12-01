import type {
  Category,
  Occasion,
  Relationship,
  RelationshipLine,
  RelationshipSide,
} from './codes.js';
import { foldForSearch } from './countries/countries.js';
import type { CivilDate } from './dates/civil-date.js';
import type { HomeContext, LedgerEntry } from './ledger.js';
import { relationshipLabel, type RelationshipLabel } from './relationship.js';
import { isHomeEntry } from './totals.js';

/** A live donation with the fields the Dashboard breakdowns need (spec 10.3). */
export interface DashboardEntry extends LedgerEntry {
  readonly category: Category;
  readonly recipientName: string | null;
  readonly relationship: Relationship | null;
  readonly relationshipSide: RelationshipSide | null;
  readonly relationshipLine: RelationshipLine | null;
  readonly occasion: Occasion;
}

/** How many rows each breakdown shows (spec 10.3). */
export const BREAKDOWN_ROWS = 6;

interface Tally {
  readonly amountMinor: number;
  readonly count: number;
}

export interface CategoryRow extends Tally {
  readonly category: Category;
}
export interface OccasionRow extends Tally {
  readonly occasion: Occasion;
}
export interface RelationshipRow extends Tally {
  readonly label: RelationshipLabel;
}
export interface RecipientRow extends Tally {
  readonly name: string;
}

/** Gifts in one currency other than the home currency, kept apart and never converted (R-TOT-01). */
export interface OverseasTile extends Tally {
  readonly currency: string;
  readonly countries: readonly string[];
}

export interface DashboardView {
  /** Years with entries plus the current year, newest first. */
  readonly years: readonly number[];
  readonly year: number;
  /** Home-currency total of the year (all home entries, Eid ones included). */
  readonly yearTotalMinor: number;
  /** Entries in the year in every currency (R-TOT-04). */
  readonly yearCount: number;
  /** True when the year has gifts in another currency, so the label shows the currency code. */
  readonly hasOtherCurrencies: boolean;
  readonly allTimeTotalMinor: number;
  readonly allTimeCount: number;
  readonly overseas: readonly OverseasTile[];
  /** Twelve home-currency totals, January first. */
  readonly months: readonly number[];
  readonly byCategory: readonly CategoryRow[];
  readonly byOccasion: readonly OccasionRow[];
  readonly byRelationship: readonly RelationshipRow[];
  readonly topRecipients: readonly RecipientRow[];
}

const yearOf = (date: CivilDate): number => Number(date.slice(0, 4));
const monthIndexOf = (date: CivilDate): number => Number(date.slice(5, 7)) - 1;

/** A group being added up, named by `title` (taken from its first entry). */
interface Group<T> {
  readonly title: T;
  amountMinor: number;
  count: number;
}

function addTo<T>(groups: Map<string, Group<T>>, key: string, amountMinor: number, title: T): void {
  const group = groups.get(key);
  if (group === undefined) {
    groups.set(key, { title, amountMinor, count: 1 });
  } else {
    group.amountMinor += amountMinor;
    group.count += 1;
  }
}

/** Biggest total first, then most entries, then by key so the order never wobbles. */
function top<T>(groups: Map<string, Group<T>>): { title: T; amountMinor: number; count: number }[] {
  return [...groups]
    .sort(
      ([keyA, a], [keyB, b]) =>
        b.amountMinor - a.amountMinor || b.count - a.count || keyA.localeCompare(keyB),
    )
    .slice(0, BREAKDOWN_ROWS)
    .map(([, group]) => group);
}

/**
 * Spec 10.3: everything the Dashboard shows below the greeting, in one pass over the entries
 * already in memory. Money totals and breakdowns are home-currency only (R-TOT-01); other
 * currencies get their own tiles. Breakdowns cover the chosen year; "none" occasions are left
 * out, since they say nothing.
 */
export function buildDashboard(
  entries: readonly DashboardEntry[],
  home: HomeContext,
  today: CivilDate,
  year: number,
): DashboardView {
  const years = new Set<number>([yearOf(today)]);
  const monthTotals = new Map<number, number>();
  const categories = new Map<string, Group<Category>>();
  const occasions = new Map<string, Group<Occasion>>();
  const relationships = new Map<string, Group<RelationshipLabel>>();
  const recipients = new Map<string, Group<string>>();
  const other = new Map<string, { amountMinor: number; count: number; countries: Set<string> }>();
  let allTimeTotalMinor = 0;
  let yearTotalMinor = 0;
  let yearCount = 0;

  for (const entry of entries) {
    const entryYear = yearOf(entry.date);
    years.add(entryYear);
    const isHome = isHomeEntry(entry, home);
    if (isHome) allTimeTotalMinor += entry.money.amountMinor;
    if (entryYear !== year) continue;
    yearCount += 1;

    if (!isHome) {
      const tile = other.get(entry.money.currency) ?? {
        amountMinor: 0,
        count: 0,
        countries: new Set<string>(),
      };
      tile.amountMinor += entry.money.amountMinor;
      tile.count += 1;
      tile.countries.add(entry.countryCode);
      other.set(entry.money.currency, tile);
      continue;
    }

    const amountMinor = entry.money.amountMinor;
    yearTotalMinor += amountMinor;
    const month = monthIndexOf(entry.date);
    monthTotals.set(month, (monthTotals.get(month) ?? 0) + amountMinor);
    addTo(categories, entry.category, amountMinor, entry.category);
    if (entry.occasion !== 'none') addTo(occasions, entry.occasion, amountMinor, entry.occasion);
    if (entry.category === 'individual' && entry.relationship !== null) {
      const label = relationshipLabel(
        entry.relationship,
        entry.relationshipSide,
        entry.relationshipLine,
      );
      addTo(relationships, `${label.base}|${label.qualifiers.join(',')}`, amountMinor, label);
    }
    if (entry.category !== 'individual' && entry.recipientName !== null) {
      const name = entry.recipientName.trim();
      addTo(recipients, foldForSearch(name), amountMinor, name);
    }
  }

  return {
    years: [...years].sort((a, b) => b - a),
    year,
    yearTotalMinor,
    yearCount,
    hasOtherCurrencies: other.size > 0,
    allTimeTotalMinor,
    allTimeCount: entries.length,
    overseas: [...other]
      .map(([currency, tile]) => ({
        currency,
        amountMinor: tile.amountMinor,
        count: tile.count,
        countries: [...tile.countries].sort(),
      }))
      .sort((a, b) => a.currency.localeCompare(b.currency)),
    months: Array.from({ length: 12 }, (_, month) => monthTotals.get(month) ?? 0),
    byCategory: top(categories).map((g) => ({
      category: g.title,
      amountMinor: g.amountMinor,
      count: g.count,
    })),
    byOccasion: top(occasions).map((g) => ({
      occasion: g.title,
      amountMinor: g.amountMinor,
      count: g.count,
    })),
    byRelationship: top(relationships).map((g) => ({
      label: g.title,
      amountMinor: g.amountMinor,
      count: g.count,
    })),
    topRecipients: top(recipients).map((g) => ({
      name: g.title,
      amountMinor: g.amountMinor,
      count: g.count,
    })),
  };
}

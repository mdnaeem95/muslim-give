import {
  findCountry,
  type Category,
  type CivilDate,
  type DashboardEntry,
  type DashboardView,
  type OverseasTile,
} from '@muslim-give/domain';
import type { StoredDonation } from '@muslim-give/local-db';
import type { ChartRow } from './chart';
import type { MessageParams } from './i18n';
import type { CopyKey, Say } from './log-view';
import { relationshipText } from './log-view';
import { formatMinor, spokenMinor } from './money-format';

/** Copy lookup with placeholders, such as the app's `t`. */
export type Tell = (key: CopyKey, params?: MessageParams) => string;

/** What the Dashboard calculation needs from a saved donation. */
export function toDashboardEntry(donation: StoredDonation): DashboardEntry {
  return {
    date: donation.date,
    money: { amountMinor: donation.amountMinor, currency: donation.currency },
    countryCode: donation.countryCode,
    source: donation.source,
    category: donation.category,
    recipientName: donation.recipientName,
    relationship: donation.relationship,
    relationshipSide: donation.relationshipSide,
    relationshipLine: donation.relationshipLine,
    occasion: donation.occasion,
  };
}

/** "Salam, {name}" or just "Salam" (spec 10.3). */
export function greetingKey(name: string): CopyKey {
  return name === '' ? 'dashboard.greeting' : 'dashboard.greeting.name';
}

/** "1 entry" or "{count} entries". */
export function countKey(count: number): CopyKey {
  return count === 1 ? 'dashboard.count.one' : 'dashboard.count.other';
}

const MONTH_NAME_KEYS = {
  '01': 'month.01',
  '02': 'month.02',
  '03': 'month.03',
  '04': 'month.04',
  '05': 'month.05',
  '06': 'month.06',
  '07': 'month.07',
  '08': 'month.08',
  '09': 'month.09',
  '10': 'month.10',
  '11': 'month.11',
  '12': 'month.12',
} as const satisfies Readonly<Record<string, CopyKey>>;

/** The copy key for the name of the month a date falls in. */
export function monthNameKey(date: CivilDate): CopyKey {
  return MONTH_NAME_KEYS[date.slice(5, 7) as keyof typeof MONTH_NAME_KEYS];
}

const MONTHS = [
  { name: 'month.01', letter: 'month.short.01' },
  { name: 'month.02', letter: 'month.short.02' },
  { name: 'month.03', letter: 'month.short.03' },
  { name: 'month.04', letter: 'month.short.04' },
  { name: 'month.05', letter: 'month.short.05' },
  { name: 'month.06', letter: 'month.short.06' },
  { name: 'month.07', letter: 'month.short.07' },
  { name: 'month.08', letter: 'month.short.08' },
  { name: 'month.09', letter: 'month.short.09' },
  { name: 'month.10', letter: 'month.short.10' },
  { name: 'month.11', letter: 'month.short.11' },
  { name: 'month.12', letter: 'month.short.12' },
] as const satisfies readonly { name: CopyKey; letter: CopyKey }[];

function row(label: string, amountMinor: number, currency: string): ChartRow {
  return {
    label,
    value: amountMinor,
    valueLabel: formatMinor(amountMinor, currency),
    spokenValue: spokenMinor(amountMinor, currency),
  };
}

/** The twelve month columns, January first (spec 10.3). A missing month counts as zero. */
export function monthRows(months: readonly number[], currency: string, say: Say): ChartRow[] {
  return MONTHS.map((month, index) => ({
    ...row(say(month.name), months[index] ?? 0, currency),
    shortLabel: say(month.letter),
  }));
}

export function categoryRows(view: DashboardView, currency: string, say: Say): ChartRow[] {
  return view.byCategory.map((r) =>
    row(say(`log.category.${r.category}`), r.amountMinor, currency),
  );
}

export function occasionRows(view: DashboardView, currency: string, say: Say): ChartRow[] {
  return view.byOccasion.map((r) => row(say(`occasion.${r.occasion}`), r.amountMinor, currency));
}

export function relationshipRows(view: DashboardView, currency: string, say: Say): ChartRow[] {
  return view.byRelationship.map((r) =>
    row(relationshipText(r.label, say), r.amountMinor, currency),
  );
}

export function recipientRows(view: DashboardView, currency: string): ChartRow[] {
  return view.topRecipients.map((r) => row(r.name, r.amountMinor, currency));
}

/** The line under an overseas tile: how many entries and where (spec 10.3). */
export function overseasDetail(tile: OverseasTile, tell: Tell): string {
  const names = tile.countries.map((code) => findCountry(code)?.name ?? code).join(', ');
  return `${tell(countKey(tile.count), { count: tile.count })} · ${names}`;
}

/** Which column is "this month", only when the chosen year is the current one (spec 10.3). */
export function currentMonthIndex(today: CivilDate, year: number): number | null {
  return Number(today.slice(0, 4)) === year ? Number(today.slice(5, 7)) - 1 : null;
}

/** The year-total label names the currency only when other currencies are in the year (R-TOT-04). */
export function yearTotalKey(hasOtherCurrencies: boolean): CopyKey {
  return hasOtherCurrencies ? 'dashboard.kpi.yearTotalCode' : 'dashboard.kpi.yearTotal';
}

export type HistoryFilter = 'all' | Category;

/** The History list (spec 10.3): newest first, filtered by who it was given to, at most `limit`. */
export function historyRows(
  donations: readonly StoredDonation[],
  filter: HistoryFilter,
  limit: number,
): StoredDonation[] {
  return donations.filter((d) => filter === 'all' || d.category === filter).slice(0, limit);
}

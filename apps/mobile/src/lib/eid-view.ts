import {
  availableRelationships,
  budgetLevel,
  eidKpis,
  eidPlannedMinor,
  eidYearOptions,
  exponentOf,
  packetProgress,
  relationshipLabel,
  type EidKpis,
  type EidPacketGroupKey,
  type EidPersonGroup,
  type MaritalStatus,
  type Relationship,
  type PacketProgress,
} from '@muslim-give/domain';
import type { StoredEidPerson, StoredEidPlan, StoredPacketGroup } from '@muslim-give/local-db';
import { parseBudgetText } from './budget-view';
import type { Tell } from './dashboard-view';
import { joinLabel } from './labels';
import type { CopyKey, Say } from './log-view';
import { relationshipText } from './log-view';
import { formatMinor, spokenMinor } from './money-format';

/** R-EID-04: the amount chips, in whole units of the plan's currency; 10 is the default. */
export const EID_CHIP_AMOUNTS = [2, 5, 10, 20, 50] as const;
export const EID_DEFAULT_AMOUNT = 10;

/** R-EID-07: what each packet holds until the person changes it. */
export const PACKET_DEFAULT_AMOUNT: Readonly<Record<EidPacketGroupKey, number>> = {
  kids: 2,
  elderly: 5,
};

/** A whole-unit chip as minor units of the currency (S$10 is 1000 cents; ¥10 is 10). */
export const chipMinor = (major: number, currency: string): number =>
  major * 10 ** exponentOf(currency);

/**
 * The amount typed for a new person, in minor units. An empty box or text that is not an amount
 * is 0, which the domain refuses as `eid.amount_invalid`, so one message covers every bad amount.
 */
export function personAmountMinor(text: string, currency: string): number {
  return parseBudgetText(text, currency) ?? 0;
}

/** The quick chip whose amount is typed, as its value, or null while the amount is a custom one. */
export function chipForAmount(text: string, currency: string): string | null {
  const minor = parseBudgetText(text, currency);
  const chip = EID_CHIP_AMOUNTS.find((value) => chipMinor(value, currency) === minor);
  return chip === undefined ? null : String(chip);
}

/** R-EID-09: last year, this year and next year, plus any year that already has a plan. */
export function eidYears(thisYear: number, plans: readonly StoredEidPlan[]): number[] {
  return eidYearOptions(
    thisYear,
    plans.map((plan) => plan.year),
  );
}

/** The groups people are listed under, in the order the screen shows them (R-EID-04). */
export const PERSON_GROUPS: readonly EidPersonGroup[] = ['kids', 'families', 'others'];
export const PACKET_KEYS: readonly EidPacketGroupKey[] = ['kids', 'elderly'];

/** R-EID-04: Kids, Nephew, Niece and Cousins come first. */
const FIRST_RELATIONSHIPS: readonly Relationship[] = ['kids', 'nephew', 'niece', 'cousins'];

/**
 * R-EID-04: the relationships the Add someone form offers: the four usual ones first, then the
 * rest in the Log's order. Stranger is left out, and a single person never sees Spouse (R-REL-01).
 */
export function eidRelationships(maritalStatus: MaritalStatus | null): Relationship[] {
  const offered = availableRelationships(maritalStatus).filter(
    (relationship) => relationship !== 'stranger',
  );
  return [
    ...FIRST_RELATIONSHIPS,
    ...offered.filter((relationship) => !FIRST_RELATIONSHIPS.includes(relationship)),
  ];
}

export interface EidPersonRow {
  readonly id: string;
  readonly name: string;
  readonly relationship: string;
  readonly amountMinor: number;
  readonly ticked: boolean;
}

export interface EidSection {
  readonly group: EidPersonGroup;
  readonly rows: readonly EidPersonRow[];
}

export interface EidPacketRow {
  readonly key: EidPacketGroupKey;
  readonly count: number;
  readonly amountEachMinor: number;
  readonly progress: PacketProgress;
  /** R-EID-07: "+ Gave one" needs an amount first. */
  readonly needsAmount: boolean;
  readonly allGiven: boolean;
}

export interface EidView {
  readonly budgetMinor: number;
  readonly plannedMinor: number;
  readonly givenMinor: number;
  readonly kpis: EidKpis;
  readonly peopleCount: number;
  readonly packetCount: number;
  readonly sections: readonly EidSection[];
  readonly packets: readonly EidPacketRow[];
}

export interface EidViewInput {
  readonly plan: StoredEidPlan;
  readonly people: readonly StoredEidPerson[];
  readonly groups: readonly StoredPacketGroup[];
  /** R-EID-02: read back from the log, never kept apart from it. */
  readonly givenMinor: number;
  readonly packetsGiven: Readonly<Record<EidPacketGroupKey, number>>;
}

/** Everything the Eid tab shows for one plan (R-EID-01 to R-EID-03, R-EID-07), as data. */
export function buildEidView(input: EidViewInput, say: Say): EidView {
  const { plan, people, groups } = input;
  const packetRow = (key: EidPacketGroupKey): EidPacketRow => {
    const group = groups.find((candidate) => candidate.groupKey === key);
    const count = group === undefined ? 0 : group.count;
    const amountEachMinor = group === undefined ? 0 : group.amountEachMinor;
    const progress = packetProgress(count, input.packetsGiven[key]);
    return {
      key,
      count,
      amountEachMinor,
      progress,
      needsAmount: amountEachMinor === 0,
      allGiven: !progress.canGiveOne,
    };
  };
  const kids = packetRow('kids');
  const elderly = packetRow('elderly');
  const plannedMinor = eidPlannedMinor(people, kids, elderly);
  const sections = PERSON_GROUPS.map((group): EidSection => ({
    group,
    rows: people
      .filter((person) => person.group === group)
      .map((person) => ({
        id: person.id,
        name: person.name,
        relationship: relationshipText(
          relationshipLabel(person.relationship, person.relationshipSide, person.relationshipLine),
          say,
        ),
        amountMinor: person.amountMinor,
        ticked: person.donationId !== null,
      })),
  })).filter((section) => section.rows.length > 0);
  return {
    budgetMinor: plan.budgetMinor,
    plannedMinor,
    givenMinor: input.givenMinor,
    kpis: eidKpis(plan.budgetMinor, plannedMinor, input.givenMinor),
    peopleCount: people.length,
    packetCount: kids.count + elderly.count,
    sections,
    packets: [kids, elderly],
  };
}

/** "1 person" or "{count} people". */
export const peopleText = (count: number, tell: Tell): string =>
  tell(count === 1 ? 'eid.people.one' : 'eid.people.other', { count });

/** "1 packet" or "{count} packets". */
export const packetsText = (count: number, tell: Tell): string =>
  tell(count === 1 ? 'eid.packets.one' : 'eid.packets.other', { count });

/**
 * R-EID-03: the line under the Eid budget: how much is still free to assign, how far over the plan
 * is, or a nudge to set a budget when there is none.
 */
export function budgetLine(view: EidView, currency: string, tell: Tell): string {
  if (view.budgetMinor === 0) return tell('eid.kpi.budget.none');
  if (view.kpis.overBudgetMinor > 0) {
    return tell('eid.kpi.budget.over', { over: formatMinor(view.kpis.overBudgetMinor, currency) });
  }
  return tell('eid.kpi.budget.free', {
    planned: formatMinor(view.plannedMinor, currency),
    free: formatMinor(view.kpis.unplannedMinor, currency),
  });
}

/** R-EID-03: "{n} people + {m} packets" under Planned. */
export const plannedLine = (view: EidView, tell: Tell): string =>
  tell('eid.kpi.planned.sub', {
    people: peopleText(view.peopleCount, tell),
    packets: packetsText(view.packetCount, tell),
  });

/** R-EID-03: "{percent}% of your plan" under Given so far. */
export const givenLine = (view: EidView, tell: Tell): string =>
  tell('eid.kpi.given.sub', { percent: view.kpis.givenPercent });

export interface EidAlert {
  readonly level: 'near' | 'over';
  readonly key: CopyKey;
}

/** R-EID-03: the alert under the plan, by the R-BUD-02 level of planned against the Eid budget. */
export function eidAlert(view: EidView): EidAlert | null {
  const level = budgetLevel(view.plannedMinor, view.budgetMinor);
  if (level === 'over') return { level, key: 'eid.alert.over' };
  if (level === 'near') return { level, key: 'eid.alert.near' };
  return null;
}

/** R-EID-04: adding past the budget toasts; this says whether a plan with this total is over. */
export const isOverBudget = (plannedMinor: number, budgetMinor: number): boolean =>
  budgetLevel(plannedMinor, budgetMinor) === 'over';

/** R-EID-07: "{given} / {count}", and what it means for a screen reader. */
export function packetCounter(row: EidPacketRow, tell: Tell): string {
  return tell('eid.packets.counter', { given: row.progress.given, count: row.progress.count });
}

/** One spoken label for a person's row: name, relationship, amount, and whether they are ticked. */
export function personLabel(row: EidPersonRow, currency: string, tell: Tell): string {
  return joinLabel([
    row.name,
    row.relationship,
    spokenMinor(row.amountMinor, currency),
    tell(row.ticked ? 'eid.person.given' : 'eid.person.planned'),
  ]);
}

export interface CopyOffer {
  readonly fromPlanId: string;
  readonly fromYear: number;
  readonly people: number;
}

/**
 * Spec 10.8: a new plan offers "Copy people from {last year}" when it has nobody yet and last
 * year's plan has people. Nothing else is offered, so the button never appears for nothing.
 */
export function copyOffer(
  lastYearPlan: StoredEidPlan | null,
  lastYearPeople: number,
  thisYearPeople: number,
): CopyOffer | null {
  if (lastYearPlan === null || lastYearPeople === 0 || thisYearPeople > 0) return null;
  return { fromPlanId: lastYearPlan.id, fromYear: lastYearPlan.year, people: lastYearPeople };
}

const ERROR_KEYS: Readonly<Record<string, CopyKey>> = {
  'eid.name_required': 'eid.error.name_required',
  'eid.name_too_long': 'eid.error.name_too_long',
  'eid.relationship_required': 'eid.error.relationship_required',
  'eid.amount_invalid': 'eid.error.amount_invalid',
  'eid.budget_invalid': 'eid.error.budget_invalid',
  'eid.packet_amount_zero': 'eid.error.packet_amount_zero',
  'eid.packets_all_given': 'eid.error.all_given',
};

/** The words for a failure code from the Eid data layer; anything unexpected is a plain "try again". */
export function eidErrorKey(code: string): CopyKey {
  return ERROR_KEYS[code] ?? 'eid.error.generic';
}

/** Where an error from adding someone is shown: under its own field. */
export interface PersonFormErrors {
  readonly name?: string;
  readonly relationship?: string;
  readonly amount?: string;
}

/**
 * R-EID-04: the field errors for a failed add, or null for a failure no field can show (which the
 * screen reports in a toast instead).
 */
export function personFieldErrors(code: string, tell: Tell): PersonFormErrors | null {
  switch (code) {
    case 'eid.name_required':
      return { name: tell('eid.error.name_required') };
    case 'eid.name_too_long':
      return { name: tell('eid.error.name_too_long') };
    case 'eid.relationship_required':
      return { relationship: tell('eid.error.relationship_required') };
    case 'eid.amount_invalid':
      return { amount: tell('eid.error.amount_invalid') };
    default:
      return null;
  }
}

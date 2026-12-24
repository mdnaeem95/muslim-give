import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { StoredEidPerson, StoredEidPlan, StoredPacketGroup } from '@muslim-give/local-db';
import {
  EID_CHIP_AMOUNTS,
  EID_DEFAULT_AMOUNT,
  PACKET_DEFAULT_AMOUNT,
  eidAlert,
  budgetLine,
  buildEidView,
  chipForAmount,
  chipMinor,
  copyOffer,
  eidErrorKey,
  eidRelationships,
  eidYears,
  givenLine,
  isOverBudget,
  packetCounter,
  packetsText,
  peopleText,
  personAmountMinor,
  personFieldErrors,
  personLabel,
  plannedLine,
} from './eid-view';
import type { CopyKey } from './log-view';

const catalog = JSON.parse(
  readFileSync(join(process.cwd(), 'src', 'i18n', 'en.json'), 'utf8'),
) as Record<string, string>;
const say = (key: string): string => catalog[key] ?? `MISSING ${key}`;
const tell = (key: CopyKey, params?: Readonly<Record<string, string | number>>): string =>
  (catalog[key] ?? `MISSING ${key}`).replace(/\{(\w+)\}/g, (_m, name: string) =>
    String(params?.[name] ?? `{${name}}`),
  );

const PLAN: StoredEidPlan = { id: 'plan', year: 2027, budgetMinor: 10000, currency: 'SGD' };
const person = (id: string, over: Partial<StoredEidPerson> = {}): StoredEidPerson => ({
  id,
  planId: 'plan',
  name: id,
  relationship: 'nephew',
  relationshipSide: null,
  relationshipLine: null,
  group: 'kids',
  amountMinor: 1000,
  donationId: null,
  ...over,
});
const group = (
  groupKey: 'kids' | 'elderly',
  count: number,
  amountEachMinor: number,
): StoredPacketGroup => ({ id: groupKey, planId: 'plan', groupKey, count, amountEachMinor });
const given = { kids: 0, elderly: 0 };

describe('R-EID-04 and R-EID-07 amounts', () => {
  it('offers 2, 5, 10, 20 and 50, with 10 as the default', () => {
    expect([...EID_CHIP_AMOUNTS]).toEqual([2, 5, 10, 20, 50]);
    expect(EID_DEFAULT_AMOUNT).toBe(10);
    expect(PACKET_DEFAULT_AMOUNT).toEqual({ kids: 2, elderly: 5 });
  });

  it('turns a chip into minor units by the currency', () => {
    expect(chipMinor(10, 'SGD')).toBe(1000);
    expect(chipMinor(10, 'JPY')).toBe(10);
    expect(chipMinor(5, 'KWD')).toBe(5000);
  });
});

describe('R-EID-09 years', () => {
  it('lists last, this and next year, plus any year with a plan', () => {
    expect(eidYears(2027, [])).toEqual([2026, 2027, 2028]);
    expect(eidYears(2027, [{ ...PLAN, year: 2030 }])).toEqual([2026, 2027, 2028, 2030]);
  });
});

describe('R-EID-04 relationships offered', () => {
  it('puts Kids, Nephew, Niece and Cousins first and leaves out Stranger', () => {
    const offered = eidRelationships('single');
    expect(offered.slice(0, 4)).toEqual(['kids', 'nephew', 'niece', 'cousins']);
    expect(offered).not.toContain('stranger');
    expect(offered).not.toContain('spouse');
    expect(new Set(offered).size).toBe(offered.length);
  });

  it('offers Spouse to married people only (R-REL-01)', () => {
    expect(eidRelationships('married')).toContain('spouse');
    expect(eidRelationships(null)).not.toContain('spouse');
  });
});

describe('R-EID-01 to R-EID-03 the plan as the screen shows it', () => {
  it('adds people and packets into planned, and reads given from the log', () => {
    const view = buildEidView(
      {
        plan: PLAN,
        people: [person('a', { amountMinor: 1000 }), person('b', { amountMinor: 2000 })],
        groups: [group('kids', 3, 200), group('elderly', 2, 500)],
        givenMinor: 1500,
        packetsGiven: { kids: 1, elderly: 0 },
      },
      say,
    );
    expect(view).toMatchObject({
      budgetMinor: 10000,
      plannedMinor: 4600,
      givenMinor: 1500,
      peopleCount: 2,
      packetCount: 5,
    });
    expect(view.kpis).toEqual({
      level: 'ok',
      unplannedMinor: 5400,
      overBudgetMinor: 0,
      givenPercent: 33,
    });
    expect(view.packets).toEqual([
      {
        key: 'kids',
        count: 3,
        amountEachMinor: 200,
        progress: { given: 1, count: 3, canGiveOne: true, canUndoOne: true },
        needsAmount: false,
        allGiven: false,
      },
      {
        key: 'elderly',
        count: 2,
        amountEachMinor: 500,
        progress: { given: 0, count: 2, canGiveOne: true, canUndoOne: false },
        needsAmount: false,
        allGiven: false,
      },
    ]);
  });

  it('treats a missing packet group as no packets and no amount', () => {
    const view = buildEidView(
      { plan: PLAN, people: [], groups: [], givenMinor: 0, packetsGiven: given },
      say,
    );
    expect(view.plannedMinor).toBe(0);
    expect(view.packets[0]).toMatchObject({ count: 0, needsAmount: true, allGiven: true });
    expect(view.sections).toEqual([]);
  });

  it('groups people as Kids, Families and Others, skipping empty groups, with labels and ticks', () => {
    const view = buildEidView(
      {
        plan: PLAN,
        people: [
          person('x', { group: 'others', relationship: 'friends' }),
          person('y', { group: 'kids', donationId: 'don_eid_y' }),
          person('z', { group: 'others', relationship: 'uncle', relationshipLine: 'maternal' }),
        ],
        groups: [],
        givenMinor: 0,
        packetsGiven: given,
      },
      say,
    );
    expect(view.sections.map((section) => section.group)).toEqual(['kids', 'others']);
    expect(view.sections[0]?.rows).toEqual([
      { id: 'y', name: 'y', relationship: 'Nephew', amountMinor: 1000, ticked: true },
    ]);
    expect(view.sections[1]?.rows.map((row) => [row.id, row.relationship, row.ticked])).toEqual([
      ['x', 'Friends', false],
      ['z', 'Uncle (maternal)', false],
    ]);
  });

  it('stops at all given when the count is reached', () => {
    const view = buildEidView(
      {
        plan: PLAN,
        people: [],
        groups: [group('kids', 2, 200)],
        givenMinor: 400,
        packetsGiven: { kids: 2, elderly: 0 },
      },
      say,
    );
    expect(view.packets[0]).toMatchObject({ allGiven: true });
  });
});

describe('R-EID-03 words', () => {
  const base = {
    plan: PLAN,
    people: [person('a')],
    groups: [],
    givenMinor: 500,
    packetsGiven: given,
  };

  it('says how much is free, or how far over, or to set a budget', () => {
    expect(budgetLine(buildEidView(base, say), 'SGD', tell)).toBe(
      'S$10.00 planned / S$90.00 unplanned (still free to assign)',
    );
    const over = buildEidView({ ...base, plan: { ...PLAN, budgetMinor: 500 } }, say);
    expect(budgetLine(over, 'SGD', tell)).toBe('S$5.00 over budget');
    const none = buildEidView({ ...base, plan: { ...PLAN, budgetMinor: 0 } }, say);
    expect(budgetLine(none, 'SGD', tell)).toBe('Set an Eid budget to see what is still free.');
  });

  it('counts people and packets with the right singular', () => {
    expect(peopleText(1, tell)).toBe('1 person');
    expect(peopleText(3, tell)).toBe('3 people');
    expect(packetsText(1, tell)).toBe('1 packet');
    expect(packetsText(0, tell)).toBe('0 packets');
    const view = buildEidView({ ...base, groups: [group('kids', 2, 200)] }, say);
    expect(plannedLine(view, tell)).toBe('1 person + 2 packets');
    expect(givenLine(view, tell)).toBe('36% of your plan');
  });

  it('alerts when the plan is near (80% or more) or over the Eid budget', () => {
    const at = (budgetMinor: number) =>
      buildEidView({ ...base, plan: { ...PLAN, budgetMinor } }, say);
    expect(eidAlert(at(10000))).toBeNull();
    expect(eidAlert(at(1200))).toEqual({ level: 'near', key: 'eid.alert.near' });
    expect(eidAlert(at(1000))).toBeNull();
    expect(eidAlert(at(900))).toEqual({ level: 'over', key: 'eid.alert.over' });
    expect(eidAlert(at(0))).toBeNull();
  });

  it('knows when a plan total is over the budget', () => {
    expect(isOverBudget(1001, 1000)).toBe(true);
    expect(isOverBudget(1000, 1000)).toBe(false);
    expect(isOverBudget(5000, 0)).toBe(false);
  });
});

describe('R-EID-07 and rows', () => {
  it('shows given over count', () => {
    const view = buildEidView(
      {
        plan: PLAN,
        people: [],
        groups: [group('kids', 5, 200)],
        givenMinor: 400,
        packetsGiven: { kids: 2, elderly: 0 },
      },
      say,
    );
    expect(view.packets.map((row) => packetCounter(row, tell))).toEqual(['2 / 5', '0 / 0']);
  });

  it('reads out a person with their amount and whether they are ticked', () => {
    const row = {
      id: 'a',
      name: 'Aiman',
      relationship: 'Nephew',
      amountMinor: 1000,
      ticked: false,
    };
    expect(personLabel(row, 'SGD', tell)).toBe('Aiman, Nephew, 10.00 Singapore dollars, Planned');
    expect(personLabel({ ...row, ticked: true }, 'SGD', tell)).toBe(
      'Aiman, Nephew, 10.00 Singapore dollars, Given',
    );
  });
});

describe('spec 10.8 copy from last year', () => {
  const last: StoredEidPlan = { ...PLAN, id: 'last', year: 2026 };

  it('offers a copy only into an empty plan from a last year that has people', () => {
    expect(copyOffer(last, 3, 0)).toEqual({ fromPlanId: 'last', fromYear: 2026, people: 3 });
    expect(copyOffer(null, 3, 0)).toBeNull();
    expect(copyOffer(last, 0, 0)).toBeNull();
    expect(copyOffer(last, 3, 1)).toBeNull();
  });
});

describe('errors', () => {
  it('maps the data layer codes to words, and anything else to a plain try again', () => {
    expect(eidErrorKey('eid.name_required')).toBe('eid.error.name_required');
    expect(eidErrorKey('eid.packets_all_given')).toBe('eid.error.all_given');
    expect(eidErrorKey('hlc.invalid')).toBe('eid.error.generic');
  });

  it('has copy for every error key', () => {
    for (const code of [
      'eid.name_required',
      'eid.name_too_long',
      'eid.relationship_required',
      'eid.amount_invalid',
      'eid.budget_invalid',
      'eid.packet_amount_zero',
      'eid.packets_all_given',
      'other',
    ]) {
      expect(catalog[eidErrorKey(code)]).toBeDefined();
    }
  });
});

describe('R-EID-04 errors under their field', () => {
  it('puts a name, relationship or amount problem under its own field', () => {
    expect(personFieldErrors('eid.name_required', tell)).toEqual({ name: 'Enter a name.' });
    expect(personFieldErrors('eid.name_too_long', tell)).toEqual({
      name: 'Use 40 characters or fewer.',
    });
    expect(personFieldErrors('eid.relationship_required', tell)).toEqual({
      relationship: 'Choose a relationship.',
    });
    expect(personFieldErrors('eid.amount_invalid', tell)).toEqual({
      amount: 'Enter an amount above zero.',
    });
  });

  it('has no field for anything else', () => {
    expect(personFieldErrors('hlc.invalid', tell)).toBeNull();
    expect(personFieldErrors('eid.plan_not_found', tell)).toBeNull();
  });
});

describe('the amount typed for someone (issue #146)', () => {
  it('reads a typed amount in the plan currency, with decimals where the currency has them', () => {
    expect(personAmountMinor('15', 'SGD')).toBe(1500);
    expect(personAmountMinor('7.50', 'SGD')).toBe(750);
    expect(personAmountMinor('15', 'JPY')).toBe(15);
    expect(personAmountMinor('1.250', 'KWD')).toBe(1250);
  });

  it('is 0 for an empty box or text that is not an amount, so the domain refuses it', () => {
    expect(personAmountMinor('', 'SGD')).toBe(0);
    expect(personAmountMinor('  ', 'SGD')).toBe(0);
    expect(personAmountMinor('abc', 'SGD')).toBe(0);
    expect(personAmountMinor('1.234', 'SGD')).toBe(0);
  });

  it('highlights a quick chip only while its amount is what is typed', () => {
    for (const chip of EID_CHIP_AMOUNTS) {
      expect(chipForAmount(String(chip), 'SGD')).toBe(String(chip));
    }
    expect(chipForAmount('10.00', 'SGD')).toBe('10');
    expect(chipForAmount('15', 'SGD')).toBeNull();
    expect(chipForAmount('7.50', 'SGD')).toBeNull();
    expect(chipForAmount('', 'SGD')).toBeNull();
    expect(chipForAmount('abc', 'SGD')).toBeNull();
  });
});

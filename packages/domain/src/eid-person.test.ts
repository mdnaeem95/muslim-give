import {
  checkEidBudget,
  checkEidPerson,
  checkPacketGroup,
  isEidYear,
  type EidPersonDraft,
} from './eid-person.js';

const DRAFT: EidPersonDraft = {
  name: 'Aiman',
  relationship: 'nephew',
  side: null,
  line: null,
  group: 'kids',
  amountMinor: 1000,
};

const code = (result: { readonly ok: boolean; readonly error?: { readonly code: string } }) =>
  result.ok ? null : (result.error?.code ?? null);

describe('R-EID-04 adding someone to a plan', () => {
  it('accepts a person and trims the name', () => {
    const result = checkEidPerson({ ...DRAFT, name: '  Aiman  ' }, 'single');
    expect(result).toEqual({
      ok: true,
      value: {
        name: 'Aiman',
        relationship: 'nephew',
        relationshipSide: null,
        relationshipLine: null,
        group: 'kids',
        amountMinor: 1000,
      },
    });
  });

  it('needs a name of 1 to 40 characters, counted as characters and not bytes', () => {
    expect(code(checkEidPerson({ ...DRAFT, name: '   ' }, null))).toBe('eid.name_required');
    expect(code(checkEidPerson({ ...DRAFT, name: 'a'.repeat(41) }, null))).toBe(
      'eid.name_too_long',
    );
    expect(checkEidPerson({ ...DRAFT, name: 'a'.repeat(40) }, null).ok).toBe(true);
    // 40 emoji are 80 UTF-16 units but 40 characters, so the database accepts them.
    expect(checkEidPerson({ ...DRAFT, name: '😀'.repeat(40) }, null).ok).toBe(true);
    expect(code(checkEidPerson({ ...DRAFT, name: '😀'.repeat(41) }, null))).toBe(
      'eid.name_too_long',
    );
  });

  it('needs a relationship, never offers Stranger, and offers Spouse only to married people', () => {
    expect(code(checkEidPerson({ ...DRAFT, relationship: null }, null))).toBe(
      'eid.relationship_required',
    );
    expect(code(checkEidPerson({ ...DRAFT, relationship: 'stranger' }, 'married'))).toBe(
      'eid.relationship_not_allowed',
    );
    expect(code(checkEidPerson({ ...DRAFT, relationship: 'spouse' }, 'single'))).toBe(
      'eid.relationship_not_allowed',
    );
    expect(code(checkEidPerson({ ...DRAFT, relationship: 'spouse' }, null))).toBe(
      'eid.relationship_not_allowed',
    );
    expect(checkEidPerson({ ...DRAFT, relationship: 'spouse' }, 'married').ok).toBe(true);
  });

  it('needs a known group and a whole amount above zero', () => {
    const wrongGroup = { ...DRAFT, group: 'elders' } as unknown as EidPersonDraft;
    expect(code(checkEidPerson(wrongGroup, null))).toBe('eid.group_invalid');
    for (const amountMinor of [0, -5, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
      expect(code(checkEidPerson({ ...DRAFT, amountMinor }, null))).toBe('eid.amount_invalid');
    }
  });

  it('keeps the side for married people only, defaulting to mine (R-REL-02)', () => {
    const uncle = { ...DRAFT, relationship: 'uncle' as const };
    const married = checkEidPerson({ ...uncle, side: 'spouse' }, 'married');
    expect(married.ok && married.value.relationshipSide).toBe('spouse');
    const defaulted = checkEidPerson(uncle, 'married');
    expect(defaulted.ok && defaulted.value.relationshipSide).toBe('mine');
    const single = checkEidPerson({ ...uncle, side: 'spouse' }, 'single');
    expect(single.ok && single.value.relationshipSide).toBeNull();
    const noSide = checkEidPerson({ ...DRAFT, relationship: 'kids' }, 'married');
    expect(noSide.ok && noSide.value.relationshipSide).toBeNull();
  });

  it('keeps the line for the relationships that use it, defaulting to paternal (R-REL-03)', () => {
    const aunt = { ...DRAFT, relationship: 'aunt' as const };
    const maternal = checkEidPerson({ ...aunt, line: 'maternal' }, 'single');
    expect(maternal.ok && maternal.value.relationshipLine).toBe('maternal');
    const defaulted = checkEidPerson(aunt, 'single');
    expect(defaulted.ok && defaulted.value.relationshipLine).toBe('paternal');
    const none = checkEidPerson({ ...DRAFT, line: 'maternal' }, 'single');
    expect(none.ok && none.value.relationshipLine).toBeNull();
  });
});

describe('R-EID-07 a group of packets', () => {
  it('accepts a count from 0 to 999 and an amount of 0 or more', () => {
    for (const count of [0, 1, 999]) {
      expect(checkPacketGroup({ groupKey: 'kids', count, amountEachMinor: 0 }).ok).toBe(true);
    }
  });

  it('refuses a count that is negative, fractional or above 999', () => {
    for (const count of [-1, 1.5, 1000, Number.NaN]) {
      expect(code(checkPacketGroup({ groupKey: 'kids', count, amountEachMinor: 200 }))).toBe(
        'eid.packet_count_invalid',
      );
    }
  });

  it('refuses an amount that is negative or fractional', () => {
    for (const amountEachMinor of [-1, 0.5, Number.NaN]) {
      expect(code(checkPacketGroup({ groupKey: 'elderly', count: 2, amountEachMinor }))).toBe(
        'eid.packet_amount_invalid',
      );
    }
  });
});

describe('spec 7.5 a plan', () => {
  it('has a budget of 0 or more in a three-letter capital currency', () => {
    expect(checkEidBudget(0, 'SGD')).toEqual({
      ok: true,
      value: { budgetMinor: 0, currency: 'SGD' },
    });
    expect(code(checkEidBudget(-1, 'SGD'))).toBe('eid.budget_invalid');
    expect(code(checkEidBudget(1.5, 'SGD'))).toBe('eid.budget_invalid');
    expect(code(checkEidBudget(100, 'sgd'))).toBe('eid.currency_invalid');
    expect(code(checkEidBudget(100, 'SGDX'))).toBe('eid.currency_invalid');
  });

  it('is for a Gregorian year from 1900 to 9999', () => {
    expect(isEidYear(2027)).toBe(true);
    expect(isEidYear(1900)).toBe(true);
    expect(isEidYear(9999)).toBe(true);
    expect(isEidYear(1899)).toBe(false);
    expect(isEidYear(10000)).toBe(false);
    expect(isEidYear(2027.5)).toBe(false);
  });
});

import {
  EID_PERSON_GROUPS,
  type EidPacketGroupKey,
  type EidPersonGroup,
  type MaritalStatus,
  type Relationship,
  type RelationshipLine,
  type RelationshipSide,
} from './codes.js';
import { err, ok, type AppError, type Result } from './result.js';
import {
  availableRelationships,
  isMarried,
  relationshipUsesLine,
  relationshipUsesSide,
} from './relationship.js';

/** Spec 7.5: a person's name in an Eid plan is 1 to 40 characters. */
export const EID_NAME_MAX = 40;
/** Spec 7.5: at most 999 packets in a group. */
export const EID_PACKET_MAX = 999;

/** What the "Add someone" form holds (R-EID-04). */
export interface EidPersonDraft {
  readonly name: string;
  readonly relationship: Relationship | null;
  readonly side: RelationshipSide | null;
  readonly line: RelationshipLine | null;
  readonly group: EidPersonGroup;
  readonly amountMinor: number;
}

/** A person ready to save, as the table holds them. */
export interface CheckedEidPerson {
  readonly name: string;
  readonly relationship: Relationship;
  readonly relationshipSide: RelationshipSide | null;
  readonly relationshipLine: RelationshipLine | null;
  readonly group: EidPersonGroup;
  readonly amountMinor: number;
}

const isWhole = (value: number): boolean => Number.isSafeInteger(value);

/**
 * R-EID-04: checks a person before they are added to a plan. The name is trimmed and must be 1 to
 * 40 characters. "Stranger" is not offered, and "Spouse" only to married people (R-REL-01). The
 * side applies to married people only (R-REL-02) and the line to the relationships that use it
 * (R-REL-03), each defaulting the way the Log form does. The amount is a whole number above zero.
 * The first problem found is returned as a stable code.
 */
export function checkEidPerson(
  draft: EidPersonDraft,
  maritalStatus: MaritalStatus | null,
): Result<CheckedEidPerson, AppError> {
  const name = draft.name.trim();
  const length = Array.from(name).length;
  if (length === 0) return err({ code: 'eid.name_required' });
  if (length > EID_NAME_MAX) return err({ code: 'eid.name_too_long' });
  const { relationship } = draft;
  if (relationship === null) return err({ code: 'eid.relationship_required' });
  if (
    relationship === 'stranger' ||
    !availableRelationships(maritalStatus).includes(relationship)
  ) {
    return err({ code: 'eid.relationship_not_allowed' });
  }
  if (!EID_PERSON_GROUPS.includes(draft.group)) return err({ code: 'eid.group_invalid' });
  if (!isWhole(draft.amountMinor) || draft.amountMinor <= 0) {
    return err({ code: 'eid.amount_invalid' });
  }
  const usesSide = isMarried(maritalStatus) && relationshipUsesSide(relationship);
  const usesLine = relationshipUsesLine(relationship);
  return ok({
    name,
    relationship,
    relationshipSide: usesSide ? (draft.side ?? 'mine') : null,
    relationshipLine: usesLine ? (draft.line ?? 'paternal') : null,
    group: draft.group,
    amountMinor: draft.amountMinor,
  });
}

/** R-EID-07: a group of packets to prepare, and what each one holds. */
export interface PacketGroupDraft {
  readonly groupKey: EidPacketGroupKey;
  readonly count: number;
  readonly amountEachMinor: number;
}

/** R-EID-07: a count from 0 to 999 and an amount of 0 or more, both whole numbers. */
export function checkPacketGroup(draft: PacketGroupDraft): Result<PacketGroupDraft, AppError> {
  if (!isWhole(draft.count) || draft.count < 0 || draft.count > EID_PACKET_MAX) {
    return err({ code: 'eid.packet_count_invalid' });
  }
  if (!isWhole(draft.amountEachMinor) || draft.amountEachMinor < 0) {
    return err({ code: 'eid.packet_amount_invalid' });
  }
  return ok(draft);
}

/** Spec 7.5: a plan's budget is a whole amount of 0 or more, in a three-letter currency. */
export function checkEidBudget(
  budgetMinor: number,
  currency: string,
): Result<{ readonly budgetMinor: number; readonly currency: string }, AppError> {
  if (!isWhole(budgetMinor) || budgetMinor < 0) return err({ code: 'eid.budget_invalid' });
  if (!/^[A-Z]{3}$/u.test(currency)) return err({ code: 'eid.currency_invalid' });
  return ok({ budgetMinor, currency });
}

/** Spec 7.5: the year of an Eid plan is the Gregorian year, 1900 to 9999. */
export const isEidYear = (year: number): boolean =>
  Number.isInteger(year) && year >= 1900 && year <= 9999;

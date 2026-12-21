import type {
  Category,
  DonationSource,
  GivingType,
  MaritalStatus,
  Occasion,
  OnBehalf,
  Relationship,
  RelationshipLine,
  RelationshipSide,
} from './codes.js';
import { findCountry } from './countries/countries.js';
import { parseCivilDate, type CivilDate } from './dates/civil-date.js';
import type { HomeContext } from './ledger.js';
import { majorText, needsSanityConfirmation, parseMajor } from './money/money.js';
import {
  availableRelationships,
  isMarried,
  relationshipUsesLine,
  relationshipUsesSide,
} from './relationship.js';
import { defaultRecipient } from './reference/lists.js';
import { err, ok, type Result } from './result.js';

/** Where the gift was made: in the person's home country, or overseas (spec 10.1). */
export type Where = 'home' | 'overseas';

/** Longest text each field accepts (spec 7.5, 10.1). The screen stops typing at these too. */
export const FIELD_LIMITS = {
  individualName: 40,
  organisationName: 80,
  occasionOther: 60,
  onBehalfName: 60,
  note: 120,
} as const;

/**
 * Everything on the Log Donation form as the person left it: text stays text until the form is
 * checked, so a half-typed amount is never an error while typing.
 */
export interface DonationDraft {
  readonly where: Where;
  /** Overseas only: ISO 3166-1 code of the country. */
  readonly countryCode: string | null;
  /** Overseas only: ISO 4217 code, filled from the country and changeable. */
  readonly currency: string | null;
  readonly amountText: string;
  readonly category: Category;
  readonly relationship: Relationship | null;
  readonly side: RelationshipSide | null;
  readonly line: RelationshipLine | null;
  /** Individual (optional), mosque or charity (required). */
  readonly recipientName: string;
  readonly occasion: Occasion;
  readonly occasionOther: string;
  readonly givingType: GivingType;
  readonly onBehalf: OnBehalf;
  readonly onBehalfName: string;
  readonly date: string;
  readonly note: string;
}

/** What the form needs to know about the person and the day. */
export interface FormContext {
  readonly home: HomeContext;
  readonly maritalStatus: MaritalStatus | null;
  readonly today: CivilDate;
}

/**
 * Spec 10.1: the occasion defaults to Friday prayer for a mosque gift in the home country, and to
 * "No specific occasion" otherwise.
 */
export function defaultOccasion(category: Category, where: Where): Occasion {
  return category === 'mosque' && where === 'home' ? 'friday_prayer' : 'none';
}

/** A fresh form: in the home country, to an individual, sadaqah, for oneself, dated today. */
export function initialDraft(context: FormContext): DonationDraft {
  return {
    where: 'home',
    countryCode: null,
    currency: null,
    amountText: '',
    category: 'individual',
    relationship: null,
    side: null,
    line: null,
    recipientName: '',
    occasion: defaultOccasion('individual', 'home'),
    occasionOther: '',
    givingType: 'sadaqah',
    onBehalf: 'self',
    onBehalfName: '',
    date: context.today,
    note: '',
  };
}

/**
 * R-LOG-03: after saving, the form starts again but keeps where the gift was made (with its
 * country and currency) and who it was given to, so repeat entries are quick.
 */
export function resetAfterSave(draft: DonationDraft, context: FormContext): DonationDraft {
  const fresh = initialDraft(context);
  return {
    ...fresh,
    where: draft.where,
    countryCode: draft.countryCode,
    currency: draft.currency,
    category: draft.category,
    occasion: defaultOccasion(draft.category, draft.where),
  };
}

/** Keeps the default occasion in step with the new choice, but never overwrites one the person chose. */
function withOccasionFollowing(
  draft: DonationDraft,
  category: Category,
  where: Where,
): DonationDraft {
  const wasDefault = draft.occasion === defaultOccasion(draft.category, draft.where);
  return {
    ...draft,
    category,
    where,
    occasion: wasDefault ? defaultOccasion(category, where) : draft.occasion,
  };
}

/**
 * "Given to" changes. The recipient is cleared, because a mosque name does not carry over to a
 * person; the relationship and its selectors are kept for when the person switches back.
 */
export function changeCategory(draft: DonationDraft, category: Category): DonationDraft {
  if (category === draft.category) return draft;
  return {
    ...withOccasionFollowing(draft, category, draft.where),
    recipientName: defaultRecipient(
      category,
      draft.where === 'overseas' ? draft.countryCode : null,
    ),
  };
}

/**
 * "Where did you give?" changes. Going home forgets the overseas country and currency, and a
 * gift's amount text is cleared when the currency changes, since the old digits may not fit it.
 */
export function changeWhere(draft: DonationDraft, where: Where): DonationDraft {
  if (where === draft.where) return draft;
  const moved = withOccasionFollowing(draft, draft.category, where);
  return where === 'home'
    ? { ...moved, countryCode: null, currency: null, amountText: '', recipientName: '' }
    : { ...moved, amountText: '', recipientName: '' };
}

/**
 * A country is chosen overseas: its currency fills in (spec 10.1, R-CTY-01) and can be changed. A
 * recipient chosen for the earlier country does not carry over to another one (R-CTY-05).
 */
export function chooseCountry(draft: DonationDraft, countryCode: string): DonationDraft {
  const country = findCountry(countryCode);
  const currency = country === null ? draft.currency : country.currency;
  const changedCountry = draft.countryCode !== null && countryCode !== draft.countryCode;
  return {
    ...draft,
    countryCode,
    currency,
    amountText: currency === draft.currency ? draft.amountText : '',
    recipientName:
      changedCountry || draft.recipientName === ''
        ? defaultRecipient(draft.category, countryCode)
        : draft.recipientName,
  };
}

/** The person picks a different currency from the filled one. Old digits may not fit it. */
export function chooseCurrency(draft: DonationDraft, currency: string): DonationDraft {
  return {
    ...draft,
    currency,
    amountText: currency === draft.currency ? draft.amountText : '',
  };
}

export type FormField =
  | 'country'
  | 'currency'
  | 'amount'
  | 'relationship'
  | 'recipient'
  | 'onBehalf'
  | 'occasionOther'
  | 'date'
  | 'startMonth'
  | 'note';

/** Stable codes the screen maps to plain-language copy (spec 10.1 validation column). */
export const FORM_ERROR_CODES = [
  'country_required',
  'currency_required',
  'amount_required',
  'amount_invalid',
  'relationship_required',
  'mosque_required',
  'charity_required',
  'on_behalf_required',
  'date_invalid',
  'date_in_future',
  'start_in_future',
  'too_long',
] as const;

export type FormErrorCode = (typeof FORM_ERROR_CODES)[number];

export type FormErrors = Partial<Record<FormField, FormErrorCode>>;

/** A donation ready to be written: the columns of the `donations` table (spec 7.5). */
export interface NewDonation {
  readonly date: CivilDate;
  readonly amountMinor: number;
  readonly currency: string;
  readonly countryCode: string;
  readonly category: Category;
  readonly recipientName: string | null;
  readonly relationship: Relationship | null;
  readonly relationshipSide: RelationshipSide | null;
  readonly relationshipLine: RelationshipLine | null;
  readonly occasion: Occasion;
  readonly occasionOther: string | null;
  readonly givingType: GivingType;
  readonly onBehalf: OnBehalf;
  readonly onBehalfName: string | null;
  readonly note: string | null;
  readonly source: DonationSource;
}

export interface CheckedDonation {
  readonly donation: NewDonation;
  /** R-MON-5: the amount is above 1,000,000, so ask "Is this amount right?" before saving. */
  readonly confirmAmount: boolean;
}

const orNull = (text: string): string | null => (text === '' ? null : text);

/**
 * Checks the form and builds the donation, or says what to fix (spec 10.1). Every problem is
 * reported at once, so the person can fix them in one go. Nothing here reads the clock: today is
 * passed in.
 */
export function checkDraft(
  draft: DonationDraft,
  context: FormContext,
): Result<CheckedDonation, FormErrors> {
  const errors: FormErrors = {};
  const overseas = draft.where === 'overseas';
  const countryCode = overseas ? draft.countryCode : context.home.homeCountry;
  const currency = overseas ? draft.currency : context.home.homeCurrency;
  if (countryCode === null) errors.country = 'country_required';
  if (currency === null) errors.currency = 'currency_required';

  const amountText = draft.amountText.trim();
  let amountMinor = 0;
  if (amountText === '') errors.amount = 'amount_required';
  else if (currency !== null) {
    const money = parseMajor(amountText, currency);
    if (money.ok) {
      amountMinor = money.value.amountMinor;
    } else {
      errors.amount =
        money.error.code === 'money.not_positive' ? 'amount_required' : 'amount_invalid';
    }
  }

  const recipient = draft.recipientName.trim();
  const married = isMarried(context.maritalStatus);
  // A relationship that is no longer offered (Spouse, after the person says they are single) is
  // treated as not chosen, so the form asks again rather than saving it silently.
  const relationship =
    draft.category === 'individual' &&
    draft.relationship !== null &&
    availableRelationships(context.maritalStatus).includes(draft.relationship)
      ? draft.relationship
      : null;
  if (draft.category === 'individual') {
    if (relationship === null) errors.relationship = 'relationship_required';
    if (recipient.length > FIELD_LIMITS.individualName) errors.recipient = 'too_long';
  } else {
    if (recipient === '') {
      errors.recipient = draft.category === 'mosque' ? 'mosque_required' : 'charity_required';
    } else if (recipient.length > FIELD_LIMITS.organisationName) errors.recipient = 'too_long';
  }

  const occasionOther = draft.occasion === 'other' ? draft.occasionOther.trim() : '';
  if (occasionOther.length > FIELD_LIMITS.occasionOther) errors.occasionOther = 'too_long';

  const onBehalfName = draft.onBehalf === 'other' ? draft.onBehalfName.trim() : '';
  if (draft.onBehalf === 'other' && onBehalfName === '') errors.onBehalf = 'on_behalf_required';
  else if (onBehalfName.length > FIELD_LIMITS.onBehalfName) errors.onBehalf = 'too_long';

  const date = parseCivilDate(draft.date);
  if (!date.ok) errors.date = 'date_invalid';
  else if (date.value > context.today) errors.date = 'date_in_future';

  const note = draft.note.trim();
  if (note.length > FIELD_LIMITS.note) errors.note = 'too_long';

  if (Object.keys(errors).length > 0 || countryCode === null || currency === null || !date.ok) {
    return err(errors);
  }

  const usesSide = relationship !== null && married && relationshipUsesSide(relationship);
  const usesLine = relationship !== null && relationshipUsesLine(relationship);
  const donation: NewDonation = {
    date: date.value,
    amountMinor,
    currency,
    countryCode,
    category: draft.category,
    recipientName: orNull(recipient),
    relationship,
    relationshipSide: usesSide ? (draft.side ?? 'mine') : null,
    relationshipLine: usesLine ? (draft.line ?? 'paternal') : null,
    occasion: draft.occasion,
    occasionOther: orNull(occasionOther),
    givingType: draft.givingType,
    onBehalf: draft.onBehalf,
    onBehalfName: orNull(onBehalfName),
    note: orNull(note),
    source: 'manual',
  };
  return ok({
    donation,
    confirmAmount: needsSanityConfirmation({ amountMinor, currency }),
  });
}

/**
 * R-LOG-05: the form filled in from a saved donation, so it can be changed. A gift counts as made
 * "at home" only when both its country and its currency are the home ones now; after a country
 * change (R-CTY) an old home gift is shown as overseas, with its own country and currency, so
 * saving it again does not quietly turn it into the new currency.
 */
export function draftFromDonation(
  donation: Omit<NewDonation, 'source'>,
  context: FormContext,
): DonationDraft {
  const home =
    donation.countryCode === context.home.homeCountry &&
    donation.currency === context.home.homeCurrency;
  return {
    where: home ? 'home' : 'overseas',
    countryCode: home ? null : donation.countryCode,
    currency: home ? null : donation.currency,
    amountText: majorText(donation.amountMinor, donation.currency),
    category: donation.category,
    relationship: donation.relationship,
    side: donation.relationshipSide,
    line: donation.relationshipLine,
    recipientName: donation.recipientName ?? '',
    occasion: donation.occasion,
    occasionOther: donation.occasionOther ?? '',
    givingType: donation.givingType,
    onBehalf: donation.onBehalf,
    onBehalfName: donation.onBehalfName ?? '',
    date: donation.date,
    note: donation.note ?? '',
  };
}

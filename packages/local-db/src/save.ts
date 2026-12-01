import {
  checkDraft,
  type DonationDraft,
  type FormContext,
  type FormErrors,
  type Instant,
} from '@muslim-give/domain';
import { createDonation, updateDonation } from './donations.js';
import { nextHlc } from './device.js';
import type { SqlExecutor } from './executor.js';

export interface SaveDonationInput {
  readonly draft: DonationDraft;
  readonly context: FormContext;
  /** The new record's ID, made by the caller from a secure random source. */
  readonly id: string;
  readonly now: Instant;
  readonly wallMillis: number;
  /** The person has already answered "Is this amount right?" with yes. */
  readonly amountConfirmed: boolean;
}

export type SaveOutcome =
  | {
      readonly status: 'saved';
      readonly id: string;
      readonly amountMinor: number;
      readonly currency: string;
    }
  | { readonly status: 'invalid'; readonly errors: FormErrors }
  | {
      readonly status: 'confirm_amount';
      readonly amountMinor: number;
      readonly currency: string;
    }
  | { readonly status: 'failed'; readonly code: string };

/**
 * The Log form's Save button (spec 10.1, R-LOG-01): checks the form, asks for the amount to be
 * confirmed when it is very large, then writes the donation and its upload together. Nothing is
 * written unless the outcome is `saved`.
 */
export function saveDonation(db: SqlExecutor, input: SaveDonationInput): SaveOutcome {
  const checked = checkDraft(input.draft, input.context);
  if (!checked.ok) return { status: 'invalid', errors: checked.error };
  const { donation } = checked.value;
  if (checked.value.confirmAmount && !input.amountConfirmed) {
    return {
      status: 'confirm_amount',
      amountMinor: donation.amountMinor,
      currency: donation.currency,
    };
  }
  return db.transaction((): SaveOutcome => {
    const hlc = nextHlc(db, input.wallMillis);
    if (!hlc.ok) return { status: 'failed', code: hlc.error.code };
    createDonation(db, { id: input.id, now: input.now, hlc: hlc.value, donation });
    return {
      status: 'saved',
      id: input.id,
      amountMinor: donation.amountMinor,
      currency: donation.currency,
    };
  });
}

export interface EditDonationInput {
  readonly id: string;
  readonly draft: DonationDraft;
  readonly context: FormContext;
  readonly now: Instant;
  readonly wallMillis: number;
  readonly amountConfirmed: boolean;
}

export type EditOutcome =
  | {
      readonly status: 'saved';
      readonly id: string;
      readonly amountMinor: number;
      readonly currency: string;
    }
  | { readonly status: 'invalid'; readonly errors: FormErrors }
  | {
      readonly status: 'confirm_amount';
      readonly amountMinor: number;
      readonly currency: string;
    }
  | { readonly status: 'not_found' }
  | { readonly status: 'failed'; readonly code: string };

/**
 * The Edit form's Save button (R-LOG-05): the same checks as a new entry, then the change and its
 * upload are written together. Nothing is written unless the outcome is `saved`.
 */
export function editDonation(db: SqlExecutor, input: EditDonationInput): EditOutcome {
  const checked = checkDraft(input.draft, input.context);
  if (!checked.ok) return { status: 'invalid', errors: checked.error };
  const { donation } = checked.value;
  if (checked.value.confirmAmount && !input.amountConfirmed) {
    return {
      status: 'confirm_amount',
      amountMinor: donation.amountMinor,
      currency: donation.currency,
    };
  }
  return db.transaction((): EditOutcome => {
    const hlc = nextHlc(db, input.wallMillis);
    if (!hlc.ok) return { status: 'failed', code: hlc.error.code };
    const found = updateDonation(db, { id: input.id, now: input.now, hlc: hlc.value, donation });
    if (!found) return { status: 'not_found' };
    return {
      status: 'saved',
      id: input.id,
      amountMinor: donation.amountMinor,
      currency: donation.currency,
    };
  });
}

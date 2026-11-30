import {
  MARITAL_STATUSES,
  ok,
  type AppError,
  type Hlc,
  type Instant,
  type MaritalStatus,
  type Result,
} from '@muslim-give/domain';
import { ensureDevice, nextHlc } from './device.js';
import type { SqlExecutor } from './executor.js';
import { recordChange } from './outbox.js';
import { nullableChoice, text } from './row.js';

/** What the rest of the app needs to know about the person (spec 7.5 `profile`). */
export interface StoredProfile {
  readonly name: string;
  readonly maritalStatus: MaritalStatus | null;
  readonly homeCountryCode: string;
  readonly homeCurrency: string;
}

/** The profile, or null before the first open has created it. */
export function readProfile(db: SqlExecutor): StoredProfile | null {
  const [row] = db.all(
    "select name, marital_status, home_country_code, home_currency from profile where id = 'profile' and deleted = 0",
  );
  if (row === undefined) return null;
  return {
    name: text(row.name),
    maritalStatus: nullableChoice(MARITAL_STATUSES, row.marital_status),
    homeCountryCode: text(row.home_country_code),
    homeCurrency: text(row.home_currency),
  };
}

export interface FirstOpenInput {
  /** A new random ID for this install; kept only if the install has none yet. */
  readonly installId: string;
  readonly now: Instant;
  readonly wallMillis: number;
  readonly homeCountryCode: string;
  readonly homeCurrency: string;
}

/**
 * Spec 9.1 step 1: makes sure this install has an identity, a clock and a profile. Safe to call on
 * every launch: it does nothing once the profile exists. The profile starts with no name or
 * marital status (both skippable on the Welcome card), the given home country and currency, and
 * `welcome_seen` off, and is queued for upload like any other change.
 */
export function firstOpen(db: SqlExecutor, input: FirstOpenInput): Result<void, AppError> {
  return db.transaction(() => {
    ensureDevice(db, input.installId);
    if (readProfile(db) !== null) return ok(undefined);
    const hlc = nextHlc(db, input.wallMillis);
    if (!hlc.ok) return hlc;
    insertProfile(db, input, hlc.value);
    return ok(undefined);
  });
}

function insertProfile(db: SqlExecutor, input: FirstOpenInput, hlc: Hlc): void {
  const record = {
    id: 'profile',
    createdAt: input.now,
    updatedAt: input.now,
    name: '',
    maritalStatus: null,
    homeCountryCode: input.homeCountryCode,
    homeCurrency: input.homeCurrency,
    hijriAdjust: 0,
    fridayReminder: false,
    fridayDismissedDate: null,
    welcomeSeen: false,
  };
  recordChange(
    db,
    {
      collection: 'profile',
      recordId: 'profile',
      op: 'upsert',
      hlc,
      payload: { ...record, _hlc: hlc, _deleted: false },
    },
    () => {
      db.run(
        `insert into profile (id, created_at, updated_at, hlc, home_country_code, home_currency)
         values ('profile', ?, ?, ?, ?, ?)`,
        [input.now, input.now, hlc, input.homeCountryCode, input.homeCurrency],
      );
    },
  );
}

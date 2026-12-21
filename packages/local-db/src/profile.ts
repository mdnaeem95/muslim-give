import {
  HIJRI_ADJUSTMENTS,
  MARITAL_STATUSES,
  err,
  ok,
  parseCivilDate,
  type AppError,
  type CivilDate,
  type Hlc,
  type HijriAdjustment,
  type Instant,
  type MaritalStatus,
  type Result,
} from '@muslim-give/domain';
import { ensureDevice, nextHlc } from './device.js';
import type { SqlExecutor, SqlValue } from './executor.js';
import { recordChange } from './outbox.js';
import { nullableChoice, nullableText, text, whole } from './row.js';

/** What the rest of the app needs to know about the person (spec 7.5 `profile`). */
export interface StoredProfile {
  readonly name: string;
  readonly maritalStatus: MaritalStatus | null;
  readonly homeCountryCode: string;
  readonly homeCurrency: string;
  /** False until the Welcome card has been answered or skipped (spec 9.1). */
  readonly welcomeSeen: boolean;
  /** Spec 10.9: shifts the Islamic date by a day where no official date is known. */
  readonly hijriAdjust: HijriAdjustment;
  /** Spec 10.7: the Friday card on the Dashboard. Off until the person turns it on. */
  readonly fridayReminder: boolean;
  /** The Friday the card was dismissed on, so it stays away for that day. */
  readonly fridayDismissedDate: CivilDate | null;
}

/** Every column of the profile row, which is what is queued for upload. */
interface FullProfile extends StoredProfile {
  readonly createdAt: string;
}

/** The stored dismissal date: a real calendar date, or none. */
function dismissedOf(value: SqlValue | undefined): CivilDate | null {
  const stored = nullableText(value);
  if (stored === null) return null;
  const parsed = parseCivilDate(stored);
  if (!parsed.ok) throw new Error('row.corrupt');
  return parsed.value;
}

/** The stored adjustment, which the table only allows to be -1, 0 or 1. */
function adjustmentOf(value: SqlValue | undefined): HijriAdjustment {
  const found = HIJRI_ADJUSTMENTS.find((adjustment) => adjustment === value);
  if (found === undefined) throw new Error('row.corrupt');
  return found;
}

function readFull(db: SqlExecutor): FullProfile | null {
  const [row] = db.all("select * from profile where id = 'profile' and deleted = 0");
  if (row === undefined) return null;
  return {
    createdAt: text(row.created_at),
    name: text(row.name),
    maritalStatus: nullableChoice(MARITAL_STATUSES, row.marital_status),
    homeCountryCode: text(row.home_country_code),
    homeCurrency: text(row.home_currency),
    hijriAdjust: adjustmentOf(row.hijri_adjust),
    fridayReminder: whole(row.friday_reminder) === 1,
    fridayDismissedDate: dismissedOf(row.friday_dismissed_date),
    welcomeSeen: whole(row.welcome_seen) === 1,
  };
}

/** The profile, or null before the first open has created it. */
export function readProfile(db: SqlExecutor): StoredProfile | null {
  const full = readFull(db);
  if (full === null) return null;
  return {
    name: full.name,
    maritalStatus: full.maritalStatus,
    homeCountryCode: full.homeCountryCode,
    homeCurrency: full.homeCurrency,
    welcomeSeen: full.welcomeSeen,
    hijriAdjust: full.hijriAdjust,
    fridayReminder: full.fridayReminder,
    fridayDismissedDate: full.fridayDismissedDate,
  };
}

/** The record as queued for upload: the whole profile in camelCase plus `_hlc` and `_deleted`. */
function payloadOf(profile: FullProfile, updatedAt: Instant, hlc: Hlc): Record<string, unknown> {
  return {
    id: 'profile',
    createdAt: profile.createdAt,
    updatedAt,
    name: profile.name,
    maritalStatus: profile.maritalStatus,
    homeCountryCode: profile.homeCountryCode,
    homeCurrency: profile.homeCurrency,
    hijriAdjust: profile.hijriAdjust,
    fridayReminder: profile.fridayReminder,
    fridayDismissedDate: profile.fridayDismissedDate,
    welcomeSeen: profile.welcomeSeen,
    _hlc: hlc,
    _deleted: false,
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
  const profile: FullProfile = {
    createdAt: input.now,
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
      payload: payloadOf(profile, input.now, hlc),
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

/** The fields a person can change. Anything left out stays as it is. */
export interface ProfileChange {
  readonly name?: string;
  readonly maritalStatus?: MaritalStatus | null;
  readonly homeCountryCode?: string;
  readonly homeCurrency?: string;
  readonly welcomeSeen?: boolean;
  readonly hijriAdjust?: HijriAdjustment;
  readonly fridayReminder?: boolean;
  readonly fridayDismissedDate?: CivilDate | null;
}

/**
 * Saves a change to the profile and queues the whole record for upload, together (spec 8.2). Past
 * donations are never touched: changing marital status or home country affects only new entries.
 */
export function saveProfile(
  db: SqlExecutor,
  change: ProfileChange,
  now: Instant,
  wallMillis: number,
): Result<void, AppError> {
  return db.transaction(() => {
    const current = readFull(db);
    if (current === null) return err({ code: 'profile.missing' });
    const hlc = nextHlc(db, wallMillis);
    if (!hlc.ok) return hlc;
    const next: FullProfile = { ...current, ...change };
    recordChange(
      db,
      {
        collection: 'profile',
        recordId: 'profile',
        op: 'upsert',
        hlc: hlc.value,
        payload: payloadOf(next, now, hlc.value),
      },
      () => {
        db.run(
          `update profile set updated_at = ?, hlc = ?, name = ?, marital_status = ?,
             home_country_code = ?, home_currency = ?, welcome_seen = ?, hijri_adjust = ?,
             friday_reminder = ?, friday_dismissed_date = ?
           where id = 'profile'`,
          [
            now,
            hlc.value,
            next.name,
            next.maritalStatus,
            next.homeCountryCode,
            next.homeCurrency,
            next.welcomeSeen ? 1 : 0,
            next.hijriAdjust,
            next.fridayReminder ? 1 : 0,
            next.fridayDismissedDate,
          ],
        );
      },
    );
    return ok(undefined);
  });
}

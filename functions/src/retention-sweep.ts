/** One day in milliseconds. */
export const DAY_MS = 86_400_000;

/** Spec 12.2, D-23: a guest with no activity for this long is removed, with its data. */
export const GUEST_DAYS = 365;

/** Spec 12.2: a deleted record is kept on the server this long, then purged. */
export const TOMBSTONE_DAYS = 90;

/** Guests removed in one run, so a run always finishes; the rest wait for the next day. */
export const GUESTS_PER_RUN = 200;

/** Tombstones read and deleted in one step (a Firestore batch holds at most 500 writes). */
export const TOMBSTONE_PAGE = 400;

/** Steps per collection in one run, so a run always finishes; the rest wait for the next day. */
export const TOMBSTONE_PAGES_PER_RUN = 50;

/** The Firestore collections under `users/{uid}` whose records can be tombstones (spec 7.6). */
export const TOMBSTONE_COLLECTIONS = [
  'donations',
  'receipts',
  'recurringRules',
  'recurringOccurrences',
  'reminders',
  'eidPlans',
  'eidPeople',
  'eidPacketGroups',
] as const;

/** What the sweep needs to know about an Auth user. Times are milliseconds since 1970. */
export interface AuthRecord {
  readonly uid: string;
  /** True for a guest: no sign-in provider is linked. */
  readonly anonymous: boolean;
  readonly createdAt: number | null;
  readonly signedInAt: number | null;
  readonly refreshedAt: number | null;
}

export interface UserPage {
  readonly users: readonly AuthRecord[];
  /** The token for the next page, or undefined on the last one. */
  readonly next: string | undefined;
}

export interface GuestAudit {
  readonly event: 'retentionSweep';
  readonly kind: 'guest';
  /** A one-way hash of the guest's ID, never the ID itself (spec 13). */
  readonly uidHash: string;
  readonly outcome: 'deleted' | 'failed';
  readonly stage: 'lastSeen' | 'data' | 'user' | 'done';
}

export interface TombstoneAudit {
  readonly event: 'retentionSweep';
  readonly kind: 'tombstones';
  readonly collection: string;
  readonly purged: number;
  readonly outcome: 'purged' | 'failed';
}

export interface SummaryAudit {
  readonly event: 'retentionSweep';
  readonly kind: 'summary';
  readonly guestsDeleted: number;
  readonly tombstonesPurged: number;
  readonly failures: number;
}

export type RetentionAudit = GuestAudit | TombstoneAudit | SummaryAudit;

/** What the job needs from Firebase, so the rules are tested without it. */
export interface RetentionPorts {
  /** One page of Auth users. */
  readonly listUsers: (pageToken: string | undefined) => Promise<UserPage>;
  /** `users/{uid}.lastSeenAt` in milliseconds, or null when there is none or it is unreadable. */
  readonly lastSeenMillis: (uid: string) => Promise<number | null>;
  /** Deletes the user's Firestore documents and Storage objects; safe to repeat. */
  readonly deleteData: (uid: string) => Promise<void>;
  /** Deletes the Auth user; safe to repeat. */
  readonly deleteUser: (uid: string) => Promise<void>;
  /**
   * Paths (`users/{uid}/{collection}/{id}`) of up to `limit` tombstones in the collection that
   * were last changed before `cutoffMillis`.
   */
  readonly oldTombstones: (
    collection: string,
    cutoffMillis: number,
    limit: number,
  ) => Promise<readonly string[]>;
  /** Deletes these documents. */
  readonly deleteDocs: (paths: readonly string[]) => Promise<void>;
  /** Deletes a Storage object; an object that is already gone is not an error. */
  readonly deleteFile: (name: string) => Promise<void>;
  readonly hash: (uid: string) => string;
  readonly audit: (entry: RetentionAudit) => void;
}

export interface RetentionOptions {
  readonly guestDays: number;
  readonly tombstoneDays: number;
}

export interface RetentionResult {
  readonly guestsDeleted: number;
  readonly tombstonesPurged: number;
  /** Steps that failed; the job reports a failure when this is above zero. */
  readonly failures: number;
}

/** A time string as milliseconds since 1970, or null when it is missing or unreadable (used where Firebase's strings are read). */
export function parseMillis(text: string | null): number | null {
  if (text === null) return null;
  const millis = Date.parse(text);
  return Number.isNaN(millis) ? null : millis;
}

/**
 * A whole number of days of at least 1 from a setting, or the fallback when the setting is
 * missing, not a whole number, or smaller than 1. Only staging uses a setting, to try the job
 * quickly; production uses the defaults.
 */
export function retentionDays(setting: string | undefined, fallback: number): number {
  if (setting === undefined || !/^\d+$/.test(setting)) return fallback;
  const days = Number(setting);
  return days >= 1 ? days : fallback;
}

/** The latest of the known times, or null when none is known. */
function latest(times: readonly (number | null)[]): number | null {
  const known = times.filter((time): time is number => time !== null);
  return known.length === 0 ? null : Math.max(...known);
}

interface Tally {
  guests: number;
  tombstones: number;
  failures: number;
}

/**
 * Removes a guest that is old by every measure: the Auth record's times and `lastSeenAt` must all
 * be before the cutoff. A guest with no usable time at all is kept, not removed.
 */
async function sweepGuests(ports: RetentionPorts, cutoff: number, tally: Tally): Promise<void> {
  let token: string | undefined;
  do {
    const page = await ports.listUsers(token);
    for (const user of page.users) {
      if (tally.guests >= GUESTS_PER_RUN) return;
      if (!user.anonymous) continue;
      const authLast = latest([user.createdAt, user.signedInAt, user.refreshedAt]);
      if (authLast !== null && authLast >= cutoff) continue;
      const uidHash = ports.hash(user.uid);
      let seen: number | null;
      try {
        seen = await ports.lastSeenMillis(user.uid);
      } catch {
        ports.audit({
          event: 'retentionSweep',
          kind: 'guest',
          uidHash,
          outcome: 'failed',
          stage: 'lastSeen',
        });
        tally.failures += 1;
        continue;
      }
      const last = latest([authLast, seen]);
      if (last === null || last >= cutoff) continue;
      const steps = [
        ['data', ports.deleteData],
        ['user', ports.deleteUser],
      ] as const;
      let failedStage: 'data' | 'user' | null = null;
      for (const [stage, run] of steps) {
        try {
          await run(user.uid);
        } catch {
          failedStage = stage;
          break;
        }
      }
      if (failedStage === null) {
        ports.audit({
          event: 'retentionSweep',
          kind: 'guest',
          uidHash,
          outcome: 'deleted',
          stage: 'done',
        });
        tally.guests += 1;
      } else {
        ports.audit({
          event: 'retentionSweep',
          kind: 'guest',
          uidHash,
          outcome: 'failed',
          stage: failedStage,
        });
        tally.failures += 1;
      }
    }
    token = page.next;
  } while (token !== undefined);
}

/**
 * Purges tombstones older than the cutoff, a page at a time. A receipt's Storage object has the
 * same path as its document; it is deleted first, so a failure leaves the tombstone to try again.
 */
async function purgeTombstones(ports: RetentionPorts, cutoff: number, tally: Tally): Promise<void> {
  for (const collection of TOMBSTONE_COLLECTIONS) {
    let purged = 0;
    try {
      for (let step = 0; step < TOMBSTONE_PAGES_PER_RUN; step += 1) {
        const paths = await ports.oldTombstones(collection, cutoff, TOMBSTONE_PAGE);
        if (paths.length === 0) break;
        if (collection === 'receipts') {
          for (const path of paths) await ports.deleteFile(path);
        }
        await ports.deleteDocs(paths);
        purged += paths.length;
        tally.tombstones += paths.length;
        if (paths.length < TOMBSTONE_PAGE) break;
      }
      ports.audit({
        event: 'retentionSweep',
        kind: 'tombstones',
        collection,
        purged,
        outcome: 'purged',
      });
    } catch {
      ports.audit({
        event: 'retentionSweep',
        kind: 'tombstones',
        collection,
        purged,
        outcome: 'failed',
      });
      tally.failures += 1;
    }
  }
}

/**
 * Spec 12.2: the daily job. Removes guests with no activity for `guestDays` and purges tombstones
 * older than `tombstoneDays`. The two parts are independent: a failure in one never stops the
 * other, and every failure is counted so the job can report it. (The spec also names merge
 * staging leftovers; the merge flow holds staging in memory, so none exist.) Nothing about the
 * people or their records is logged.
 */
export async function runRetentionSweep(
  ports: RetentionPorts,
  nowMillis: number,
  options: RetentionOptions,
): Promise<RetentionResult> {
  const tally: Tally = { guests: 0, tombstones: 0, failures: 0 };
  try {
    await sweepGuests(ports, nowMillis - options.guestDays * DAY_MS, tally);
  } catch {
    tally.failures += 1;
  }
  await purgeTombstones(ports, nowMillis - options.tombstoneDays * DAY_MS, tally);
  const result = {
    guestsDeleted: tally.guests,
    tombstonesPurged: tally.tombstones,
    failures: tally.failures,
  };
  ports.audit({ event: 'retentionSweep', kind: 'summary', ...result });
  return result;
}

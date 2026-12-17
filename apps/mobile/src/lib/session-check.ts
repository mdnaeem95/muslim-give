import { codeOf } from './account';

/** The errors that mean the user was deleted on the server (spec 9.6). A disabled user is not one. */
const GONE_CODES: ReadonlySet<string> = new Set([
  'auth/user-not-found',
  'auth/user-token-expired',
  'auth/invalid-user-token',
]);

const OFFLINE_CODE = 'auth/network-request-failed';

export const SESSION_EVENTS = [
  'session.check_failed',
  'session.restart_failed',
  'session.signout_failed',
  'session.wipe_failed',
] as const;

export type SessionEvent = (typeof SESSION_EVENTS)[number];

/** What a check found and did. */
export type SessionOutcome =
  | 'ok'
  | 'offline'
  | 'unchanged'
  | 'guest_restarted'
  | 'account_cleared'
  | 'account_kept'
  | 'failed';

/** What the check needs from Firebase, the database and the screen, so it is tested without them. */
export interface SessionDeps {
  /** True when a Firebase user exists; a phone still "local only" has nothing to check. */
  readonly hasUser: () => boolean;
  /** Asks Firebase to refresh the user; rejects with an `auth/` code. */
  readonly validate: () => Promise<void>;
  /** True for an anonymous guest, false for an account with a sign-in method. */
  readonly isGuest: () => boolean;
  /** Asks the person whether to clear this phone, because their account was deleted. */
  readonly confirmClear: () => Promise<boolean>;
  readonly pauseSync: () => void;
  readonly resumeSync: () => void;
  readonly signOut: () => Promise<void>;
  /** Queues every record on the phone to upload to a new user; false when it could not be done. */
  readonly requeue: () => boolean;
  /** Wipes the phone and its receipt files; false when it could not be done. */
  readonly wipe: () => boolean;
  /** Signs in as a new anonymous guest and syncs as it. */
  readonly startNewGuest: () => void;
  readonly report: (event: SessionEvent, code: string) => void;
}

async function restartGuest(deps: SessionDeps): Promise<SessionOutcome> {
  deps.pauseSync();
  // Queued first: once the old user is gone, a new one must find every record waiting.
  if (!deps.requeue()) {
    deps.report('session.restart_failed', 'session.requeue_failed');
    deps.resumeSync();
    return 'failed';
  }
  try {
    await deps.signOut();
  } catch (error: unknown) {
    deps.report('session.signout_failed', codeOf(error));
    deps.resumeSync();
    return 'failed';
  }
  deps.startNewGuest();
  deps.resumeSync();
  return 'guest_restarted';
}

async function clearAccount(deps: SessionDeps): Promise<SessionOutcome> {
  if (!(await deps.confirmClear())) return 'account_kept';
  deps.pauseSync();
  try {
    await deps.signOut();
  } catch (error: unknown) {
    // The user is already gone on the server; the phone is cleared either way.
    deps.report('session.signout_failed', codeOf(error));
  }
  if (!deps.wipe()) {
    // Sync stays paused: the old account's records must not upload to a new user.
    deps.report('session.wipe_failed', 'session.wipe_failed');
    return 'failed';
  }
  deps.startNewGuest();
  deps.resumeSync();
  return 'account_cleared';
}

/**
 * Spec 9.6. Refreshes the signed-in user. If it no longer exists on the server: a guest signs in
 * again as a new anonymous user and uploads everything on the phone again; an account that was
 * deleted on purpose asks the person before the phone is cleared. No connection, or any other
 * error, changes nothing. Only error codes are reported.
 */
export async function checkSession(deps: SessionDeps): Promise<SessionOutcome> {
  if (!deps.hasUser()) return 'ok';
  try {
    await deps.validate();
    return 'ok';
  } catch (error: unknown) {
    const code = codeOf(error);
    if (code === OFFLINE_CODE) return 'offline';
    if (!GONE_CODES.has(code)) {
      deps.report('session.check_failed', code);
      return 'unchanged';
    }
  }
  return deps.isGuest() ? restartGuest(deps) : clearAccount(deps);
}

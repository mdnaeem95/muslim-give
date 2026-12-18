import { codeOf, isCancelled } from './account';
import type { CopyKey } from './log-view';
import { signInFailure } from './sign-in';

export const DELETE_FAILURES = [
  'password_wrong',
  'wrong_account',
  'cancelled',
  'offline',
  'too_many',
  'reauth_needed',
  'failed',
  'wipe_failed',
] as const;

/** Why deleting the account did not finish (spec 9.7). */
export type DeleteFailure = (typeof DELETE_FAILURES)[number];

const FAILURE_COPY: Readonly<Record<DeleteFailure, CopyKey>> = {
  password_wrong: 'delete.fail.password',
  wrong_account: 'delete.fail.wrong_account',
  cancelled: 'delete.fail.cancelled',
  offline: 'delete.fail.offline',
  too_many: 'account.fail.too_many',
  reauth_needed: 'delete.fail.reauth',
  failed: 'delete.fail.unknown',
  wipe_failed: 'delete.fail.wipe',
};

export const deleteFailureKey = (failure: DeleteFailure): CopyKey => FAILURE_COPY[failure];

export const DELETE_EVENTS = [
  'delete.reauth_failed',
  'delete.call_failed',
  'delete.signout_failed',
  'delete.wipe_failed',
] as const;

export type DeleteEvent = (typeof DELETE_EVENTS)[number];

/** What deleting needs from the phone and Firebase, so it is tested without them. */
export interface DeleteDeps {
  /** True when a Firebase user exists; a local-only guest has none and is deleted at once. */
  readonly hasFirebaseUser: () => boolean;
  /** True for a user with a sign-in method (so a password is needed), false for a guest. */
  readonly linked: () => boolean;
  /**
   * Proves the person is the account's owner: with the password, or, for an account that signs in
   * with Google or Apple, by choosing that account again (the password is then not used). Rejects
   * with an `auth/` code, or a `functions/` code when Apple's code could not reach the server.
   */
  readonly reauthenticate: (password: string) => Promise<void>;
  /** Asks the server to delete the account and its data; rejects with a `functions/` code. */
  readonly deleteOnServer: () => Promise<void>;
  readonly pauseSync: () => void;
  readonly resumeSync: () => void;
  readonly authSignOut: () => Promise<void>;
  /** Wipes the phone and starts it again as a new guest's; false when it could not be done. */
  readonly wipe: () => boolean;
  /** Signs in as a new anonymous guest and syncs as it. */
  readonly startNewGuest: () => void;
  readonly report: (event: DeleteEvent, code: string) => void;
}

interface Deleted {
  readonly status: 'deleted';
}

interface DeleteFailed {
  readonly status: 'failed';
  readonly failure: DeleteFailure;
}

export type DeleteResult = Deleted | DeleteFailed;

const failed = (failure: DeleteFailure): DeleteFailed => ({ status: 'failed', failure });

/** Wipes, and tries once more if the first try failed. */
function wipeTwice(deps: DeleteDeps): boolean {
  if (deps.wipe()) return true;
  deps.report('delete.wipe_failed', 'delete.wipe_failed');
  return deps.wipe();
}

/**
 * Spec 9.7. A guest with no Firebase user is wiped at once. Otherwise a linked user proves the
 * password first, then the server deletes the account; only after it confirms is anything removed
 * from the phone, so a failure never leaves the person half-deleted. After that the phone signs
 * out, is wiped and starts again as a new guest. If the wipe fails twice the account is already
 * gone: sync stays paused and no new guest is started, so the old records cannot be uploaded to
 * a new user, and the person is told to try again.
 */
export async function deleteMyAccount(deps: DeleteDeps, password: string): Promise<DeleteResult> {
  if (!deps.hasFirebaseUser()) {
    if (!wipeTwice(deps)) return failed('wipe_failed');
    deps.startNewGuest();
    return { status: 'deleted' };
  }
  if (deps.linked()) {
    try {
      await deps.reauthenticate(password);
    } catch (error: unknown) {
      const code = codeOf(error);
      // Closing the Google or Apple sheet is not a failure to report: nothing was deleted, and it says so.
      if (isCancelled(code)) return failed('cancelled');
      deps.report('delete.reauth_failed', code);
      // Another Google or Apple account was chosen than the one the account was made with.
      if (code === 'auth/user-mismatch') return failed('wrong_account');
      // Passing Apple's one-time code to the server, so it can revoke Apple's token, did not work.
      if (code === 'functions/network') return failed('offline');
      if (code.startsWith('functions/')) return failed('failed');
      const reason = signInFailure(code);
      if (reason === 'wrong_credentials') return failed('password_wrong');
      if (reason === 'offline') return failed('offline');
      if (reason === 'too_many') return failed('too_many');
      return failed('failed');
    }
  }
  deps.pauseSync();
  try {
    await deps.deleteOnServer();
  } catch (error: unknown) {
    const code = codeOf(error);
    deps.report('delete.call_failed', code);
    deps.resumeSync();
    if (code === 'functions/network') return failed('offline');
    return failed(code === 'functions/http-401' ? 'reauth_needed' : 'failed');
  }
  try {
    await deps.authSignOut();
  } catch (error: unknown) {
    // The user no longer exists on the server; the local session is cleared on the next launch.
    deps.report('delete.signout_failed', codeOf(error));
  }
  if (!wipeTwice(deps)) return failed('wipe_failed');
  deps.startNewGuest();
  deps.resumeSync();
  return { status: 'deleted' };
}

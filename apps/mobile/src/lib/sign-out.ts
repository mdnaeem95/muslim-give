import { codeOf } from './account';
import type { CopyKey } from './log-view';

export type SignOutFailure = 'unsent' | 'failed';

const FAILURE_COPY: Readonly<Record<SignOutFailure, CopyKey>> = {
  unsent: 'signout.fail.unsent',
  failed: 'signout.fail.unknown',
};

export const signOutFailureKey = (failure: SignOutFailure): CopyKey => FAILURE_COPY[failure];

/** What signing out needs from the database and Firebase, so it is tested without them. */
export interface SignOutDeps {
  /** How many changes still wait to upload (spec 8.7: sign-out needs none). */
  readonly pending: () => number;
  /** Stops syncing while the phone and the signed-in user are being changed. */
  readonly pauseSync: () => void;
  readonly resumeSync: () => void;
  readonly authSignOut: () => Promise<void>;
  /** Wipes the phone and starts it again as a new guest; false when it could not be done. */
  readonly wipe: () => boolean;
  /** Signs in as a new anonymous guest and syncs as it. */
  readonly startNewGuest: () => void;
  readonly report: (event: 'auth.signout_failed' | 'auth.wipe_failed', code: string) => void;
}

interface SignedOut {
  readonly status: 'signed_out';
}

interface SignOutFailed {
  readonly status: 'failed';
  readonly failure: SignOutFailure;
}

export type SignOutResult = SignedOut | SignOutFailed;

const failed = (failure: SignOutFailure): SignOutFailed => ({ status: 'failed', failure });

/**
 * Spec 8.7. Refused while changes wait to upload. Otherwise: sign out of Firebase first, then wipe
 * the phone. In that order a failure can never leave a fresh, empty phone signed in to the
 * account, where its new profile would upload over the account's own. If the wipe fails after the
 * sign-out, the records stay on the phone and belong to a new guest, and the person can try again.
 */
export async function signOutOfAccount(deps: SignOutDeps): Promise<SignOutResult> {
  if (deps.pending() > 0) return failed('unsent');
  deps.pauseSync();
  try {
    await deps.authSignOut();
  } catch (error: unknown) {
    deps.report('auth.signout_failed', codeOf(error));
    deps.resumeSync();
    return failed('failed');
  }
  const wiped = deps.wipe();
  if (!wiped) deps.report('auth.wipe_failed', 'signout.failed');
  deps.startNewGuest();
  deps.resumeSync();
  return wiped ? { status: 'signed_out' } : failed('failed');
}

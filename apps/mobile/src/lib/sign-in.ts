import { codeOf, GOOGLE_UNAVAILABLE, isCancelled } from './account';
import type { CopyKey } from './log-view';

/** Why signing in to an existing account failed (spec 9.5 and 9.7). */
export type SignInFailure =
  | 'wrong_credentials'
  | 'offline'
  | 'too_many'
  | 'disabled'
  | 'invalid_email'
  | 'reset_failed'
  | 'cancelled'
  | 'google_unavailable'
  | 'unknown';

/**
 * Firebase's enumeration protection answers a wrong password and an unknown email the same way
 * (`auth/invalid-credential`), so the app never says which one it was.
 */
export function signInFailure(code: string): SignInFailure {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'wrong_credentials';
    case 'auth/network-request-failed':
      return 'offline';
    case 'auth/too-many-requests':
      return 'too_many';
    case 'auth/user-disabled':
      return 'disabled';
    case 'auth/invalid-email':
      return 'invalid_email';
    case GOOGLE_UNAVAILABLE:
      return 'google_unavailable';
    default:
      return isCancelled(code) ? 'cancelled' : 'unknown';
  }
}

const FAILURE_COPY: Readonly<Record<SignInFailure, CopyKey>> = {
  wrong_credentials: 'signin.fail.wrong',
  offline: 'account.fail.offline',
  too_many: 'account.fail.too_many',
  disabled: 'signin.fail.disabled',
  invalid_email: 'account.email.invalid',
  reset_failed: 'signin.fail.reset_failed',
  // Closing the Google or Apple sheet says nothing (spec 9.4); this is never shown.
  cancelled: 'account.fail.unknown',
  google_unavailable: 'account.fail.google_unavailable',
  unknown: 'account.fail.unknown',
};

export const signInFailureKey = (failure: SignInFailure): CopyKey => FAILURE_COPY[failure];

/** What signing in needs from Firebase Authentication, so it is tested without it. */
export interface SignInPort {
  /** Signs in to the existing account and returns its user ID; rejects with an `auth/` code. */
  signIn(email: string, password: string): Promise<string>;
  /** Signs out of the account just signed in to (the app then signs in as a guest on next launch). */
  signOut(): Promise<void>;
  sendReset(email: string): Promise<void>;
  /** Shows the Google account sheet, signs in to that account and returns its user ID; rejects with an `auth/` code. */
  signInWithGoogle(): Promise<string>;
  /** The same with Apple: the iOS sheet, or Firebase's Apple browser flow on Android. */
  signInWithApple(): Promise<string>;
}

export interface SignInDeps {
  readonly port: SignInPort;
  /** True when this phone already holds donations, plans or receipts of its own. */
  readonly hasRecords: () => boolean;
  /**
   * The phone's anonymous ID token, read before signing in (afterwards the signed-in user is the
   * account), so `deleteGuest` can remove the old guest later (spec 9.5). Null when it could not
   * be read or there is no guest; the old guest is then left for the retention sweep.
   */
  readonly guestToken: () => Promise<string | null>;
  /** Stops syncing while the app and the signed-in user disagree (nothing may upload meanwhile). */
  readonly pauseSync: () => void;
  readonly resumeSync: () => void;
  /** Makes the phone's own settings lose to the account's, and forgets the guest's sync state. */
  readonly resetLocal: () => boolean;
  /** Tells the app which user it now syncs as. */
  readonly adopt: (uid: string) => void;
  readonly report: (
    event: 'auth.signin_existing_failed' | 'auth.signout_failed' | 'auth.reset_failed',
    code: string,
  ) => void;
}

interface SignedIn {
  readonly status: 'signed_in';
}

interface NeedsMerge {
  readonly status: 'needs_merge';
  readonly uid: string;
  readonly guestToken: string | null;
}

interface SignInFailed {
  readonly status: 'failed';
  readonly failure: SignInFailure;
}

export type SignInResult = SignedIn | NeedsMerge | SignInFailed;

const failed = (failure: SignInFailure): SignInFailed => ({ status: 'failed', failure });

/**
 * Sign in to an existing account (spec 9.5). On a phone with no records the account's records
 * simply arrive ("Welcome back"). A phone with records signs in and then needs the merge screen,
 * so nothing is reset and sync stays paused until the person chooses. The local reset runs only
 * after a successful sign-in, so a wrong password never touches the phone, and before the app
 * adopts the new user, so nothing syncs under the wrong state. Sync is paused from the start,
 * because between the sign-in and the adoption the signed-in user is not the one sync uploads as.
 */
async function signInWith(deps: SignInDeps, attempt: () => Promise<string>): Promise<SignInResult> {
  const hasRecords = deps.hasRecords();
  const guestToken = hasRecords ? await deps.guestToken() : null;
  deps.pauseSync();
  let uid: string;
  try {
    uid = await attempt();
  } catch (error: unknown) {
    deps.resumeSync();
    const code = codeOf(error);
    if (!isCancelled(code)) deps.report('auth.signin_existing_failed', code);
    return failed(signInFailure(code));
  }
  if (hasRecords) return { status: 'needs_merge', uid, guestToken };
  if (!deps.resetLocal()) {
    try {
      await deps.port.signOut();
    } catch (error: unknown) {
      deps.report('auth.signout_failed', codeOf(error));
    }
    deps.resumeSync();
    return failed('reset_failed');
  }
  deps.adopt(uid);
  deps.resumeSync();
  return { status: 'signed_in' };
}

/** Sign in to an existing account with an email and password (spec 9.5). */
export const signInToAccount = (
  deps: SignInDeps,
  email: string,
  password: string,
): Promise<SignInResult> => signInWith(deps, () => deps.port.signIn(email.trim(), password));

/** The same with "Continue with Google": the Google account sheet, then the same steps (spec 9.5). */
export const signInWithGoogleAccount = (deps: SignInDeps): Promise<SignInResult> =>
  signInWith(deps, () => deps.port.signInWithGoogle());

/** The same with "Continue with Apple" (spec 9.5). */
export const signInWithAppleAccount = (deps: SignInDeps): Promise<SignInResult> =>
  signInWith(deps, () => deps.port.signInWithApple());

export type ResetResult =
  { readonly status: 'sent' } | { readonly status: 'failed'; readonly failure: SignInFailure };

/** "Forgot password": the same message whether or not the email has an account (spec 9.4). */
export async function requestReset(
  port: SignInPort,
  email: string,
  report: SignInDeps['report'],
): Promise<ResetResult> {
  try {
    await port.sendReset(email.trim());
  } catch (error: unknown) {
    const code = codeOf(error);
    const failure = signInFailure(code);
    // Unknown address: say "sent" anyway, so the app cannot be used to find out who has an account.
    if (failure === 'wrong_credentials') return { status: 'sent' };
    report('auth.reset_failed', code);
    return failed(failure);
  }
  return { status: 'sent' };
}

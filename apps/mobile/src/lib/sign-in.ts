import { codeOf } from './account';
import type { CopyKey } from './log-view';

/** Why signing in to an existing account failed (spec 9.5 and 9.7). */
export type SignInFailure =
  | 'wrong_credentials'
  | 'offline'
  | 'too_many'
  | 'disabled'
  | 'invalid_email'
  | 'has_records'
  | 'reset_failed'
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
    default:
      return 'unknown';
  }
}

const FAILURE_COPY: Readonly<Record<SignInFailure, CopyKey>> = {
  wrong_credentials: 'signin.fail.wrong',
  offline: 'account.fail.offline',
  too_many: 'account.fail.too_many',
  disabled: 'signin.fail.disabled',
  invalid_email: 'account.email.invalid',
  has_records: 'signin.fail.has_records',
  reset_failed: 'signin.fail.reset_failed',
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
}

export interface SignInDeps {
  readonly port: SignInPort;
  /** True when this phone already holds donations, plans or receipts of its own. */
  readonly hasRecords: () => boolean;
  /** Makes the phone's own settings lose to the account's, and forgets the guest's sync state. */
  readonly resetLocal: () => boolean;
  /** Tells the app which user it now syncs as. */
  readonly adopt: (uid: string) => void;
  readonly report: (
    event: 'auth.signin_existing_failed' | 'auth.signout_failed' | 'auth.reset_failed',
    code: string,
  ) => void;
}

export type SignInResult =
  | { readonly status: 'signed_in' }
  | { readonly status: 'failed'; readonly failure: SignInFailure };

const failed = (
  failure: SignInFailure,
): { readonly status: 'failed'; readonly failure: SignInFailure } => ({
  status: 'failed',
  failure,
});

/**
 * Sign in to an existing account on a phone with no records (spec 9.5, empty-phone case). A phone
 * that has records needs the merge screen, so it is refused here before anything is sent. The
 * local reset runs only after a successful sign-in, so a wrong password never touches the phone,
 * and before the app adopts the new user, so nothing syncs under the wrong state.
 */
export async function signInToAccount(
  deps: SignInDeps,
  email: string,
  password: string,
): Promise<SignInResult> {
  if (deps.hasRecords()) return failed('has_records');
  let uid: string;
  try {
    uid = await deps.port.signIn(email.trim(), password);
  } catch (error: unknown) {
    const code = codeOf(error);
    deps.report('auth.signin_existing_failed', code);
    return failed(signInFailure(code));
  }
  if (!deps.resetLocal()) {
    try {
      await deps.port.signOut();
    } catch (error: unknown) {
      deps.report('auth.signout_failed', codeOf(error));
    }
    return failed('reset_failed');
  }
  deps.adopt(uid);
  return { status: 'signed_in' };
}

export type ResetResult =
  | { readonly status: 'sent' }
  | { readonly status: 'failed'; readonly failure: SignInFailure };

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

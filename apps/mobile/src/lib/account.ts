import type { CopyKey } from './log-view';

/** The most common passwords of eight characters or more, lower case (NIST SP 800-63B: reject them). */
const COMMON_PASSWORDS: ReadonlySet<string> = new Set([
  '00000000',
  '11111111',
  '12345678',
  '123456789',
  '1234567890',
  '87654321',
  '1q2w3e4r',
  '1qaz2wsx',
  'abc12345',
  'admin123',
  'alhamdulillah',
  'allahuakbar',
  'baseball',
  'bismillah',
  'bismillah1',
  'dragon123',
  'football',
  'iloveyou',
  'letmein1',
  'master123',
  'monkey123',
  'muslimgive',
  'p@ssw0rd',
  'passw0rd',
  'password',
  'password1',
  'password12',
  'password123',
  'princess',
  'qazwsxedc',
  'qwerty123',
  'qwertyui',
  'qwertyuiop',
  'sunshine',
  'trustno1',
  'welcome1',
  'whatever',
  'zaq12wsx',
]);

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
export const EMAIL_MAX = 254;

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

/** What is wrong with an email, as a copy key, or null when it is fine (spec 9.4). */
export function checkEmail(email: string): CopyKey | null {
  const trimmed = email.trim();
  if (trimmed === '') return 'account.email.empty';
  if (trimmed.length > EMAIL_MAX || !EMAIL_SHAPE.test(trimmed)) return 'account.email.invalid';
  return null;
}

/**
 * Spec 9.4: 8 to 128 characters, no composition rules, and the commonest passwords refused. The
 * app cannot check breached-password lists offline, so Firebase's own checks stay on as well.
 */
export function checkPassword(password: string): CopyKey | null {
  if (password.length < PASSWORD_MIN) return 'account.password.short';
  if (password.length > PASSWORD_MAX) return 'account.password.long';
  if (COMMON_PASSWORDS.has(password.toLowerCase())) return 'account.password.common';
  return null;
}

/** Codes the Google sign-in step uses for what Firebase has no code for (`platform/google-sign-in.ts`). */
export const GOOGLE_CANCELLED = 'auth/google-cancelled';
export const GOOGLE_UNAVAILABLE = 'auth/google-unavailable';
/** The same for Apple on iOS; on Android Firebase's own browser flow answers `web-context-canceled`. */
export const APPLE_CANCELLED = 'auth/apple-cancelled';
const WEB_CANCELLED = 'auth/web-context-canceled';

/** The person closed the Google or Apple sheet: not an error, so nothing is said or reported. */
export const isCancelled = (code: string): boolean =>
  code === GOOGLE_CANCELLED || code === APPLE_CANCELLED || code === WEB_CANCELLED;

/** How a person signs in; an account with a password is confirmed by that password (spec 9.7). */
export type AccountMethod = 'password' | 'google' | 'apple' | 'other';

/**
 * From the sign-in providers Firebase lists for the user (`password`, `google.com`, ...): the
 * password wins when there is one, then Google, then Apple; null for a user with none (a guest).
 */
export function accountMethod(providerIds: readonly string[]): AccountMethod | null {
  if (providerIds.length === 0) return null;
  if (providerIds.includes('password')) return 'password';
  if (providerIds.includes('google.com')) return 'google';
  return providerIds.includes('apple.com') ? 'apple' : 'other';
}

/** Why linking failed, from the table in spec 9.3. */
export type LinkFailure =
  | 'offline'
  | 'merge'
  | 'merge_google'
  | 'merge_apple'
  | 'cancelled'
  | 'google_unavailable'
  | 'already_linked'
  | 'too_many'
  | 'weak_password'
  | 'invalid_email'
  | 'unknown';

export function linkFailure(code: string): LinkFailure {
  switch (code) {
    case 'auth/network-request-failed':
      return 'offline';
    case 'auth/credential-already-in-use':
    case 'auth/email-already-in-use':
      return 'merge';
    case 'auth/provider-already-linked':
      return 'already_linked';
    case 'auth/too-many-requests':
      return 'too_many';
    case 'auth/weak-password':
      return 'weak_password';
    case 'auth/invalid-email':
      return 'invalid_email';
    case GOOGLE_UNAVAILABLE:
      return 'google_unavailable';
    default:
      return isCancelled(code) ? 'cancelled' : 'unknown';
  }
}

const FAILURE_COPY: Readonly<Record<LinkFailure, CopyKey>> = {
  offline: 'account.fail.offline',
  merge: 'account.fail.merge',
  merge_google: 'account.fail.merge_google',
  merge_apple: 'account.fail.merge_apple',
  // Cancelling the Google sheet says nothing (spec 9.3); this is never shown.
  cancelled: 'account.fail.unknown',
  google_unavailable: 'account.fail.google_unavailable',
  already_linked: 'account.fail.already_linked',
  too_many: 'account.fail.too_many',
  weak_password: 'account.fail.weak_password',
  invalid_email: 'account.email.invalid',
  unknown: 'account.fail.unknown',
};

export const linkFailureKey = (failure: LinkFailure): CopyKey => FAILURE_COPY[failure];

/** What linking an email needs from Firebase Authentication, so it is tested without it. */
export interface AccountPort {
  /** Links the email and password to the current anonymous user; rejects with an `auth/` code. */
  linkEmail(email: string, password: string): Promise<void>;
  sendVerification(): Promise<void>;
  /** Shows the Google account sheet and links the chosen account; rejects with an `auth/` code. */
  linkGoogle(): Promise<void>;
  /** Shows the Apple sheet (iOS) or Firebase's Apple browser flow (Android) and links that account. */
  linkApple(): Promise<void>;
}

export type LinkResult =
  { readonly status: 'linked' } | { readonly status: 'failed'; readonly failure: LinkFailure };

/** The error code of a failed call, or `auth.unknown` (never the message: spec 13). */
export function codeOf(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const { code } = error as { readonly code: unknown };
    if (typeof code === 'string' && code !== '') return code;
  }
  return 'auth.unknown';
}

/**
 * "Create free account" with an email (spec 9.3, 9.4): links the new login to the guest account,
 * so no record moves, then sends the verification email. A failed verification email does not
 * undo the link: the account works without it (spec 9.4). Failures are reported by code only.
 */
export async function linkEmailAccount(
  port: AccountPort,
  email: string,
  password: string,
  report: (event: 'auth.link_failed' | 'auth.verification_failed', code: string) => void,
): Promise<LinkResult> {
  try {
    await port.linkEmail(email.trim(), password);
  } catch (error: unknown) {
    const code = codeOf(error);
    report('auth.link_failed', code);
    return { status: 'failed', failure: linkFailure(code) };
  }
  try {
    await port.sendVerification();
  } catch (error: unknown) {
    report('auth.verification_failed', codeOf(error));
  }
  return { status: 'linked' };
}

/**
 * "Continue with Google" on a guest (spec 9.3, 9.4): links the Google account to the guest user, so
 * no record moves. A Google account that already has an account answers `merge_google`: the person
 * signs in with it instead, which brings the merge screen. Cancelling the sheet is not an error and
 * is not reported; a Google account has a verified address, so no verification email is sent.
 */
export async function linkGoogleAccount(
  port: AccountPort,
  report: (event: 'auth.link_failed', code: string) => void,
): Promise<LinkResult> {
  try {
    await port.linkGoogle();
  } catch (error: unknown) {
    const code = codeOf(error);
    if (!isCancelled(code)) report('auth.link_failed', code);
    const failure = linkFailure(code);
    return { status: 'failed', failure: failure === 'merge' ? 'merge_google' : failure };
  }
  return { status: 'linked' };
}

/**
 * "Continue with Apple" on a guest (spec 9.3, 9.4): the same steps as Google. An Apple ID that
 * already has an account answers `merge_apple`: the person signs in with it instead.
 */
export async function linkAppleAccount(
  port: AccountPort,
  report: (event: 'auth.link_failed', code: string) => void,
): Promise<LinkResult> {
  try {
    await port.linkApple();
  } catch (error: unknown) {
    const code = codeOf(error);
    if (!isCancelled(code)) report('auth.link_failed', code);
    const failure = linkFailure(code);
    return { status: 'failed', failure: failure === 'merge' ? 'merge_apple' : failure };
  }
  return { status: 'linked' };
}

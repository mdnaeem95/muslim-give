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

/** Why linking failed, from the table in spec 9.3. */
export type LinkFailure =
  | 'offline'
  | 'merge'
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
    default:
      return 'unknown';
  }
}

const FAILURE_COPY: Readonly<Record<LinkFailure, CopyKey>> = {
  offline: 'account.fail.offline',
  merge: 'account.fail.merge',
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
}

export type LinkResult =
  | { readonly status: 'linked' }
  | { readonly status: 'failed'; readonly failure: LinkFailure };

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

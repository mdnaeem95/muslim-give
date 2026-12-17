/**
 * The logic behind the web account deletion page (spec 9.7, Google Play's deletion rule). It
 * signs the person in with their email and password, then asks the `deleteAccount` function to
 * delete the account, so the page needs no Firebase SDK and loads no outside script. It talks to
 * two addresses only: Google's sign-in service and our own function in Singapore.
 */

/** Each environment's Firebase project and its public web API key (not a secret). */
export interface WebEnvironment {
  readonly projectId: string;
  readonly apiKey: string;
}

/**
 * The web API key is in the Firebase console under Project settings > General. It is public by
 * design (it ships in every app); it only names the project, and the sign-in service still checks
 * every password. An environment with an empty key makes the page say it is not ready instead of
 * calling anything.
 */
export const ENVIRONMENTS: Readonly<Record<'dev' | 'staging' | 'prod', WebEnvironment>> = {
  dev: { projectId: 'muslimgive-dev', apiKey: 'AIzaSyCDh8YGbvVLXWsfirSMG-uDBQJZUIJ_Vws' },
  staging: { projectId: 'muslimgive-staging', apiKey: 'AIzaSyAwk7yI64r35mw6oMPBIEl8T4WjjQebZSM' },
  prod: { projectId: 'muslimgive-prod', apiKey: 'AIzaSyCXG-Zb8fIINid82kjxUQ8Xhp-h6NHCzZ0' },
};

/** Which environment serves each address; the custom domain is production (decision D-24). */
const HOSTS: Readonly<Record<string, keyof typeof ENVIRONMENTS>> = {
  'muslimgive-dev.web.app': 'dev',
  'muslimgive-dev.firebaseapp.com': 'dev',
  'muslimgive-staging.web.app': 'staging',
  'muslimgive-staging.firebaseapp.com': 'staging',
  'muslimgive-prod.web.app': 'prod',
  'muslimgive-prod.firebaseapp.com': 'prod',
  'muslimgive.app': 'prod',
  'www.muslimgive.app': 'prod',
};

/** The environment for the page's address, or null when the address is unknown or has no key yet. */
export function environmentFor(
  hostname: string,
  environments: Readonly<Record<keyof typeof ENVIRONMENTS, WebEnvironment>> = ENVIRONMENTS,
): WebEnvironment | null {
  const name = HOSTS[hostname];
  if (name === undefined) return null;
  const environment = environments[name];
  return environment.apiKey === '' ? null : environment;
}

export interface FetchResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly json: () => Promise<unknown>;
}

export type FetchLike = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string },
) => Promise<FetchResponse>;

export const WEB_FAILURES = [
  'not_ready',
  'wrong_credentials',
  'too_many',
  'disabled',
  'offline',
  'failed',
] as const;

export type WebFailure = (typeof WEB_FAILURES)[number];

interface Deleted {
  readonly status: 'deleted';
}

interface NotDeleted {
  readonly status: 'failed';
  readonly failure: WebFailure;
}

export type WebResult = Deleted | NotDeleted;

const failed = (failure: WebFailure): NotDeleted => ({ status: 'failed', failure });

/** What the person reads for each outcome. No message ever includes a token or an address. */
export const WEB_MESSAGES: Readonly<Record<WebFailure | 'deleted', string>> = {
  deleted: 'Your account and all your data have been deleted.',
  not_ready:
    'Account deletion on the web is not available right now. Please email support@muslimgive.app.',
  wrong_credentials: 'That email or password is not right.',
  too_many: 'Too many attempts. Please wait a few minutes and try again.',
  disabled: 'This account cannot sign in. Please email support@muslimgive.app.',
  offline: 'No connection. Nothing was deleted. Please try again.',
  failed: 'We could not delete your account. Nothing was deleted. Please try again.',
};

/** The sign-in service's error text, or an empty string when the answer is not in that shape. */
function errorMessageOf(body: unknown): string {
  if (typeof body !== 'object' || body === null || !('error' in body)) return '';
  const { error } = body;
  if (typeof error !== 'object' || error === null || !('message' in error)) return '';
  return typeof error.message === 'string' ? error.message : '';
}

function signInFailure(message: string): WebFailure {
  if (message.startsWith('TOO_MANY_ATTEMPTS_TRY_LATER')) return 'too_many';
  if (message.startsWith('USER_DISABLED')) return 'disabled';
  const wrong = [
    'INVALID_LOGIN_CREDENTIALS',
    'INVALID_PASSWORD',
    'EMAIL_NOT_FOUND',
    'INVALID_EMAIL',
  ];
  return wrong.some((code) => message.startsWith(code)) ? 'wrong_credentials' : 'failed';
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

/** Signs in with email and password and returns the ID token, or why it did not work. */
async function signIn(
  fetchJson: FetchLike,
  environment: WebEnvironment,
  email: string,
  password: string,
): Promise<{ token: string } | NotDeleted> {
  let response: FetchResponse;
  try {
    response = await fetchJson(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${environment.apiKey}`,
      {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ email, password, returnSecureToken: true }),
      },
    );
  } catch {
    return failed('offline');
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // An answer that is not JSON is handled below as a plain failure.
  }
  if (!response.ok) return failed(signInFailure(errorMessageOf(body)));
  const token =
    typeof body === 'object' && body !== null && 'idToken' in body ? body.idToken : undefined;
  return typeof token === 'string' && token !== '' ? { token } : failed('failed');
}

/**
 * Deletes the account the email and password belong to. Nothing is deleted unless the sign-in
 * worked; the function deletes the account of the person who signed in, never anyone else's.
 */
export async function deleteFromWeb(
  fetchJson: FetchLike,
  environment: WebEnvironment | null,
  email: string,
  password: string,
): Promise<WebResult> {
  if (environment === null) return failed('not_ready');
  const signedIn = await signIn(fetchJson, environment, email, password);
  if ('status' in signedIn) return signedIn;
  try {
    const response = await fetchJson(
      `https://asia-southeast1-${environment.projectId}.cloudfunctions.net/deleteAccount`,
      {
        method: 'POST',
        headers: { ...JSON_HEADERS, Authorization: `Bearer ${signedIn.token}` },
        body: JSON.stringify({ data: {} }),
      },
    );
    return response.ok ? { status: 'deleted' } : failed('failed');
  } catch {
    return failed('offline');
  }
}

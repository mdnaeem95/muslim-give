/**
 * The logic behind the staff console (spec 12.7): sign in with email and password and an
 * authenticator code, read a reference list, and call the three functions that save a draft,
 * publish it and roll back (`functions/src/reference-admin.ts`). Like the account deletion page it
 * uses no Firebase SDK and loads no outside script: it talks to Google's sign-in service, Firestore
 * (to read the published list) and our own functions in Singapore, nothing else. The ID token is
 * kept in memory by the page and is never stored.
 */
import { environmentFor, type WebEnvironment } from './delete-account-core.js';

export { environmentFor, type WebEnvironment };

export interface StaffResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly json: () => Promise<unknown>;
}

export type StaffFetch = (
  url: string,
  init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: string },
) => Promise<StaffResponse>;

export const STAFF_FAILURES = [
  'not_ready',
  'wrong_credentials',
  'too_many',
  'disabled',
  'offline',
  'bad_code',
  'email_not_verified',
  'sign_in_ended',
  'failed',
] as const;

export type StaffFailure = (typeof STAFF_FAILURES)[number];

/** What the person reads for each failure. No message includes a token or an address. */
export const STAFF_MESSAGES: Readonly<Record<StaffFailure, string>> = {
  not_ready: 'The console is not set up for this address.',
  wrong_credentials: 'That email or password is not right.',
  too_many: 'Too many attempts. Wait a few minutes and try again.',
  disabled: 'This account cannot sign in.',
  offline: 'No connection. Nothing was changed.',
  bad_code: 'That code is not right. Check the time on your phone and try the next code.',
  email_not_verified:
    'Verify your email first: use "Send verification email", open the link, then try again.',
  sign_in_ended: 'Your sign-in ended. Sign in again.',
  failed: 'That did not work. Nothing was changed.',
};

export interface Failed {
  readonly status: 'failed';
  readonly failure: StaffFailure;
  /** The service's own error code, kept for a failure that has no words of its own. */
  readonly code?: string;
}

const failed = (failure: StaffFailure, code?: string): Failed =>
  code === undefined ? { status: 'failed', failure } : { status: 'failed', failure, code };

/** An error code such as `OPERATION_NOT_ALLOWED` at the start of a message, and nothing else of it. */
const ERROR_CODE = /^[A-Z][A-Z0-9_]{2,59}(?![A-Za-z0-9_])/u;

function codeOf(message: string): string | undefined {
  const match = ERROR_CODE.exec(message);
  return match === null ? undefined : match[0];
}

/** What the person reads for a failure: the words, and the code when there are no better words. */
export function describeFailure(result: Failed): string {
  const words = STAFF_MESSAGES[result.failure];
  return result.code === undefined ? words : `${words} (${result.code})`;
}

const IDENTITY = 'https://identitytoolkit.googleapis.com';
const SECURE_TOKEN = 'https://securetoken.googleapis.com';
const JSON_HEADERS = { 'Content-Type': 'application/json' };

interface Answer {
  readonly ok: boolean;
  readonly status: number;
  readonly body: unknown;
}

/** One request, with its JSON answer (or null when the answer is not JSON); null when offline. */
async function request(
  send: StaffFetch,
  url: string,
  init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: string },
): Promise<Answer | null> {
  let response: StaffResponse;
  try {
    response = await send(url, init);
  } catch {
    return null;
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // An answer that is not JSON is treated as having no body.
  }
  return { ok: response.ok, status: response.status, body };
}

const post = (
  send: StaffFetch,
  url: string,
  data: unknown,
  headers: Record<string, string> = {},
): Promise<Answer | null> =>
  request(send, url, {
    method: 'POST',
    headers: { ...JSON_HEADERS, ...headers },
    body: JSON.stringify(data),
  });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The sign-in service's error text, or an empty string when the answer is not in that shape. */
function errorMessageOf(body: unknown): string {
  if (!isRecord(body) || !isRecord(body.error)) return '';
  return typeof body.error.message === 'string' ? body.error.message : '';
}

function failureOf(message: string): StaffFailure {
  const starts = (...codes: string[]): boolean => codes.some((code) => message.startsWith(code));
  if (starts('TOO_MANY_ATTEMPTS_TRY_LATER')) return 'too_many';
  if (starts('USER_DISABLED')) return 'disabled';
  if (starts('INVALID_LOGIN_CREDENTIALS', 'INVALID_PASSWORD', 'EMAIL_NOT_FOUND', 'INVALID_EMAIL')) {
    return 'wrong_credentials';
  }
  if (starts('INVALID_CODE', 'INVALID_MFA_PENDING_CREDENTIAL', 'MISSING_CODE')) return 'bad_code';
  if (starts('UNVERIFIED_EMAIL', 'EMAIL_NOT_VERIFIED')) return 'email_not_verified';
  if (starts('REQUIRES_RECENT_LOGIN', 'CREDENTIAL_TOO_OLD_LOGIN_AGAIN', 'INVALID_ID_TOKEN')) {
    return 'sign_in_ended';
  }
  return 'failed';
}

/** The failure for the sign-in service's answer; one with no words of its own carries its code. */
function failedFrom(body: unknown): Failed {
  const message = errorMessageOf(body);
  const failure = failureOf(message);
  return failure === 'failed' ? failed(failure, codeOf(message)) : failed(failure);
}

const nonEmpty = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

export interface SignedIn {
  readonly status: 'signed_in';
  readonly idToken: string;
  /** Lets the page get a new ID token (they last an hour) without asking for a code again. */
  readonly refreshToken: string;
}

/** The account has a second factor: the code from the authenticator app finishes the sign-in. */
export interface NeedsCode {
  readonly status: 'needs_code';
  readonly pendingCredential: string;
  readonly enrollmentId: string;
}

export type SignInResult = SignedIn | NeedsCode | Failed;

/** Signs in with email and password. */
export async function signIn(
  send: StaffFetch,
  environment: WebEnvironment | null,
  email: string,
  password: string,
): Promise<SignInResult> {
  if (environment === null) return failed('not_ready');
  const answer = await post(
    send,
    `${IDENTITY}/v1/accounts:signInWithPassword?key=${environment.apiKey}`,
    { email, password, returnSecureToken: true },
  );
  if (answer === null) return failed('offline');
  if (!answer.ok) return failedFrom(answer.body);
  const body = isRecord(answer.body) ? answer.body : {};
  const idToken = nonEmpty(body.idToken);
  const refreshToken = nonEmpty(body.refreshToken);
  if (idToken !== null && refreshToken !== null) {
    return { status: 'signed_in', idToken, refreshToken };
  }
  const pendingCredential = nonEmpty(body.mfaPendingCredential);
  const [first] = Array.isArray(body.mfaInfo) ? (body.mfaInfo as unknown[]) : [];
  const enrollmentId = isRecord(first) ? nonEmpty(first.mfaEnrollmentId) : null;
  if (pendingCredential !== null && enrollmentId !== null) {
    return { status: 'needs_code', pendingCredential, enrollmentId };
  }
  return failed('failed');
}

/** Finishes the sign-in with the six-digit code from the authenticator app. */
export async function signInWithCode(
  send: StaffFetch,
  environment: WebEnvironment | null,
  pending: NeedsCode,
  code: string,
): Promise<SignedIn | Failed> {
  if (environment === null) return failed('not_ready');
  const answer = await post(
    send,
    `${IDENTITY}/v2/accounts/mfaSignIn:finalize?key=${environment.apiKey}`,
    {
      mfaPendingCredential: pending.pendingCredential,
      mfaEnrollmentId: pending.enrollmentId,
      totpVerificationInfo: { verificationCode: code },
    },
  );
  if (answer === null) return failed('offline');
  if (!answer.ok) return failedFrom(answer.body);
  return signedInFrom(answer.body);
}

function signedInFrom(body: unknown): SignedIn | Failed {
  const idToken = isRecord(body) ? nonEmpty(body.idToken) : null;
  const refreshToken = isRecord(body) ? nonEmpty(body.refreshToken) : null;
  return idToken === null || refreshToken === null
    ? failed('failed')
    : { status: 'signed_in', idToken, refreshToken };
}

/**
 * Gets a new ID token from the refresh token. An ID token lasts one hour, which is also the wait
 * between a draft and its publishing, so the page does this before each staff call.
 */
export async function refreshSignIn(
  send: StaffFetch,
  environment: WebEnvironment | null,
  refreshToken: string,
): Promise<SignedIn | Failed> {
  if (environment === null) return failed('not_ready');
  const answer = await request(send, `${SECURE_TOKEN}/v1/token?key=${environment.apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(refreshToken)}`,
  });
  if (answer === null) return failed('offline');
  if (!answer.ok) return failed('sign_in_ended');
  const body = isRecord(answer.body) ? answer.body : {};
  return signedInFrom({ idToken: body.id_token, refreshToken: body.refresh_token });
}

/** True when the sign-in token says a second factor was used (the functions require it). */
export function hasSecondFactor(idToken: string): boolean {
  const payload = idToken.split('.')[1];
  if (payload === undefined) return false;
  try {
    const decoded: unknown = JSON.parse(atob(payload.replace(/-/gu, '+').replace(/_/gu, '/')));
    if (!isRecord(decoded) || !isRecord(decoded.firebase)) return false;
    return typeof decoded.firebase.sign_in_second_factor === 'string';
  } catch {
    return false;
  }
}

export type Done = { readonly status: 'done' } | Failed;

/** Sends the email that verifies the address (Firebase needs it before an authenticator is added). */
export async function sendVerificationEmail(
  send: StaffFetch,
  environment: WebEnvironment | null,
  idToken: string,
): Promise<Done> {
  if (environment === null) return failed('not_ready');
  const answer = await post(send, `${IDENTITY}/v1/accounts:sendOobCode?key=${environment.apiKey}`, {
    requestType: 'VERIFY_EMAIL',
    idToken,
  });
  if (answer === null) return failed('offline');
  return answer.ok ? { status: 'done' } : failedFrom(answer.body);
}

export interface EnrolmentStarted {
  readonly status: 'started';
  /** The setup key to type into the authenticator app. */
  readonly secret: string;
  readonly sessionInfo: string;
}

/** Begins adding an authenticator app to the signed-in account. */
export async function startEnrolment(
  send: StaffFetch,
  environment: WebEnvironment | null,
  idToken: string,
): Promise<EnrolmentStarted | Failed> {
  if (environment === null) return failed('not_ready');
  const answer = await post(
    send,
    `${IDENTITY}/v2/accounts/mfaEnrollment:start?key=${environment.apiKey}`,
    { idToken, totpEnrollmentInfo: {} },
  );
  if (answer === null) return failed('offline');
  if (!answer.ok) return failedFrom(answer.body);
  const info = isRecord(answer.body) ? answer.body.totpSessionInfo : null;
  const secret = isRecord(info) ? nonEmpty(info.sharedSecretKey) : null;
  const sessionInfo = isRecord(info) ? nonEmpty(info.sessionInfo) : null;
  if (secret === null || sessionInfo === null) return failed('failed');
  return { status: 'started', secret, sessionInfo };
}

/** Finishes adding the authenticator with the first code it shows. The person then signs in again. */
export async function finishEnrolment(
  send: StaffFetch,
  environment: WebEnvironment | null,
  idToken: string,
  sessionInfo: string,
  code: string,
): Promise<Done> {
  if (environment === null) return failed('not_ready');
  const answer = await post(
    send,
    `${IDENTITY}/v2/accounts/mfaEnrollment:finalize?key=${environment.apiKey}`,
    {
      idToken,
      displayName: 'Authenticator',
      totpVerificationInfo: { sessionInfo, verificationCode: code },
    },
  );
  if (answer === null) return failed('offline');
  return answer.ok ? { status: 'done' } : failedFrom(answer.body);
}

/** What the functions refuse with (`reason` in `reference-admin.ts`), in words. */
export const REASON_MESSAGES: Readonly<Record<string, string>> = {
  'sign-in-needed': 'Your sign-in ended. Sign in again.',
  'not-allowed': 'This account does not have the role for that. Nothing was changed.',
  'second-factor-needed': 'Sign in with your authenticator code. Nothing was changed.',
  'list-id': 'That is not a list the app uses.',
  'items-not-a-list': 'The items must be a list in square brackets.',
  'too-many-items': 'There are too many items in the list.',
  'item-not-an-object': 'Each item must look like { "id": "…", "name": "…", "active": true }.',
  'item-id': 'An item has a missing, wrong or over-long id.',
  'item-name': 'An item has a missing or over-long name.',
  'item-active': 'An item needs "active": true or false.',
  'item-id-repeated': 'Two items share an id.',
  'official-key': 'That country code or Hijri year is not one the app reads.',
  source: 'Write where the dates were announced (up to 200 characters).',
  'override-reason': 'The reason must be text of up to 200 characters.',
  'starts-not-a-map': 'The month starts must look like { "9": "2027-02-08" }.',
  'no-starts': 'Give at least one month start.',
  'month-number': 'A month number must be 1 to 12.',
  date: 'A start must be a real date written like 2027-02-08.',
  'start-too-far':
    'A start is more than 5 days from the calculated one. The app would not use it. Check the date and the year.',
  'needs-reason':
    'A start is 3 to 5 days from the calculated one. Write the reason in the reason box, then save again.',
  'month-length': 'Two months in a row must start 29 or 30 days apart.',
  'month-removed':
    'The draft is missing a month the published dates have. Keep it, or change it to the right date.',
  'dates-changed': 'The dates changed while publishing. Load them again and check.',
  'item-removed':
    'The draft is missing an item the published list has. Keep it and set "active": false to retire it.',
  checklist: 'Tick every point of the checklist first.',
  'no-draft': 'There is no draft to publish. Save one first.',
  'too-early': 'The draft is less than 15 minutes old. Publish after the wait.',
  'draft-invalid': 'The saved draft is no longer valid. Save it again.',
  'list-changed': 'The list changed while publishing. Load it again and check.',
  'to-version': 'Choose a version number from 2 up to the one before the current version.',
  'nothing-published': 'Nothing has been published for this list yet.',
  'no-such-version':
    'That version was not published through this console, so it cannot be put back.',
  unavailable: 'The server could not do that. Nothing was changed. Try again.',
};

/** The words for a refusal, with a plain fallback for a reason this version does not know. */
export function reasonMessage(reason: string): string {
  return REASON_MESSAGES[reason] ?? 'The server refused that. Nothing was changed.';
}

export type StaffCall =
  | 'saveReferenceDraft'
  | 'publishReferenceList'
  | 'rollbackReferenceList'
  | 'saveOfficialDraft'
  | 'publishOfficialDates'
  | 'rollbackOfficialDates';

export type CallResult =
  | { readonly status: 'done'; readonly version: number | null }
  | { readonly status: 'refused'; readonly reason: string }
  | Failed;

/** Calls one of the staff functions with the signed-in token. */
export async function callStaff(
  send: StaffFetch,
  environment: WebEnvironment | null,
  idToken: string,
  name: StaffCall,
  data: unknown,
): Promise<CallResult> {
  if (environment === null) return failed('not_ready');
  const answer = await post(
    send,
    `https://asia-southeast1-${environment.projectId}.cloudfunctions.net/${name}`,
    { data },
    { Authorization: `Bearer ${idToken}` },
  );
  if (answer === null) return failed('offline');
  const body = isRecord(answer.body) ? answer.body : {};
  if (answer.ok) {
    const result = isRecord(body.result) ? body.result : {};
    return { status: 'done', version: typeof result.version === 'number' ? result.version : null };
  }
  const error = isRecord(body.error) ? body.error : {};
  if (error.status === 'UNAUTHENTICATED') return failed('sign_in_ended');
  const reason = nonEmpty(error.message);
  if (reason !== null) return { status: 'refused', reason };
  return failed('failed', typeof error.status === 'string' ? codeOf(error.status) : undefined);
}

export interface ListItem {
  readonly id: string;
  readonly name: string;
  readonly active: boolean;
}

export type ReadResult =
  | { readonly status: 'found'; readonly version: number; readonly items: readonly ListItem[] }
  | { readonly status: 'none' }
  | Failed;

function stringOf(field: unknown): string | null {
  return isRecord(field) && typeof field.stringValue === 'string' ? field.stringValue : null;
}

/** The items in a Firestore REST document's `items` array, or null when it is not in that shape. */
function itemsOf(field: unknown): ListItem[] | null {
  if (!isRecord(field) || !isRecord(field.arrayValue)) return null;
  const values: unknown[] = Array.isArray(field.arrayValue.values)
    ? (field.arrayValue.values as unknown[])
    : [];
  const items: ListItem[] = [];
  for (const value of values) {
    const fields = isRecord(value) && isRecord(value.mapValue) ? value.mapValue.fields : null;
    if (!isRecord(fields)) return null;
    const id = stringOf(fields.id);
    const name = stringOf(fields.name);
    const active = isRecord(fields.active) ? fields.active.booleanValue : undefined;
    if (id === null || name === null || typeof active !== 'boolean') return null;
    items.push({ id, name, active });
  }
  return items;
}

/** Reads `reference/{listId}`, which anyone may read, from Firestore's REST interface. */
export async function readPublished(
  send: StaffFetch,
  environment: WebEnvironment | null,
  listId: string,
): Promise<ReadResult> {
  if (environment === null) return failed('not_ready');
  const answer = await request(
    send,
    `https://firestore.googleapis.com/v1/projects/${environment.projectId}/databases/(default)/documents/reference/${encodeURIComponent(listId)}`,
    { method: 'GET', headers: {} },
  );
  if (answer === null) return failed('offline');
  if (answer.status === 404) return { status: 'none' };
  if (!answer.ok || !isRecord(answer.body) || !isRecord(answer.body.fields))
    return failed('failed');
  const version = isRecord(answer.body.fields.version)
    ? Number(answer.body.fields.version.integerValue)
    : Number.NaN;
  const items = itemsOf(answer.body.fields.items);
  if (!Number.isInteger(version) || items === null) return failed('failed');
  return { status: 'found', version, items };
}

/** The items as the text box shows them: one JSON array, a line to an item. */
export function itemsText(items: readonly ListItem[]): string {
  if (items.length === 0) return '[]';
  return `[\n${items.map((item) => `  ${JSON.stringify(item)}`).join(',\n')}\n]`;
}

/** The text box's content as data, or null when it is not valid JSON. The function checks the rest. */
export function parseItemsText(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** The points the reviewer confirms (`CHECKLIST` in `reference-admin.ts`) and how they read. */
export const CHECKLIST_POINTS: readonly { readonly id: string; readonly label: string }[] = [
  {
    id: 'names-checked-against-source',
    label: 'I checked every new or changed name against its source',
  },
  { id: 'spelling-checked', label: 'I checked the spelling' },
  { id: 'no-name-reused', label: 'No name or id is reused for a different place' },
];

/**
 * The lists built into the app, served with the console (`bundled-lists.json`, kept equal to the
 * app's by a test). A list never published starts from this, so the first publish keeps every name.
 */
export async function readBundled(send: StaffFetch, listId: string): Promise<ReadResult> {
  const answer = await request(send, '/staff/bundled-lists.json', { method: 'GET', headers: {} });
  if (answer === null) return failed('offline');
  const found = answer.ok && isRecord(answer.body) ? answer.body[listId] : undefined;
  if (!isRecord(found) || !Array.isArray(found.items) || typeof found.version !== 'number') {
    return failed('failed');
  }
  return { status: 'found', version: found.version, items: found.items as ListItem[] };
}

/** The points the reviewer confirms for official dates (`OFFICIAL_CHECKLIST` in `official-admin.ts`). */
export const OFFICIAL_CHECKLIST_POINTS: readonly { readonly id: string; readonly label: string }[] =
  [
    {
      id: 'dates-checked-against-announcement',
      label: "I checked every date against the authority's announcement",
    },
    { id: 'country-and-year-checked', label: 'I checked the country and the Hijri year' },
    { id: 'source-recorded', label: 'The source is written down' },
  ];

export type OfficialReadResult =
  | {
      readonly status: 'found';
      readonly version: number;
      readonly source: string;
      readonly monthStarts: Readonly<Record<string, string>>;
    }
  | { readonly status: 'none' }
  | Failed;

/** The month starts in a Firestore REST document's `monthStarts` map, or null when not in that shape. */
function startsOf(field: unknown): Record<string, string> | null {
  const fields = isRecord(field) && isRecord(field.mapValue) ? field.mapValue.fields : null;
  if (!isRecord(fields)) return null;
  const starts: Record<string, string> = {};
  for (const [month, value] of Object.entries(fields)) {
    const text = stringOf(value);
    if (text === null) return null;
    starts[month] = text;
  }
  return starts;
}

/** Reads `officialDates/{key}`, which anyone may read, from Firestore's REST interface. */
export async function readOfficial(
  send: StaffFetch,
  environment: WebEnvironment | null,
  key: string,
): Promise<OfficialReadResult> {
  if (environment === null) return failed('not_ready');
  const answer = await request(
    send,
    `https://firestore.googleapis.com/v1/projects/${environment.projectId}/databases/(default)/documents/officialDates/${encodeURIComponent(key)}`,
    { method: 'GET', headers: {} },
  );
  if (answer === null) return failed('offline');
  if (answer.status === 404) return { status: 'none' };
  if (!answer.ok || !isRecord(answer.body) || !isRecord(answer.body.fields)) {
    return failed('failed');
  }
  const { fields } = answer.body;
  const version = isRecord(fields.version) ? Number(fields.version.integerValue) : Number.NaN;
  const monthStarts = startsOf(fields.monthStarts);
  const source = stringOf(fields.source);
  if (!Number.isInteger(version) || monthStarts === null || source === null) {
    return failed('failed');
  }
  return { status: 'found', version, source, monthStarts };
}

/** The key of an official-dates document: the country code and the Hijri year (spec 12.6). */
export const officialKeyOf = (country: string, year: string): string =>
  `${country.trim().toUpperCase()}_${year.trim()}`;

/** The month starts as the text box shows them: one JSON object, a line to a month, in month order. */
export function startsText(starts: Readonly<Record<string, string>>): string {
  const months = Object.keys(starts).sort((a, b) => Number(a) - Number(b));
  if (months.length === 0) return '{}';
  return `{\n${months.map((month) => `  ${JSON.stringify(month)}: ${JSON.stringify(starts[month])}`).join(',\n')}\n}`;
}

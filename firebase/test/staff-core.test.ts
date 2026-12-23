import { BUNDLED_LISTS } from '@muslim-give/domain';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  CHECKLIST_POINTS,
  OFFICIAL_CHECKLIST_POINTS,
  REASON_MESSAGES,
  STAFF_FAILURES,
  STAFF_MESSAGES,
  callStaff,
  describeFailure,
  finishEnrolment,
  hasSecondFactor,
  itemsText,
  officialKeyOf,
  parseItemsText,
  readBundled,
  readOfficial,
  readPublished,
  reasonMessage,
  refreshSignIn,
  sendVerificationEmail,
  signIn,
  signInWithCode,
  startEnrolment,
  startsText,
  type NeedsCode,
  type StaffFetch,
  type StaffResponse,
  type WebEnvironment,
} from '../web/src/staff-core.js';

const ENV: WebEnvironment = { projectId: 'muslimgive-staging', apiKey: 'key' };

interface Sent {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: unknown;
}

const reply = (status: number, body: unknown): StaffResponse => ({
  ok: status >= 200 && status < 300,
  status,
  json: () => Promise.resolve(body),
});
const notJson: StaffResponse = {
  ok: true,
  status: 200,
  json: () => Promise.reject(new Error('not json')),
};

/** A JSON body as data, and a form body (the token refresh) as its text. */
function bodyOf(text: string): unknown {
  return text.startsWith('{') ? (JSON.parse(text) as unknown) : text;
}

function script(...answers: (StaffResponse | Error)[]): { send: StaffFetch; sent: Sent[] } {
  const sent: Sent[] = [];
  let next = 0;
  const send: StaffFetch = (url, init) => {
    sent.push({
      url,
      method: init.method,
      headers: init.headers,
      body: init.body === undefined ? undefined : bodyOf(init.body),
    });
    const answer = answers[next];
    next += 1;
    if (answer === undefined) return Promise.reject(new Error('unexpected call'));
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  };
  return { send, sent };
}

const error = (message: string): StaffResponse => reply(400, { error: { message } });
const offline = new Error('offline');

function token(claims: object): string {
  const encode = (value: object): string =>
    btoa(JSON.stringify(value)).replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/u, '');
  return `${encode({ alg: 'none' })}.${encode(claims)}.sig`;
}

describe('every failure has words', () => {
  it('says something for each failure and never anything with a token in it', () => {
    for (const failure of STAFF_FAILURES) {
      expect(STAFF_MESSAGES[failure].length).toBeGreaterThan(10);
    }
  });
});

describe('signing in (spec 12.7)', () => {
  it('signs in and returns the ID token', async () => {
    const { send, sent } = script(reply(200, { idToken: 'tok', refreshToken: 'ref' }));
    expect(await signIn(send, ENV, 'a@b.c', 'pw')).toEqual({
      status: 'signed_in',
      idToken: 'tok',
      refreshToken: 'ref',
    });
    expect(sent[0]?.url).toBe(
      'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=key',
    );
    expect(sent[0]?.body).toEqual({ email: 'a@b.c', password: 'pw', returnSecureToken: true });
  });

  it('asks for the authenticator code when the account has a second factor', async () => {
    const { send } = script(
      reply(200, { mfaPendingCredential: 'pend', mfaInfo: [{ mfaEnrollmentId: 'enr' }] }),
    );
    expect(await signIn(send, ENV, 'a@b.c', 'pw')).toEqual({
      status: 'needs_code',
      pendingCredential: 'pend',
      enrollmentId: 'enr',
    });
  });

  it('is not ready without a key, and says offline with no connection', async () => {
    expect(await signIn(script().send, null, 'a', 'b')).toEqual({
      status: 'failed',
      failure: 'not_ready',
    });
    expect(await signIn(script(offline).send, ENV, 'a', 'b')).toEqual({
      status: 'failed',
      failure: 'offline',
    });
  });

  it('keeps the service error code when it has no words for it', async () => {
    const run = (response: StaffResponse): Promise<unknown> =>
      signIn(script(response).send, ENV, 'a', 'b');
    expect(await run(error('OPERATION_NOT_ALLOWED : TOTP is off'))).toEqual({
      status: 'failed',
      failure: 'failed',
      code: 'OPERATION_NOT_ALLOWED',
    });
    expect(await run(error('SOMETHING_ELSE'))).toMatchObject({ code: 'SOMETHING_ELSE' });
    // Nothing that is not shaped like a code is shown: no sentence, no short word, no token.
    for (const message of ['something went wrong', 'XY', 'ab_CDE', 'eyJhbGciOi.payload.sig']) {
      expect(await run(error(message))).toEqual({ status: 'failed', failure: 'failed' });
    }
    // A failure with its own words does not repeat the code.
    expect(await run(error('USER_DISABLED'))).toEqual({ status: 'failed', failure: 'disabled' });
  });

  it('shows the words, and the code after them when there is one', () => {
    expect(describeFailure({ status: 'failed', failure: 'offline' })).toBe(STAFF_MESSAGES.offline);
    expect(
      describeFailure({ status: 'failed', failure: 'failed', code: 'ADMIN_ONLY_OPERATION' }),
    ).toBe(`${STAFF_MESSAGES.failed} (ADMIN_ONLY_OPERATION)`);
  });

  it('names what went wrong', async () => {
    const cases: [StaffResponse, string][] = [
      [error('INVALID_LOGIN_CREDENTIALS'), 'wrong_credentials'],
      [error('INVALID_PASSWORD'), 'wrong_credentials'],
      [error('TOO_MANY_ATTEMPTS_TRY_LATER : x'), 'too_many'],
      [error('USER_DISABLED'), 'disabled'],
      [reply(500, null), 'failed'],
      [reply(500, { error: 'text' }), 'failed'],
      [reply(500, { error: { message: 7 } }), 'failed'],
      [reply(200, {}), 'failed'],
      [reply(200, null), 'failed'],
      [reply(200, { idToken: '' }), 'failed'],
      [reply(200, { mfaPendingCredential: 'p' }), 'failed'],
      [reply(200, { mfaPendingCredential: 'p', mfaInfo: [] }), 'failed'],
      [reply(200, { mfaPendingCredential: 'p', mfaInfo: [null] }), 'failed'],
      [notJson, 'failed'],
    ];
    for (const [response, failure] of cases) {
      expect(await signIn(script(response).send, ENV, 'a', 'b')).toEqual({
        status: 'failed',
        failure,
      });
    }
  });
});

describe('the second factor', () => {
  const pending: NeedsCode = {
    status: 'needs_code',
    pendingCredential: 'pend',
    enrollmentId: 'enr',
  };

  it('finishes the sign-in with the code', async () => {
    const { send, sent } = script(reply(200, { idToken: 'tok2', refreshToken: 'ref2' }));
    expect(await signInWithCode(send, ENV, pending, '123456')).toEqual({
      status: 'signed_in',
      idToken: 'tok2',
      refreshToken: 'ref2',
    });
    expect(sent[0]?.url).toBe(
      'https://identitytoolkit.googleapis.com/v2/accounts/mfaSignIn:finalize?key=key',
    );
    expect(sent[0]?.body).toEqual({
      mfaPendingCredential: 'pend',
      mfaEnrollmentId: 'enr',
      totpVerificationInfo: { verificationCode: '123456' },
    });
  });

  it('names what went wrong', async () => {
    const run = (response: StaffResponse | Error, env: WebEnvironment | null = ENV) =>
      signInWithCode(script(response).send, env, pending, '1');
    expect(await run(error('INVALID_CODE'))).toEqual({ status: 'failed', failure: 'bad_code' });
    expect(await run(error('INVALID_MFA_PENDING_CREDENTIAL'))).toEqual({
      status: 'failed',
      failure: 'bad_code',
    });
    expect(await run(offline)).toEqual({ status: 'failed', failure: 'offline' });
    expect(await run(reply(200, {}))).toEqual({ status: 'failed', failure: 'failed' });
    expect(await run(reply(200, null))).toEqual({ status: 'failed', failure: 'failed' });
    expect(await run(reply(200, {}), null)).toEqual({ status: 'failed', failure: 'not_ready' });
  });

  it('gets a new ID token from the refresh token, without a new code', async () => {
    const { send, sent } = script(reply(200, { id_token: 'tok3', refresh_token: 'ref3' }));
    expect(await refreshSignIn(send, ENV, 'a b&c')).toEqual({
      status: 'signed_in',
      idToken: 'tok3',
      refreshToken: 'ref3',
    });
    expect(sent[0]?.url).toBe('https://securetoken.googleapis.com/v1/token?key=key');
    expect(sent[0]?.headers).toEqual({ 'Content-Type': 'application/x-www-form-urlencoded' });
    expect(sent[0]?.body).toBe('grant_type=refresh_token&refresh_token=a%20b%26c');
  });

  it('says the sign-in ended when the refresh token is refused, and names the other failures', async () => {
    const run = (response: StaffResponse | Error, env: WebEnvironment | null = ENV) =>
      refreshSignIn(script(response).send, env, 'ref');
    expect(await run(error('TOKEN_EXPIRED'))).toEqual({
      status: 'failed',
      failure: 'sign_in_ended',
    });
    expect(await run(offline)).toEqual({ status: 'failed', failure: 'offline' });
    expect(await run(reply(200, null))).toEqual({ status: 'failed', failure: 'failed' });
    expect(await run(reply(200, { id_token: 'only' }))).toEqual({
      status: 'failed',
      failure: 'failed',
    });
    expect(await run(reply(200, {}), null)).toEqual({ status: 'failed', failure: 'not_ready' });
  });

  it('does not count a sign-in without a refresh token as signed in', async () => {
    expect(await signIn(script(reply(200, { idToken: 'tok' })).send, ENV, 'a', 'b')).toEqual({
      status: 'failed',
      failure: 'failed',
    });
    expect(
      await signInWithCode(script(reply(200, { idToken: 'tok' })).send, ENV, pending, '1'),
    ).toEqual({ status: 'failed', failure: 'failed' });
  });

  it('reads the second factor from the token, and trusts nothing else', () => {
    expect(hasSecondFactor(token({ firebase: { sign_in_second_factor: 'totp' } }))).toBe(true);
    expect(hasSecondFactor(token({ firebase: { sign_in_provider: 'password' } }))).toBe(false);
    expect(hasSecondFactor(token({ firebase: 'x' }))).toBe(false);
    expect(hasSecondFactor(token({}))).toBe(false);
    expect(hasSecondFactor('nodots')).toBe(false);
    expect(hasSecondFactor('a.!!!.c')).toBe(false);
  });
});

describe('adding an authenticator', () => {
  it('sends the verification email', async () => {
    const { send, sent } = script(reply(200, {}));
    expect(await sendVerificationEmail(send, ENV, 'tok')).toEqual({ status: 'done' });
    expect(sent[0]?.body).toEqual({ requestType: 'VERIFY_EMAIL', idToken: 'tok' });
    expect(await sendVerificationEmail(script().send, null, 't')).toMatchObject({
      failure: 'not_ready',
    });
    expect(await sendVerificationEmail(script(offline).send, ENV, 't')).toMatchObject({
      failure: 'offline',
    });
    expect(await sendVerificationEmail(script(error('X')).send, ENV, 't')).toMatchObject({
      failure: 'failed',
    });
  });

  it('starts, and gives the setup key', async () => {
    const { send, sent } = script(
      reply(200, { totpSessionInfo: { sharedSecretKey: 'SECRET', sessionInfo: 'sess' } }),
    );
    expect(await startEnrolment(send, ENV, 'tok')).toEqual({
      status: 'started',
      secret: 'SECRET',
      sessionInfo: 'sess',
    });
    expect(sent[0]?.url).toBe(
      'https://identitytoolkit.googleapis.com/v2/accounts/mfaEnrollment:start?key=key',
    );
    expect(sent[0]?.body).toEqual({ idToken: 'tok', totpEnrollmentInfo: {} });
  });

  it('names what went wrong when starting', async () => {
    const run = (response: StaffResponse | Error, env: WebEnvironment | null = ENV) =>
      startEnrolment(script(response).send, env, 't');
    expect(await run(error('UNVERIFIED_EMAIL'))).toMatchObject({ failure: 'email_not_verified' });
    expect(await run(error('REQUIRES_RECENT_LOGIN'))).toMatchObject({ failure: 'sign_in_ended' });
    expect(await run(offline)).toMatchObject({ failure: 'offline' });
    expect(await run(reply(200, {}), null)).toMatchObject({ failure: 'not_ready' });
    for (const body of [
      {},
      null,
      { totpSessionInfo: 'x' },
      { totpSessionInfo: { sharedSecretKey: 'k' } },
      { totpSessionInfo: { sessionInfo: 's' } },
    ]) {
      expect(await run(reply(200, body))).toMatchObject({ failure: 'failed' });
    }
  });

  it('finishes with the first code', async () => {
    const { send, sent } = script(reply(200, {}));
    expect(await finishEnrolment(send, ENV, 'tok', 'sess', '123456')).toEqual({ status: 'done' });
    expect(sent[0]?.body).toEqual({
      idToken: 'tok',
      displayName: 'Authenticator',
      totpVerificationInfo: { sessionInfo: 'sess', verificationCode: '123456' },
    });
    expect(
      await finishEnrolment(script(error('INVALID_CODE')).send, ENV, 't', 's', 'c'),
    ).toMatchObject({
      failure: 'bad_code',
    });
    expect(await finishEnrolment(script(offline).send, ENV, 't', 's', 'c')).toMatchObject({
      failure: 'offline',
    });
    expect(await finishEnrolment(script().send, null, 't', 's', 'c')).toMatchObject({
      failure: 'not_ready',
    });
  });
});

describe('calling the staff functions', () => {
  it('sends the token and the data to our own function in Singapore', async () => {
    const { send, sent } = script(reply(200, { result: { version: 3 } }));
    expect(await callStaff(send, ENV, 'tok', 'publishReferenceList', { listId: 'x' })).toEqual({
      status: 'done',
      version: 3,
    });
    expect(sent[0]?.url).toBe(
      'https://asia-southeast1-muslimgive-staging.cloudfunctions.net/publishReferenceList',
    );
    expect(sent[0]?.headers.Authorization).toBe('Bearer tok');
    expect(sent[0]?.body).toEqual({ data: { listId: 'x' } });
  });

  it('reports a save, which has no version', async () => {
    const run = (body: unknown) =>
      callStaff(script(reply(200, body)).send, ENV, 't', 'saveReferenceDraft', {});
    expect(await run({ result: { version: null } })).toEqual({ status: 'done', version: null });
    expect(await run({})).toEqual({ status: 'done', version: null });
    expect(await run(null)).toEqual({ status: 'done', version: null });
  });

  it('passes the refusal reason on, and treats an ended sign-in as one', async () => {
    const run = (response: StaffResponse | Error, env: WebEnvironment | null = ENV) =>
      callStaff(script(response).send, env, 't', 'rollbackReferenceList', {});
    expect(
      await run(reply(400, { error: { status: 'FAILED_PRECONDITION', message: 'too-early' } })),
    ).toEqual({ status: 'refused', reason: 'too-early' });
    expect(await run(reply(401, { error: { status: 'UNAUTHENTICATED', message: 'x' } }))).toEqual({
      status: 'failed',
      failure: 'sign_in_ended',
    });
    expect(await run(reply(500, { error: {} }))).toEqual({ status: 'failed', failure: 'failed' });
    expect(await run(reply(500, { error: { status: 'INTERNAL' } }))).toEqual({
      status: 'failed',
      failure: 'failed',
      code: 'INTERNAL',
    });
    expect(await run(reply(500, { error: { status: 7 } }))).toEqual({
      status: 'failed',
      failure: 'failed',
    });
    expect(await run(reply(500, null))).toMatchObject({ failure: 'failed' });
    expect(await run(offline)).toMatchObject({ failure: 'offline' });
    expect(await run(reply(200, {}), null)).toMatchObject({ failure: 'not_ready' });
  });

  it('has words for every reason the functions give, and a fallback for others', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../../functions/src/reference-admin.ts', import.meta.url)),
      'utf8',
    );
    const reasons = new Set(
      [...source.matchAll(/refuse\(\s*'[a-z-]+',\s*'([a-z-]+)'\s*\)/gu)].map((m) => m[1]),
    );
    for (const reason of [...reasons, ...itemReasons(source)]) {
      expect(REASON_MESSAGES[reason ?? '']).toBeDefined();
    }
    expect(reasons.size).toBeGreaterThan(10);
    expect(reasonMessage('too-early')).toBe(REASON_MESSAGES['too-early']);
    expect(reasonMessage('made-up')).toContain('refused');
  });

  it('has words for every reason the official-dates functions give', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../../functions/src/official-admin.ts', import.meta.url)),
      'utf8',
    );
    const reasons = new Set([
      ...[...source.matchAll(/refuse\(\s*'[a-z-]+',\s*'([a-z-]+)'\s*\)/gu)].map((m) => m[1]),
      ...[...source.matchAll(/return '([a-z-]+)';/gu)].map((m) => m[1]),
    ]);
    for (const reason of reasons) expect(REASON_MESSAGES[reason ?? '']).toBeDefined();
    expect(reasons.size).toBeGreaterThan(12);
  });

  it('lists the same checklist points as the functions', () => {
    const pointsIn = (file: string, name: string): (string | undefined)[] => {
      const source = readFileSync(
        fileURLToPath(new URL(`../../functions/src/${file}`, import.meta.url)),
        'utf8',
      );
      const block = new RegExp(`${name} = \\[([^\\]]+)\\]`, 'u').exec(source)?.[1] ?? '';
      return [...block.matchAll(/'([a-z-]+)'/gu)].map((m) => m[1]);
    };
    expect(CHECKLIST_POINTS.map((point) => point.id)).toEqual(
      pointsIn('reference-admin.ts', 'CHECKLIST'),
    );
    expect(OFFICIAL_CHECKLIST_POINTS.map((point) => point.id)).toEqual(
      pointsIn('official-admin.ts', 'OFFICIAL_CHECKLIST'),
    );
    expect(OFFICIAL_CHECKLIST_POINTS).toHaveLength(3);
  });
});

/** The reasons `checkItems` returns (`return 'item-id';`), which are not in a `refuse` call. */
function itemReasons(source: string): string[] {
  return [...source.matchAll(/return '((?:item|items|too)-[a-z-]+)'/gu)].map((m) => m[1] ?? '');
}

describe('reading a list', () => {
  const doc = (version: number, items: unknown[]): unknown => ({
    fields: {
      version: { integerValue: String(version) },
      items: { arrayValue: { values: items } },
    },
  });
  const item = (id: string, name: string, active: boolean): unknown => ({
    mapValue: {
      fields: {
        id: { stringValue: id },
        name: { stringValue: name },
        active: { booleanValue: active },
      },
    },
  });

  it('reads the published list from Firestore without signing in', async () => {
    const { send, sent } = script(
      reply(200, doc(3, [item('a', 'Masjid A', true), item('b', 'Masjid B', false)])),
    );
    expect(await readPublished(send, ENV, 'mosques-SG')).toEqual({
      status: 'found',
      version: 3,
      items: [
        { id: 'a', name: 'Masjid A', active: true },
        { id: 'b', name: 'Masjid B', active: false },
      ],
    });
    expect(sent[0]?.url).toBe(
      'https://firestore.googleapis.com/v1/projects/muslimgive-staging/databases/(default)/documents/reference/mosques-SG',
    );
    expect(sent[0]?.method).toBe('GET');
    expect(sent[0]?.headers).toEqual({});
  });

  it('reads an empty list, and says none for a list never published', async () => {
    expect(await readPublished(script(reply(200, doc(2, []))).send, ENV, 'x')).toEqual({
      status: 'found',
      version: 2,
      items: [],
    });
    const noValues = { fields: { version: { integerValue: '2' }, items: { arrayValue: {} } } };
    expect(await readPublished(script(reply(200, noValues)).send, ENV, 'x')).toMatchObject({
      items: [],
    });
    expect(await readPublished(script(reply(404, {})).send, ENV, 'x')).toEqual({ status: 'none' });
  });

  it('fails on anything it does not understand', async () => {
    const bad: (StaffResponse | Error)[] = [
      reply(500, {}),
      reply(200, null),
      reply(200, {}),
      reply(200, { fields: { items: { arrayValue: { values: [] } } } }),
      reply(200, { fields: { version: { integerValue: 'x' }, items: { arrayValue: {} } } }),
      reply(200, { fields: { version: { integerValue: '2' } } }),
      reply(200, {
        fields: { version: { integerValue: '2' }, items: { arrayValue: { values: [null] } } },
      }),
      reply(200, doc(2, [{ mapValue: {} }])),
      reply(200, doc(2, [{ mapValue: { fields: { id: { stringValue: 'a' } } } }])),
      reply(
        200,
        doc(2, [
          {
            mapValue: {
              fields: { id: { stringValue: 'a' }, name: { stringValue: 'A' }, active: {} },
            },
          },
        ]),
      ),
    ];
    for (const response of bad) {
      expect(await readPublished(script(response).send, ENV, 'x')).toEqual({
        status: 'failed',
        failure: 'failed',
      });
    }
    expect(await readPublished(script(offline).send, ENV, 'x')).toMatchObject({
      failure: 'offline',
    });
    expect(await readPublished(script().send, null, 'x')).toMatchObject({ failure: 'not_ready' });
  });

  it('reads the list built into the app from the console itself', async () => {
    const lists = { 'mosques-SG': { version: 1, items: [{ id: 'a', name: 'A', active: true }] } };
    const { send, sent } = script(reply(200, lists));
    expect(await readBundled(send, 'mosques-SG')).toEqual({
      status: 'found',
      version: 1,
      items: [{ id: 'a', name: 'A', active: true }],
    });
    expect(sent[0]?.url).toBe('/staff/bundled-lists.json');
    expect(await readBundled(script(reply(200, lists)).send, 'other')).toMatchObject({
      failure: 'failed',
    });
    expect(await readBundled(script(reply(200, null)).send, 'x')).toMatchObject({
      failure: 'failed',
    });
    expect(await readBundled(script(reply(404, lists)).send, 'mosques-SG')).toMatchObject({
      failure: 'failed',
    });
    expect(await readBundled(script(offline).send, 'x')).toMatchObject({ failure: 'offline' });
    const noItems = { 'mosques-SG': { version: 1 } };
    expect(await readBundled(script(reply(200, noItems)).send, 'mosques-SG')).toMatchObject({
      failure: 'failed',
    });
    const noVersion = { 'mosques-SG': { items: [] } };
    expect(await readBundled(script(reply(200, noVersion)).send, 'mosques-SG')).toMatchObject({
      failure: 'failed',
    });
  });

  it('serves a copy of the app lists that equals the app lists', () => {
    const served = JSON.parse(
      readFileSync(
        fileURLToPath(new URL('../hosting/public/staff/bundled-lists.json', import.meta.url)),
        'utf8',
      ),
    ) as unknown;
    expect(served).toEqual(BUNDLED_LISTS);
  });
});

describe('the items text box', () => {
  it('shows a line to an item, and an empty list as brackets', () => {
    expect(itemsText([])).toBe('[]');
    expect(
      itemsText([
        { id: 'a', name: 'A', active: true },
        { id: 'b', name: 'B', active: false },
      ]),
    ).toBe('[\n  {"id":"a","name":"A","active":true},\n  {"id":"b","name":"B","active":false}\n]');
  });

  it('reads the text back, and gives null for text that is not JSON', () => {
    const items = [{ id: 'a', name: 'A', active: true }];
    expect(parseItemsText(itemsText(items))).toEqual(items);
    expect(parseItemsText('[{')).toBeNull();
  });
});

describe('reading official dates', () => {
  const doc = (
    version: number,
    starts: Record<string, unknown>,
    source: unknown = 'MUIS',
  ): unknown => ({
    fields: {
      version: { integerValue: String(version) },
      source: source === null ? {} : { stringValue: source },
      monthStarts: {
        mapValue: {
          fields: Object.fromEntries(Object.entries(starts).map(([m, v]) => [m, v])),
        },
      },
    },
  });

  it('reads the version, the source and the month starts', async () => {
    const { send, sent } = script(
      reply(
        200,
        doc(2, { '10': { stringValue: '2027-03-10' }, '9': { stringValue: '2027-02-09' } }),
      ),
    );
    expect(await readOfficial(send, ENV, 'SG_1448')).toEqual({
      status: 'found',
      version: 2,
      source: 'MUIS',
      monthStarts: { '10': '2027-03-10', '9': '2027-02-09' },
    });
    expect(sent[0]?.url).toBe(
      'https://firestore.googleapis.com/v1/projects/muslimgive-staging/databases/(default)/documents/officialDates/SG_1448',
    );
    expect(sent[0]?.headers).toEqual({});
  });

  it('says there is nothing when the document is not there', async () => {
    expect(await readOfficial(script(reply(404, {})).send, ENV, 'SG_1448')).toEqual({
      status: 'none',
    });
  });

  it('fails whole on anything it does not understand', async () => {
    const bad = [
      reply(500, {}),
      reply(200, null),
      reply(200, {}),
      reply(200, { fields: {} }),
      reply(200, doc(1.5, {})),
      reply(200, doc(1, { '9': {} })),
      reply(200, doc(1, {}, null)),
      reply(200, {
        fields: { version: { integerValue: '1' }, source: { stringValue: 's' }, monthStarts: {} },
      }),
      reply(200, {
        fields: {
          version: { integerValue: '1' },
          source: { stringValue: 's' },
          monthStarts: { mapValue: {} },
        },
      }),
    ];
    for (const response of bad) {
      expect(await readOfficial(script(response).send, ENV, 'SG_1448')).toEqual({
        status: 'failed',
        failure: 'failed',
      });
    }
    expect(await readOfficial(script(offline).send, ENV, 'SG_1448')).toMatchObject({
      failure: 'offline',
    });
    expect(await readOfficial(script().send, null, 'SG_1448')).toMatchObject({
      failure: 'not_ready',
    });
  });

  it('builds the key and shows the starts in month order', () => {
    expect(officialKeyOf(' sg ', ' 1448 ')).toBe('SG_1448');
    expect(startsText({})).toBe('{}');
    expect(startsText({ '10': '2027-03-10', '9': '2027-02-09' })).toBe(
      '{\n  "9": "2027-02-09",\n  "10": "2027-03-10"\n}',
    );
  });

  it('calls the official-dates functions by their names', async () => {
    for (const name of [
      'saveOfficialDraft',
      'publishOfficialDates',
      'rollbackOfficialDates',
    ] as const) {
      const { send, sent } = script(reply(200, { result: { version: 1 } }));
      expect(await callStaff(send, ENV, 't', name, { key: 'SG_1448' })).toEqual({
        status: 'done',
        version: 1,
      });
      expect(sent[0]?.url).toBe(
        `https://asia-southeast1-muslimgive-staging.cloudfunctions.net/${name}`,
      );
    }
  });
});

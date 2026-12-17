import {
  ENVIRONMENTS,
  WEB_FAILURES,
  WEB_MESSAGES,
  deleteFromWeb,
  environmentFor,
  type FetchLike,
  type FetchResponse,
  type WebEnvironment,
} from '../web/src/delete-account-core.js';

const KEYED: Readonly<Record<keyof typeof ENVIRONMENTS, WebEnvironment>> = {
  dev: { projectId: 'muslimgive-dev', apiKey: 'dev-key' },
  staging: { projectId: 'muslimgive-staging', apiKey: 'staging-key' },
  prod: { projectId: 'muslimgive-prod', apiKey: 'prod-key' },
};

const STAGING = KEYED.staging;

interface Sent {
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body: string;
}

const answer = (status: number, body: unknown): FetchResponse => ({
  ok: status >= 200 && status < 300,
  status,
  json: () => Promise.resolve(body),
});

/** A fetch that answers each call in turn and records what was sent. */
function script(...answers: (FetchResponse | Error)[]): { fetch: FetchLike; sent: Sent[] } {
  const sent: Sent[] = [];
  let next = 0;
  const fetchJson: FetchLike = (url, init) => {
    sent.push({ url, headers: init.headers, body: init.body });
    const reply = answers[next];
    next += 1;
    if (reply === undefined) return Promise.reject(new Error('unexpected call'));
    return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply);
  };
  return { fetch: fetchJson, sent };
}

describe('environmentFor', () => {
  it.each([
    ['muslimgive-dev.web.app', 'muslimgive-dev'],
    ['muslimgive-dev.firebaseapp.com', 'muslimgive-dev'],
    ['muslimgive-staging.web.app', 'muslimgive-staging'],
    ['muslimgive-staging.firebaseapp.com', 'muslimgive-staging'],
    ['muslimgive-prod.web.app', 'muslimgive-prod'],
    ['muslimgive-prod.firebaseapp.com', 'muslimgive-prod'],
    ['muslimgive.app', 'muslimgive-prod'],
    ['www.muslimgive.app', 'muslimgive-prod'],
  ])('maps %s to %s', (host, projectId) => {
    expect(environmentFor(host, KEYED)?.projectId).toBe(projectId);
  });

  it('knows nothing about another address', () => {
    expect(environmentFor('evil.example', KEYED)).toBeNull();
    expect(environmentFor('localhost', KEYED)).toBeNull();
  });

  it('is not ready while the environment has no API key', () => {
    const empty = { ...KEYED, prod: { projectId: 'muslimgive-prod', apiKey: '' } };
    expect(environmentFor('muslimgive.app', empty)).toBeNull();
  });

  it('has a different, well-formed web API key for each project', () => {
    const keys = Object.values(ENVIRONMENTS).map((e) => e.apiKey);
    for (const key of keys) expect(key).toMatch(/^AIza[\w-]{35}$/u);
    expect(new Set(keys).size).toBe(3);
  });

  it('is ready on every known address with the real keys', () => {
    for (const host of [
      'muslimgive-dev.web.app',
      'muslimgive-staging.web.app',
      'muslimgive-prod.web.app',
      'muslimgive.app',
    ]) {
      expect(environmentFor(host)?.projectId).toMatch(/^muslimgive-/u);
    }
  });

  it('names the three Singapore-region projects', () => {
    expect(Object.values(ENVIRONMENTS).map((e) => e.projectId)).toEqual([
      'muslimgive-dev',
      'muslimgive-staging',
      'muslimgive-prod',
    ]);
  });
});

describe('deleteFromWeb', () => {
  it('does nothing when the page has no environment', async () => {
    const { fetch: fetchJson, sent } = script();
    expect(await deleteFromWeb(fetchJson, null, 'a@b.sg', 'secret')).toEqual({
      status: 'failed',
      failure: 'not_ready',
    });
    expect(sent).toEqual([]);
  });

  it('signs in, then asks the function to delete, with the person as the caller', async () => {
    const { fetch: fetchJson, sent } = script(answer(200, { idToken: 'tok-1' }), answer(200, {}));
    expect(await deleteFromWeb(fetchJson, STAGING, 'a@b.sg', 'secret')).toEqual({
      status: 'deleted',
    });
    expect(sent).toEqual([
      {
        url: 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=staging-key',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'a@b.sg', password: 'secret', returnSecureToken: true }),
      },
      {
        url: 'https://asia-southeast1-muslimgive-staging.cloudfunctions.net/deleteAccount',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-1' },
        body: JSON.stringify({ data: {} }),
      },
    ]);
  });

  it.each([
    ['INVALID_LOGIN_CREDENTIALS', 'wrong_credentials'],
    ['INVALID_PASSWORD', 'wrong_credentials'],
    ['EMAIL_NOT_FOUND', 'wrong_credentials'],
    ['INVALID_EMAIL', 'wrong_credentials'],
    [
      'TOO_MANY_ATTEMPTS_TRY_LATER : Access to this account has been temporarily disabled',
      'too_many',
    ],
    ['USER_DISABLED', 'disabled'],
    ['SOMETHING_NEW', 'failed'],
  ] as const)('a sign-in answer of %s ends as %s and deletes nothing', async (message, failure) => {
    const { fetch: fetchJson, sent } = script(answer(400, { error: { message } }));
    expect(await deleteFromWeb(fetchJson, STAGING, 'a@b.sg', 'bad')).toEqual({
      status: 'failed',
      failure,
    });
    expect(sent).toHaveLength(1);
  });

  it.each([
    ['no body at all', null],
    ['a body with no error', {}],
    ['an error that is not an object', { error: 'x' }],
    ['an error with no message', { error: {} }],
    ['a message that is not text', { error: { message: 5 } }],
  ])('a rejected sign-in with %s is a plain failure', async (_name, body) => {
    const { fetch: fetchJson } = script(answer(500, body));
    expect(await deleteFromWeb(fetchJson, STAGING, 'a@b.sg', 'x')).toEqual({
      status: 'failed',
      failure: 'failed',
    });
  });

  it('treats a sign-in answer that is not JSON as a failure', async () => {
    const notJson: FetchResponse = {
      ok: false,
      status: 502,
      json: () => Promise.reject(new SyntaxError('bad json')),
    };
    const { fetch: fetchJson } = script(notJson);
    expect(await deleteFromWeb(fetchJson, STAGING, 'a@b.sg', 'x')).toEqual({
      status: 'failed',
      failure: 'failed',
    });
  });

  it.each([
    ['no token', {}],
    ['a body that is not an object', null],
    ['a token that is not text', { idToken: 7 }],
    ['an empty token', { idToken: '' }],
  ])('a sign-in that works but gives %s deletes nothing', async (_name, body) => {
    const { fetch: fetchJson, sent } = script(answer(200, body));
    expect(await deleteFromWeb(fetchJson, STAGING, 'a@b.sg', 'x')).toEqual({
      status: 'failed',
      failure: 'failed',
    });
    expect(sent).toHaveLength(1);
  });

  it('says offline, deleting nothing, when the sign-in gets no answer', async () => {
    const { fetch: fetchJson } = script(new TypeError('Failed to fetch'));
    expect(await deleteFromWeb(fetchJson, STAGING, 'a@b.sg', 'x')).toEqual({
      status: 'failed',
      failure: 'offline',
    });
  });

  it('says offline when the function gets no answer', async () => {
    const { fetch: fetchJson } = script(
      answer(200, { idToken: 't' }),
      new TypeError('Failed to fetch'),
    );
    expect(await deleteFromWeb(fetchJson, STAGING, 'a@b.sg', 'x')).toEqual({
      status: 'failed',
      failure: 'offline',
    });
  });

  it('says it failed when the function refuses', async () => {
    const { fetch: fetchJson } = script(answer(200, { idToken: 't' }), answer(500, {}));
    expect(await deleteFromWeb(fetchJson, STAGING, 'a@b.sg', 'x')).toEqual({
      status: 'failed',
      failure: 'failed',
    });
  });
});

describe('WEB_MESSAGES', () => {
  it('has a plain message for the success and every failure, and none leaks a token or address', () => {
    for (const key of ['deleted', ...WEB_FAILURES] as const) {
      expect(WEB_MESSAGES[key].length).toBeGreaterThan(10);
      expect(WEB_MESSAGES[key]).not.toMatch(/token|@b\.sg/iu);
    }
  });
});

import {
  callDeleteAccount,
  callDeleteGuest,
  callStoreAppleToken,
  type FetchLike,
  type FunctionsDeps,
} from './functions-call';

interface Sent {
  url: string;
  headers: Readonly<Record<string, string>>;
  body: string;
}

function deps(
  status: number,
  sent: Sent[],
  idToken: () => Promise<string> = () => Promise.resolve('caller-token'),
  appCheckToken: () => Promise<string | null> = () => Promise.resolve(null),
): FunctionsDeps {
  const fetch: FetchLike = (url, init) => {
    sent.push({ url, headers: init.headers, body: init.body });
    return Promise.resolve({ ok: status >= 200 && status < 300, status });
  };
  return { fetch, projectId: 'muslimgive-staging', idToken, appCheckToken };
}

async function failureOf(run: () => Promise<void>): Promise<{ code?: string; message: string }> {
  try {
    await run();
  } catch (error: unknown) {
    return error as { code?: string; message: string };
  }
  throw new Error('expected a failure');
}

describe('App Check (spec 12.5)', () => {
  it('sends the App Check token in its own header when there is one', async () => {
    const sent: Sent[] = [];
    await callDeleteAccount(deps(200, sent, undefined, () => Promise.resolve('check-token')));
    expect(sent[0]?.headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer caller-token',
      'X-Firebase-AppCheck': 'check-token',
    });
  });

  it('sends no App Check header when there is no token', async () => {
    const sent: Sent[] = [];
    await callDeleteAccount(deps(200, sent));
    expect(Object.keys(sent[0]?.headers ?? {})).not.toContain('X-Firebase-AppCheck');
  });
});

describe('callDeleteGuest', () => {
  it('posts the guest token to the Singapore function with the caller signed in', async () => {
    const sent: Sent[] = [];
    await callDeleteGuest(deps(200, sent), 'guest-token');
    expect(sent).toEqual([
      {
        url: 'https://asia-southeast1-muslimgive-staging.cloudfunctions.net/deleteGuest',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer caller-token' },
        body: JSON.stringify({ data: { guestIdToken: 'guest-token' } }),
      },
    ]);
  });

  it('rejects with the status as a code, and never puts a token in the message', async () => {
    const sent: Sent[] = [];
    const failure = await failureOf(() => callDeleteGuest(deps(403, sent), 'guest-token'));
    expect(failure.code).toBe('functions/http-403');
    expect(failure.message).not.toContain('guest-token');
    expect(failure.message).not.toContain('caller-token');
  });

  it('passes on a failure to get the caller token, and sends nothing', async () => {
    const sent: Sent[] = [];
    const failure = await failureOf(() =>
      callDeleteGuest(
        deps(200, sent, () => Promise.reject(new Error('no user'))),
        'guest-token',
      ),
    );
    expect(failure.message).toBe('no user');
    expect(sent).toEqual([]);
  });
});

describe('callDeleteAccount', () => {
  it('posts an empty call to the Singapore function with the caller signed in', async () => {
    const sent: Sent[] = [];
    await callDeleteAccount(deps(200, sent));
    expect(sent).toEqual([
      {
        url: 'https://asia-southeast1-muslimgive-staging.cloudfunctions.net/deleteAccount',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer caller-token' },
        body: JSON.stringify({ data: {} }),
      },
    ]);
  });

  it('rejects with the status as a code', async () => {
    const failure = await failureOf(() => callDeleteAccount(deps(401, [])));
    expect(failure.code).toBe('functions/http-401');
    expect(failure.message).not.toContain('caller-token');
  });

  it('rejects with a network code when the request gets no answer', async () => {
    const offline: FunctionsDeps = {
      fetch: () => Promise.reject(new TypeError('Network request failed')),
      projectId: 'muslimgive-staging',
      idToken: () => Promise.resolve('caller-token'),
      appCheckToken: () => Promise.resolve(null),
    };
    const failure = await failureOf(() => callDeleteAccount(offline));
    expect(failure.code).toBe('functions/network');
    expect(failure.message).not.toContain('caller-token');
  });
});

describe('callStoreAppleToken', () => {
  it('posts the code to the Singapore function with the caller signed in', async () => {
    const sent: Sent[] = [];
    await callStoreAppleToken(deps(200, sent), 'apple-code', 'web');
    expect(sent).toEqual([
      {
        url: 'https://asia-southeast1-muslimgive-staging.cloudfunctions.net/storeAppleToken',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer caller-token' },
        body: JSON.stringify({ data: { code: 'apple-code', client: 'web' } }),
      },
    ]);
  });

  it('rejects with the status as a code, and never puts the code or a token in the message', async () => {
    const failure = await failureOf(() => callStoreAppleToken(deps(503, []), 'apple-code', 'app'));
    expect(failure.code).toBe('functions/http-503');
    expect(failure.message).not.toContain('apple-code');
    expect(failure.message).not.toContain('caller-token');
  });
});

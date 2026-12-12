import { callDeleteGuest, type FetchLike, type FunctionsDeps } from './functions-call';

interface Sent {
  url: string;
  headers: Readonly<Record<string, string>>;
  body: string;
}

function deps(
  status: number,
  sent: Sent[],
  idToken: () => Promise<string> = () => Promise.resolve('caller-token'),
): FunctionsDeps {
  const fetch: FetchLike = (url, init) => {
    sent.push({ url, headers: init.headers, body: init.body });
    return Promise.resolve({ ok: status >= 200 && status < 300, status });
  };
  return { fetch, projectId: 'muslimgive-staging', idToken };
}

async function failureOf(run: () => Promise<void>): Promise<{ code?: string; message: string }> {
  try {
    await run();
  } catch (error: unknown) {
    return error as { code?: string; message: string };
  }
  throw new Error('expected a failure');
}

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

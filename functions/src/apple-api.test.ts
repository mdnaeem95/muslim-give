import { exchangeCode, revokeRefreshToken } from './apple-api.js';
import type { HttpFetch, HttpInit, HttpResponse } from './http.js';

const part = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');
const idToken = (claims: unknown): string => `${part({ alg: 'ES256' })}.${part(claims)}.sig`;

interface Sent {
  readonly url: string;
  readonly init: HttpInit;
}

function reply(status: number, json: () => Promise<unknown>): HttpResponse {
  return { ok: status >= 200 && status < 300, status, json };
}

function fake(answer: HttpResponse | Error): { http: HttpFetch; sent: Sent[] } {
  const sent: Sent[] = [];
  const http: HttpFetch = (url, init) => {
    sent.push({ url, init });
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  };
  return { http, sent };
}

const ok = (body: unknown): HttpResponse => reply(200, () => Promise.resolve(body));
const refused = (status: number, body: unknown): HttpResponse =>
  reply(status, () => Promise.resolve(body));
const unreadable = (status: number): HttpResponse =>
  reply(status, () => Promise.reject(new Error('not json')));

const request = { clientId: 'sg.example.app', clientSecret: 'secret-jwt' };

describe('exchangeCode', () => {
  it('sends the code as a form and returns the refresh token and the Apple ID', async () => {
    const { http, sent } = fake(
      ok({ refresh_token: 'r-token', id_token: idToken({ sub: 'apple-sub' }) }),
    );
    expect(await exchangeCode(http, { ...request, code: 'the-code' })).toEqual({
      ok: true,
      refreshToken: 'r-token',
      subject: 'apple-sub',
    });
    expect(sent[0]?.url).toBe('https://appleid.apple.com/auth/token');
    expect(sent[0]?.init.method).toBe('POST');
    expect(sent[0]?.init.headers).toEqual({ 'Content-Type': 'application/x-www-form-urlencoded' });
    const form = new URLSearchParams(sent[0]?.init.body);
    expect(Object.fromEntries(form)).toEqual({
      client_id: 'sg.example.app',
      client_secret: 'secret-jwt',
      code: 'the-code',
      grant_type: 'authorization_code',
    });
  });

  it('says rejected when Apple refuses the code', async () => {
    const { http } = fake(refused(400, { error: 'invalid_grant' }));
    expect(await exchangeCode(http, { ...request, code: 'x' })).toEqual({
      ok: false,
      reason: 'rejected',
    });
  });

  it('says unavailable when Apple cannot be reached or fails', async () => {
    const unreachable = fake(new Error('offline'));
    const down = fake(refused(503, {}));
    expect(await exchangeCode(unreachable.http, { ...request, code: 'x' })).toEqual({
      ok: false,
      reason: 'unavailable',
    });
    expect(await exchangeCode(down.http, { ...request, code: 'x' })).toEqual({
      ok: false,
      reason: 'unavailable',
    });
  });

  it('says unavailable when the answer is not what Apple documents', async () => {
    const good = idToken({ sub: 'apple-sub' });
    const answers: HttpResponse[] = [
      unreadable(200),
      ok(null),
      ok([]),
      ok({ id_token: good }),
      ok({ refresh_token: 'r', id_token: 5 }),
      ok({ refresh_token: 'r', id_token: 'not-a-token' }),
      ok({ refresh_token: 'r', id_token: idToken({ other: 1 }) }),
      ok({ refresh_token: 'r', id_token: idToken({ sub: 7 }) }),
    ];
    for (const answer of answers) {
      const { http } = fake(answer);
      expect(await exchangeCode(http, { ...request, code: 'x' })).toEqual({
        ok: false,
        reason: 'unavailable',
      });
    }
  });
});

describe('revokeRefreshToken', () => {
  it('sends the token with its type and says revoked', async () => {
    const { http, sent } = fake(ok({}));
    expect(await revokeRefreshToken(http, { ...request, token: 'r-token' })).toBe('revoked');
    expect(sent[0]?.url).toBe('https://appleid.apple.com/auth/revoke');
    expect(Object.fromEntries(new URLSearchParams(sent[0]?.init.body))).toEqual({
      client_id: 'sg.example.app',
      client_secret: 'secret-jwt',
      token: 'r-token',
      token_type_hint: 'refresh_token',
    });
  });

  it('counts a token Apple no longer knows as gone', async () => {
    const { http } = fake(refused(400, { error: 'invalid_grant' }));
    expect(await revokeRefreshToken(http, { ...request, token: 't' })).toBe('gone');
  });

  it('says unavailable for any other failure', async () => {
    const answers: (HttpResponse | Error)[] = [
      refused(400, { error: 'invalid_client' }),
      refused(400, null),
      refused(401, { error: 'invalid_grant' }),
      unreadable(500),
      new Error('offline'),
    ];
    for (const answer of answers) {
      const { http } = fake(answer);
      expect(await revokeRefreshToken(http, { ...request, token: 't' })).toBe('unavailable');
    }
  });
});

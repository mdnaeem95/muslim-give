import { readClaims } from './apple-jwt.js';
import type { HttpFetch, HttpResponse } from './http.js';

const TOKEN_URL = 'https://appleid.apple.com/auth/token';
const REVOKE_URL = 'https://appleid.apple.com/auth/revoke';
const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' } as const;

export interface AppleRequest {
  readonly clientId: string;
  readonly clientSecret: string;
}

/** The JSON object in an answer, or null when there is none. */
async function readObject(
  response: HttpResponse,
): Promise<Readonly<Record<string, unknown>> | null> {
  try {
    const value = await response.json();
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Readonly<Record<string, unknown>>)
      : null;
  } catch {
    return null;
  }
}

/** Sends a form to Apple; null when the request never got an answer. */
async function post(
  http: HttpFetch,
  url: string,
  fields: Readonly<Record<string, string>>,
): Promise<HttpResponse | null> {
  try {
    return await http(url, {
      method: 'POST',
      headers: FORM,
      body: new URLSearchParams(fields).toString(),
    });
  } catch {
    return null;
  }
}

export type ExchangeResult =
  | { readonly ok: true; readonly refreshToken: string; readonly subject: string }
  | { readonly ok: false; readonly reason: 'rejected' | 'unavailable' };

/**
 * Swaps the one-time authorisation code the app got from the Sign in with Apple sheet for a
 * refresh token (Apple's `/auth/token`). `rejected` means Apple refused the code (it is wrong,
 * used or expired); `unavailable` means Apple could not be reached or answered something
 * unexpected, so trying again may work. The person's Apple ID, `subject`, comes from the answer.
 */
export async function exchangeCode(
  http: HttpFetch,
  request: AppleRequest & { readonly code: string },
): Promise<ExchangeResult> {
  const response = await post(http, TOKEN_URL, {
    client_id: request.clientId,
    client_secret: request.clientSecret,
    code: request.code,
    grant_type: 'authorization_code',
  });
  if (response === null || response.status >= 500) return { ok: false, reason: 'unavailable' };
  if (!response.ok) return { ok: false, reason: 'rejected' };
  const body = await readObject(response);
  const { refresh_token: refreshToken, id_token: idToken } = body ?? {};
  const claims = typeof idToken === 'string' ? readClaims(idToken) : null;
  const subject = claims?.sub;
  if (typeof refreshToken !== 'string' || typeof subject !== 'string') {
    return { ok: false, reason: 'unavailable' };
  }
  return { ok: true, refreshToken, subject };
}

/**
 * `revoked`: Apple took the token back. `gone`: Apple says it is not a live token (already
 * revoked, for example by the person in their Apple ID settings), so there is nothing left to do.
 * `unavailable`: no answer, or an answer that means try again.
 */
export type RevokeResult = 'revoked' | 'gone' | 'unavailable';

/** Revokes a refresh token with Apple (`/auth/revoke`), which ends the person's authorisation of the app. */
export async function revokeRefreshToken(
  http: HttpFetch,
  request: AppleRequest & { readonly token: string },
): Promise<RevokeResult> {
  const response = await post(http, REVOKE_URL, {
    client_id: request.clientId,
    client_secret: request.clientSecret,
    token: request.token,
    token_type_hint: 'refresh_token',
  });
  if (response === null) return 'unavailable';
  if (response.ok) return 'revoked';
  const body = await readObject(response);
  return response.status === 400 && body?.error === 'invalid_grant' ? 'gone' : 'unavailable';
}

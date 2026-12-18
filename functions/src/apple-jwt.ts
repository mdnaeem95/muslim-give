import { createSign, createPublicKey, createVerify } from 'node:crypto';

/** A public key in JSON form, as Apple publishes its keys. */
export type PublicJwk = Extract<Parameters<typeof createPublicKey>[0], { format: 'jwk' }>['key'];

/** Apple's issuer name, and the audience of the client secret (Apple's own documentation). */
export const APPLE_ISSUER = 'https://appleid.apple.com';

/** A client secret only has to live for one request, so it is valid for five minutes. */
export const CLIENT_SECRET_SECONDS = 300;

/** Who is asking Apple, and with which Sign in with Apple key. */
export interface ClientSecretConfig {
  readonly teamId: string;
  readonly keyId: string;
  /** The app's bundle ID or the Services ID, whichever the sign-in was made with. */
  readonly clientId: string;
}

const encode = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');

/**
 * The `client_secret` Apple asks for on every token call: a short ES256 token signed with the
 * Sign in with Apple key (the `.p8` file), naming the team, the key and the client. The key never
 * leaves the function.
 */
export function buildClientSecret(
  config: ClientSecretConfig,
  privateKeyPem: string,
  nowSeconds: number,
): string {
  const header = encode({ alg: 'ES256', kid: config.keyId, typ: 'JWT' });
  const claims = encode({
    iss: config.teamId,
    iat: nowSeconds,
    exp: nowSeconds + CLIENT_SECRET_SECONDS,
    aud: APPLE_ISSUER,
    sub: config.clientId,
  });
  const data = `${header}.${claims}`;
  const signature = createSign('SHA256')
    .update(data)
    .sign({ key: privateKeyPem, dsaEncoding: 'ieee-p1363' });
  return `${data}.${signature.toString('base64url')}`;
}

/** What a token says about itself. */
export type Claims = Readonly<Record<string, unknown>>;

/** The JSON object in one dot-separated part of a token, or null when it is not one. */
function readPart(part: string): Claims | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Claims)
      : null;
  } catch {
    return null;
  }
}

/**
 * The claims of a token that came straight from Apple's token endpoint over TLS, which Apple says
 * may be trusted without checking its signature. Null when it is not a token.
 */
export function readClaims(token: string): Claims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  return readPart((parts as [string, string, string])[1]);
}

export interface VerifyOptions {
  /** Apple's public key with this ID, or null when there is none. */
  readonly keyFor: (kid: string) => Promise<PublicJwk | null>;
  /** The client IDs a notification may be meant for. */
  readonly audiences: readonly string[];
  readonly nowSeconds: number;
}

/**
 * Checks a token Apple sent to us (a server notification): the RS256 signature against Apple's
 * published key, the issuer, the audience and that it has not expired. Returns its claims, or null
 * for anything that does not pass; the reason is never reported, so a caller learns nothing.
 */
export async function verifyAppleJwt(
  token: string,
  options: VerifyOptions,
): Promise<Claims | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [head, body, signature] = parts as [string, string, string];
  const header = readPart(head);
  const claims = readPart(body);
  if (header === null || claims === null) return null;
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;
  const jwk = await options.keyFor(header.kid);
  if (jwk === null) return null;
  try {
    const key = createPublicKey({ key: jwk, format: 'jwk' });
    const signed = createVerify('SHA256')
      .update(`${head}.${body}`)
      .verify(key, Buffer.from(signature, 'base64url'));
    if (!signed) return null;
  } catch {
    return null;
  }
  const { iss, aud, exp } = claims;
  if (iss !== APPLE_ISSUER) return null;
  if (typeof aud !== 'string' || !options.audiences.includes(aud)) return null;
  if (typeof exp !== 'number' || exp <= options.nowSeconds) return null;
  return claims;
}

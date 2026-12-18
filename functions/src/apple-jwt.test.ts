import { createSign, createVerify, generateKeyPairSync } from 'node:crypto';
import {
  APPLE_ISSUER,
  CLIENT_SECRET_SECONDS,
  buildClientSecret,
  readClaims,
  verifyAppleJwt,
  type Claims,
  type PublicJwk,
} from './apple-jwt.js';

const NOW = 1_800_000_000;
const part = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');

describe('buildClientSecret', () => {
  const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const pem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const secret = buildClientSecret(
    { teamId: 'TEAM123456', keyId: 'KEY1234567', clientId: 'sg.example.app' },
    pem,
    NOW,
  );
  const [head = '', body = '', signature = ''] = secret.split('.');

  it('names the key, the team and the client, and lives for five minutes', () => {
    expect(JSON.parse(Buffer.from(head, 'base64url').toString())).toEqual({
      alg: 'ES256',
      kid: 'KEY1234567',
      typ: 'JWT',
    });
    expect(JSON.parse(Buffer.from(body, 'base64url').toString())).toEqual({
      iss: 'TEAM123456',
      iat: NOW,
      exp: NOW + CLIENT_SECRET_SECONDS,
      aud: APPLE_ISSUER,
      sub: 'sg.example.app',
    });
    expect(CLIENT_SECRET_SECONDS).toBe(300);
  });

  it('is signed with the key, in the fixed-length form JWTs use', () => {
    const raw = Buffer.from(signature, 'base64url');
    expect(raw).toHaveLength(64);
    const valid = createVerify('SHA256')
      .update(`${head}.${body}`)
      .verify({ key: pair.publicKey, dsaEncoding: 'ieee-p1363' }, raw);
    expect(valid).toBe(true);
  });
});

describe('readClaims', () => {
  it('reads the claims of a three-part token', () => {
    expect(readClaims(`${part({ alg: 'x' })}.${part({ sub: 'abc' })}.sig`)).toEqual({ sub: 'abc' });
  });

  it('refuses anything that is not a token with a JSON object in the middle', () => {
    expect(readClaims('one.two')).toBeNull();
    expect(readClaims(`a.${Buffer.from('not json').toString('base64url')}.c`)).toBeNull();
    expect(readClaims(`a.${part([1, 2])}.c`)).toBeNull();
    expect(readClaims(`a.${part(5)}.c`)).toBeNull();
    expect(readClaims(`a.${part(null)}.c`)).toBeNull();
  });
});

describe('verifyAppleJwt', () => {
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = rsa.publicKey.export({ format: 'jwk' }) as unknown as PublicJwk;
  const goodClaims: Claims = { iss: APPLE_ISSUER, aud: 'sg.example.app', exp: NOW + 60 };

  function token(
    claims: unknown = goodClaims,
    header: unknown = { alg: 'RS256', kid: 'k1' },
    key = rsa.privateKey,
  ): string {
    const data = `${part(header)}.${part(claims)}`;
    const signature = createSign('SHA256').update(data).sign(key).toString('base64url');
    return `${data}.${signature}`;
  }

  const options = {
    keyFor: (kid: string): Promise<PublicJwk | null> => Promise.resolve(kid === 'k1' ? jwk : null),
    audiences: ['sg.example.app', 'sg.example.app.signin'],
    nowSeconds: NOW,
  };

  it('accepts a token Apple signed for one of our clients', async () => {
    expect(await verifyAppleJwt(token(), options)).toEqual(goodClaims);
  });

  it('refuses a token that is not three parts or whose parts are not JSON', async () => {
    expect(await verifyAppleJwt('a.b', options)).toBeNull();
    expect(await verifyAppleJwt(`x.${part(goodClaims)}.s`, options)).toBeNull();
    expect(await verifyAppleJwt(`${part({ alg: 'RS256', kid: 'k1' })}.x.s`, options)).toBeNull();
  });

  it('refuses another algorithm, a missing key ID and a key Apple does not have', async () => {
    expect(await verifyAppleJwt(token(goodClaims, { alg: 'none', kid: 'k1' }), options)).toBeNull();
    expect(await verifyAppleJwt(token(goodClaims, { alg: 'RS256' }), options)).toBeNull();
    expect(
      await verifyAppleJwt(token(goodClaims, { alg: 'RS256', kid: 'k2' }), options),
    ).toBeNull();
  });

  it('refuses a signature made with another key, or a key that is not a key', async () => {
    expect(
      await verifyAppleJwt(token(goodClaims, undefined, other.privateKey), options),
    ).toBeNull();
    const broken = { ...options, keyFor: () => Promise.resolve({ kty: 'RSA' } as PublicJwk) };
    expect(await verifyAppleJwt(token(), broken)).toBeNull();
  });

  it('refuses the wrong issuer, an audience that is not ours and an expired token', async () => {
    expect(
      await verifyAppleJwt(token({ ...goodClaims, iss: 'https://evil.example' }), options),
    ).toBeNull();
    expect(await verifyAppleJwt(token({ ...goodClaims, aud: 5 }), options)).toBeNull();
    expect(await verifyAppleJwt(token({ ...goodClaims, aud: 'sg.other.app' }), options)).toBeNull();
    expect(await verifyAppleJwt(token({ ...goodClaims, exp: '9' }), options)).toBeNull();
    expect(await verifyAppleJwt(token({ ...goodClaims, exp: NOW }), options)).toBeNull();
  });
});

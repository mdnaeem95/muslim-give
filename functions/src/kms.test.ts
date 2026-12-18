import type { HttpFetch, HttpInit, HttpResponse } from './http.js';
import { createKms } from './kms.js';

const KEY = 'projects/p/locations/asia-southeast1/keyRings/r/cryptoKeys/k';
const b64 = (text: string): string => Buffer.from(text).toString('base64');

function setup(
  status: number,
  answer: unknown,
): { sent: { url: string; init: HttpInit }[] } & {
  kms: ReturnType<typeof createKms>;
} {
  const sent: { url: string; init: HttpInit }[] = [];
  const http: HttpFetch = (url, init) => {
    sent.push({ url, init });
    const response: HttpResponse = {
      ok: status === 200,
      status,
      json: () => Promise.resolve(answer),
    };
    return Promise.resolve(response);
  };
  return {
    sent,
    kms: createKms({ keyName: KEY, accessToken: () => Promise.resolve('gtoken'), http }),
  };
}

describe('createKms', () => {
  it('encrypts with the user as additional authenticated data', async () => {
    const { kms, sent } = setup(200, { ciphertext: 'CIPHER' });
    expect(await kms.encrypt('refresh-token', 'uid-1')).toBe('CIPHER');
    expect(sent[0]?.url).toBe(`https://cloudkms.googleapis.com/v1/${KEY}:encrypt`);
    expect(sent[0]?.init.method).toBe('POST');
    expect(sent[0]?.init.headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer gtoken',
    });
    expect(JSON.parse(sent[0]?.init.body ?? '')).toEqual({
      plaintext: b64('refresh-token'),
      additionalAuthenticatedData: b64('uid-1'),
    });
  });

  it('decrypts and returns the original text', async () => {
    const { kms, sent } = setup(200, { plaintext: b64('refresh-token') });
    expect(await kms.decrypt('CIPHER', 'uid-1')).toBe('refresh-token');
    expect(sent[0]?.url).toBe(`https://cloudkms.googleapis.com/v1/${KEY}:decrypt`);
    expect(JSON.parse(sent[0]?.init.body ?? '')).toEqual({
      ciphertext: 'CIPHER',
      additionalAuthenticatedData: b64('uid-1'),
    });
  });

  it('fails with the status only when KMS refuses', async () => {
    const { kms } = setup(403, { error: { message: 'secret detail uid-1' } });
    await expect(kms.encrypt('t', 'uid-1')).rejects.toThrow('kms.http-403');
    await expect(kms.decrypt('c', 'uid-1')).rejects.toThrow('kms.http-403');
  });

  it('fails when the answer is not the one KMS documents', async () => {
    await expect(setup(200, null).kms.encrypt('t', 'u')).rejects.toThrow('kms.bad_answer');
    await expect(setup(200, {}).kms.encrypt('t', 'u')).rejects.toThrow('kms.bad_answer');
    await expect(setup(200, {}).kms.decrypt('c', 'u')).rejects.toThrow('kms.bad_answer');
  });
});

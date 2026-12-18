import {
  APPLE_KEYS_URL,
  KEYS_MIN_REFETCH_MILLIS,
  KEYS_TTL_MILLIS,
  appleKeyStore,
} from './apple-keys.js';
import type { HttpFetch, HttpResponse } from './http.js';

function setup(): {
  lookup: (kid: string) => Promise<unknown>;
  reads: () => number;
  publish: (body: unknown) => void;
  fail: () => void;
  advance: (millis: number) => void;
} {
  let published: unknown = { keys: [{ kid: 'a', kty: 'RSA', n: 'n1', e: 'AQAB' }] };
  let failing = false;
  let reads = 0;
  let now = 1_000_000;
  const http: HttpFetch = (url, init) => {
    expect(url).toBe(APPLE_KEYS_URL);
    expect(init.method).toBe('GET');
    reads += 1;
    const response: HttpResponse = {
      ok: !failing,
      status: failing ? 500 : 200,
      json: () => Promise.resolve(published),
    };
    return Promise.resolve(response);
  };
  const lookup = appleKeyStore(http, () => now);
  return {
    lookup,
    reads: () => reads,
    publish: (body) => {
      published = body;
    },
    fail: () => {
      failing = true;
    },
    advance: (millis) => {
      now += millis;
    },
  };
}

describe('appleKeyStore', () => {
  it('reads the keys once and serves a known key from memory', async () => {
    const s = setup();
    expect(await s.lookup('a')).toEqual({ kid: 'a', kty: 'RSA', n: 'n1', e: 'AQAB' });
    expect(await s.lookup('a')).toEqual({ kid: 'a', kty: 'RSA', n: 'n1', e: 'AQAB' });
    expect(s.reads()).toBe(1);
  });

  it('does not read again at once for a key it has not seen', async () => {
    const s = setup();
    await s.lookup('a');
    expect(await s.lookup('zzz')).toBeNull();
    expect(s.reads()).toBe(1);
  });

  it('reads again for an unknown key after a minute, to find a rotated key', async () => {
    const s = setup();
    await s.lookup('a');
    s.publish({
      keys: [
        { kid: 'a', kty: 'RSA' },
        { kid: 'b', kty: 'RSA', n: 'n2' },
      ],
    });
    s.advance(KEYS_MIN_REFETCH_MILLIS);
    expect(await s.lookup('b')).toEqual({ kid: 'b', kty: 'RSA', n: 'n2' });
    expect(s.reads()).toBe(2);
  });

  it('reads again for a known key once the hour is up', async () => {
    const s = setup();
    await s.lookup('a');
    s.advance(KEYS_TTL_MILLIS);
    await s.lookup('a');
    expect(s.reads()).toBe(2);
  });

  it('ignores entries without a key ID and answers without a key list', async () => {
    const s = setup();
    s.publish({ keys: [{ kty: 'RSA' }, { kid: 5 }] });
    expect(await s.lookup('a')).toBeNull();
    s.advance(KEYS_MIN_REFETCH_MILLIS);
    s.publish({});
    expect(await s.lookup('a')).toBeNull();
  });

  it('fails, and tries again next time, when Apple cannot be reached', async () => {
    const s = setup();
    s.fail();
    await expect(s.lookup('a')).rejects.toThrow('apple.keys_unavailable');
    await expect(s.lookup('a')).rejects.toThrow('apple.keys_unavailable');
    expect(s.reads()).toBe(2);
  });
});

import type { ExchangeResult, RevokeResult } from './apple-api.js';
import {
  CODE_MAX,
  handleStoreAppleToken,
  readStoreRequest,
  revokeStoredAppleToken,
  type RevokePorts,
  type StoreTokenAudit,
  type StoreTokenPorts,
  type StoredAppleToken,
} from './apple-token.js';

describe('readStoreRequest', () => {
  it('reads a code string of a sensible size, from the app unless the web client is named', () => {
    expect(readStoreRequest({ code: 'c1' })).toEqual({ code: 'c1', client: 'app' });
    expect(readStoreRequest({ code: 'c1', client: 'app' })).toEqual({ code: 'c1', client: 'app' });
    expect(readStoreRequest({ code: 'c1', client: 'web' })).toEqual({ code: 'c1', client: 'web' });
    expect(readStoreRequest({ code: 'x'.repeat(CODE_MAX) })?.code).toBe('x'.repeat(CODE_MAX));
  });

  it('refuses everything else', () => {
    expect(readStoreRequest(null)).toBeNull();
    expect(readStoreRequest('code')).toBeNull();
    expect(readStoreRequest({})).toBeNull();
    expect(readStoreRequest({ code: 5 })).toBeNull();
    expect(readStoreRequest({ code: '' })).toBeNull();
    expect(readStoreRequest({ code: 'x'.repeat(CODE_MAX + 1) })).toBeNull();
    expect(readStoreRequest({ code: 'c1', client: 'other' })).toBeNull();
    expect(readStoreRequest({ code: 'c1', client: 5 })).toBeNull();
  });
});

interface Harness {
  readonly ports: StoreTokenPorts;
  readonly calls: string[];
  readonly audits: StoreTokenAudit[];
}

function harness(
  over: {
    subject?: string | null | Error;
    exchange?: ExchangeResult | Error;
    save?: Error;
  } = {},
): Harness {
  const calls: string[] = [];
  const audits: StoreTokenAudit[] = [];
  const subject = over.subject === undefined ? 'apple-sub' : over.subject;
  const exchange = over.exchange ?? { ok: true, refreshToken: 'r-token', subject: 'apple-sub' };
  const ports: StoreTokenPorts = {
    appleSubject: () =>
      subject instanceof Error ? Promise.reject(subject) : Promise.resolve(subject),
    exchange: (code, client) => {
      calls.push(`exchange ${code} ${client}`);
      return exchange instanceof Error ? Promise.reject(exchange) : Promise.resolve(exchange);
    },
    save: (uid, token, client) => {
      calls.push(`save ${uid} ${token} ${client}`);
      return over.save === undefined ? Promise.resolve() : Promise.reject(over.save);
    },
    hash: (uid) => `hash(${uid})`,
    audit: (entry) => audits.push(entry),
  };
  return { ports, calls, audits };
}

describe('handleStoreAppleToken', () => {
  it('stores the refresh token when the code belongs to the linked Apple ID', async () => {
    const h = harness();
    expect(await handleStoreAppleToken(h.ports, 'uid-1', { code: 'c1' })).toEqual({ ok: true });
    expect(h.calls).toEqual(['exchange c1 app', 'save uid-1 r-token app']);
    expect(h.audits).toEqual([
      { event: 'storeAppleToken', uidHash: 'hash(uid-1)', outcome: 'stored' },
    ]);
  });

  it("passes the web client through, so Android's token is issued and stored for it", async () => {
    const h = harness();
    expect(await handleStoreAppleToken(h.ports, 'uid-1', { code: 'c1', client: 'web' })).toEqual({
      ok: true,
    });
    expect(h.calls).toEqual(['exchange c1 web', 'save uid-1 r-token web']);
  });

  it('refuses a caller who is not signed in, and a call without a code', async () => {
    const h = harness();
    expect(await handleStoreAppleToken(h.ports, null, { code: 'c1' })).toEqual({
      ok: false,
      failure: 'unauthenticated',
    });
    expect(await handleStoreAppleToken(h.ports, 'uid-1', {})).toEqual({
      ok: false,
      failure: 'invalid-argument',
    });
    expect(h.calls).toEqual([]);
    expect(h.audits).toEqual([]);
  });

  it('refuses a user who has no Apple ID linked, without contacting Apple', async () => {
    const h = harness({ subject: null });
    expect(await handleStoreAppleToken(h.ports, 'uid-1', { code: 'c1' })).toEqual({
      ok: false,
      failure: 'permission-denied',
    });
    expect(h.calls).toEqual([]);
    expect(h.audits).toEqual([
      { event: 'storeAppleToken', uidHash: 'hash(uid-1)', outcome: 'refused' },
    ]);
  });

  it('refuses a code that belongs to someone else', async () => {
    const h = harness({ subject: 'another-sub' });
    expect(await handleStoreAppleToken(h.ports, 'uid-1', { code: 'c1' })).toEqual({
      ok: false,
      failure: 'permission-denied',
    });
    expect(h.calls).toEqual(['exchange c1 app']);
  });

  it('answers invalid-argument when Apple refuses the code, unavailable when it cannot be asked', async () => {
    const rejected = harness({ exchange: { ok: false, reason: 'rejected' } });
    expect(await handleStoreAppleToken(rejected.ports, 'u', { code: 'c' })).toEqual({
      ok: false,
      failure: 'invalid-argument',
    });
    const down = harness({ exchange: { ok: false, reason: 'unavailable' } });
    expect(await handleStoreAppleToken(down.ports, 'u', { code: 'c' })).toEqual({
      ok: false,
      failure: 'unavailable',
    });
    expect(down.audits[0]?.outcome).toBe('failed');
  });

  it('answers internal when a step breaks, and never saves', async () => {
    const lookup = harness({ subject: new Error('boom uid-1') });
    const exchange = harness({ exchange: new Error('boom') });
    const save = harness({ save: new Error('boom') });
    for (const h of [lookup, exchange, save]) {
      expect(await handleStoreAppleToken(h.ports, 'uid-1', { code: 'c1' })).toEqual({
        ok: false,
        failure: 'internal',
      });
      expect(h.audits).toEqual([
        { event: 'storeAppleToken', uidHash: 'hash(uid-1)', outcome: 'failed' },
      ]);
      expect(JSON.stringify(h.audits)).not.toContain('boom');
    }
    expect(lookup.calls).toEqual([]);
  });
});

const STORED: StoredAppleToken = { ciphertext: 'CIPHER', clientId: 'sg.example.app' };

function revokeHarness(over: {
  stored?: StoredAppleToken | null;
  revoke?: RevokeResult;
  decrypt?: Error;
}): { ports: RevokePorts; calls: string[] } {
  const calls: string[] = [];
  const ports: RevokePorts = {
    load: (uid) => {
      calls.push(`load ${uid}`);
      return Promise.resolve(over.stored === undefined ? STORED : over.stored);
    },
    decrypt: (stored, uid) => {
      calls.push(`decrypt ${stored.ciphertext} ${uid}`);
      return over.decrypt === undefined ? Promise.resolve('r-token') : Promise.reject(over.decrypt);
    },
    revoke: (clientId, token) => {
      calls.push(`revoke ${clientId} ${token}`);
      return Promise.resolve(over.revoke ?? 'revoked');
    },
    remove: (uid) => {
      calls.push(`remove ${uid}`);
      return Promise.resolve();
    },
  };
  return { ports, calls };
}

describe('revokeStoredAppleToken', () => {
  it('revokes with the client the token was issued to, then forgets it', async () => {
    const h = revokeHarness({});
    await revokeStoredAppleToken(h.ports, 'uid-1');
    expect(h.calls).toEqual([
      'load uid-1',
      'decrypt CIPHER uid-1',
      'revoke sg.example.app r-token',
      'remove uid-1',
    ]);
  });

  it('does nothing, and contacts nobody, when no token is stored', async () => {
    const h = revokeHarness({ stored: null });
    await revokeStoredAppleToken(h.ports, 'uid-1');
    expect(h.calls).toEqual(['load uid-1']);
  });

  it('counts a token Apple no longer knows as done', async () => {
    const h = revokeHarness({ revoke: 'gone' });
    await revokeStoredAppleToken(h.ports, 'uid-1');
    expect(h.calls.at(-1)).toBe('remove uid-1');
  });

  it('fails, keeping the stored token, when Apple cannot be reached', async () => {
    const h = revokeHarness({ revoke: 'unavailable' });
    await expect(revokeStoredAppleToken(h.ports, 'uid-1')).rejects.toThrow(
      'apple.revoke_unavailable',
    );
    expect(h.calls).not.toContain('remove uid-1');
  });

  it('fails, keeping the stored token, when it cannot be decrypted', async () => {
    const h = revokeHarness({ decrypt: new Error('kms.http-403') });
    await expect(revokeStoredAppleToken(h.ports, 'uid-1')).rejects.toThrow('kms.http-403');
    expect(h.calls).toEqual(['load uid-1', 'decrypt CIPHER uid-1']);
  });
});

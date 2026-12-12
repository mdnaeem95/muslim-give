import {
  GUEST_TOKEN_MAX,
  GUEST_TOKEN_MIN,
  handleDeleteGuest,
  isUserNotFound,
  readGuestToken,
  type AuditEntry,
  type DeleteGuestPorts,
  type VerifiedToken,
} from './delete-guest.js';

const TOKEN = 't'.repeat(40);
const anonymous: VerifiedToken = { uid: 'guest-uid', provider: 'anonymous' };

interface Harness {
  readonly ports: DeleteGuestPorts;
  readonly calls: string[];
  readonly audits: AuditEntry[];
}

function harness(
  options: {
    readonly verified?: VerifiedToken;
    readonly verifyFails?: boolean;
    readonly dataFails?: boolean;
    readonly userFails?: boolean;
  } = {},
): Harness {
  const calls: string[] = [];
  const audits: AuditEntry[] = [];
  const ports: DeleteGuestPorts = {
    verifyToken: (token) => {
      calls.push(`verify:${String(token.length)}`);
      return options.verifyFails === true
        ? Promise.reject(new Error('expired'))
        : Promise.resolve(options.verified ?? anonymous);
    },
    deleteData: (uid) => {
      calls.push(`data:${uid}`);
      return options.dataFails === true ? Promise.reject(new Error('x')) : Promise.resolve();
    },
    deleteUser: (uid) => {
      calls.push(`user:${uid}`);
      return options.userFails === true ? Promise.reject(new Error('x')) : Promise.resolve();
    },
    hash: (uid) => `hash-of-${uid}`,
    audit: (entry) => {
      audits.push(entry);
    },
  };
  return { ports, calls, audits };
}

describe('readGuestToken', () => {
  it('returns the token when it is a string of a sensible size', () => {
    expect(readGuestToken({ guestIdToken: TOKEN })).toBe(TOKEN);
    expect(readGuestToken({ guestIdToken: 'x'.repeat(GUEST_TOKEN_MIN) })?.length).toBe(
      GUEST_TOKEN_MIN,
    );
    expect(readGuestToken({ guestIdToken: 'x'.repeat(GUEST_TOKEN_MAX) })?.length).toBe(
      GUEST_TOKEN_MAX,
    );
  });

  it('returns null for anything else', () => {
    for (const bad of [
      undefined,
      null,
      'text',
      42,
      {},
      { guestIdToken: 5 },
      { guestIdToken: 'x'.repeat(GUEST_TOKEN_MIN - 1) },
      { guestIdToken: 'x'.repeat(GUEST_TOKEN_MAX + 1) },
    ]) {
      expect(readGuestToken(bad)).toBeNull();
    }
  });
});

describe('isUserNotFound', () => {
  it('recognises the Admin SDK code only', () => {
    expect(isUserNotFound({ code: 'auth/user-not-found' })).toBe(true);
    expect(isUserNotFound({ code: 'auth/internal-error' })).toBe(false);
    expect(isUserNotFound(new Error('plain'))).toBe(false);
    expect(isUserNotFound(null)).toBe(false);
    expect(isUserNotFound('auth/user-not-found')).toBe(false);
  });
});

describe('handleDeleteGuest (spec 9.5 step 5, threat T11)', () => {
  it('deletes the data, then the user, and records a hashed audit entry', async () => {
    const { ports, calls, audits } = harness();
    expect(await handleDeleteGuest(ports, 'caller', { guestIdToken: TOKEN })).toEqual({ ok: true });
    expect(calls).toEqual(['verify:40', 'data:guest-uid', 'user:guest-uid']);
    expect(audits).toEqual([
      { event: 'deleteGuest', guestHash: 'hash-of-guest-uid', outcome: 'deleted', stage: 'done' },
    ]);
  });

  it('requires a signed-in caller', async () => {
    const { ports, calls } = harness();
    expect(await handleDeleteGuest(ports, null, { guestIdToken: TOKEN })).toEqual({
      ok: false,
      failure: 'unauthenticated',
    });
    expect(calls).toEqual([]);
  });

  it('refuses data without a usable token', async () => {
    const { ports, calls } = harness();
    expect(await handleDeleteGuest(ports, 'caller', {})).toEqual({
      ok: false,
      failure: 'invalid-argument',
    });
    expect(calls).toEqual([]);
  });

  it('refuses a token that does not verify (invalid, expired or revoked)', async () => {
    const { ports, calls } = harness({ verifyFails: true });
    expect(await handleDeleteGuest(ports, 'caller', { guestIdToken: TOKEN })).toEqual({
      ok: false,
      failure: 'permission-denied',
    });
    expect(calls).toEqual(['verify:40']);
  });

  it('never deletes a linked account, whatever token it is given', async () => {
    for (const provider of ['password', 'google.com', 'apple.com']) {
      const { ports, calls } = harness({ verified: { uid: 'account', provider } });
      expect(await handleDeleteGuest(ports, 'caller', { guestIdToken: TOKEN })).toEqual({
        ok: false,
        failure: 'permission-denied',
      });
      expect(calls).toEqual(['verify:40']);
    }
  });

  it('never deletes the caller itself', async () => {
    const { ports, calls } = harness();
    expect(await handleDeleteGuest(ports, 'guest-uid', { guestIdToken: TOKEN })).toEqual({
      ok: false,
      failure: 'invalid-argument',
    });
    expect(calls).toEqual(['verify:40']);
  });

  it('leaves the user in place when the data could not be deleted, so a retry can finish', async () => {
    const { ports, calls, audits } = harness({ dataFails: true });
    expect(await handleDeleteGuest(ports, 'caller', { guestIdToken: TOKEN })).toEqual({
      ok: false,
      failure: 'internal',
    });
    expect(calls).toEqual(['verify:40', 'data:guest-uid']);
    expect(audits).toEqual([
      { event: 'deleteGuest', guestHash: 'hash-of-guest-uid', outcome: 'failed', stage: 'data' },
    ]);
  });

  it('reports a failed user deletion after the data is gone', async () => {
    const { ports, audits } = harness({ userFails: true });
    expect(await handleDeleteGuest(ports, 'caller', { guestIdToken: TOKEN })).toEqual({
      ok: false,
      failure: 'internal',
    });
    expect(audits).toEqual([
      { event: 'deleteGuest', guestHash: 'hash-of-guest-uid', outcome: 'failed', stage: 'user' },
    ]);
  });
});

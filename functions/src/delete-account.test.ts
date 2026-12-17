import {
  RECENT_LOGIN_SECONDS,
  handleDeleteAccount,
  type AccountCaller,
  type DeleteAccountAudit,
  type DeleteAccountPorts,
} from './delete-account.js';

const NOW = 1_800_000_000;

const caller = (over: Partial<AccountCaller> = {}): AccountCaller => ({
  uid: 'uid-1',
  provider: 'password',
  authTime: NOW - 10,
  attested: false,
  ...over,
});

interface Harness {
  readonly ports: DeleteAccountPorts;
  readonly calls: string[];
  readonly audits: DeleteAccountAudit[];
}

function harness(failAt: 'apple' | 'data' | 'user' | null = null): Harness {
  const calls: string[] = [];
  const audits: DeleteAccountAudit[] = [];
  const step =
    (name: 'apple' | 'data' | 'user') =>
    (uid: string): Promise<void> => {
      calls.push(`${name} ${uid}`);
      return failAt === name ? Promise.reject(new Error('boom: uid-1')) : Promise.resolve();
    };
  const ports: DeleteAccountPorts = {
    revokeApple: step('apple'),
    deleteData: step('data'),
    deleteUser: step('user'),
    hash: (uid) => `hash(${uid})`,
    audit: (entry) => audits.push(entry),
  };
  return { ports, calls, audits };
}

describe('handleDeleteAccount (spec 9.7, 12.2)', () => {
  it('refuses a caller who is not signed in and touches nothing', async () => {
    const { ports, calls, audits } = harness();
    expect(await handleDeleteAccount(ports, null, NOW, true)).toEqual({
      ok: false,
      failure: 'unauthenticated',
    });
    expect(calls).toEqual([]);
    expect(audits).toEqual([]);
  });

  it('deletes the Apple token, then the data, then the user, and audits a hash', async () => {
    const { ports, calls, audits } = harness();
    expect(await handleDeleteAccount(ports, caller(), NOW, true)).toEqual({ ok: true });
    expect(calls).toEqual(['apple uid-1', 'data uid-1', 'user uid-1']);
    expect(audits).toEqual([
      { event: 'deleteAccount', uidHash: 'hash(uid-1)', outcome: 'deleted', stage: 'done' },
    ]);
    expect(JSON.stringify(audits)).not.toContain('"uid-1"');
  });

  it('accepts a linked user who signed in just within the window', async () => {
    const { ports } = harness();
    const edge = caller({ authTime: NOW - RECENT_LOGIN_SECONDS });
    expect(await handleDeleteAccount(ports, edge, NOW, true)).toEqual({ ok: true });
  });

  it.each(['password', 'google.com', 'apple.com'])(
    'refuses a %s user whose sign-in is older than the window, and touches nothing',
    async (provider) => {
      const { ports, calls } = harness();
      const stale = caller({ provider, authTime: NOW - RECENT_LOGIN_SECONDS - 1 });
      expect(await handleDeleteAccount(ports, stale, NOW, true)).toEqual({
        ok: false,
        failure: 'unauthenticated',
      });
      expect(calls).toEqual([]);
    },
  );

  it('lets a linked user delete without App Check (the web page cannot attest)', async () => {
    const { ports } = harness();
    expect(await handleDeleteAccount(ports, caller({ attested: false }), NOW, true)).toEqual({
      ok: true,
    });
  });

  it('lets an attested guest delete without a recent sign-in', async () => {
    const { ports } = harness();
    const guest = caller({ provider: 'anonymous', authTime: NOW - 86_400, attested: true });
    expect(await handleDeleteAccount(ports, guest, NOW, true)).toEqual({ ok: true });
  });

  it('refuses a guest call without App Check when it is required, and touches nothing', async () => {
    const { ports, calls, audits } = harness();
    const guest = caller({ provider: 'anonymous', attested: false });
    expect(await handleDeleteAccount(ports, guest, NOW, true)).toEqual({
      ok: false,
      failure: 'unauthenticated',
    });
    expect(calls).toEqual([]);
    expect(audits).toEqual([]);
  });

  it('lets a guest without App Check delete where App Check is not required (staging)', async () => {
    const { ports } = harness();
    const guest = caller({ provider: 'anonymous', attested: false });
    expect(await handleDeleteAccount(ports, guest, NOW, false)).toEqual({ ok: true });
  });

  it.each([
    ['apple', ['apple uid-1']],
    ['data', ['apple uid-1', 'data uid-1']],
    ['user', ['apple uid-1', 'data uid-1', 'user uid-1']],
  ] as const)(
    'stops at a failed %s step, audits it by stage without the error, and can be retried',
    async (stage, expected) => {
      const { ports, calls, audits } = harness(stage);
      expect(await handleDeleteAccount(ports, caller(), NOW, true)).toEqual({
        ok: false,
        failure: 'internal',
      });
      expect(calls).toEqual(expected);
      expect(audits).toEqual([
        { event: 'deleteAccount', uidHash: 'hash(uid-1)', outcome: 'failed', stage },
      ]);
      const retry = harness();
      expect(await handleDeleteAccount(retry.ports, caller(), NOW, true)).toEqual({ ok: true });
    },
  );
});

import {
  deleteFailureKey,
  deleteMyAccount,
  type DeleteDeps,
  type DeleteFailure,
} from './delete-account';

interface Setup {
  readonly hasUser?: boolean;
  readonly linked?: boolean;
  readonly reauthCode?: string;
  readonly serverCode?: string;
  readonly signOutFails?: boolean;
  /** How many wipe attempts fail before one works. */
  readonly wipeFailures?: number;
}

function harness(setup: Setup = {}): { deps: DeleteDeps; calls: string[] } {
  const calls: string[] = [];
  let wipeFailures = setup.wipeFailures ?? 0;
  const deps: DeleteDeps = {
    hasFirebaseUser: () => setup.hasUser ?? true,
    linked: () => setup.linked ?? false,
    reauthenticate: (password) => {
      calls.push(`reauth ${password}`);
      return setup.reauthCode === undefined
        ? Promise.resolve()
        : Promise.reject(Object.assign(new Error('x'), { code: setup.reauthCode }));
    },
    deleteOnServer: () => {
      calls.push('server');
      return setup.serverCode === undefined
        ? Promise.resolve()
        : Promise.reject(Object.assign(new Error('x'), { code: setup.serverCode }));
    },
    pauseSync: () => calls.push('pause'),
    resumeSync: () => calls.push('resume'),
    authSignOut: () => {
      calls.push('signout');
      return setup.signOutFails === true ? Promise.reject(new Error('gone')) : Promise.resolve();
    },
    wipe: () => {
      calls.push('wipe');
      if (wipeFailures > 0) {
        wipeFailures -= 1;
        return false;
      }
      return true;
    },
    startNewGuest: () => calls.push('guest'),
    report: (event, code) => calls.push(`report ${event} ${code}`),
  };
  return { deps, calls };
}

describe('deleteMyAccount (spec 9.7)', () => {
  it('wipes a phone with no Firebase user at once and starts a new guest', async () => {
    const { deps, calls } = harness({ hasUser: false });
    expect(await deleteMyAccount(deps, '')).toEqual({ status: 'deleted' });
    expect(calls).toEqual(['wipe', 'guest']);
  });

  it('reports a local-only wipe that fails twice, and starts no guest', async () => {
    const { deps, calls } = harness({ hasUser: false, wipeFailures: 2 });
    expect(await deleteMyAccount(deps, '')).toEqual({ status: 'failed', failure: 'wipe_failed' });
    expect(calls).toEqual(['wipe', 'report delete.wipe_failed delete.wipe_failed', 'wipe']);
  });

  it('deletes a guest on the server without a password, then wipes and starts anew', async () => {
    const { deps, calls } = harness();
    expect(await deleteMyAccount(deps, '')).toEqual({ status: 'deleted' });
    expect(calls).toEqual(['pause', 'server', 'signout', 'wipe', 'guest', 'resume']);
  });

  it('asks a linked user for the password first, and only then calls the server', async () => {
    const { deps, calls } = harness({ linked: true });
    expect(await deleteMyAccount(deps, 'secret')).toEqual({ status: 'deleted' });
    expect(calls).toEqual([
      'reauth secret',
      'pause',
      'server',
      'signout',
      'wipe',
      'guest',
      'resume',
    ]);
  });

  it.each([
    ['auth/invalid-credential', 'password_wrong'],
    ['auth/wrong-password', 'password_wrong'],
    ['auth/network-request-failed', 'offline'],
    ['auth/too-many-requests', 'too_many'],
    ['auth/user-mismatch', 'wrong_account'],
    ['auth/something-else', 'failed'],
    ['functions/network', 'offline'],
    ['functions/http-503', 'failed'],
    ['functions/no-code', 'failed'],
  ] as const)('a %s on re-authentication ends as %s and touches nothing', async (code, failure) => {
    const { deps, calls } = harness({ linked: true, reauthCode: code });
    expect(await deleteMyAccount(deps, 'bad')).toEqual({ status: 'failed', failure });
    expect(calls).toEqual(['reauth bad', `report delete.reauth_failed ${code}`]);
  });

  it.each(['auth/google-cancelled', 'auth/apple-cancelled', 'auth/web-context-canceled'])(
    'closing the Google or Apple sheet (%s) while confirming deletes nothing and reports nothing',
    async (code) => {
      const { deps, calls } = harness({ linked: true, reauthCode: code });
      expect(await deleteMyAccount(deps, '')).toEqual({ status: 'failed', failure: 'cancelled' });
      expect(calls).toEqual(['reauth ']);
    },
  );

  it.each([
    ['functions/network', 'offline'],
    ['functions/http-401', 'reauth_needed'],
    ['functions/http-500', 'failed'],
  ] as const)(
    'a %s from the server ends as %s, resumes sync and leaves the phone as it was',
    async (code, failure) => {
      const { deps, calls } = harness({ serverCode: code });
      expect(await deleteMyAccount(deps, '')).toEqual({ status: 'failed', failure });
      expect(calls).toEqual(['pause', 'server', `report delete.call_failed ${code}`, 'resume']);
    },
  );

  it('still wipes when signing out of the deleted user fails', async () => {
    const { deps, calls } = harness({ signOutFails: true });
    expect(await deleteMyAccount(deps, '')).toEqual({ status: 'deleted' });
    expect(calls).toEqual([
      'pause',
      'server',
      'signout',
      'report delete.signout_failed auth.unknown',
      'wipe',
      'guest',
      'resume',
    ]);
  });

  it('tries the wipe again once, and succeeds if the second try works', async () => {
    const { deps, calls } = harness({ wipeFailures: 1 });
    expect(await deleteMyAccount(deps, '')).toEqual({ status: 'deleted' });
    expect(calls).toEqual([
      'pause',
      'server',
      'signout',
      'wipe',
      'report delete.wipe_failed delete.wipe_failed',
      'wipe',
      'guest',
      'resume',
    ]);
  });

  it('keeps sync paused and starts no guest when the wipe fails twice after the server deleted', async () => {
    const { deps, calls } = harness({ wipeFailures: 2 });
    expect(await deleteMyAccount(deps, '')).toEqual({ status: 'failed', failure: 'wipe_failed' });
    expect(calls).not.toContain('guest');
    expect(calls).not.toContain('resume');
  });

  it('has a message for every failure', () => {
    const all: DeleteFailure[] = [
      'password_wrong',
      'wrong_account',
      'cancelled',
      'offline',
      'too_many',
      'reauth_needed',
      'failed',
      'wipe_failed',
    ];
    expect(all.map(deleteFailureKey)).toEqual([
      'delete.fail.password',
      'delete.fail.wrong_account',
      'delete.fail.cancelled',
      'delete.fail.offline',
      'account.fail.too_many',
      'delete.fail.reauth',
      'delete.fail.unknown',
      'delete.fail.wipe',
    ]);
  });
});

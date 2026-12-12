import { signOutFailureKey, signOutOfAccount, type SignOutDeps } from './sign-out';

interface Harness {
  readonly deps: SignOutDeps;
  readonly calls: string[];
  readonly reports: string[];
}

function harness(options: {
  readonly pending?: number;
  readonly authFails?: boolean;
  readonly wipe?: boolean;
}): Harness {
  const calls: string[] = [];
  const reports: string[] = [];
  const deps: SignOutDeps = {
    pending: () => options.pending ?? 0,
    pauseSync: () => {
      calls.push('pause');
    },
    resumeSync: () => {
      calls.push('resume');
    },
    authSignOut: () => {
      calls.push('authSignOut');
      return options.authFails === true ? Promise.reject(new Error('x@y.z')) : Promise.resolve();
    },
    wipe: () => {
      calls.push('wipe');
      return options.wipe ?? true;
    },
    startNewGuest: () => {
      calls.push('newGuest');
    },
    report: (event, code) => {
      reports.push(`${event}:${code}`);
    },
  };
  return { deps, calls, reports };
}

describe('signOutOfAccount (spec 8.7, E-26)', () => {
  it('signs out of Firebase, then wipes, then starts a new guest', async () => {
    const { deps, calls } = harness({});
    expect(await signOutOfAccount(deps)).toEqual({ status: 'signed_out' });
    expect(calls).toEqual(['pause', 'authSignOut', 'wipe', 'newGuest', 'resume']);
  });

  it('refuses while changes wait to upload, touching nothing', async () => {
    const { deps, calls } = harness({ pending: 2 });
    expect(await signOutOfAccount(deps)).toEqual({ status: 'failed', failure: 'unsent' });
    expect(calls).toEqual([]);
  });

  it('leaves the phone alone when the sign-out itself fails', async () => {
    const { deps, calls, reports } = harness({ authFails: true });
    expect(await signOutOfAccount(deps)).toEqual({ status: 'failed', failure: 'failed' });
    expect(calls).toEqual(['pause', 'authSignOut', 'resume']);
    expect(reports).toEqual(['auth.signout_failed:auth.unknown']);
  });

  it('still starts a new guest when the wipe fails, and says it did not finish', async () => {
    const { deps, calls, reports } = harness({ wipe: false });
    expect(await signOutOfAccount(deps)).toEqual({ status: 'failed', failure: 'failed' });
    expect(calls).toEqual(['pause', 'authSignOut', 'wipe', 'newGuest', 'resume']);
    expect(reports).toEqual(['auth.wipe_failed:signout.failed']);
  });
});

describe('signOutFailureKey', () => {
  it('has copy for every failure', () => {
    expect(signOutFailureKey('unsent')).toBe('signout.fail.unsent');
    expect(signOutFailureKey('failed')).toBe('signout.fail.unknown');
  });
});

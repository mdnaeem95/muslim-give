import {
  checkSession,
  type SessionDeps,
  type SessionEvent,
  type SessionOutcome,
} from './session-check';

const authError = (code: string): Error => Object.assign(new Error('native failure'), { code });

interface Config {
  hasUser?: boolean;
  validate?: () => Promise<void>;
  guest?: boolean;
  confirm?: boolean;
  requeue?: boolean;
  signOut?: () => Promise<void>;
  wipe?: boolean;
}

function run(config: Config): Promise<{ outcome: SessionOutcome; log: string[] }> {
  const log: string[] = [];
  const deps: SessionDeps = {
    hasUser: () => config.hasUser ?? true,
    validate: config.validate ?? (() => Promise.resolve()),
    isGuest: () => config.guest ?? true,
    confirmClear: () => {
      log.push('confirm');
      return Promise.resolve(config.confirm ?? true);
    },
    pauseSync: () => log.push('pause'),
    resumeSync: () => log.push('resume'),
    signOut:
      config.signOut ??
      (() => {
        log.push('sign-out');
        return Promise.resolve();
      }),
    requeue: () => {
      log.push('requeue');
      return config.requeue ?? true;
    },
    wipe: () => {
      log.push('wipe');
      return config.wipe ?? true;
    },
    startNewGuest: () => log.push('new-guest'),
    report: (event: SessionEvent, code) => log.push(`report ${event} ${code}`),
  };
  return checkSession(deps).then((outcome) => ({ outcome, log }));
}

const gone = (code: string) => (): Promise<void> => Promise.reject(authError(code));

describe('checkSession: nothing wrong', () => {
  it('does nothing for a phone with no user yet, and for a user that still exists', async () => {
    expect(await run({ hasUser: false })).toEqual({ outcome: 'ok', log: [] });
    expect(await run({})).toEqual({ outcome: 'ok', log: [] });
  });

  it('does nothing when there is no connection', async () => {
    const result = await run({ validate: gone('auth/network-request-failed') });
    expect(result).toEqual({ outcome: 'offline', log: [] });
  });

  it('reports an unrelated error by code only and changes nothing', async () => {
    const result = await run({ validate: gone('auth/user-disabled') });
    expect(result).toEqual({
      outcome: 'unchanged',
      log: ['report session.check_failed auth/user-disabled'],
    });
    const plain = await run({ validate: () => Promise.reject(new Error('secret message')) });
    expect(plain.log).toEqual(['report session.check_failed auth.unknown']);
  });
});

describe('checkSession: a guest whose user was removed (spec 9.6)', () => {
  it.each(['auth/user-not-found', 'auth/user-token-expired', 'auth/invalid-user-token'])(
    'queues everything again, signs in as a new guest and carries on (%s)',
    async (code) => {
      const result = await run({ validate: gone(code) });
      expect(result).toEqual({
        outcome: 'guest_restarted',
        log: ['pause', 'requeue', 'sign-out', 'new-guest', 'resume'],
      });
    },
  );

  it('does not sign out when the records could not be queued again', async () => {
    const result = await run({ validate: gone('auth/user-not-found'), requeue: false });
    expect(result).toEqual({
      outcome: 'failed',
      log: ['pause', 'requeue', 'report session.restart_failed session.requeue_failed', 'resume'],
    });
  });

  it('stops, and reports the code only, when signing out fails', async () => {
    const result = await run({
      validate: gone('auth/user-not-found'),
      signOut: gone('auth/internal-error'),
    });
    expect(result).toEqual({
      outcome: 'failed',
      log: ['pause', 'requeue', 'report session.signout_failed auth/internal-error', 'resume'],
    });
  });
});

describe('checkSession: an account that was deleted', () => {
  const deleted = { validate: gone('auth/user-not-found'), guest: false };

  it('clears the phone after the person confirms, and starts again as a new guest', async () => {
    expect(await run(deleted)).toEqual({
      outcome: 'account_cleared',
      log: ['confirm', 'pause', 'sign-out', 'wipe', 'new-guest', 'resume'],
    });
  });

  it('changes nothing when the person says no', async () => {
    expect(await run({ ...deleted, confirm: false })).toEqual({
      outcome: 'account_kept',
      log: ['confirm'],
    });
  });

  it('clears the phone even if signing out fails', async () => {
    const result = await run({ ...deleted, signOut: gone('auth/internal-error') });
    expect(result.outcome).toBe('account_cleared');
    expect(result.log).toContain('report session.signout_failed auth/internal-error');
  });

  it('keeps sync paused and starts no guest when the wipe fails', async () => {
    expect(await run({ ...deleted, wipe: false })).toEqual({
      outcome: 'failed',
      log: [
        'confirm',
        'pause',
        'sign-out',
        'wipe',
        'report session.wipe_failed session.wipe_failed',
      ],
    });
  });
});

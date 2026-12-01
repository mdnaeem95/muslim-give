import {
  GUEST_RETRY_DELAYS_MS,
  createGuestSession,
  errorCode,
  type AuthPort,
  type GuestSession,
  type GuestState,
} from './guest-session';

interface Harness {
  readonly session: GuestSession;
  readonly states: GuestState[];
  readonly reports: string[];
  readonly calls: string[];
  readonly timers: { delay: number; run: () => void; cancelled: boolean }[];
  /** Lets every pending promise settle. */
  readonly settle: () => Promise<void>;
}

/** A stand-in for Firebase Authentication whose sign-in fails the given number of times first. */
function harness(options: {
  readonly existing?: string | null;
  readonly signInFailures?: number;
  readonly signOutFails?: boolean;
  readonly failWith?: unknown;
}): Harness {
  const states: GuestState[] = [];
  const reports: string[] = [];
  const calls: string[] = [];
  const timers: Harness['timers'] = [];
  let user: string | null = options.existing ?? null;
  let remainingFailures = options.signInFailures ?? 0;
  const port: AuthPort = {
    currentUid: () => user,
    signOut: () => {
      calls.push('signOut');
      if (options.signOutFails === true) return Promise.reject(new Error('keychain'));
      user = null;
      return Promise.resolve();
    },
    signInAnonymously: () => {
      calls.push('signIn');
      if (remainingFailures > 0) {
        remainingFailures -= 1;
        const reason: unknown = options.failWith ?? { code: 'auth/network-request-failed' };
        // Firebase and other callers can reject with things that are not Errors; the tests cover that.
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
        return Promise.reject(reason);
      }
      user = 'uid-new';
      return Promise.resolve('uid-new');
    },
  };
  const session = createGuestSession({
    port,
    schedule: (run, delay) => {
      const timer = { delay, run, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    onChange: (state) => states.push(state),
    report: (event, code) => reports.push(`${event}:${code}`),
  });
  return {
    session,
    states,
    reports,
    calls,
    timers,
    settle: async () => {
      for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
    },
  };
}

describe('spec 9.1 the silent guest sign-in', () => {
  it('signs in anonymously and reports the guest', async () => {
    const h = harness({});
    h.session.start(false);
    await h.settle();
    expect(h.calls).toEqual(['signIn']);
    expect(h.states).toEqual([{ status: 'guest', uid: 'uid-new' }]);
  });

  it('keeps the user that is already signed in', async () => {
    const h = harness({ existing: 'uid-old' });
    h.session.start(false);
    await h.settle();
    expect(h.calls).toEqual([]);
    expect(h.states).toEqual([{ status: 'guest', uid: 'uid-old' }]);
  });

  it('on a fresh install signs out a user left over from a previous install first', async () => {
    const h = harness({ existing: 'uid-old' });
    h.session.start(true);
    await h.settle();
    expect(h.calls).toEqual(['signOut', 'signIn']);
    expect(h.states).toEqual([{ status: 'guest', uid: 'uid-new' }]);
  });

  it('on a fresh install with nobody signed in, does not sign out', async () => {
    const h = harness({});
    h.session.start(true);
    await h.settle();
    expect(h.calls).toEqual(['signIn']);
  });

  it('carries on when the clean-up fails, and reports only the code', async () => {
    const h = harness({ existing: 'uid-old', signOutFails: true });
    h.session.start(true);
    await h.settle();
    expect(h.reports).toEqual(['auth.signout_failed:auth.unknown']);
    expect(h.states).toEqual([{ status: 'guest', uid: 'uid-old' }]);
  });
});

describe('spec 9.1 step 4 retrying with back-off', () => {
  it('retries after 5 s, 30 s and 2 min, then waits for the app to return or the network', async () => {
    const h = harness({ signInFailures: 4 });
    h.session.start(false);
    await h.settle();
    expect(h.states).toEqual([]);
    expect(h.timers.map((timer) => timer.delay)).toEqual([5_000]);
    h.timers[0]?.run();
    await h.settle();
    h.timers[1]?.run();
    await h.settle();
    expect(h.timers.map((timer) => timer.delay)).toEqual([...GUEST_RETRY_DELAYS_MS]);
    h.timers[2]?.run();
    await h.settle();
    expect(h.timers).toHaveLength(3);
    expect(h.calls).toEqual(['signIn', 'signIn', 'signIn', 'signIn']);
    expect(h.reports).toEqual(
      [1, 2, 3, 4].map(() => 'auth.signin_failed:auth/network-request-failed'),
    );
    expect(h.states).toEqual([]);
  });

  it('tries again at once when the app returns, and a pending timer is cancelled', async () => {
    const h = harness({ signInFailures: 1 });
    h.session.start(false);
    await h.settle();
    h.session.retryNow();
    await h.settle();
    expect(h.timers[0]?.cancelled).toBe(true);
    expect(h.states).toEqual([{ status: 'guest', uid: 'uid-new' }]);
  });

  it('retries on an event even after the timed retries have run out', async () => {
    const h = harness({ signInFailures: 4 });
    h.session.start(false);
    await h.settle();
    for (let index = 0; index < 3; index += 1) {
      h.timers[index]?.run();
      await h.settle();
    }
    h.session.retryNow();
    await h.settle();
    expect(h.states).toEqual([{ status: 'guest', uid: 'uid-new' }]);
  });

  it('does nothing on an event once signed in', async () => {
    const h = harness({});
    h.session.start(false);
    await h.settle();
    h.session.retryNow();
    await h.settle();
    expect(h.calls).toEqual(['signIn']);
    expect(h.states).toHaveLength(1);
  });

  it('runs one attempt at a time', async () => {
    const h = harness({});
    h.session.start(false);
    h.session.retryNow();
    h.session.retryNow();
    await h.settle();
    expect(h.calls).toEqual(['signIn']);
  });

  it('stops: no retry is scheduled after a failure that lands late, and a late success is not reported', async () => {
    const failing = harness({ signInFailures: 1 });
    failing.session.start(false);
    failing.session.stop();
    await failing.settle();
    expect(failing.timers).toEqual([]);
    const succeeding = harness({});
    succeeding.session.start(false);
    succeeding.session.stop();
    await succeeding.settle();
    expect(succeeding.states).toEqual([]);
  });

  it('stopping cancels a pending retry and ignores later events', async () => {
    const h = harness({ signInFailures: 1 });
    h.session.start(false);
    await h.settle();
    h.session.stop();
    expect(h.timers[0]?.cancelled).toBe(true);
    h.session.retryNow();
    await h.settle();
    expect(h.calls).toEqual(['signIn']);
  });

  it('stopping with nothing pending is harmless', () => {
    const h = harness({});
    h.session.stop();
    expect(h.timers).toEqual([]);
  });
});

describe('error codes are reported by code only', () => {
  it('reads a Firebase code', () => {
    expect(errorCode({ code: 'auth/operation-not-allowed', message: 'secret text' })).toBe(
      'auth/operation-not-allowed',
    );
  });

  it('falls back for anything else', () => {
    expect(errorCode(new Error('boom'))).toBe('auth.unknown');
    expect(errorCode({ code: 7 })).toBe('auth.unknown');
    expect(errorCode({ code: '' })).toBe('auth.unknown');
    expect(errorCode(null)).toBe('auth.unknown');
    expect(errorCode('text')).toBe('auth.unknown');
  });
});

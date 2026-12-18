import {
  requestReset,
  signInFailure,
  signInFailureKey,
  signInToAccount,
  signInWithAppleAccount,
  signInWithGoogleAccount,
  type SignInDeps,
  type SignInFailure,
  type SignInPort,
} from './sign-in';

describe('signInFailure', () => {
  it.each([
    ['auth/invalid-credential', 'wrong_credentials'],
    ['auth/wrong-password', 'wrong_credentials'],
    ['auth/user-not-found', 'wrong_credentials'],
    ['auth/network-request-failed', 'offline'],
    ['auth/too-many-requests', 'too_many'],
    ['auth/user-disabled', 'disabled'],
    ['auth/invalid-email', 'invalid_email'],
    ['auth/google-cancelled', 'cancelled'],
    ['auth/apple-cancelled', 'cancelled'],
    ['auth/web-context-canceled', 'cancelled'],
    ['auth/google-unavailable', 'google_unavailable'],
    ['auth/internal-error', 'unknown'],
  ])('maps %s to %s', (code, expected) => {
    expect(signInFailure(code)).toBe(expected);
  });

  it('has copy for every failure', () => {
    const all: readonly SignInFailure[] = [
      'wrong_credentials',
      'offline',
      'too_many',
      'disabled',
      'invalid_email',
      'reset_failed',
      'cancelled',
      'google_unavailable',
      'unknown',
    ];
    for (const failure of all) expect(signInFailureKey(failure)).not.toBe('');
  });
});

const authError = (code: string): Error => Object.assign(new Error('x@y.z'), { code });

interface Harness {
  readonly deps: SignInDeps;
  readonly calls: string[];
  readonly reports: string[];
}

function harness(options: {
  readonly records?: boolean;
  readonly signIn?: () => Promise<string>;
  readonly signOut?: () => Promise<void>;
  readonly reset?: boolean;
  readonly token?: string | null;
}): Harness {
  const calls: string[] = [];
  const reports: string[] = [];
  const port: SignInPort = {
    signIn: (email, password) => {
      calls.push(`signIn:${email}:${password}`);
      return (options.signIn ?? (() => Promise.resolve('account-uid')))();
    },
    signOut: () => {
      calls.push('signOut');
      return (options.signOut ?? (() => Promise.resolve()))();
    },
    sendReset: () => Promise.resolve(),
    signInWithGoogle: () => {
      calls.push('signInWithGoogle');
      return (options.signIn ?? (() => Promise.resolve('account-uid')))();
    },
    signInWithApple: () => {
      calls.push('signInWithApple');
      return (options.signIn ?? (() => Promise.resolve('account-uid')))();
    },
  };
  const deps: SignInDeps = {
    port,
    hasRecords: () => options.records ?? false,
    guestToken: () => {
      calls.push('token');
      return Promise.resolve(options.token === undefined ? 'guest-token' : options.token);
    },
    pauseSync: () => {
      calls.push('pause');
    },
    resumeSync: () => {
      calls.push('resume');
    },
    resetLocal: () => {
      calls.push('reset');
      return options.reset ?? true;
    },
    adopt: (uid) => {
      calls.push(`adopt:${uid}`);
    },
    report: (event, code) => {
      reports.push(`${event}:${code}`);
    },
  };
  return { deps, calls, reports };
}

describe('signInToAccount (spec 9.5)', () => {
  it('signs in, resets the phone, then adopts the account, in that order', async () => {
    const { deps, calls } = harness({});
    const result = await signInToAccount(deps, ' a@b.co ', 'secret-pass');
    expect(result).toEqual({ status: 'signed_in' });
    expect(calls).toEqual([
      'pause',
      'signIn:a@b.co:secret-pass',
      'reset',
      'adopt:account-uid',
      'resume',
    ]);
  });

  it('signs in a phone with records but resets nothing and keeps sync paused for the merge', async () => {
    const { deps, calls } = harness({ records: true });
    expect(await signInToAccount(deps, 'a@b.co', 'secret-pass')).toEqual({
      status: 'needs_merge',
      uid: 'account-uid',
      guestToken: 'guest-token',
    });
    expect(calls).toEqual(['token', 'pause', 'signIn:a@b.co:secret-pass']);
  });

  it('still merges when the guest token could not be read', async () => {
    const { deps } = harness({ records: true, token: null });
    expect(await signInToAccount(deps, 'a@b.co', 'secret-pass')).toEqual({
      status: 'needs_merge',
      uid: 'account-uid',
      guestToken: null,
    });
  });

  it('leaves the phone untouched when the sign-in fails', async () => {
    const { deps, calls, reports } = harness({
      signIn: () => Promise.reject(authError('auth/invalid-credential')),
    });
    expect(await signInToAccount(deps, 'a@b.co', 'wrong')).toEqual({
      status: 'failed',
      failure: 'wrong_credentials',
    });
    expect(calls).toEqual(['pause', 'signIn:a@b.co:wrong', 'resume']);
    expect(reports).toEqual(['auth.signin_existing_failed:auth/invalid-credential']);
  });

  it('signs out again when the reset fails, and does not adopt', async () => {
    const { deps, calls } = harness({ reset: false });
    expect(await signInToAccount(deps, 'a@b.co', 'secret-pass')).toEqual({
      status: 'failed',
      failure: 'reset_failed',
    });
    expect(calls).toEqual(['pause', 'signIn:a@b.co:secret-pass', 'reset', 'signOut', 'resume']);
  });

  it('reports a failed sign-out after a failed reset, by code only', async () => {
    const { deps, reports } = harness({
      reset: false,
      signOut: () => Promise.reject(new Error('boom')),
    });
    const result = await signInToAccount(deps, 'a@b.co', 'secret-pass');
    expect(result).toEqual({ status: 'failed', failure: 'reset_failed' });
    expect(reports).toEqual(['auth.signout_failed:auth.unknown']);
  });
});

describe('requestReset', () => {
  const portWith = (sendReset: () => Promise<void>): SignInPort => ({
    signIn: () => Promise.resolve(''),
    signOut: () => Promise.resolve(),
    sendReset,
    signInWithGoogle: () => Promise.resolve(''),
    signInWithApple: () => Promise.resolve(''),
  });

  it('sends the email to the trimmed address', async () => {
    const sent: string[] = [];
    const port: SignInPort = {
      ...portWith(() => Promise.resolve()),
      sendReset: (email) => {
        sent.push(email);
        return Promise.resolve();
      },
    };
    expect(await requestReset(port, ' a@b.co ', () => undefined)).toEqual({ status: 'sent' });
    expect(sent).toEqual(['a@b.co']);
  });

  it('says "sent" for an address with no account', async () => {
    const reports: string[] = [];
    const port = portWith(() => Promise.reject(authError('auth/user-not-found')));
    expect(await requestReset(port, 'a@b.co', (event) => reports.push(event))).toEqual({
      status: 'sent',
    });
    expect(reports).toEqual([]);
  });

  it('reports other failures', async () => {
    const reports: string[] = [];
    const port = portWith(() => Promise.reject(authError('auth/network-request-failed')));
    const result = await requestReset(port, 'a@b.co', (event, code) =>
      reports.push(`${event}:${code}`),
    );
    expect(result).toEqual({ status: 'failed', failure: 'offline' });
    expect(reports).toEqual(['auth.reset_failed:auth/network-request-failed']);
  });
});

describe('signInWithGoogleAccount (spec 9.5)', () => {
  it('shows the Google sheet, then resets, adopts and resumes like an email sign-in', async () => {
    const { deps, calls } = harness({});
    expect(await signInWithGoogleAccount(deps)).toEqual({ status: 'signed_in' });
    expect(calls).toEqual(['pause', 'signInWithGoogle', 'reset', 'adopt:account-uid', 'resume']);
  });

  it('on a phone with records, signs in and leaves the choice to the merge screen', async () => {
    const { deps, calls } = harness({ records: true });
    expect(await signInWithGoogleAccount(deps)).toEqual({
      status: 'needs_merge',
      uid: 'account-uid',
      guestToken: 'guest-token',
    });
    expect(calls).toEqual(['token', 'pause', 'signInWithGoogle']);
  });

  it('says nothing, reports nothing and resumes sync when the Google sheet is closed', async () => {
    const { deps, calls, reports } = harness({
      signIn: () => Promise.reject(authError('auth/google-cancelled')),
    });
    expect(await signInWithGoogleAccount(deps)).toEqual({ status: 'failed', failure: 'cancelled' });
    expect(calls).toEqual(['pause', 'signInWithGoogle', 'resume']);
    expect(reports).toEqual([]);
  });

  it('reports any other failure by code only and leaves the phone as it was', async () => {
    const { deps, calls, reports } = harness({
      signIn: () => Promise.reject(authError('auth/network-request-failed')),
    });
    expect(await signInWithGoogleAccount(deps)).toEqual({ status: 'failed', failure: 'offline' });
    expect(calls).toEqual(['pause', 'signInWithGoogle', 'resume']);
    expect(reports).toEqual(['auth.signin_existing_failed:auth/network-request-failed']);
    expect(reports.join(' ')).not.toContain('x@y.z');
  });
});

describe('signInWithAppleAccount (spec 9.5)', () => {
  it('shows the Apple sheet, then resets, adopts and resumes like an email sign-in', async () => {
    const { deps, calls } = harness({});
    expect(await signInWithAppleAccount(deps)).toEqual({ status: 'signed_in' });
    expect(calls).toEqual(['pause', 'signInWithApple', 'reset', 'adopt:account-uid', 'resume']);
  });

  it('on a phone with records, signs in and leaves the choice to the merge screen', async () => {
    const { deps, calls } = harness({ records: true });
    expect(await signInWithAppleAccount(deps)).toEqual({
      status: 'needs_merge',
      uid: 'account-uid',
      guestToken: 'guest-token',
    });
    expect(calls).toEqual(['token', 'pause', 'signInWithApple']);
  });

  it('says nothing and reports nothing when the Apple sheet or browser tab is closed', async () => {
    for (const code of ['auth/apple-cancelled', 'auth/web-context-canceled']) {
      const { deps, calls, reports } = harness({ signIn: () => Promise.reject(authError(code)) });
      expect(await signInWithAppleAccount(deps)).toEqual({
        status: 'failed',
        failure: 'cancelled',
      });
      expect(calls).toEqual(['pause', 'signInWithApple', 'resume']);
      expect(reports).toEqual([]);
    }
  });

  it('reports any other failure by code only and leaves the phone as it was', async () => {
    const { deps, reports } = harness({
      signIn: () => Promise.reject(authError('auth/network-request-failed')),
    });
    expect(await signInWithAppleAccount(deps)).toEqual({ status: 'failed', failure: 'offline' });
    expect(reports).toEqual(['auth.signin_existing_failed:auth/network-request-failed']);
    expect(reports.join(' ')).not.toContain('x@y.z');
  });
});

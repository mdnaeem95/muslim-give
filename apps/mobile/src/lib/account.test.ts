import {
  accountMethod,
  checkEmail,
  checkPassword,
  codeOf,
  linkEmailAccount,
  linkFailure,
  linkFailureKey,
  linkAppleAccount,
  linkGoogleAccount,
  GOOGLE_CANCELLED,
  isCancelled,
  type AccountPort,
  type LinkFailure,
} from './account';

describe('checkEmail', () => {
  it('accepts an ordinary address, with spaces around it', () => {
    expect(checkEmail('aisha@example.com')).toBeNull();
    expect(checkEmail('  aisha@example.com ')).toBeNull();
  });

  it('asks for an address when it is empty', () => {
    expect(checkEmail('')).toBe('account.email.empty');
    expect(checkEmail('   ')).toBe('account.email.empty');
  });

  it('refuses text that is not an address, or is too long', () => {
    for (const bad of ['aisha', 'aisha@', '@example.com', 'aisha@example', 'a b@example.com']) {
      expect(checkEmail(bad)).toBe('account.email.invalid');
    }
    expect(checkEmail(`${'a'.repeat(250)}@example.com`)).toBe('account.email.invalid');
  });
});

describe('checkPassword (spec 9.4)', () => {
  it('needs at least 8 characters and allows up to 128', () => {
    expect(checkPassword('1234567')).toBe('account.password.short');
    expect(checkPassword('correct horse')).toBeNull();
    expect(checkPassword('a'.repeat(128))).toBeNull();
    expect(checkPassword('a'.repeat(129))).toBe('account.password.long');
  });

  it('has no composition rules: spaces, one case and no digits are fine', () => {
    expect(checkPassword('only lowercase words here')).toBeNull();
  });

  it('refuses common passwords whatever their case', () => {
    expect(checkPassword('password')).toBe('account.password.common');
    expect(checkPassword('PassWord123')).toBe('account.password.common');
    expect(checkPassword('Bismillah')).toBe('account.password.common');
  });
});

describe('linkFailure (spec 9.3)', () => {
  const cases: readonly [string, LinkFailure][] = [
    ['auth/network-request-failed', 'offline'],
    ['auth/credential-already-in-use', 'merge'],
    ['auth/email-already-in-use', 'merge'],
    ['auth/provider-already-linked', 'already_linked'],
    ['auth/too-many-requests', 'too_many'],
    ['auth/weak-password', 'weak_password'],
    ['auth/invalid-email', 'invalid_email'],
    ['auth/google-cancelled', 'cancelled'],
    ['auth/apple-cancelled', 'cancelled'],
    ['auth/web-context-canceled', 'cancelled'],
    ['auth/google-unavailable', 'google_unavailable'],
    ['auth/something-new', 'unknown'],
    ['auth.unknown', 'unknown'],
  ];
  it.each(cases)('maps %s to %s', (code, expected) => {
    expect(linkFailure(code)).toBe(expected);
  });

  it('has a message for every failure', () => {
    for (const [, failure] of cases) {
      expect(linkFailureKey(failure).startsWith('account.')).toBe(true);
    }
    expect(linkFailureKey('merge_google')).toBe('account.fail.merge_google');
    expect(linkFailureKey('merge_apple')).toBe('account.fail.merge_apple');
    expect(linkFailureKey('google_unavailable')).toBe('account.fail.google_unavailable');
  });
});

describe('codeOf', () => {
  it('reads the code of a Firebase error, and never the message', () => {
    expect(codeOf({ code: 'auth/network-request-failed', message: 'secret@example.com' })).toBe(
      'auth/network-request-failed',
    );
  });

  it('falls back for anything else', () => {
    for (const odd of [new Error('x'), null, 'text', { code: 7 }, { code: '' }]) {
      expect(codeOf(odd)).toBe('auth.unknown');
    }
  });
});

describe('linkEmailAccount', () => {
  const portOf = (over: Partial<AccountPort> = {}): AccountPort & { calls: string[] } => {
    const calls: string[] = [];
    return {
      calls,
      linkEmail: (email, password) => {
        calls.push(`link ${email} ${password}`);
        return Promise.resolve();
      },
      sendVerification: () => {
        calls.push('verify');
        return Promise.resolve();
      },
      linkGoogle: () => {
        calls.push('link google');
        return Promise.resolve();
      },
      linkApple: () => {
        calls.push('link apple');
        return Promise.resolve();
      },
      ...over,
    };
  };
  const reports: string[] = [];
  const report = (event: string, code: string): void => {
    reports.push(`${event} ${code}`);
  };
  beforeEach(() => {
    reports.length = 0;
  });

  it('links the trimmed email, sends the verification and reports nothing', async () => {
    const port = portOf();
    const result = await linkEmailAccount(port, ' aisha@example.com ', 'correct horse', report);
    expect(result).toEqual({ status: 'linked' });
    expect(port.calls).toEqual(['link aisha@example.com correct horse', 'verify']);
    expect(reports).toEqual([]);
  });

  it('reports a failed link by code only, sends no verification and says why', async () => {
    const port = portOf({
      linkEmail: () =>
        Promise.reject(Object.assign(new Error('a@b.c'), { code: 'auth/email-already-in-use' })),
    });
    const result = await linkEmailAccount(port, 'a@b.c', 'correct horse', report);
    expect(result).toEqual({ status: 'failed', failure: 'merge' });
    expect(port.calls).toEqual([]);
    expect(reports).toEqual(['auth.link_failed auth/email-already-in-use']);
  });

  it('keeps the account when only the verification email fails', async () => {
    const port = portOf({
      sendVerification: () => Promise.reject(new Error('offline')),
    });
    const result = await linkEmailAccount(port, 'a@b.c', 'correct horse', report);
    expect(result).toEqual({ status: 'linked' });
    expect(reports).toEqual(['auth.verification_failed auth.unknown']);
  });
});

describe('linkGoogleAccount', () => {
  const portOf = (code?: string): AccountPort & { calls: string[] } => {
    const calls: string[] = [];
    return {
      calls,
      linkEmail: () => Promise.resolve(),
      sendVerification: () => {
        calls.push('verify');
        return Promise.resolve();
      },
      linkGoogle: () => {
        calls.push('link google');
        return code === undefined
          ? Promise.resolve()
          : Promise.reject(Object.assign(new Error('a@b.c'), { code }));
      },
      linkApple: () => {
        calls.push('link apple');
        return code === undefined
          ? Promise.resolve()
          : Promise.reject(Object.assign(new Error('a@b.c'), { code }));
      },
    };
  };
  const reports: string[] = [];
  const report = (event: string, code: string): void => {
    reports.push(`${event} ${code}`);
  };
  beforeEach(() => {
    reports.length = 0;
  });

  it('links the Google account and sends no verification email', async () => {
    const port = portOf();
    expect(await linkGoogleAccount(port, report)).toEqual({ status: 'linked' });
    expect(port.calls).toEqual(['link google']);
    expect(reports).toEqual([]);
  });

  it('sends a Google account that already has an account to sign in instead', async () => {
    const port = portOf('auth/credential-already-in-use');
    expect(await linkGoogleAccount(port, report)).toEqual({
      status: 'failed',
      failure: 'merge_google',
    });
    expect(reports).toEqual(['auth.link_failed auth/credential-already-in-use']);
  });

  it('says nothing and reports nothing when the person closes the Google sheet', async () => {
    expect(await linkGoogleAccount(portOf(GOOGLE_CANCELLED), report)).toEqual({
      status: 'failed',
      failure: 'cancelled',
    });
    expect(reports).toEqual([]);
  });

  it('reports any other failure by code only', async () => {
    expect(await linkGoogleAccount(portOf('auth/google-unavailable'), report)).toEqual({
      status: 'failed',
      failure: 'google_unavailable',
    });
    expect(await linkGoogleAccount(portOf('auth/network-request-failed'), report)).toEqual({
      status: 'failed',
      failure: 'offline',
    });
    expect(reports).toEqual([
      'auth.link_failed auth/google-unavailable',
      'auth.link_failed auth/network-request-failed',
    ]);
    expect(reports.join(' ')).not.toContain('a@b.c');
  });
});

describe('accountMethod', () => {
  it('is null for a guest, who has no sign-in method', () => {
    expect(accountMethod([])).toBeNull();
  });

  it('prefers the password, then Google, then anything else', () => {
    expect(accountMethod(['password'])).toBe('password');
    expect(accountMethod(['google.com', 'password'])).toBe('password');
    expect(accountMethod(['google.com'])).toBe('google');
    expect(accountMethod(['apple.com'])).toBe('apple');
    expect(accountMethod(['apple.com', 'google.com'])).toBe('google');
    expect(accountMethod(['apple.com', 'password'])).toBe('password');
    expect(accountMethod(['facebook.com'])).toBe('other');
  });
});

describe('isCancelled', () => {
  it('is true for a closed Google sheet, a closed Apple sheet or a closed browser tab', () => {
    expect(isCancelled('auth/google-cancelled')).toBe(true);
    expect(isCancelled('auth/apple-cancelled')).toBe(true);
    expect(isCancelled('auth/web-context-canceled')).toBe(true);
  });

  it('is false for every real failure', () => {
    expect(isCancelled('auth/network-request-failed')).toBe(false);
    expect(isCancelled('auth.unknown')).toBe(false);
  });
});

describe('linkAppleAccount', () => {
  const portOf = (code?: string): AccountPort & { calls: string[] } => {
    const calls: string[] = [];
    const fail = (): Promise<void> =>
      code === undefined
        ? Promise.resolve()
        : Promise.reject(Object.assign(new Error('a@b.c'), { code }));
    return {
      calls,
      linkEmail: () => Promise.resolve(),
      sendVerification: () => Promise.resolve(),
      linkGoogle: () => Promise.resolve(),
      linkApple: () => {
        calls.push('link apple');
        return fail();
      },
    };
  };
  const reports: string[] = [];
  const report = (event: string, code: string): void => {
    reports.push(`${event} ${code}`);
  };
  beforeEach(() => {
    reports.length = 0;
  });

  it('links the Apple ID and reports nothing', async () => {
    const port = portOf();
    expect(await linkAppleAccount(port, report)).toEqual({ status: 'linked' });
    expect(port.calls).toEqual(['link apple']);
    expect(reports).toEqual([]);
  });

  it('sends an Apple ID that already has an account to sign in instead', async () => {
    expect(await linkAppleAccount(portOf('auth/credential-already-in-use'), report)).toEqual({
      status: 'failed',
      failure: 'merge_apple',
    });
    expect(reports).toEqual(['auth.link_failed auth/credential-already-in-use']);
  });

  it('says nothing and reports nothing when the person closes the Apple sheet or browser tab', async () => {
    for (const code of ['auth/apple-cancelled', 'auth/web-context-canceled']) {
      expect(await linkAppleAccount(portOf(code), report)).toEqual({
        status: 'failed',
        failure: 'cancelled',
      });
    }
    expect(reports).toEqual([]);
  });

  it('reports any other failure by code only', async () => {
    expect(await linkAppleAccount(portOf('auth/network-request-failed'), report)).toEqual({
      status: 'failed',
      failure: 'offline',
    });
    expect(reports).toEqual(['auth.link_failed auth/network-request-failed']);
    expect(reports.join(' ')).not.toContain('a@b.c');
  });
});

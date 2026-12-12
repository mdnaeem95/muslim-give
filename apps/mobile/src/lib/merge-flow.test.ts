import {
  cancelMerge,
  chooseMerge,
  mergeFailureKey,
  retireGuest,
  startMerge,
  type MergeDeps,
  type SideCounts,
} from './merge-flow';

const phone: SideCounts = { donations: 5, recurringRules: 0, eidPlans: 0, receipts: 0 };
const account: SideCounts = { donations: 42, recurringRules: 1, eidPlans: 0, receipts: 3 };

interface Harness {
  readonly deps: MergeDeps<string>;
  readonly calls: string[];
  readonly reports: string[];
}

function harness(options: {
  readonly stage?: Awaited<ReturnType<MergeDeps<string>['stage']>>;
  readonly apply?: boolean;
  readonly signOut?: () => Promise<void>;
  readonly signInAnonymously?: () => Promise<string>;
  readonly duplicates?: number;
  readonly deleteGuest?: () => Promise<void>;
}): Harness {
  const calls: string[] = [];
  const reports: string[] = [];
  const deps: MergeDeps<string> = {
    stage: () => {
      calls.push('stage');
      return Promise.resolve(options.stage ?? { status: 'ok', staged: 'staged-records' });
    },
    begin: () => {
      calls.push('begin');
    },
    phoneCounts: () => phone,
    accountCounts: (staged) => {
      calls.push(`accountCounts:${staged}`);
      return account;
    },
    apply: (choice, staged) => {
      calls.push(`apply:${choice}:${staged}`);
      return options.apply ?? true;
    },
    duplicateGroups: () => options.duplicates ?? 0,
    requeueAll: () => {
      calls.push('requeueAll');
    },
    signOut: () => {
      calls.push('signOut');
      return (options.signOut ?? (() => Promise.resolve()))();
    },
    signInAnonymously: () => {
      calls.push('signInAnonymously');
      return (options.signInAnonymously ?? (() => Promise.resolve('new-guest')))();
    },
    adopt: (uid) => {
      calls.push(`adopt:${uid}`);
    },
    resumeSync: () => {
      calls.push('resume');
    },
    deleteGuest: (token) => {
      calls.push(`deleteGuest:${token}`);
      return (options.deleteGuest ?? (() => Promise.resolve()))();
    },
    report: (event, code) => {
      reports.push(`${event}:${code}`);
    },
  };
  return { deps, calls, reports };
}

describe('startMerge', () => {
  it('forgets the pull positions, stages the account and returns both counts', async () => {
    const { deps, calls } = harness({});
    expect(await startMerge(deps)).toEqual({
      status: 'ready',
      staged: 'staged-records',
      phone,
      account,
    });
    expect(calls).toEqual(['begin', 'stage', 'accountCounts:staged-records']);
  });

  it('reports a failed read as offline', async () => {
    const { deps, reports } = harness({ stage: { status: 'transient', code: 'unavailable' } });
    expect(await startMerge(deps)).toEqual({ status: 'failed', failure: 'offline' });
    expect(reports).toEqual(['merge.stage_failed:unavailable']);
  });
});

describe('chooseMerge', () => {
  it('applies the choice, then adopts the account and resumes sync, in that order', () => {
    const { deps, calls } = harness({ duplicates: 2 });
    expect(chooseMerge(deps, 'combine', 'staged-records', 'acct', 'guest-token')).toEqual({
      status: 'done',
      duplicateGroups: 2,
    });
    expect(calls).toEqual([
      'apply:combine:staged-records',
      'adopt:acct',
      'resume',
      'deleteGuest:guest-token',
    ]);
  });

  it('keeps the person on the screen when the choice could not be applied', () => {
    const { deps, calls, reports } = harness({ apply: false });
    expect(chooseMerge(deps, 'keep_phone', 'staged-records', 'acct', 'guest-token')).toEqual({
      status: 'failed',
      failure: 'merge_failed',
    });
    expect(calls).toEqual(['apply:keep_phone:staged-records']);
    expect(reports).toEqual(['merge.apply_failed:merge.failed']);
  });
});

describe('cancelMerge', () => {
  it('signs out, signs in as a new guest, queues every record and adopts the guest', async () => {
    const { deps, calls } = harness({});
    expect(await cancelMerge(deps, 'guest-token')).toEqual({ status: 'cancelled' });
    expect(calls).toEqual([
      'signOut',
      'signInAnonymously',
      'requeueAll',
      'adopt:new-guest',
      'resume',
      'deleteGuest:guest-token',
    ]);
  });

  it('can be tried again when the new guest cannot be created', async () => {
    const offline = Object.assign(new Error('x@y.z'), { code: 'auth/network-request-failed' });
    const { deps, calls, reports } = harness({ signInAnonymously: () => Promise.reject(offline) });
    expect(await cancelMerge(deps, 'guest-token')).toEqual({
      status: 'failed',
      failure: 'cancel_failed',
    });
    expect(calls).toEqual(['signOut', 'signInAnonymously']);
    expect(reports).toEqual(['merge.cancel_failed:auth/network-request-failed']);
  });

  it('reports a failed sign-out by code only', async () => {
    const { deps, reports } = harness({ signOut: () => Promise.reject(new Error('secret')) });
    expect((await cancelMerge(deps, 'guest-token')).status).toBe('failed');
    expect(reports).toEqual(['merge.cancel_failed:auth.unknown']);
  });
});

describe('mergeFailureKey', () => {
  it('has copy for every failure', () => {
    for (const failure of ['offline', 'merge_failed', 'cancel_failed'] as const) {
      expect(mergeFailureKey(failure)).not.toBe('');
    }
  });
});

describe('retireGuest', () => {
  it('does nothing without a token', async () => {
    const { deps, calls } = harness({});
    await retireGuest(deps, null);
    expect(calls).toEqual([]);
  });

  it('reports a failed deletion by code and does not throw', async () => {
    const forbidden = Object.assign(new Error('x@y.z'), { code: 'functions/http-403' });
    const { deps, reports } = harness({ deleteGuest: () => Promise.reject(forbidden) });
    await retireGuest(deps, 'guest-token');
    expect(reports).toEqual(['merge.guest_delete_failed:functions/http-403']);
  });
});

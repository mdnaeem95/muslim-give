import type { RemovalJob, UploadJob } from '@muslim-give/local-db';
import {
  FIRST_RETRY_MS,
  LONGEST_RETRY_MS,
  NETWORK_CODE,
  PASS_LIMIT,
  REJECTION_CHECK_MS,
  REJECTION_REASONS,
  REJECTION_RETRY_MS,
  REMOVAL_RETRY_MS,
  firestoreCode,
  nativePath,
  newRejectionWatch,
  processReceiptQueue,
  soonest,
  storageCode,
  uploadRetryMs,
  type ReceiptQueueDeps,
  type ReceiptRejection,
  type RejectionWatch,
  type RetryTimes,
} from './receipt-upload';

const job = (id: string, attempts = 0): UploadJob => ({
  id,
  localPath: `file:///r/${id}.pdf`,
  mimeType: 'application/pdf',
  attempts,
});

interface Harness {
  readonly deps: ReceiptQueueDeps;
  readonly log: string[];
  readonly clock: { now: number };
  /** Starts as already checked, so a test only sees the file queue unless it asks otherwise. */
  readonly watch: RejectionWatch;
}

function harness(
  config: {
    uploads?: UploadJob[];
    removals?: RemovalJob[];
    upload?: (job: UploadJob) => Promise<void>;
    removeCloud?: (id: string) => Promise<void>;
    discard?: (path: string) => void;
    rejections?: () => Promise<readonly ReceiptRejection[]>;
  } = {},
): Harness {
  const log: string[] = [];
  const clock = { now: 1_000_000 };
  const deps: ReceiptQueueDeps = {
    uploadJobs: (limit) => {
      log.push(`list-uploads ${String(limit)}`);
      return config.uploads ?? [];
    },
    removalJobs: (limit) => {
      log.push(`list-removals ${String(limit)}`);
      return config.removals ?? [];
    },
    upload:
      config.upload ??
      ((j) => {
        log.push(`upload ${j.id}`);
        return Promise.resolve();
      }),
    removeCloud:
      config.removeCloud ??
      ((id) => {
        log.push(`remove-cloud ${id}`);
        return Promise.resolve();
      }),
    markUploading: (id) => log.push(`uploading ${id}`),
    markUploaded: (id) => log.push(`uploaded ${id}`),
    markFailed: (id, code) => log.push(`failed ${id} ${code}`),
    markRemovalDone: (id) => log.push(`removal-done ${id}`),
    rejections:
      config.rejections ??
      (() => {
        log.push('read-rejections');
        return Promise.resolve([]);
      }),
    markRejected: (id, reason) => log.push(`rejected ${id} ${reason}`),
    discard:
      config.discard ??
      ((path) => {
        log.push(`discard ${path}`);
      }),
    nowMs: () => clock.now,
    random: () => 1,
    report: (event, code) => log.push(`report ${event} ${code}`),
  };
  return { deps, log, clock, watch: { checked: true, checkAt: null } };
}

/** What the native Storage package raises: an Error that also carries a `storage/` code. */
const storageError = (code: string): Error => Object.assign(new Error('native failure'), { code });

const rejects = (code: string) => (): Promise<void> => Promise.reject(storageError(code));

describe('uploadRetryMs (spec 8.3)', () => {
  it('doubles from five seconds and stops growing at an hour', () => {
    expect(uploadRetryMs(1, 1)).toBe(FIRST_RETRY_MS);
    expect(uploadRetryMs(2, 1)).toBe(FIRST_RETRY_MS * 2);
    expect(uploadRetryMs(3, 1)).toBe(FIRST_RETRY_MS * 4);
    expect(uploadRetryMs(40, 1)).toBe(LONGEST_RETRY_MS);
  });

  it('spreads phones apart by up to half the wait, and treats zero tries as one', () => {
    expect(uploadRetryMs(1, 0)).toBe(FIRST_RETRY_MS / 2);
    expect(uploadRetryMs(0, 1)).toBe(FIRST_RETRY_MS);
  });
});

describe('storageCode', () => {
  it('keeps a Storage code and hides everything else', () => {
    expect(storageCode({ code: 'storage/unauthorized', message: 'users/abc/receipts/x' })).toBe(
      'storage/unauthorized',
    );
    expect(storageCode({ code: 'auth/network-request-failed' })).toBe('storage/unknown');
    expect(storageCode({ code: 7 })).toBe('storage/unknown');
    expect(storageCode(new Error('path /private/x'))).toBe('storage/unknown');
    expect(storageCode(null)).toBe('storage/unknown');
    expect(storageCode('boom')).toBe('storage/unknown');
  });
});

describe('nativePath', () => {
  it('drops file:// and URL escapes, and leaves a plain path alone', () => {
    expect(nativePath('file:///var/mobile/My%20Docs/receipts/a.pdf')).toBe(
      '/var/mobile/My Docs/receipts/a.pdf',
    );
    expect(nativePath('/data/user/0/app/files/a.pdf')).toBe('/data/user/0/app/files/a.pdf');
  });
});

describe('soonest', () => {
  it('takes the smaller wait, and the one that exists', () => {
    expect(soonest(5, 9)).toBe(5);
    expect(soonest(9, 5)).toBe(5);
    expect(soonest(null, 4)).toBe(4);
    expect(soonest(4, null)).toBe(4);
    expect(soonest(null, null)).toBeNull();
  });
});

describe('processReceiptQueue: uploads', () => {
  it('uploads each waiting receipt and marks it, asking for at most one pass of files', async () => {
    const h = harness({ uploads: [job('a'), job('b')] });
    const wait = await processReceiptQueue(h.deps, new Map(), h.watch);
    expect(wait).toBe(REJECTION_CHECK_MS);
    expect(h.log).toEqual([
      `list-removals ${String(PASS_LIMIT)}`,
      `list-uploads ${String(PASS_LIMIT)}`,
      'uploading a',
      'upload a',
      'uploaded a',
      'uploading b',
      'upload b',
      'uploaded b',
    ]);
  });

  it('counts a failure by code only, waits, and carries on with the next receipt', async () => {
    const h = harness({
      uploads: [job('a', 2), job('b')],
      upload: (j) => (j.id === 'a' ? rejects('storage/unauthorized')() : Promise.resolve()),
    });
    const waiting: RetryTimes = new Map();
    const wait = await processReceiptQueue(h.deps, waiting, h.watch);
    expect(h.log).toContain('failed a storage/unauthorized');
    expect(h.log).toContain('report receipt.upload_failed storage/unauthorized');
    expect(h.log).toContain('uploaded b');
    expect(wait).toBe(uploadRetryMs(3, 1));
    expect(waiting.get('a')).toBe(h.clock.now + uploadRetryMs(3, 1));
  });

  it('skips a receipt that is still waiting, and tries it once its wait is over', async () => {
    const h = harness({ uploads: [job('a')] });
    const waiting: RetryTimes = new Map([['a', h.clock.now + 4_000]]);
    expect(await processReceiptQueue(h.deps, waiting, h.watch)).toBe(4_000);
    expect(h.log).not.toContain('upload a');
    h.clock.now += 4_001;
    expect(await processReceiptQueue(h.deps, waiting, h.watch)).toBe(REJECTION_CHECK_MS);
    expect(h.log).toContain('uploaded a');
    expect(waiting.size).toBe(0);
  });

  it('stops the pass at once when there is no connection', async () => {
    const h = harness({
      uploads: [job('a'), job('b')],
      upload: rejects(NETWORK_CODE),
    });
    const wait = await processReceiptQueue(h.deps, new Map(), h.watch);
    expect(h.log.filter((line) => line.startsWith('uploading'))).toEqual(['uploading a']);
    expect(wait).toBe(uploadRetryMs(1, 1));
  });

  it('hides the message of an unexpected error', async () => {
    const h = harness({
      uploads: [job('a')],
      upload: () => Promise.reject(new Error('could not read /private/var/receipts/a.pdf')),
    });
    await processReceiptQueue(h.deps, new Map(), h.watch);
    expect(h.log).toContain('failed a storage/unknown');
    expect(h.log.join('\n')).not.toContain('/private');
  });
});

describe('processReceiptQueue: removals (R-RCP-07)', () => {
  it('deletes the cloud copy and the phone file, then marks the removal done', async () => {
    const h = harness({
      removals: [
        { id: 'x', localPath: 'file:///r/x.pdf' },
        { id: 'y', localPath: null },
      ],
    });
    expect(await processReceiptQueue(h.deps, new Map(), h.watch)).toBeNull();
    expect(h.log).toEqual([
      `list-removals ${String(PASS_LIMIT)}`,
      'remove-cloud x',
      'discard file:///r/x.pdf',
      'removal-done x',
      'remove-cloud y',
      'removal-done y',
      `list-uploads ${String(PASS_LIMIT)}`,
    ]);
  });

  it('keeps a removal that failed, reports its code and tries again after a pause', async () => {
    let tries = 0;
    const h = harness({
      removals: [{ id: 'x', localPath: 'file:///r/x.pdf' }],
      removeCloud: () => {
        tries += 1;
        return Promise.reject(storageError('storage/unauthorized'));
      },
    });
    const waiting: RetryTimes = new Map();
    expect(await processReceiptQueue(h.deps, waiting, h.watch)).toBe(REMOVAL_RETRY_MS);
    expect(h.log).toContain('report receipt.removal_failed storage/unauthorized');
    expect(h.log).not.toContain('removal-done x');
    expect(h.log).not.toContain('discard file:///r/x.pdf');
    expect(await processReceiptQueue(h.deps, waiting, h.watch)).toBe(REMOVAL_RETRY_MS);
    expect(
      h.log.filter((line) => line === 'report receipt.removal_failed storage/unauthorized'),
    ).toHaveLength(1);
    h.clock.now += REMOVAL_RETRY_MS + 1;
    await processReceiptQueue(h.deps, waiting, h.watch);
    expect(tries).toBe(2);
  });

  it('keeps a removal whose phone file cannot be deleted, so it is tried again', async () => {
    const h = harness({
      removals: [{ id: 'x', localPath: 'file:///r/x.pdf' }],
      discard: () => {
        throw new Error('busy');
      },
    });
    expect(await processReceiptQueue(h.deps, new Map(), h.watch)).toBe(REMOVAL_RETRY_MS);
    expect(h.log).not.toContain('removal-done x');
  });

  it('forgets the wait for a removal once it succeeds', async () => {
    const h = harness({ removals: [{ id: 'x', localPath: null }] });
    const waiting: RetryTimes = new Map([['remove:x', h.clock.now - 1]]);
    expect(await processReceiptQueue(h.deps, waiting, h.watch)).toBeNull();
    expect(waiting.size).toBe(0);
  });
});

describe('firestoreCode', () => {
  it('keeps a Firestore code and hides everything else', () => {
    expect(firestoreCode({ code: 'firestore/permission-denied', message: 'users/abc' })).toBe(
      'firestore/permission-denied',
    );
    expect(firestoreCode({ code: 'storage/unauthorized' })).toBe('firestore/unknown');
    expect(firestoreCode({ code: 7 })).toBe('firestore/unknown');
    expect(firestoreCode(new Error('path /private/x'))).toBe('firestore/unknown');
    expect(firestoreCode(null)).toBe('firestore/unknown');
  });
});

describe('processReceiptQueue: files the server refused (spec 10.11)', () => {
  const refused = (id: string, reason: string): ReceiptRejection => ({ id, reason });

  it('reads the refusals the first time it runs, marks each, and does not read again', async () => {
    const h = harness({
      rejections: () => Promise.resolve([refused('a', 'over_quota'), refused('b', 'too_big')]),
    });
    const watch = newRejectionWatch();
    expect(await processReceiptQueue(h.deps, new Map(), watch)).toBeNull();
    expect(h.log.filter((line) => line.startsWith('rejected'))).toEqual([
      'rejected a over_quota',
      'rejected b too_big',
    ]);
    expect(watch).toEqual({ checked: true, checkAt: null });
    h.log.length = 0;
    await processReceiptQueue(h.deps, new Map(), watch);
    expect(h.log.some((line) => line.startsWith('rejected'))).toBe(false);
  });

  it('knows every reason the server records, and ignores any other', async () => {
    const h = harness({
      rejections: () =>
        Promise.resolve([
          ...REJECTION_REASONS.map((reason) => refused(`r-${reason}`, reason)),
          refused('x', 'something_new'),
          refused('y', ''),
        ]),
    });
    await processReceiptQueue(h.deps, new Map(), newRejectionWatch());
    expect(h.log.filter((line) => line.startsWith('rejected'))).toHaveLength(4);
    expect(h.log.join('\n')).not.toContain('something_new');
  });

  it('looks again half a minute after an upload, and not before', async () => {
    const uploads = [job('a')];
    const h = harness({ uploads });
    const watch: RejectionWatch = { checked: true, checkAt: null };
    expect(await processReceiptQueue(h.deps, new Map(), watch)).toBe(REJECTION_CHECK_MS);
    expect(watch.checkAt).toBe(h.clock.now + REJECTION_CHECK_MS);
    uploads.length = 0;
    expect(h.log).not.toContain('read-rejections');
    h.clock.now += REJECTION_CHECK_MS - 1;
    expect(await processReceiptQueue(h.deps, new Map(), watch)).toBe(1);
    expect(h.log).not.toContain('read-rejections');
    h.clock.now += 1;
    expect(await processReceiptQueue(h.deps, new Map(), watch)).toBeNull();
    expect(h.log).toContain('read-rejections');
    expect(watch.checkAt).toBeNull();
  });

  it('keeps going after a failed read, reports its code only, and tries again in a minute', async () => {
    let reads = 0;
    const h = harness({
      rejections: () => {
        reads += 1;
        return reads === 1
          ? Promise.reject(Object.assign(new Error('users/abc'), { code: 'firestore/unavailable' }))
          : Promise.resolve([refused('a', 'over_quota')]);
      },
    });
    const watch = newRejectionWatch();
    expect(await processReceiptQueue(h.deps, new Map(), watch)).toBe(REJECTION_RETRY_MS);
    expect(h.log).toContain('report receipt.rejections_failed firestore/unavailable');
    expect(h.log.join('\n')).not.toContain('users/abc');
    expect(watch.checked).toBe(false);
    h.clock.now += REJECTION_RETRY_MS;
    expect(await processReceiptQueue(h.deps, new Map(), watch)).toBeNull();
    expect(h.log).toContain('rejected a over_quota');
    expect(watch.checked).toBe(true);
  });

  it('combines the wait for a refusal check with the wait for a failed receipt', async () => {
    const h = harness({
      uploads: [job('a', 0), job('b')],
      upload: (j) => (j.id === 'a' ? rejects('storage/unauthorized')() : Promise.resolve()),
    });
    expect(await processReceiptQueue(h.deps, new Map(), newRejectionWatch())).toBe(
      uploadRetryMs(1, 1),
    );
  });
});

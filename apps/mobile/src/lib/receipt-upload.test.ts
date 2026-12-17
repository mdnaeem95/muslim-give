import type { RemovalJob, UploadJob } from '@muslim-give/local-db';
import {
  FIRST_RETRY_MS,
  LONGEST_RETRY_MS,
  NETWORK_CODE,
  PASS_LIMIT,
  REMOVAL_RETRY_MS,
  nativePath,
  processReceiptQueue,
  soonest,
  storageCode,
  uploadRetryMs,
  type ReceiptQueueDeps,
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
}

function harness(
  config: {
    uploads?: UploadJob[];
    removals?: RemovalJob[];
    upload?: (job: UploadJob) => Promise<void>;
    removeCloud?: (id: string) => Promise<void>;
    discard?: (path: string) => void;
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
    discard:
      config.discard ??
      ((path) => {
        log.push(`discard ${path}`);
      }),
    nowMs: () => clock.now,
    random: () => 1,
    report: (event, code) => log.push(`report ${event} ${code}`),
  };
  return { deps, log, clock };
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
    const wait = await processReceiptQueue(h.deps, new Map());
    expect(wait).toBeNull();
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
    const wait = await processReceiptQueue(h.deps, waiting);
    expect(h.log).toContain('failed a storage/unauthorized');
    expect(h.log).toContain('report receipt.upload_failed storage/unauthorized');
    expect(h.log).toContain('uploaded b');
    expect(wait).toBe(uploadRetryMs(3, 1));
    expect(waiting.get('a')).toBe(h.clock.now + uploadRetryMs(3, 1));
  });

  it('skips a receipt that is still waiting, and tries it once its wait is over', async () => {
    const h = harness({ uploads: [job('a')] });
    const waiting: RetryTimes = new Map([['a', h.clock.now + 4_000]]);
    expect(await processReceiptQueue(h.deps, waiting)).toBe(4_000);
    expect(h.log).not.toContain('upload a');
    h.clock.now += 4_001;
    expect(await processReceiptQueue(h.deps, waiting)).toBeNull();
    expect(h.log).toContain('uploaded a');
    expect(waiting.size).toBe(0);
  });

  it('stops the pass at once when there is no connection', async () => {
    const h = harness({
      uploads: [job('a'), job('b')],
      upload: rejects(NETWORK_CODE),
    });
    const wait = await processReceiptQueue(h.deps, new Map());
    expect(h.log.filter((line) => line.startsWith('uploading'))).toEqual(['uploading a']);
    expect(wait).toBe(uploadRetryMs(1, 1));
  });

  it('hides the message of an unexpected error', async () => {
    const h = harness({
      uploads: [job('a')],
      upload: () => Promise.reject(new Error('could not read /private/var/receipts/a.pdf')),
    });
    await processReceiptQueue(h.deps, new Map());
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
    expect(await processReceiptQueue(h.deps, new Map())).toBeNull();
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
    expect(await processReceiptQueue(h.deps, waiting)).toBe(REMOVAL_RETRY_MS);
    expect(h.log).toContain('report receipt.removal_failed storage/unauthorized');
    expect(h.log).not.toContain('removal-done x');
    expect(h.log).not.toContain('discard file:///r/x.pdf');
    expect(await processReceiptQueue(h.deps, waiting)).toBe(REMOVAL_RETRY_MS);
    expect(
      h.log.filter((line) => line === 'report receipt.removal_failed storage/unauthorized'),
    ).toHaveLength(1);
    h.clock.now += REMOVAL_RETRY_MS + 1;
    await processReceiptQueue(h.deps, waiting);
    expect(tries).toBe(2);
  });

  it('keeps a removal whose phone file cannot be deleted, so it is tried again', async () => {
    const h = harness({
      removals: [{ id: 'x', localPath: 'file:///r/x.pdf' }],
      discard: () => {
        throw new Error('busy');
      },
    });
    expect(await processReceiptQueue(h.deps, new Map())).toBe(REMOVAL_RETRY_MS);
    expect(h.log).not.toContain('removal-done x');
  });

  it('forgets the wait for a removal once it succeeds', async () => {
    const h = harness({ removals: [{ id: 'x', localPath: null }] });
    const waiting: RetryTimes = new Map([['remove:x', h.clock.now - 1]]);
    expect(await processReceiptQueue(h.deps, waiting)).toBeNull();
    expect(waiting.size).toBe(0);
  });
});

import { NETWORK_CODE } from './receipt-upload';
import { downloadReceipt, type DownloadDeps, type ReceiptToFetch } from './receipt-download';

const receipt: ReceiptToFetch = { id: 'r1', mimeType: 'application/pdf', sha256: 'a'.repeat(64) };

const storageError = (code: string): Error => Object.assign(new Error('native failure'), { code });

function harness(over: Partial<DownloadDeps> = {}): { deps: DownloadDeps; log: string[] } {
  const log: string[] = [];
  const deps: DownloadDeps = {
    fetch: (id, name) => {
      log.push(`fetch ${id} ${name}`);
      return Promise.resolve(`file:///private/receipts/${name}`);
    },
    sha256: () => Promise.resolve('a'.repeat(64)),
    discard: (path) => log.push(`discard ${path}`),
    save: (id, path) => log.push(`save ${id} ${path}`),
    report: (event, code) => log.push(`report ${event} ${code}`),
    ...over,
  };
  return { deps, log };
}

describe('downloadReceipt (R-RCP-06)', () => {
  it('downloads under the receipt ID, checks the hash and records the file', async () => {
    const h = harness();
    expect(await downloadReceipt(h.deps, receipt)).toEqual({
      ok: true,
      path: 'file:///private/receipts/r1.pdf',
    });
    expect(h.log).toEqual(['fetch r1 r1.pdf', 'save r1 file:///private/receipts/r1.pdf']);
  });

  it('names a photo .jpg, and refuses a type the app never stores, without downloading', async () => {
    const photo = harness();
    await downloadReceipt(photo.deps, { ...receipt, mimeType: 'image/jpeg' });
    expect(photo.log[0]).toBe('fetch r1 r1.jpg');
    const odd = harness();
    expect(await downloadReceipt(odd.deps, { ...receipt, mimeType: 'application/zip' })).toEqual({
      ok: false,
      failure: 'failed',
    });
    expect(odd.log).toEqual([]);
  });

  it.each([
    [NETWORK_CODE, 'offline'],
    ['storage/object-not-found', 'unavailable'],
    ['storage/unauthorized', 'failed'],
  ] as const)('says %s is "%s", reports the code, and records nothing', async (code, failure) => {
    const h = harness({ fetch: () => Promise.reject(storageError(code)) });
    expect(await downloadReceipt(h.deps, receipt)).toEqual({ ok: false, failure });
    expect(h.log).toEqual([`report receipt.download_failed ${code}`]);
  });

  it('hides an unexpected error behind a fixed code', async () => {
    const h = harness({ fetch: () => Promise.reject(new Error('no space at /private/x')) });
    expect(await downloadReceipt(h.deps, receipt)).toEqual({ ok: false, failure: 'failed' });
    expect(h.log.join('\n')).not.toContain('/private');
    expect(h.log).toEqual(['report receipt.download_failed storage/unknown']);
  });

  it('deletes and refuses a file that does not match the record', async () => {
    const h = harness({ sha256: () => Promise.resolve('b'.repeat(64)) });
    expect(await downloadReceipt(h.deps, receipt)).toEqual({ ok: false, failure: 'corrupt' });
    expect(h.log).toEqual([
      'fetch r1 r1.pdf',
      'discard file:///private/receipts/r1.pdf',
      'report receipt.download_failed receipt.hash_mismatch',
    ]);
  });

  it('fails without recording when the downloaded file cannot be read or saved', async () => {
    const unreadable = harness({ sha256: () => Promise.reject(new Error('io')) });
    expect(await downloadReceipt(unreadable.deps, receipt)).toEqual({
      ok: false,
      failure: 'failed',
    });
    expect(unreadable.log).toEqual([
      'fetch r1 r1.pdf',
      'report receipt.download_failed receipt.unreadable',
    ]);
    const unsaved = harness({
      save: () => {
        throw new Error('db');
      },
    });
    expect((await downloadReceipt(unsaved.deps, receipt)).ok).toBe(false);
  });
});

import { err, ok } from '@muslim-give/domain';
import type { NewReceipt } from '@muslim-give/local-db';
import {
  attachReceipt,
  classifyReceipt,
  extensionForMime,
  jpegName,
  receiptFileName,
  type IntakeDeps,
  type PickedFile,
} from './receipt-intake';

const TEN_MB = 10 * 1024 * 1024;

interface Harness {
  readonly deps: IntakeDeps;
  readonly saved: NewReceipt[];
  readonly stored: string[];
  readonly discarded: string[];
  readonly reports: string[];
  readonly processed: string[];
}

function harness(overrides: Partial<IntakeDeps> = {}, count = 0): Harness {
  const saved: NewReceipt[] = [];
  const stored: string[] = [];
  const discarded: string[] = [];
  const reports: string[] = [];
  const processed: string[] = [];
  const deps: IntakeDeps = {
    attachedCount: () => count,
    newId: () => 'r-1',
    processImage: (uri) => {
      processed.push(uri);
      return Promise.resolve({
        uri: `${uri}.small.jpg`,
        width: 1600,
        height: 900,
        sizeBytes: 4000,
      });
    },
    fileSize: () => 5000,
    sha256: () => Promise.resolve('c'.repeat(64)),
    store: (uri, id, extension) => {
      const path = `file:///private/receipts/${id}.${extension}`;
      stored.push(`${uri} -> ${path}`);
      return Promise.resolve(path);
    },
    discard: (path) => {
      discarded.push(path);
    },
    add: (receipt) => {
      saved.push(receipt);
      return ok(undefined);
    },
    report: (code) => {
      reports.push(code);
    },
    ...overrides,
  };
  return { deps, saved, stored, discarded, reports, processed };
}

const pick = (name: string): PickedFile => ({ donationId: 'd1', uri: 'file:///tmp/pick', name });

describe('classifyReceipt (R-RCP-01)', () => {
  it('accepts every listed type, whatever its letter case', () => {
    for (const name of [
      'a.jpg',
      'a.JPEG',
      'a.png',
      'a.heic',
      'a.HEIF',
      'a.webp',
      'a.pdf',
      'a.eml',
      'a.msg',
      'a.doc',
      'a.docx',
    ]) {
      expect(classifyReceipt(name)).not.toBeNull();
    }
    expect(classifyReceipt('scan.PDF')).toEqual({
      extension: 'pdf',
      mimeType: 'application/pdf',
      image: false,
    });
    expect(classifyReceipt('photo.heic')?.image).toBe(true);
  });

  it('refuses anything else, and names with no extension', () => {
    expect(classifyReceipt('virus.exe')).toBeNull();
    expect(classifyReceipt('notes.txt')).toBeNull();
    expect(classifyReceipt('receipt')).toBeNull();
    expect(classifyReceipt('archive.pdf.zip')).toBeNull();
  });
});

describe('extensionForMime', () => {
  it('gives each accepted type its first extension, and nothing for another type', () => {
    expect(extensionForMime('image/jpeg')).toBe('jpg');
    expect(extensionForMime('application/pdf')).toBe('pdf');
    expect(extensionForMime('application/msword')).toBe('doc');
    expect(extensionForMime('application/zip')).toBeNull();
  });
});

describe('receiptFileName (spec 7.3)', () => {
  it('drops folders and unsafe characters', () => {
    expect(receiptFileName('/var/mobile/tmp/My Receipt.pdf')).toBe('My Receipt.pdf');
    expect(receiptFileName('C:\\docs\\a.pdf')).toBe('a.pdf');
    expect(receiptFileName('a<b>c:d"e|f?g*.pdf')).toBe('abcdefg.pdf');
    expect(receiptFileName('line\nbreak\u0000.pdf')).toBe('linebreak.pdf');
    expect(receiptFileName('x\u007F.pdf')).toBe('x.pdf');
  });

  it('falls back to a plain name when nothing is left', () => {
    expect(receiptFileName('')).toBe('receipt');
    expect(receiptFileName('   ')).toBe('receipt');
    expect(receiptFileName('.')).toBe('receipt');
    expect(receiptFileName('folder/')).toBe('receipt');
  });

  it('keeps names of 100 characters or fewer as they are', () => {
    const name = `${'a'.repeat(96)}.pdf`;
    expect(receiptFileName(name)).toBe(name);
  });

  it('shortens a long name to 100 characters and keeps its extension', () => {
    const short = receiptFileName(`${'a'.repeat(300)}.pdf`);
    expect(short).toHaveLength(100);
    expect(short.endsWith('.pdf')).toBe(true);
  });

  it('shortens a long name with no extension, or a very long "extension", without keeping it', () => {
    expect(receiptFileName('b'.repeat(300))).toBe('b'.repeat(100));
    const odd = receiptFileName(`${'c'.repeat(200)}.${'d'.repeat(50)}`);
    expect(odd).toHaveLength(100);
    expect(odd.endsWith('d')).toBe(false);
  });
});

describe('jpegName', () => {
  it('swaps the extension for .jpg', () => {
    expect(jpegName('photo.HEIC')).toBe('photo.jpg');
    expect(jpegName('IMG.2027.png')).toBe('IMG.2027.jpg');
  });

  it('adds .jpg to a name with no extension and to a name that is only an extension', () => {
    expect(jpegName('photo')).toBe('photo.jpg');
    expect(jpegName('.png')).toBe('.png.jpg');
  });

  it('stays within 100 characters', () => {
    expect(jpegName(`${'a'.repeat(200)}.png`)).toHaveLength(100);
  });
});

describe('attachReceipt', () => {
  it('re-encodes a photo, stores it privately and records it as a JPEG (R-RCP-02, R-RCP-04)', async () => {
    const h = harness();
    expect(await attachReceipt(h.deps, pick('IMG_0001.HEIC'))).toEqual({ saved: true });
    expect(h.processed).toEqual(['file:///tmp/pick']);
    expect(h.stored).toEqual(['file:///tmp/pick.small.jpg -> file:///private/receipts/r-1.jpg']);
    expect(h.saved).toEqual([
      {
        id: 'r-1',
        donationId: 'd1',
        fileName: 'IMG_0001.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 4000,
        sha256: 'c'.repeat(64),
        width: 1600,
        height: 900,
        localPath: 'file:///private/receipts/r-1.jpg',
      },
    ]);
    expect(h.discarded).toEqual([]);
  });

  it('stores a PDF as it is, without processing and without a size in pixels', async () => {
    const h = harness();
    expect(await attachReceipt(h.deps, pick('mosque/Receipt.pdf'))).toEqual({ saved: true });
    expect(h.processed).toEqual([]);
    expect(h.saved[0]).toMatchObject({
      fileName: 'Receipt.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 5000,
      width: null,
      height: null,
      localPath: 'file:///private/receipts/r-1.pdf',
    });
  });

  it('refuses a type that is not accepted, before touching any file', async () => {
    const h = harness();
    expect(await attachReceipt(h.deps, pick('a.exe'))).toEqual({
      saved: false,
      failure: 'unsupported',
    });
    expect(h.stored).toEqual([]);
  });

  it('refuses an eleventh receipt before processing anything (R-RCP-03)', async () => {
    const h = harness({}, 10);
    expect(await attachReceipt(h.deps, pick('a.jpg'))).toEqual({
      saved: false,
      failure: 'too_many',
    });
    expect(h.processed).toEqual([]);
  });

  it('refuses a file over 10 MB, measured after processing, and keeps nothing', async () => {
    const big = harness({ fileSize: () => TEN_MB + 1 });
    expect(await attachReceipt(big.deps, pick('a.pdf'))).toEqual({
      saved: false,
      failure: 'too_big',
    });
    const bigImage = harness({
      processImage: () => Promise.resolve({ uri: 'x', width: 1, height: 1, sizeBytes: TEN_MB + 1 }),
    });
    expect((await attachReceipt(bigImage.deps, pick('a.png'))).saved).toBe(false);
    expect(big.stored).toEqual([]);
    expect(bigImage.stored).toEqual([]);
  });

  it('accepts a file of exactly 10 MB', async () => {
    const h = harness({ fileSize: () => TEN_MB });
    expect(await attachReceipt(h.deps, pick('a.pdf'))).toEqual({ saved: true });
  });

  it('removes the stored file when the record is refused, and says why', async () => {
    const tooMany = harness({ add: () => err({ code: 'receipt.too_many' }) });
    expect(await attachReceipt(tooMany.deps, pick('a.pdf'))).toEqual({
      saved: false,
      failure: 'too_many',
    });
    expect(tooMany.discarded).toEqual(['file:///private/receipts/r-1.pdf']);
    const missing = harness({ add: () => err({ code: 'receipt.donation_missing' }) });
    expect(await attachReceipt(missing.deps, pick('a.pdf'))).toEqual({
      saved: false,
      failure: 'donation_missing',
    });
    expect(missing.discarded).toHaveLength(1);
  });

  it('reports an unexpected error by code only, and removes a file it had stored', async () => {
    const early = harness({ processImage: () => Promise.reject(new Error('secret path /x')) });
    expect(await attachReceipt(early.deps, pick('a.jpg'))).toEqual({
      saved: false,
      failure: 'failed',
    });
    expect(early.reports).toEqual(['receipt.intake_failed']);
    expect(early.discarded).toEqual([]);
    const late = harness({
      add: () => {
        throw new Error('database is locked');
      },
    });
    expect(await attachReceipt(late.deps, pick('a.pdf'))).toEqual({
      saved: false,
      failure: 'failed',
    });
    expect(late.discarded).toEqual(['file:///private/receipts/r-1.pdf']);
    expect(late.reports).toEqual(['receipt.intake_failed']);
  });
});

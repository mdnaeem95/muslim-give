import {
  HEADER_BYTES,
  MAX_RECEIPT_BYTES,
  USER_QUOTA_BYTES,
  checkReceipt,
  userQuotaBytes,
  type ReceiptAudit,
  type ReceiptPorts,
  type UploadedFile,
} from './receipt-check';

const bytes = (...values: number[]): Uint8Array => Uint8Array.from(values);
const text = (value: string): Uint8Array =>
  Uint8Array.from(Array.from(value, (c) => c.charCodeAt(0)));

const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1);
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13);
const WEBP = Uint8Array.from([...text('RIFF'), 1, 2, 3, 4, ...text('WEBP')]);
const PDF = text('%PDF-1.7\n%');
const OLE = bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0);
const ZIP = bytes(0x50, 0x4b, 0x03, 0x04, 0x14, 0, 6, 0, 8, 0, 0, 0);
const EMAIL = text('From: a@example.com\r\n');

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const NAME = 'users/abc123/receipts/0190-aaaa-bbbb';

interface Harness {
  readonly ports: ReceiptPorts;
  readonly deleted: string[];
  readonly flags: string[];
  readonly audits: ReceiptAudit[];
  readonly reads: { name: string; count: number }[];
  readonly listed: string[];
}

function harness(head: Uint8Array, used = 1000): Harness {
  const deleted: string[] = [];
  const flags: string[] = [];
  const audits: ReceiptAudit[] = [];
  const reads: { name: string; count: number }[] = [];
  const listed: string[] = [];
  const ports: ReceiptPorts = {
    quotaBytes: USER_QUOTA_BYTES,
    readHead: (name, count) => {
      reads.push({ name, count });
      return Promise.resolve(head);
    },
    usedBytes: (uid) => {
      listed.push(uid);
      return Promise.resolve(used);
    },
    deleteFile: (name) => {
      deleted.push(name);
      return Promise.resolve();
    },
    flag: (uid, receiptId, reason) => {
      flags.push(`flag ${uid} ${receiptId} ${reason}`);
      return Promise.resolve();
    },
    clearFlag: (uid, receiptId) => {
      flags.push(`clear ${uid} ${receiptId}`);
      return Promise.resolve();
    },
    hash: (uid) => `hash-${String(uid.length)}`,
    audit: (entry) => audits.push(entry),
  };
  return { ports, deleted, flags, audits, reads, listed };
}

const file = (over: Partial<UploadedFile> = {}): UploadedFile => ({
  name: NAME,
  size: 5000,
  contentType: 'image/jpeg',
  ...over,
});

describe('checkReceipt: files that pass', () => {
  it.each([
    ['image/jpeg', JPEG],
    ['image/png', PNG],
    ['image/webp', WEBP],
    ['application/pdf', PDF],
    ['application/msword', OLE],
    ['application/vnd.ms-outlook', OLE],
    [DOCX, ZIP],
    ['message/rfc822', EMAIL],
  ] as const)('keeps a real %s file', async (contentType, head) => {
    const h = harness(head);
    expect(await checkReceipt(h.ports, file({ contentType }))).toBe('kept');
    expect(h.deleted).toEqual([]);
    expect(h.audits).toEqual([{ event: 'receiptChecked', uidHash: 'hash-6', outcome: 'kept' }]);
    expect(h.reads).toEqual([{ name: NAME, count: HEADER_BYTES }]);
  });

  it('keeps a file of exactly 10 MB, and a user at exactly the quota', async () => {
    const h = harness(JPEG, USER_QUOTA_BYTES);
    expect(await checkReceipt(h.ports, file({ size: MAX_RECEIPT_BYTES }))).toBe('kept');
  });
});

describe('checkReceipt: files that are deleted', () => {
  it('deletes a file over 10 MB without reading it', async () => {
    const h = harness(JPEG);
    expect(await checkReceipt(h.ports, file({ size: MAX_RECEIPT_BYTES + 1 }))).toBe('too_big');
    expect(h.deleted).toEqual([NAME]);
    expect(h.reads).toEqual([]);
  });

  it('deletes a type the rules do not allow, or no type at all, without reading it', async () => {
    const wrong = harness(JPEG);
    expect(await checkReceipt(wrong.ports, file({ contentType: 'application/zip' }))).toBe(
      'type_not_allowed',
    );
    const none = harness(JPEG);
    expect(await checkReceipt(none.ports, file({ contentType: undefined }))).toBe(
      'type_not_allowed',
    );
    expect(wrong.deleted).toEqual([NAME]);
    expect(none.deleted).toEqual([NAME]);
    expect(wrong.reads).toEqual([]);
  });

  it('deletes a file whose first bytes are not what it says it is', async () => {
    for (const [contentType, head] of [
      ['image/jpeg', PNG],
      ['image/png', JPEG],
      ['image/webp', Uint8Array.from([...text('RIFF'), 1, 2, 3, 4, ...text('WAVE')])],
      ['application/pdf', JPEG],
      ['application/msword', ZIP],
      [DOCX, OLE],
      ['message/rfc822', bytes(0x4d, 0x5a, 0, 0, 0)],
      ['message/rfc822', new Uint8Array(0)],
      ['image/jpeg', bytes(0xff, 0xd8)],
    ] as const) {
      const h = harness(head);
      expect(await checkReceipt(h.ports, file({ contentType }))).toBe('type_mismatch');
      expect(h.deleted).toEqual([NAME]);
    }
  });

  it('deletes the upload that takes its owner over 500 MB, and never lists other owners', async () => {
    const h = harness(JPEG, USER_QUOTA_BYTES + 1);
    expect(await checkReceipt(h.ports, file())).toBe('over_quota');
    expect(h.deleted).toEqual([NAME]);
    expect(h.listed).toEqual(['abc123']);
    expect(h.audits[0]?.outcome).toBe('over_quota');
  });

  it('records which receipt was refused and why, and clears the record when a file passes', async () => {
    const over = harness(JPEG, USER_QUOTA_BYTES + 1);
    await checkReceipt(over.ports, file());
    expect(over.flags).toEqual(['flag abc123 0190-aaaa-bbbb over_quota']);
    const big = harness(JPEG);
    await checkReceipt(big.ports, file({ size: MAX_RECEIPT_BYTES + 1 }));
    expect(big.flags).toEqual(['flag abc123 0190-aaaa-bbbb too_big']);
    const fine = harness(JPEG);
    await checkReceipt(fine.ports, file());
    expect(fine.flags).toEqual(['clear abc123 0190-aaaa-bbbb']);
  });

  it('records nothing for a file outside the receipt path', async () => {
    const h = harness(JPEG);
    await checkReceipt(h.ports, file({ name: 'users/abc123/other/x' }));
    expect(h.flags).toEqual([]);
  });

  it('reports only the outcome and a hash of the owner, never a name or an ID', async () => {
    const h = harness(PNG);
    await checkReceipt(h.ports, file());
    const logged = JSON.stringify(h.audits);
    expect(logged).not.toContain('abc123');
    expect(logged).not.toContain('0190');
    expect(logged).not.toContain('users/');
  });
});

describe('checkReceipt: other paths', () => {
  it.each([
    'users/abc123/other/file',
    'users/abc123/receipts/a/b',
    'users/abc123/receipts/',
    'users//receipts/x',
    'elsewhere/abc123/receipts/x',
    'users/abc123/receipts/has space',
    'users/ab$c/receipts/x',
  ])('leaves %s alone', async (name) => {
    const h = harness(JPEG);
    expect(await checkReceipt(h.ports, file({ name }))).toBe('ignored');
    expect(h.deleted).toEqual([]);
    expect(h.audits).toEqual([]);
    expect(h.reads).toEqual([]);
  });
});

describe('userQuotaBytes', () => {
  it('uses 500 MB unless staging sets a whole number of bytes', () => {
    expect(userQuotaBytes(undefined)).toBe(USER_QUOTA_BYTES);
    expect(userQuotaBytes('')).toBe(USER_QUOTA_BYTES);
    expect(userQuotaBytes('0')).toBe(USER_QUOTA_BYTES);
    expect(userQuotaBytes('-5')).toBe(USER_QUOTA_BYTES);
    expect(userQuotaBytes('1.5')).toBe(USER_QUOTA_BYTES);
    expect(userQuotaBytes('abc')).toBe(USER_QUOTA_BYTES);
    expect(userQuotaBytes('100000')).toBe(100_000);
  });
});

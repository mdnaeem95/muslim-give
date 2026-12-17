import { RECEIPT_FAILURES } from './receipt-intake';
import { opensInApp, receiptFailureKey, receiptNoteKey, sizeText } from './receipt-view';

describe('receiptFailureKey', () => {
  it('has its own words for every failure', () => {
    const keys = RECEIPT_FAILURES.map(receiptFailureKey);
    expect(new Set(keys).size).toBe(RECEIPT_FAILURES.length);
    expect(receiptFailureKey('too_big')).toBe('receipts.fail.too_big');
  });
});

describe('sizeText', () => {
  it('writes bytes, kilobytes and megabytes', () => {
    expect(sizeText(0)).toBe('0 B');
    expect(sizeText(1023)).toBe('1023 B');
    expect(sizeText(1024)).toBe('1 KB');
    expect(sizeText(1536)).toBe('2 KB');
    expect(sizeText(1024 * 1024 - 1)).toBe('1024 KB');
    expect(sizeText(1024 * 1024)).toBe('1.0 MB');
    expect(sizeText(10 * 1024 * 1024)).toBe('10.0 MB');
    expect(sizeText(2.5 * 1024 * 1024)).toBe('2.5 MB');
  });
});

describe('opensInApp', () => {
  it('opens images in the app and everything else in the system sheet', () => {
    expect(opensInApp('image/jpeg')).toBe(true);
    expect(opensInApp('application/pdf')).toBe(false);
    expect(opensInApp('message/rfc822')).toBe(false);
  });
});

describe('receiptNoteKey', () => {
  it('says the storage is full when the server refused the file for that reason', () => {
    expect(receiptNoteKey('over_quota', 'failed')).toBe('receipts.rejected.over_quota');
  });

  it('gives one plain note for any other refusal, whatever the upload state', () => {
    expect(receiptNoteKey('too_big', 'failed')).toBe('receipts.rejected.other');
    expect(receiptNoteKey('type_mismatch', 'uploaded')).toBe('receipts.rejected.other');
  });

  it('says saving until the file is uploaded, then nothing', () => {
    expect(receiptNoteKey(null, 'pending')).toBe('receipts.saving');
    expect(receiptNoteKey(null, 'failed')).toBe('receipts.saving');
    expect(receiptNoteKey(null, 'uploaded')).toBeNull();
  });
});

import { RECEIPT_FAILURES } from './receipt-intake';
import { opensInApp, receiptFailureKey, sizeText } from './receipt-view';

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

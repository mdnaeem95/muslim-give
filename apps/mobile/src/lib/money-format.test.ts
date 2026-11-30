import { formatMinor, spokenMinor } from './money-format';

describe('formatMinor (spec 6.7)', () => {
  it('uses the prototype symbol with two decimals', () => {
    expect(formatMinor(1250, 'SGD')).toBe('S$12.50');
    expect(formatMinor(500, 'MYR')).toBe('RM5.00');
    expect(formatMinor(5, 'SGD')).toBe('S$0.05');
  });

  it('puts a space after an ISO code that has no symbol', () => {
    expect(formatMinor(5000, 'SAR')).toBe('SAR 50.00');
  });

  it('separates thousands', () => {
    expect(formatMinor(123456789, 'SGD')).toBe('S$1,234,567.89');
    expect(formatMinor(100000, 'SGD')).toBe('S$1,000.00');
  });

  it('shows no decimals for a currency without them', () => {
    expect(formatMinor(1500, 'JPY')).toBe('JPY 1,500');
  });

  it('is exact for the largest amounts', () => {
    expect(formatMinor(Number.MAX_SAFE_INTEGER, 'SGD')).toBe('S$90,071,992,547,409.91');
  });
});

describe('spokenMinor (spec 6.6)', () => {
  it('says the currency name, not the symbol', () => {
    expect(spokenMinor(1250, 'SGD')).toBe('12.50 Singapore dollars');
    expect(spokenMinor(1500, 'JPY')).toMatch(/^1,500 /);
  });
});

import { fontsReady } from './fonts';

describe('fontsReady (spec 6.5)', () => {
  it('waits while the fonts are still loading', () => {
    expect(fontsReady(false, null)).toBe(false);
  });
  it('is ready once the fonts have loaded', () => {
    expect(fontsReady(true, null)).toBe(true);
  });
  it('goes on with the system font when loading failed', () => {
    expect(fontsReady(false, new Error('font'))).toBe(true);
  });
});

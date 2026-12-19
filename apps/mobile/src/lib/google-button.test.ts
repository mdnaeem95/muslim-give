import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  GOOGLE_BUTTON_TEXTS,
  GOOGLE_G_SIZE,
  GOOGLE_LAYOUT,
  GOOGLE_NEUTRAL_FILL,
  GOOGLE_SANS_MEDIUM,
  imageOffset,
  textStart,
} from './google-button';

const read = (relative: string): Buffer => readFileSync(join(process.cwd(), relative));
const WORDS = JSON.parse(read('src/i18n/en.json').toString('utf8')) as Record<string, string>;

const PLATFORMS = ['android', 'ios'] as const;

describe("the custom Google button follows Google's branding rules", () => {
  it.each(PLATFORMS)(
    '%s: the G sits where the padding says and the text starts after it',
    (platform) => {
      const layout = GOOGLE_LAYOUT[platform];
      // The image starts inside the button, never off its edge.
      expect(imageOffset(layout)).toBeGreaterThanOrEqual(0);
      // The G is `padBeforeG` from the left edge...
      expect(imageOffset(layout) + layout.gInset).toBe(layout.padBeforeG);
      // ...and the text starts `padAfterG` after the G, which is where the image ends.
      expect(textStart(layout)).toBe(layout.padBeforeG + GOOGLE_G_SIZE + layout.padAfterG);
      // The image is the G plus its inset on both sides.
      expect(layout.imageSize).toBe(GOOGLE_G_SIZE + 2 * layout.gInset);
    },
  );

  it("uses Google's padding values for each platform", () => {
    expect(GOOGLE_LAYOUT.android).toMatchObject({
      padBeforeG: 12,
      padAfterG: 10,
      padAfterText: 12,
    });
    expect(GOOGLE_LAYOUT.ios).toMatchObject({ padBeforeG: 16, padAfterG: 12, padAfterText: 16 });
  });

  it('draws the button with one of the three wordings Google allows', () => {
    expect(GOOGLE_BUTTON_TEXTS).toContain(WORDS['account.google.button']);
  });

  it.each(PLATFORMS)("%s: the bundled G images are Google's sizes at 1x, 2x and 3x", (platform) => {
    const size = GOOGLE_LAYOUT[platform].imageSize;
    for (const scale of [1, 2, 3]) {
      const name = scale === 1 ? `g-${platform}.png` : `g-${platform}@${String(scale)}x.png`;
      const bytes = read(`assets/brand/google/${name}`);
      expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
      expect(bytes.readUInt32BE(16)).toBe(size * scale);
      expect(bytes.readUInt32BE(20)).toBe(size * scale);
    }
  });

  it('keeps the neutral fill exactly as Google defines it', () => {
    expect(GOOGLE_NEUTRAL_FILL).toBe('#F2F2F2');
  });
});

describe('the bundled Google Sans Medium file', () => {
  const FILE = 'assets/fonts/google-sans/GoogleSans-Medium.ttf';

  it('is a small static TrueType file, not the 5 MB variable font', () => {
    const bytes = read(FILE);
    expect(bytes.readUInt32BE(0)).toBe(0x00010000);
    expect(bytes.length).toBeLessThan(150_000);
  });

  it('comes with its licence, which the Open Font License requires', () => {
    expect(read('assets/fonts/google-sans/OFL.txt').toString('utf8')).toContain(
      'SIL OPEN FONT LICENSE Version 1.1',
    );
  });

  it('is registered under one stable name', () => {
    expect(GOOGLE_SANS_MEDIUM).toBe('GoogleSans-Medium');
  });
});

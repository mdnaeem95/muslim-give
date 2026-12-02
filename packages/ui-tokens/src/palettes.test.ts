import { darkPalette, lightPalette, palettes, type ColorMode, type Palette } from './colors.js';
import { AA_BODY_TEXT, contrastRatio } from './contrast.js';
import { TEXT_PAIRS } from './text-pairs.js';

const modes: ColorMode[] = ['light', 'dark'];

describe('spec 6.5 palette', () => {
  it('uses the calm emerald hex values in light mode', () => {
    expect(lightPalette.primary).toBe('#0E6B47');
    expect(lightPalette.primaryDark).toBe('#0A4F35');
    expect(lightPalette.primaryTint).toBe('#DDEFE5');
    expect(lightPalette.text).toBe('#1B2B25');
    expect(lightPalette.textSecondary).toBe('#3F4E47');
    expect(lightPalette.textMuted).toBe('#55645D');
    expect(lightPalette.line).toBe('#E4DDCC');
    expect(lightPalette.background).toBe('#F7F3EA');
    expect(lightPalette.danger).toBe('#C8102E');
    expect(lightPalette.warning).toBe('#E3B04B');
    expect(lightPalette.hero).toBe('#0A4F35');
    expect(lightPalette.heroAccent).toBe('#E3C26B');
  });
  it('defines every token in both modes as #RRGGBB', () => {
    const keys = Object.keys(lightPalette).sort();
    expect(Object.keys(darkPalette).sort()).toEqual(keys);
    for (const mode of modes) {
      for (const key of keys) {
        expect(contrastRatio(palettes[mode][key as keyof Palette], '#FFFFFF') === null).toBe(false);
      }
    }
  });
});

describe('spec 6.5 WCAG AA for every text pairing, light and dark', () => {
  for (const mode of modes) {
    for (const pair of TEXT_PAIRS) {
      it(`${mode}: ${pair.foreground} on ${pair.background} (${pair.use})`, () => {
        const palette = palettes[mode];
        const ratio = contrastRatio(palette[pair.foreground], palette[pair.background]);
        expect(ratio !== null && ratio >= AA_BODY_TEXT).toBe(true);
      });
    }
  }
});

import { controlHeight, minTouchTarget, radius, ruleWidth, space } from './layout.js';
import { meterColors, type MeterLevel } from './meter.js';
import { fontFamily, fontSize, fontWeight, lineHeightRatio, MAX_FONT_SCALE } from './typography.js';

describe('spec 6.5 type scale', () => {
  it('uses the 26 / 20 / 17 / 15 / 13 / 12 scale, Noto Sans weights and a Fraunces display face', () => {
    expect([
      fontSize.title,
      fontSize.heading,
      fontSize.subheading,
      fontSize.body,
      fontSize.caption,
      fontSize.small,
    ]).toEqual([26, 20, 17, 15, 13, 12]);
    expect(fontSize.display).toBe(40);
    expect(Object.values(fontWeight)).toEqual(['400', '500', '600', '700']);
    expect(Object.values(fontFamily)).toEqual([
      'NotoSans-Regular',
      'NotoSans-Medium',
      'NotoSans-SemiBold',
      'NotoSans-Bold',
      'Fraunces-SemiBold',
    ]);
    expect(lineHeightRatio).toBe(1.45);
    expect(MAX_FONT_SCALE).toBe(2);
  });
});

describe('spec 6.5 and 6.6 layout', () => {
  it('has soft corners, pills and 1 px rules', () => {
    expect(radius.none).toBe(0);
    expect([radius.control, radius.card, radius.hero]).toEqual([14, 20, 24]);
    expect(radius.pill).toBeGreaterThan(radius.hero);
    expect(ruleWidth).toBe(1);
  });
  it('keeps spacing on a 4 pt grid', () => {
    for (const value of Object.values(space)) expect(value % 4).toBe(0);
  });
  it('makes every control meet the platform touch target', () => {
    expect(minTouchTarget).toEqual({ ios: 44, android: 48 });
    // Widened to `number` so the comparison is a real check, not a constant.
    const atLeast = (value: number, minimum: number): boolean => value >= minimum;
    expect(atLeast(controlHeight.input, minTouchTarget.android)).toBe(true);
    expect(atLeast(controlHeight.button, minTouchTarget.android)).toBe(true);
    expect(atLeast(controlHeight.smallButton, minTouchTarget.ios)).toBe(true);
  });
});

describe('R-BUD-03 meter colours', () => {
  it('maps each level to green, amber or red and never relies on colour alone', () => {
    expect(meterColors('ok').fill).toBe('primary');
    expect(meterColors('done').fill).toBe('primary');
    expect(meterColors('near').fill).toBe('warning');
    expect(meterColors('over').fill).toBe('danger');
    expect(meterColors('none').fill).toBe('line');
    expect(meterColors('near').icon).toBe('warning');
    expect(meterColors('over').icon).toBe('alert');
    expect(meterColors('done').icon).toBe('check');
    const levels: MeterLevel[] = ['ok', 'near', 'done', 'over', 'none'];
    expect(levels.map((l) => meterColors(l).icon)).toEqual([
      'none',
      'warning',
      'check',
      'alert',
      'none',
    ]);
  });
});

import type { Palette } from '@muslim-give/ui-tokens';
import type { ReactNode } from 'react';
import { createContext, useContext } from 'react';
import { Text } from 'react-native';
import { useTheme } from './theme';

type Variant = 'title' | 'heading' | 'subheading' | 'body' | 'caption' | 'small' | 'display';
type Weight = 'regular' | 'medium' | 'semibold' | 'bold';

/**
 * True inside a deep-emerald panel (`Card tone="hero"`): text then defaults to the light colours
 * made for it, and green text becomes gold, so a screen needs no second set of colour props.
 */
export const OnHeroContext = createContext(false);

/** Headings, titles and amounts use the serif display face (calm emerald refresh, spec 6.5). */
const SERIF_VARIANTS: readonly Variant[] = ['title', 'heading', 'display'];

/**
 * Text that follows the system text size up to 200% (spec 6.6). `color` is a palette name and
 * overrides `muted`; both must be a pairing listed in the contrast test.
 */
export function AppText({
  variant = 'body',
  muted = false,
  color,
  weight,
  center = false,
  children,
}: {
  readonly variant?: Variant;
  readonly muted?: boolean;
  readonly color?: keyof Palette;
  readonly weight?: Weight;
  readonly center?: boolean;
  readonly children: ReactNode;
}): React.JSX.Element {
  const { colors, fontFamily, fontSize, maxFontScale } = useTheme();
  const onHero = useContext(OnHeroContext);
  const isHeading = variant === 'title' || variant === 'heading';
  const isSerif = SERIF_VARIANTS.includes(variant) && weight === undefined;
  const fallbackColor = onHero
    ? muted
      ? colors.onHeroMuted
      : colors.onHero
    : muted
      ? colors.textMuted
      : colors.text;
  const chosen = color === undefined ? fallbackColor : colors[onHero ? heroColor(color) : color];
  return (
    <Text
      accessibilityRole={isHeading ? 'header' : 'text'}
      maxFontSizeMultiplier={maxFontScale}
      style={{
        color: chosen,
        // One bundled file per weight: a custom font ignores `fontWeight` on Android (spec 6.5).
        fontFamily: isSerif
          ? fontFamily.display
          : fontFamily[weight ?? (isHeading ? 'bold' : 'regular')],
        fontSize: fontSize[variant],
        textAlign: center ? 'center' : 'auto',
      }}
    >
      {children}
    </Text>
  );
}

/** On a hero panel the green text colours become gold; everything else keeps its name. */
function heroColor(color: keyof Palette): keyof Palette {
  return color === 'primaryText' ? 'heroAccent' : color;
}

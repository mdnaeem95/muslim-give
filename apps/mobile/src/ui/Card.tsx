import { radius, ruleWidth } from '@muslim-give/ui-tokens';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { OnHeroContext } from './AppText';
import { HeroStar } from './HeroStar';
import { useTheme } from './theme';

/** A white card, or a deep-emerald panel that turns amber or red with the budget (`hero*`). */
export type CardTone = 'surface' | 'hero' | 'heroNear' | 'heroOver';

/**
 * A soft-cornered card with a thin warm rule (spec 6.5, calm emerald refresh). A hero card is the
 * emerald panel for the one figure a screen is about; everything inside it reads its light text
 * colours from `OnHeroContext`, so children need no special props.
 */
export function Card({
  children,
  tone = 'surface',
}: {
  readonly children: ReactNode;
  readonly tone?: CardTone;
}): React.JSX.Element {
  const { colors, space } = useTheme();
  const onHero = tone !== 'surface';
  return (
    <View
      style={{
        backgroundColor: onHero ? colors[tone] : colors.surface,
        borderWidth: ruleWidth,
        borderColor: onHero ? colors.heroAccent : colors.line,
        borderRadius: onHero ? radius.hero : radius.card,
        padding: space.md,
        paddingVertical: space.lg,
        gap: space.sm,
        overflow: 'hidden',
      }}
    >
      {onHero ? <HeroStar /> : null}
      <OnHeroContext.Provider value={onHero}>{children}</OnHeroContext.Provider>
    </View>
  );
}

/** The emerald panel; kept under its old name for the component gallery. */
export function AccentCard({ children }: { readonly children: ReactNode }): React.JSX.Element {
  return <Card tone="hero">{children}</Card>;
}

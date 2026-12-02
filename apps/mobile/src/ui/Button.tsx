import { radius } from '@muslim-give/ui-tokens';
import { Pressable } from 'react-native';
import { AppText } from './AppText';
import { touchTarget } from './touch';
import { useTheme } from './theme';

type Tone = 'primary' | 'secondary' | 'danger' | 'onHero';

/**
 * The app's one button: a pill at least as tall as the touch target (spec 6.6). `primary` is the
 * filled emerald call to action, `secondary` an outline, `danger` a red outline for stopping or
 * deleting, and `onHero` a gold outline for use on the emerald panel.
 */
export function Button({
  label,
  onPress,
  tone = 'primary',
  accessibilityLabel,
  flex = false,
}: {
  readonly label: string;
  readonly onPress: () => void;
  readonly tone?: Tone;
  readonly accessibilityLabel?: string;
  /** Share the row equally with its neighbours instead of filling it alone. */
  readonly flex?: boolean;
}): React.JSX.Element {
  const { colors, space } = useTheme();
  const filled = tone === 'primary';
  const border =
    tone === 'secondary'
      ? colors.primary
      : tone === 'danger'
        ? colors.danger
        : tone === 'onHero'
          ? colors.heroAccent
          : 'transparent';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: flex ? 1 : undefined,
        minHeight: touchTarget + space.xxs,
        paddingHorizontal: space.md,
        justifyContent: 'center',
        borderRadius: radius.pill,
        borderWidth: 1.5,
        borderColor: border,
        backgroundColor: filled
          ? pressed
            ? colors.primaryDark
            : colors.primary
          : pressed
            ? tone === 'onHero'
              ? colors.heroNear
              : colors.primaryTint
            : 'transparent',
      })}
    >
      <AppText
        weight="bold"
        center
        color={
          filled
            ? 'onPrimary'
            : tone === 'danger'
              ? 'dangerText'
              : tone === 'onHero'
                ? 'heroAccent'
                : 'primaryText'
        }
      >
        {label}
      </AppText>
    </Pressable>
  );
}

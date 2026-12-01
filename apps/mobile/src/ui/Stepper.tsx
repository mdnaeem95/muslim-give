import { Pressable, View } from 'react-native';
import { AppText } from './AppText';
import { touchTarget } from './touch';
import { useTheme } from './theme';

/**
 * A labelled value with a button either side to go to the one before or after (spec 6.5), for a
 * short ordered choice such as a day of the month. A button that cannot go further is dimmed and
 * announced as disabled.
 */
export function Stepper({
  label,
  valueText,
  previousLabel,
  nextLabel,
  previousDisabled,
  nextDisabled,
  onPrevious,
  onNext,
  error,
}: {
  readonly label: string;
  readonly valueText: string;
  readonly previousLabel: string;
  readonly nextLabel: string;
  readonly previousDisabled: boolean;
  readonly nextDisabled: boolean;
  readonly onPrevious: () => void;
  readonly onNext: () => void;
  readonly error?: string | undefined;
}): React.JSX.Element {
  const { space } = useTheme();
  return (
    <View style={{ gap: space.xxs }}>
      <AppText variant="caption" color="textSecondary" weight="semibold">
        {label}
      </AppText>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={previousLabel}
          accessibilityState={{ disabled: previousDisabled }}
          onPress={onPrevious}
          style={{ minHeight: touchTarget, minWidth: touchTarget, justifyContent: 'center' }}
        >
          <AppText weight="bold" color={previousDisabled ? 'textSecondary' : 'primaryText'} center>
            {'‹'}
          </AppText>
        </Pressable>
        <View style={{ flex: 1 }}>
          <AppText weight="semibold" center>
            {valueText}
          </AppText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={nextLabel}
          accessibilityState={{ disabled: nextDisabled }}
          onPress={onNext}
          style={{ minHeight: touchTarget, minWidth: touchTarget, justifyContent: 'center' }}
        >
          <AppText weight="bold" color={nextDisabled ? 'textSecondary' : 'primaryText'} center>
            {'›'}
          </AppText>
        </Pressable>
      </View>
      {error === undefined ? null : (
        <AppText variant="caption" color="dangerText">
          {error}
        </AppText>
      )}
    </View>
  );
}

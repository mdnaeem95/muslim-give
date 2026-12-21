import { radius } from '@muslim-give/ui-tokens';
import { TextInput, View } from 'react-native';
import { AppText } from './AppText';
import { touchTarget } from './touch';
import { useTheme } from './theme';

/**
 * A single-line text box with its label above and any error below (spec 6.5). The error is also
 * read to screen readers as a hint. `maxLength` stops typing at the stored limit (spec 7.5).
 */
export function TextField({
  label,
  value,
  onChangeText,
  maxLength,
  error,
  kind = 'text',
  placeholder,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChangeText: (value: string) => void;
  readonly maxLength: number;
  readonly error?: string | undefined;
  /** `email` and `password` set the keyboard, auto-fill and (for a password) hide the text. */
  readonly kind?: 'text' | 'email' | 'password';
  /** Grey text shown while the box is empty. */
  readonly placeholder?: string | undefined;
}): React.JSX.Element {
  const { colors, space, fontFamily, fontSize, maxFontScale } = useTheme();
  return (
    <View style={{ gap: space.xxs }}>
      <AppText variant="caption" color="textSecondary" weight="semibold">
        {label}
      </AppText>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        maxLength={maxLength}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={label}
        accessibilityHint={error}
        secureTextEntry={kind === 'password'}
        keyboardType={kind === 'email' ? 'email-address' : 'default'}
        autoCapitalize={kind === 'text' ? 'sentences' : 'none'}
        autoCorrect={kind === 'text'}
        autoComplete={kind === 'email' ? 'email' : kind === 'password' ? 'new-password' : 'off'}
        maxFontSizeMultiplier={maxFontScale}
        style={{
          minHeight: touchTarget,
          paddingHorizontal: space.sm,
          borderWidth: 1.5,
          borderRadius: radius.control,
          borderColor: error === undefined ? colors.fieldBorder : colors.danger,
          backgroundColor: colors.surface,
          color: colors.text,
          fontFamily: fontFamily.regular,
          fontSize: fontSize.body,
        }}
      />
      {error === undefined ? null : (
        <AppText variant="caption" color="dangerText">
          {error}
        </AppText>
      )}
    </View>
  );
}

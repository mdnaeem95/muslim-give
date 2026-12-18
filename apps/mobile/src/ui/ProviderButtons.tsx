import * as AppleAuthentication from 'expo-apple-authentication';
import { Image, Platform, Pressable } from 'react-native';
import googleAndroid from '../../assets/brand/google/sign-in-android.png';
import googleIos from '../../assets/brand/google/sign-in-ios.png';
import { t } from '../i18n';
import { AppText } from './AppText';
import { Button } from './Button';
import { touchTarget } from './touch';
import { useTheme } from './theme';

/**
 * Google's own button image (Neutral, pill, with its text), at the size Google made it for the
 * platform (assets/brand/google/README.md). It is drawn as it is: Google does not allow another
 * size, colour or wording.
 */
const GOOGLE_BUTTON = Platform.select({
  ios: { source: googleIos, width: 188, height: 44 },
  default: { source: googleAndroid, width: 180, height: 40 },
});

interface ProviderButtonsProps {
  /** Which providers this build offers (spec 9.4); with none, nothing is drawn. */
  readonly google: boolean;
  readonly apple: boolean;
  readonly working: boolean;
  readonly onGoogle: () => void;
  readonly onApple: () => void;
}

/**
 * "Sign in with Google" and "Continue with Apple", then "or use your email" (spec 9.4). Google's
 * button is Google's own image, centred. On iOS Apple's own button is drawn by the system, as
 * Apple's guidelines ask: black, with Apple's logo and its wording for "Continue", the same height
 * as the app's buttons and a pill like them.
 */
export function ProviderButtons({
  google,
  apple,
  working,
  onGoogle,
  onApple,
}: ProviderButtonsProps): React.JSX.Element | null {
  const { space } = useTheme();
  if (!google && !apple) return null;
  const idle = (): void => undefined;
  const height = touchTarget + space.xxs;
  return (
    <>
      {google ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={working ? t('account.google.working') : t('account.google.button')}
          accessibilityState={{ busy: working }}
          onPress={working ? idle : onGoogle}
          style={({ pressed }) => ({ alignSelf: 'center', opacity: pressed ? 0.85 : 1 })}
        >
          <Image
            source={GOOGLE_BUTTON.source}
            style={{ width: GOOGLE_BUTTON.width, height: GOOGLE_BUTTON.height }}
          />
        </Pressable>
      ) : null}
      {apple && Platform.OS === 'ios' ? (
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
          buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
          cornerRadius={height / 2}
          style={{ width: '100%', height }}
          onPress={working ? idle : onApple}
        />
      ) : null}
      {apple && Platform.OS !== 'ios' ? (
        <Button
          label={working ? t('account.apple.working') : t('account.apple.button')}
          onPress={working ? idle : onApple}
        />
      ) : null}
      <AppText muted>{t('account.google.or')}</AppText>
    </>
  );
}

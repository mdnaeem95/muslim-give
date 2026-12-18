import * as AppleAuthentication from 'expo-apple-authentication';
import { Image, Platform, Pressable, Text } from 'react-native';
import googleAndroid from '../../assets/brand/google/sign-in-android.png';
import googleIos from '../../assets/brand/google/sign-in-ios.png';
import appleLogo from '../../assets/brand/apple/siwa-left-white-large.png';
import { t } from '../i18n';
import { AppText } from './AppText';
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

// Apple's button on Android, built from Apple's own logo file (assets/brand/apple/README.md): 44
// points tall, which is the one height its PNG files are made for; black with a white logo and
// title; the title in the system font at 43% of the height (19 of 44), as Apple's proportions ask.
const APPLE_HEIGHT = 44;
const APPLE_LOGO_WIDTH = 39;
const APPLE_TITLE_SIZE = 19;
const APPLE_BLACK = '#000000';
const APPLE_WHITE = '#FFFFFF';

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
 * as the app's buttons and a pill like them. On Android it is a black pill with Apple's logo file
 * and the same wording.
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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={working ? t('account.apple.working') : t('account.apple.button')}
          accessibilityState={{ busy: working }}
          onPress={working ? idle : onApple}
          style={({ pressed }) => ({
            width: '100%',
            height: APPLE_HEIGHT,
            borderRadius: APPLE_HEIGHT / 2,
            backgroundColor: APPLE_BLACK,
            flexDirection: 'row',
            alignItems: 'center',
            overflow: 'hidden',
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <Image source={appleLogo} style={{ width: APPLE_LOGO_WIDTH, height: APPLE_HEIGHT }} />
          <Text
            allowFontScaling={false}
            numberOfLines={1}
            style={{
              flex: 1,
              marginRight: APPLE_HEIGHT / 2,
              textAlign: 'center',
              color: APPLE_WHITE,
              fontSize: APPLE_TITLE_SIZE,
            }}
          >
            {t('account.apple.button')}
          </Text>
        </Pressable>
      ) : null}
      <AppText muted>{t('account.google.or')}</AppText>
    </>
  );
}

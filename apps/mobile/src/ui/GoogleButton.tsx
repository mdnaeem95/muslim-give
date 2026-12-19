import { Image, Platform, Pressable, Text } from 'react-native';
import googleAndroid from '../../assets/brand/google/g-android.png';
import googleIos from '../../assets/brand/google/g-ios.png';
import { t } from '../i18n';
import {
  GOOGLE_FONT_SIZE,
  GOOGLE_LAYOUT,
  GOOGLE_LINE_HEIGHT,
  GOOGLE_NEUTRAL_FILL,
  GOOGLE_SANS_MEDIUM,
  GOOGLE_TEXT_COLOUR,
  imageOffset,
} from '../lib/google-button';

/**
 * "Sign in with Google" at the full width of its column, built to Google's rules for a custom
 * button (src/lib/google-button.ts, assets/brand/google/README.md): Google's own G image as it is,
 * on the neutral fill; the wording and Google Sans Medium 14/20 Google asks for; Google's padding
 * before the G, after the G and after the text. The G is never scaled; the button is as tall as
 * the Apple button beside it and the image sits in the middle of that height. The visible words
 * stay the same while the sign-in runs; only the spoken label changes.
 */
export function GoogleButton({
  height,
  working,
  onPress,
}: {
  readonly height: number;
  readonly working: boolean;
  readonly onPress: () => void;
}): React.JSX.Element {
  const ios = Platform.OS === 'ios';
  const layout = ios ? GOOGLE_LAYOUT.ios : GOOGLE_LAYOUT.android;
  const idle = (): void => undefined;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={working ? t('account.google.working') : t('account.google.button')}
      accessibilityState={{ busy: working }}
      onPress={working ? idle : onPress}
      style={({ pressed }) => ({
        width: '100%',
        height,
        borderRadius: height / 2,
        backgroundColor: GOOGLE_NEUTRAL_FILL,
        flexDirection: 'row',
        alignItems: 'center',
        overflow: 'hidden',
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <Image
        source={ios ? googleIos : googleAndroid}
        style={{
          width: layout.imageSize,
          height: layout.imageSize,
          marginLeft: imageOffset(layout),
        }}
      />
      <Text
        allowFontScaling={false}
        numberOfLines={1}
        style={{
          flex: 1,
          marginRight: layout.padAfterText,
          textAlign: 'center',
          color: GOOGLE_TEXT_COLOUR,
          fontFamily: GOOGLE_SANS_MEDIUM,
          fontSize: GOOGLE_FONT_SIZE,
          lineHeight: GOOGLE_LINE_HEIGHT,
        }}
      >
        {t('account.google.button')}
      </Text>
    </Pressable>
  );
}

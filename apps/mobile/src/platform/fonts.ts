import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces/600SemiBold';
import { NotoSans_400Regular } from '@expo-google-fonts/noto-sans/400Regular';
import { NotoSans_500Medium } from '@expo-google-fonts/noto-sans/500Medium';
import { NotoSans_600SemiBold } from '@expo-google-fonts/noto-sans/600SemiBold';
import { NotoSans_700Bold } from '@expo-google-fonts/noto-sans/700Bold';
import { fontFamily } from '@muslim-give/ui-tokens';
import { useFonts } from 'expo-font';
import { useEffect } from 'react';
import googleSansMedium from '../../assets/fonts/google-sans/GoogleSans-Medium.ttf';
import { fontsReady } from '../lib/fonts';
import { GOOGLE_SANS_MEDIUM } from '../lib/google-button';
import { logger } from '../observability/logger';

/**
 * Loads Noto Sans and the Fraunces SemiBold display face from the files bundled in the app
 * (spec 6.5), under the family names the design tokens use, and Google Sans Medium, which Google's
 * branding guidelines require for the text of the "Sign in with Google" button. Only the weights the app uses are
 * imported, one file each, so Metro does not bundle the whole families. Returns true when the first
 * screen can be drawn.
 */
export function useAppFonts(): boolean {
  const [loaded, error] = useFonts({
    [fontFamily.regular]: NotoSans_400Regular,
    [fontFamily.medium]: NotoSans_500Medium,
    [fontFamily.semibold]: NotoSans_600SemiBold,
    [fontFamily.bold]: NotoSans_700Bold,
    [fontFamily.display]: Fraunces_600SemiBold,
    [GOOGLE_SANS_MEDIUM]: googleSansMedium,
  });
  useEffect(() => {
    if (error !== null) logger.warn('fonts.load_failed');
  }, [error]);
  return fontsReady(loaded, error);
}

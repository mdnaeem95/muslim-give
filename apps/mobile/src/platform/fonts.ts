import { NotoSans_400Regular } from '@expo-google-fonts/noto-sans/400Regular';
import { NotoSans_500Medium } from '@expo-google-fonts/noto-sans/500Medium';
import { NotoSans_600SemiBold } from '@expo-google-fonts/noto-sans/600SemiBold';
import { NotoSans_700Bold } from '@expo-google-fonts/noto-sans/700Bold';
import { fontFamily } from '@muslim-give/ui-tokens';
import { useFonts } from 'expo-font';
import { useEffect } from 'react';
import { fontsReady } from '../lib/fonts';
import { logger } from '../observability/logger';

/**
 * Loads Noto Sans from the files bundled in the app (spec 6.5), under the family names the design
 * tokens use. Only the four weights the app uses are imported, one file each, so Metro does not
 * bundle the whole family. Returns true when the first screen can be drawn.
 */
export function useAppFonts(): boolean {
  const [loaded, error] = useFonts({
    [fontFamily.regular]: NotoSans_400Regular,
    [fontFamily.medium]: NotoSans_500Medium,
    [fontFamily.semibold]: NotoSans_600SemiBold,
    [fontFamily.bold]: NotoSans_700Bold,
  });
  useEffect(() => {
    if (error !== null) logger.warn('fonts.load_failed');
  }, [error]);
  return fontsReady(loaded, error);
}

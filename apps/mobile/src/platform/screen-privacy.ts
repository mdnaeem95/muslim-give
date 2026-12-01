import { allowScreenCaptureAsync, preventScreenCaptureAsync } from 'expo-screen-capture';
import { logger } from '../observability/logger';

/**
 * Keeps the current screen out of screenshots, screen recordings and the app switcher (spec 20.1,
 * R-BUD-05): Android sets FLAG_SECURE, iOS blurs the screen when the app is backgrounded. The key
 * keeps two screens from undoing each other. Returns a function that lifts the protection.
 */
export function protectScreen(key: string): () => void {
  const failed = (): void => {
    logger.warn('privacy.screen_failed');
  };
  void preventScreenCaptureAsync(key).catch(failed);
  return () => {
    void allowScreenCaptureAsync(key).catch(failed);
  };
}

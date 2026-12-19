import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { logger } from '../observability/logger';

/**
 * Keeps the splash screen up until the app can draw its first screen, instead of letting it
 * vanish into a blank frame while the fonts load. Called once, when the app starts. A failure is
 * logged by code only and is not fatal: the splash then hides on its own.
 */
export function holdSplash(): void {
  SplashScreen.preventAutoHideAsync().catch((failure: unknown) => {
    logger.failure('splash.hold_failed', failure);
  });
}

/** Hides the splash screen once `ready` is true (the fonts are loaded). */
export function useHideSplash(ready: boolean): void {
  useEffect(() => {
    if (!ready) return;
    SplashScreen.hideAsync().catch((failure: unknown) => {
      logger.failure('splash.hide_failed', failure);
    });
  }, [ready]);
}

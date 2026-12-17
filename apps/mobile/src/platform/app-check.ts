import { getApp } from '@react-native-firebase/app';
import {
  getToken,
  initializeAppCheck,
  ReactNativeFirebaseAppCheckProvider,
} from '@react-native-firebase/app-check';
import Constants from 'expo-constants';
import { appCheckProviders } from '../lib/app-check-config';
import { logger } from '../observability/logger';

type AppCheckInstance = ReturnType<typeof initializeAppCheck>;

/** The started instance; `null` once starting failed; `undefined` before the first start. */
let instance: AppCheckInstance | null | undefined;

/**
 * Turns App Check on (spec 12.5): from then on the native Firestore, Storage and Auth calls carry
 * an attestation token, and `readAppCheckToken` gives one for the calls the app makes by hand.
 * A development or staging build uses the debug provider with the token in the app config; every
 * other build uses Play Integrity or App Attest. Failing to start is logged by code only and is
 * not fatal: until a service enforces App Check, the app works without a token.
 */
export function startAppCheck(): AppCheckInstance | null {
  if (instance !== undefined) return instance;
  try {
    const environment: unknown = Constants.expoConfig?.extra?.appEnvironment;
    const debugToken: unknown = Constants.expoConfig?.extra?.appCheckDebugToken;
    const chosen = appCheckProviders(environment, debugToken);
    const provider = new ReactNativeFirebaseAppCheckProvider();
    provider.configure({ android: chosen.android, apple: chosen.apple });
    instance = initializeAppCheck(getApp(), { provider, isTokenAutoRefreshEnabled: true });
  } catch (failure: unknown) {
    logger.failure('appcheck.start_failed', failure);
    instance = null;
  }
  return instance;
}

/** A current App Check token, or null when App Check did not start or gave none. */
export async function readAppCheckToken(): Promise<string | null> {
  const appCheck = startAppCheck();
  if (appCheck === null) return null;
  try {
    return (await getToken(appCheck, false)).token;
  } catch (failure: unknown) {
    logger.failure('appcheck.token_failed', failure);
    return null;
  }
}

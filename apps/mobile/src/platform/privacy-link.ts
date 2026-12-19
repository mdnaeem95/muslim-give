import * as WebBrowser from 'expo-web-browser';
import { PRIVACY_POLICY_URL } from '../lib/legal';
import { logger } from '../observability/logger';

/**
 * Opens the privacy policy in the phone's in-app browser sheet (spec 14.2). Returns false when it
 * could not be opened, so the screen can say so; the failure is logged by code only.
 */
export async function openPrivacyPolicy(): Promise<boolean> {
  try {
    await WebBrowser.openBrowserAsync(PRIVACY_POLICY_URL);
    return true;
  } catch (failure: unknown) {
    logger.failure('privacy.open_failed', failure);
    return false;
  }
}

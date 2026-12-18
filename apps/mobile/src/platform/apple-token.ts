import { getApp } from '@react-native-firebase/app';
import { getAuth } from '@react-native-firebase/auth';
import { passAppleCode, type AppleClient } from '../lib/apple-code';
import { callStoreAppleToken } from '../lib/functions-call';
import { logger } from '../observability/logger';
import { readAppCheckToken } from './app-check';

/**
 * Spec 12.2: gives the server the one-time code from the Apple sheet, so it can revoke the
 * person's Apple authorisation when the account is deleted. `mustSucceed` is true only when the
 * person is deleting the account (see `passAppleCode`).
 */
export function passAppleCodeToServer(
  code: string | null,
  client: AppleClient,
  mustSucceed: boolean,
): Promise<void> {
  return passAppleCode(
    {
      store: (value, issuedTo) =>
        callStoreAppleToken(
          {
            fetch: (url, init) => fetch(url, init),
            projectId: getApp().options.projectId,
            idToken: () => {
              const user = getAuth().currentUser;
              if (user === null) throw new Error('auth.no_user');
              return user.getIdToken(true);
            },
            appCheckToken: readAppCheckToken,
          },
          value,
          issuedTo,
        ),
      report: (failure) => {
        logger.failure('apple.token_store_failed', failure);
      },
    },
    code,
    client,
    mustSucceed,
  );
}

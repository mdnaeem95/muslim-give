import { getApp } from '@react-native-firebase/app';
import { callDeleteGuest } from '../lib/functions-call';
import { readCallerToken } from '../auth/firebase-auth';
import { readAppCheckToken } from './app-check';

/** Asks the server to delete the old guest user (spec 9.5 step 5). */
export function deleteGuestOnServer(guestToken: string): Promise<void> {
  return callDeleteGuest(
    {
      fetch: (url, init) => fetch(url, init),
      projectId: getApp().options.projectId,
      idToken: readCallerToken,
      appCheckToken: readAppCheckToken,
    },
    guestToken,
  );
}

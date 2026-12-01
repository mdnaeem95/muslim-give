import { getAuth, signInAnonymously, signOut } from '@react-native-firebase/auth';
import type { AuthPort } from '../lib/guest-session';

/**
 * Firebase Authentication behind the app's own small interface (spec 9.1). The native SDK keeps
 * the signed-in user between launches, so `currentUid` is how the app finds its guest again.
 */
export const firebaseAuthPort: AuthPort = {
  currentUid: () => getAuth().currentUser?.uid ?? null,
  signOut: () => signOut(getAuth()),
  signInAnonymously: async () => {
    const credential = await signInAnonymously(getAuth());
    return credential.user.uid;
  },
};

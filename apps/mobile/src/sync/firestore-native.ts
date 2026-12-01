import { getApp } from '@react-native-firebase/app';
import {
  doc,
  getDoc,
  initializeFirestore,
  serverTimestamp,
  setDoc,
  writeBatch,
} from '@react-native-firebase/firestore';
import { COMMIT_TIMEOUT_MS, withTimeout, type FirestoreAccess } from '../lib/firestore-port';
import { readSystemInstant } from '../platform/system-clock';
import { schedule } from '../platform/timer';

let database: ReturnType<typeof initializeFirestore> | null = null;

/**
 * One Firestore instance with its own offline cache turned off: the outbox is the app's queue
 * (spec 8.2), and a second hidden queue inside Firestore would send writes the app thinks are
 * still waiting. Must run before anything else touches Firestore.
 */
function firestore(): ReturnType<typeof initializeFirestore> {
  database ??= initializeFirestore(getApp(), { persistence: false });
  return database;
}

const bounded = <T>(work: Promise<T>): Promise<T> => withTimeout(work, COMMIT_TIMEOUT_MS, schedule);

/** Firestore (React Native Firebase, modular API) for one user, behind the app's own interface. */
export function createFirestoreAccess(uid: string): FirestoreAccess {
  return {
    batch: () => {
      const batch = writeBatch(firestore());
      return {
        set: (path, data) => {
          batch.set(doc(firestore(), 'users', uid, ...path), { ...data });
        },
        commit: () => bounded(batch.commit()),
      };
    },
    readHlc: async (path) => {
      const snapshot = await bounded(getDoc(doc(firestore(), 'users', uid, ...path)));
      if (!snapshot.exists()) return null;
      const stored: unknown = snapshot.data()?._hlc;
      return typeof stored === 'string' ? stored : null;
    },
    serverTimestamp: () => serverTimestamp(),
    touchUser: async (schemaVersion) => {
      const reference = doc(firestore(), 'users', uid);
      const existing = await bounded(getDoc(reference));
      const now = readSystemInstant();
      const fields = existing.exists()
        ? { schemaVersion, lastSeenAt: now }
        : { schemaVersion, createdAt: now, lastSeenAt: now };
      await bounded(setDoc(reference, fields, { merge: true }));
    },
  };
}

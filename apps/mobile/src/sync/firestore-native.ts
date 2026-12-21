import { getApp } from '@react-native-firebase/app';
import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  initializeFirestore,
  limit as limitTo,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  where,
  writeBatch,
} from '@react-native-firebase/firestore';
import type { ChangeSource } from '../lib/change-watch';
import {
  COMMIT_TIMEOUT_MS,
  serverMillisOf,
  timestampParts,
  withTimeout,
  type FirestoreAccess,
} from '../lib/firestore-port';
import type { ReceiptRejection } from '../lib/receipt-upload';
import type { OfficialPort } from '../lib/official-sync';
import type { ReferencePort } from '../lib/reference-sync';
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

const timestampAt = (millis: number): Timestamp => {
  const { seconds, nanoseconds } = timestampParts(millis);
  return new Timestamp(seconds, nanoseconds);
};

const bounded = <T>(work: Promise<T>): Promise<T> => withTimeout(work, COMMIT_TIMEOUT_MS, schedule);

/**
 * The receipt files the server deleted after they were uploaded (`users/{uid}/receiptRejections`,
 * written by `onReceiptUploaded`). Reads from the server, so a phone with no connection fails
 * instead of reporting that nothing was refused. A record with no text reason is given an empty one,
 * which the queue ignores.
 */
export async function readReceiptRejections(uid: string): Promise<ReceiptRejection[]> {
  const snapshot = await bounded(
    getDocs(collection(firestore(), 'users', uid, 'receiptRejections')),
  );
  return snapshot.docs.map((found) => {
    const reason: unknown = found.data().reason;
    return { id: found.id, reason: typeof reason === 'string' ? reason : '' };
  });
}

/**
 * The server-managed reference lists (spec 12.6): `config/app` names the current version of each
 * list, and `reference/{listId}` holds it. Anyone may read them (the rules allow no writes), so no
 * sign-in is needed. Each read comes from the server, so no connection fails rather than reporting
 * that nothing changed.
 */
export const referencePort: ReferencePort = {
  readVersions: async () => {
    const snapshot = await bounded(getDoc(doc(firestore(), 'config', 'app')));
    if (!snapshot.exists()) return null;
    const versions: unknown = snapshot.data().referenceVersions;
    return versions;
  },
  readList: async (id) => {
    const snapshot = await bounded(getDoc(doc(firestore(), 'reference', id)));
    return snapshot.exists() ? snapshot.data() : null;
  },
};

/**
 * The announced Hijri month starts (spec 10.9, 12.6): `config/app` names the current version of
 * each `officialDates/{countryCode}_{hijriYear}` document. Public reads like the reference lists,
 * so no sign-in is needed, and each read comes from the server.
 */
export const officialPort: OfficialPort = {
  readVersions: async () => {
    const snapshot = await bounded(getDoc(doc(firestore(), 'config', 'app')));
    if (!snapshot.exists()) return null;
    const versions: unknown = snapshot.data().officialDatesVersions;
    return versions;
  },
  readDocument: async (key) => {
    const snapshot = await bounded(getDoc(doc(firestore(), 'officialDates', key)));
    return snapshot.exists() ? snapshot.data() : null;
  },
};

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
      const stored: unknown = snapshot.data()._hlc;
      return typeof stored === 'string' ? stored : null;
    },
    queryPage: async (name, window, limit) => {
      const constraints = [
        orderBy('_serverUpdatedAt'),
        orderBy(documentId()),
        limitTo(limit),
        ...(window.sinceMillis === null
          ? []
          : [where('_serverUpdatedAt', '>=', timestampAt(window.sinceMillis))]),
        ...(window.after === null
          ? []
          : [startAfter(timestampAt(window.after.serverMillis), window.after.docId)]),
      ];
      const snapshot = await bounded(
        getDocs(query(collection(firestore(), 'users', uid, name), ...constraints)),
      );
      return snapshot.docs.map((found) => {
        const fields = found.data();
        return {
          docId: found.id,
          fields,
          serverMillis: serverMillisOf(fields._serverUpdatedAt),
        };
      });
    },
    readDocument: async (path) => {
      const found = await bounded(getDoc(doc(firestore(), 'users', uid, ...path)));
      if (!found.exists()) return null;
      const fields = found.data();
      return { docId: found.id, fields, serverMillis: serverMillisOf(fields._serverUpdatedAt) };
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

/**
 * Live listeners for one user (spec 8.4). A collection is watched through its newest document by
 * server time: any new or changed document (a delete is a changed document, spec 7.2) becomes the
 * newest, so one document per collection is enough and the listener stays cheap.
 */
export function createFirestoreWatch(uid: string): ChangeSource {
  return {
    watchCollection: (name, onChange, onError) =>
      onSnapshot(
        query(
          collection(firestore(), 'users', uid, name),
          orderBy('_serverUpdatedAt', 'desc'),
          limitTo(1),
        ),
        () => {
          onChange();
        },
        onError,
      ),
    watchDocument: (path, onChange, onError) =>
      onSnapshot(
        doc(firestore(), 'users', uid, ...path),
        () => {
          onChange();
        },
        onError,
      ),
  };
}

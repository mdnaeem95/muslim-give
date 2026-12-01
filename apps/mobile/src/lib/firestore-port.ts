import {
  remoteFields,
  remotePath,
  remoteTable,
  type PageResult,
  type PullPort,
  type PullWindow,
  type PushPort,
  type RemoteDoc,
  type RemoteWrite,
  type StampResult,
  type WriteResult,
} from '@muslim-give/local-db';

/** The `_schema` stamped on every upload (spec 7.7). Raise it only with an expand-and-contract change. */
export const CLOUD_SCHEMA = 1;

/** One Firestore batched write. Paths are below `users/{uid}`. */
export interface FirestoreBatch {
  set(path: readonly string[], data: Readonly<Record<string, unknown>>): void;
  commit(): Promise<void>;
}

/** What the push needs from Firestore, so the logic is tested without the native SDK. */
export interface FirestoreAccess {
  batch(): FirestoreBatch;
  /** The stored `_hlc` of a document, or null when it does not exist. */
  readHlc(path: readonly string[]): Promise<string | null>;
  /** The marker that Firestore replaces with its own time when the write commits. */
  serverTimestamp(): unknown;
  /** Up to `limit` documents of a collection, in server-time then document-ID order (spec 8.4). */
  queryPage(collection: string, window: PullWindow, limit: number): Promise<readonly RemoteDoc[]>;
  /** One document, or null when it does not exist. */
  readDocument(path: readonly string[]): Promise<RemoteDoc | null>;
  /** Creates `users/{uid}` on first use and refreshes `lastSeenAt` (spec 7.6). */
  touchUser(schemaVersion: number): Promise<void>;
}

/** Firestore error codes the rules or the data cause: retrying cannot help (spec 8.3 step 5). */
const REFUSED = new Set(['permission-denied', 'invalid-argument']);

/** `firestore/permission-denied` → `permission-denied`; anything unreadable → `unknown`. */
export function firestoreCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const { code } = error as { readonly code: unknown };
    if (typeof code === 'string' && code !== '') return code.slice(code.indexOf('/') + 1);
  }
  return 'unknown';
}

/** The push's view of a failed call: refused by the rules, or worth another try. */
export function classifyFailure(error: unknown): WriteResult {
  const code = firestoreCode(error);
  return REFUSED.has(code) ? { status: 'rejected' } : { status: 'transient', code };
}

/**
 * Spec 8.3 step 2: the document written is the outbox snapshot plus `_deviceId`, `_schema` and a
 * server timestamp. The security rules check the same fields.
 */
export function createFirestorePush(access: FirestoreAccess, deviceId: string): PushPort {
  const stamp = (write: RemoteWrite): Record<string, unknown> => ({
    ...remoteFields(write.collection, write.payload),
    _deviceId: deviceId,
    _schema: CLOUD_SCHEMA,
    _serverUpdatedAt: access.serverTimestamp(),
  });

  return {
    writeBatch: async (writes): Promise<WriteResult> => {
      const batch = access.batch();
      for (const write of writes) {
        const path = remotePath(write.collection, write.recordId);
        // A collection the cloud does not know can never be accepted: refuse it, do not guess a path.
        if (path === null) return { status: 'rejected' };
        batch.set(path, stamp(write));
      }
      try {
        await batch.commit();
        return { status: 'ok' };
      } catch (error: unknown) {
        return classifyFailure(error);
      }
    },
    remoteHlc: async (collection, recordId): Promise<StampResult> => {
      const path = remotePath(collection, recordId);
      if (path === null) return { status: 'ok', hlc: null };
      try {
        return { status: 'ok', hlc: await access.readHlc(path) };
      } catch (error: unknown) {
        return { status: 'transient', code: firestoreCode(error) };
      }
    },
  };
}

/** Makes sure `users/{uid}` exists before the first upload. Returns a failure code, or null. */
export async function prepareUser(access: FirestoreAccess): Promise<string | null> {
  try {
    await access.touchUser(CLOUD_SCHEMA);
    return null;
  } catch (error: unknown) {
    return firestoreCode(error);
  }
}

/** How long a batched write may stay unanswered before the push treats it as a failed try. */
export const COMMIT_TIMEOUT_MS = 20_000;

/**
 * Firestore keeps a write waiting while the phone is offline and answers only when the server
 * does, so a push could hang for hours. This turns a long wait into a `deadline-exceeded` failure,
 * which the push retries later (spec 8.3 step 5). A write that lands afterwards is recognised by
 * its clock and counted as sent.
 */
export function withTimeout<T>(
  work: Promise<T>,
  timeoutMs: number,
  schedule: (run: () => void, delayMs: number) => () => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const cancel = schedule(() => {
      reject(Object.assign(new Error('timeout'), { code: 'firestore/deadline-exceeded' }));
    }, timeoutMs);
    work.then(
      (value) => {
        cancel();
        resolve(value);
      },
      (error: unknown) => {
        cancel();
        reject(
          error instanceof Error
            ? error
            : Object.assign(new Error('firestore.failed'), { code: firestoreCode(error) }),
        );
      },
    );
  });
}

/** A Firestore timestamp as milliseconds, microseconds kept as the fraction; 0 when it is not one. */
export function serverMillisOf(value: unknown): number {
  if (typeof value === 'object' && value !== null && 'seconds' in value && 'nanoseconds' in value) {
    const { seconds, nanoseconds } = value as {
      readonly seconds: unknown;
      readonly nanoseconds: unknown;
    };
    if (typeof seconds === 'number' && typeof nanoseconds === 'number') {
      return seconds * 1000 + nanoseconds / 1_000_000;
    }
  }
  return 0;
}

/** The whole seconds and nanoseconds of `serverMillisOf`'s milliseconds (Firestore keeps microseconds). */
export function timestampParts(millis: number): {
  readonly seconds: number;
  readonly nanoseconds: number;
} {
  const seconds = Math.floor(millis / 1000);
  const micros = Math.round((millis - seconds * 1000) * 1000);
  return { seconds, nanoseconds: micros * 1000 };
}

/** The pull's view of Firestore (spec 8.4). Any failure is worth another try, reported by code only. */
export function createFirestorePull(access: FirestoreAccess): PullPort {
  return {
    fetchPage: async (collection, window, limit): Promise<PageResult> => {
      const table = remoteTable(collection);
      if (table === null) return { status: 'ok', docs: [] };
      try {
        if (table.single) {
          const found = await access.readDocument(['singletons', table.name]);
          return { status: 'ok', docs: found === null ? [] : [found] };
        }
        return { status: 'ok', docs: await access.queryPage(table.name, window, limit) };
      } catch (error: unknown) {
        return { status: 'transient', code: firestoreCode(error) };
      }
    },
  };
}

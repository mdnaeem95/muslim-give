/** The shortest and longest a Firebase ID token can sensibly be. */
export const GUEST_TOKEN_MIN = 20;
export const GUEST_TOKEN_MAX = 4096;

/** What a verified ID token says about its user. */
export interface VerifiedToken {
  readonly uid: string;
  /** Firebase's `sign_in_provider`: `anonymous`, `password`, `google.com`, `apple.com`. */
  readonly provider: string;
}

export interface AuditEntry {
  readonly event: 'deleteGuest';
  /** A one-way hash of the deleted user's ID, never the ID itself (spec 13). */
  readonly guestHash: string;
  readonly outcome: 'deleted' | 'failed';
  readonly stage: 'data' | 'user' | 'done';
}

/** What the function needs from Firebase, so the rules are tested without it. */
export interface DeleteGuestPorts {
  /** Verifies the ID token; rejects when it is invalid, expired or revoked. */
  readonly verifyToken: (token: string) => Promise<VerifiedToken>;
  /** Deletes the user's Firestore documents and Storage objects; safe to repeat. */
  readonly deleteData: (uid: string) => Promise<void>;
  /** Deletes the Auth user; safe to repeat. */
  readonly deleteUser: (uid: string) => Promise<void>;
  readonly hash: (uid: string) => string;
  readonly audit: (entry: AuditEntry) => void;
}

export const DELETE_GUEST_FAILURES = [
  'unauthenticated',
  'invalid-argument',
  'permission-denied',
  'internal',
] as const;

/** The Firebase callable error codes this function answers with. */
export type DeleteGuestFailure = (typeof DELETE_GUEST_FAILURES)[number];

interface Deleted {
  readonly ok: true;
}

interface Refused {
  readonly ok: false;
  readonly failure: DeleteGuestFailure;
}

export type DeleteGuestOutcome = Deleted | Refused;

const refuse = (failure: DeleteGuestFailure): Refused => ({ ok: false, failure });

/** The `guestIdToken` string in the call's data, or null when it is missing or the wrong size. */
export function readGuestToken(data: unknown): string | null {
  if (typeof data !== 'object' || data === null || !('guestIdToken' in data)) return null;
  const { guestIdToken } = data as { readonly guestIdToken: unknown };
  if (typeof guestIdToken !== 'string') return null;
  if (guestIdToken.length < GUEST_TOKEN_MIN || guestIdToken.length > GUEST_TOKEN_MAX) return null;
  return guestIdToken;
}

/** True for the Admin SDK's "no such user" error, which a repeated deletion treats as done. */
export function isUserNotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) return false;
  return (error as { readonly code: unknown }).code === 'auth/user-not-found';
}

/**
 * Spec 9.5 step 5 and 12.2: after a merge, deletes the phone's old anonymous user and its data.
 * Possession of that user's own ID token (valid for one hour, and only over App Check-verified
 * calls) is the proof that the caller owned it (threat T11). The token must belong to an
 * anonymous user, so a linked account can never be deleted this way, and must not be the
 * caller's own. Nothing about the person or their records is logged.
 */
export async function handleDeleteGuest(
  ports: DeleteGuestPorts,
  callerUid: string | null,
  data: unknown,
): Promise<DeleteGuestOutcome> {
  if (callerUid === null) return refuse('unauthenticated');
  const token = readGuestToken(data);
  if (token === null) return refuse('invalid-argument');
  let verified: VerifiedToken;
  try {
    verified = await ports.verifyToken(token);
  } catch {
    return refuse('permission-denied');
  }
  if (verified.provider !== 'anonymous') return refuse('permission-denied');
  if (verified.uid === callerUid) return refuse('invalid-argument');
  const guestHash = ports.hash(verified.uid);
  try {
    await ports.deleteData(verified.uid);
  } catch {
    ports.audit({ event: 'deleteGuest', guestHash, outcome: 'failed', stage: 'data' });
    return refuse('internal');
  }
  try {
    await ports.deleteUser(verified.uid);
  } catch {
    ports.audit({ event: 'deleteGuest', guestHash, outcome: 'failed', stage: 'user' });
    return refuse('internal');
  }
  ports.audit({ event: 'deleteGuest', guestHash, outcome: 'deleted', stage: 'done' });
  return { ok: true };
}

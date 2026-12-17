/** How recently a linked user must have signed in for a deletion to be accepted (spec 9.7). */
export const RECENT_LOGIN_SECONDS = 300;

/** Who is calling, as the verified ID token says. `authTime` is when they last signed in. */
export interface AccountCaller {
  readonly uid: string;
  /** Firebase's `sign_in_provider`: `anonymous`, `password`, `google.com`, `apple.com`. */
  readonly provider: string;
  /** Seconds since 1970 of the caller's last sign-in or re-authentication. */
  readonly authTime: number;
  /** True when the call carried an App Check token that Firebase verified. */
  readonly attested: boolean;
}

export interface DeleteAccountAudit {
  readonly event: 'deleteAccount';
  /** A one-way hash of the deleted user's ID, never the ID itself (spec 13). */
  readonly uidHash: string;
  readonly outcome: 'deleted' | 'failed';
  readonly stage: 'apple' | 'data' | 'user' | 'done';
}

/** What the function needs from Firebase, so the rules are tested without it. */
export interface DeleteAccountPorts {
  /** Revokes the stored Sign in with Apple token, if there is one; safe to repeat. */
  readonly revokeApple: (uid: string) => Promise<void>;
  /** Deletes the user's Firestore documents and Storage objects; safe to repeat. */
  readonly deleteData: (uid: string) => Promise<void>;
  /** Deletes the Auth user; safe to repeat. */
  readonly deleteUser: (uid: string) => Promise<void>;
  readonly hash: (uid: string) => string;
  readonly audit: (entry: DeleteAccountAudit) => void;
}

export const DELETE_ACCOUNT_FAILURES = ['unauthenticated', 'internal'] as const;

/** The Firebase callable error codes this function answers with. */
export type DeleteAccountFailure = (typeof DELETE_ACCOUNT_FAILURES)[number];

interface Deleted {
  readonly ok: true;
}

interface Refused {
  readonly ok: false;
  readonly failure: DeleteAccountFailure;
}

export type DeleteAccountOutcome = Deleted | Refused;

const refuse = (failure: DeleteAccountFailure): Refused => ({ ok: false, failure });

/**
 * Spec 9.7 and 12.2: deletes the caller's own account and everything under it. The caller can
 * only ever delete themselves. A linked user must have signed in within the last five minutes, so
 * someone holding an unlocked phone cannot delete the account without the password; a guest has
 * nothing to sign in with, so it is exempt. The steps run in the order that lets a retry finish
 * the job: Apple token, then data, then the user last, so a failure before the last step leaves
 * the user in place and the person can try again. Nothing about the person or their records is
 * logged.
 *
 * This function does not enforce App Check, because the web deletion page (spec 9.7) is a plain
 * web page and cannot attest. The two callers it must keep out are covered separately: a linked
 * user needs a password sign-in within five minutes, and a guest, who has no password, must have
 * an attested call when `guestNeedsAttestation` is true (threat T11: a captured guest token must
 * not be enough to delete that guest). Only the app has guests, so the page is not affected.
 */
export async function handleDeleteAccount(
  ports: DeleteAccountPorts,
  caller: AccountCaller | null,
  nowSeconds: number,
  guestNeedsAttestation: boolean,
): Promise<DeleteAccountOutcome> {
  if (caller === null) return refuse('unauthenticated');
  if (caller.provider === 'anonymous' && guestNeedsAttestation && !caller.attested) {
    return refuse('unauthenticated');
  }
  if (caller.provider !== 'anonymous' && nowSeconds - caller.authTime > RECENT_LOGIN_SECONDS) {
    return refuse('unauthenticated');
  }
  const uidHash = ports.hash(caller.uid);
  const steps = [
    ['apple', ports.revokeApple],
    ['data', ports.deleteData],
    ['user', ports.deleteUser],
  ] as const;
  for (const [stage, run] of steps) {
    try {
      await run(caller.uid);
    } catch {
      ports.audit({ event: 'deleteAccount', uidHash, outcome: 'failed', stage });
      return refuse('internal');
    }
  }
  ports.audit({ event: 'deleteAccount', uidHash, outcome: 'deleted', stage: 'done' });
  return { ok: true };
}

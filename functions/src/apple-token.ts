import type { ExchangeResult, RevokeResult } from './apple-api.js';

/** The longest authorisation code accepted; Apple's are far shorter. */
export const CODE_MAX = 4096;

export interface StoreTokenAudit {
  readonly event: 'storeAppleToken';
  /** A one-way hash of the user's ID, never the ID itself (spec 13). */
  readonly uidHash: string;
  readonly outcome: 'stored' | 'refused' | 'failed';
}

/** What the function needs from Firebase and Apple, so the rules are tested without them. */
export interface StoreTokenPorts {
  /** The Apple ID (`sub`) linked to this user in Firebase Auth, or null when there is none. */
  readonly appleSubject: (uid: string) => Promise<string | null>;
  /** Exchanges the code with Apple, as the client it was issued to. */
  readonly exchange: (code: string, client: AppleClient) => Promise<ExchangeResult>;
  /** Encrypts the refresh token and stores it for this user, replacing an older one. */
  readonly save: (uid: string, refreshToken: string, client: AppleClient) => Promise<void>;
  readonly hash: (uid: string) => string;
  readonly audit: (entry: StoreTokenAudit) => void;
}

export const STORE_TOKEN_FAILURES = [
  'unauthenticated',
  'invalid-argument',
  'permission-denied',
  'unavailable',
  'internal',
] as const;

/** The Firebase callable error codes this function answers with. */
export type StoreTokenFailure = (typeof STORE_TOKEN_FAILURES)[number];

export type StoreTokenOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly failure: StoreTokenFailure };

/** Which Apple client the code was issued to: the iOS app itself, or the Services ID (Android's web flow). */
export type AppleClient = 'app' | 'web';

export interface StoreRequest {
  readonly code: string;
  readonly client: AppleClient;
}

/**
 * The code and client in the call's data, or null when the code is missing or the wrong size or
 * the client is not one we know. A call without `client` is from iOS, so it means `app`.
 */
export function readStoreRequest(data: unknown): StoreRequest | null {
  if (typeof data !== 'object' || data === null || !('code' in data)) return null;
  const { code } = data as { readonly code: unknown };
  if (typeof code !== 'string' || code.length === 0 || code.length > CODE_MAX) return null;
  const client = 'client' in data ? (data as { readonly client: unknown }).client : 'app';
  return client === 'app' || client === 'web' ? { code, client } : null;
}

/**
 * Spec 12.2: keeps the means to revoke a person's Sign in with Apple authorisation later. The app
 * sends the one-time code from the Apple sheet; the server swaps it for a refresh token, checks it
 * belongs to the Apple ID linked to the caller (so nobody can attach someone else's), and stores
 * it encrypted. Nothing about the code, the token or the person is logged.
 */
export async function handleStoreAppleToken(
  ports: StoreTokenPorts,
  uid: string | null,
  data: unknown,
): Promise<StoreTokenOutcome> {
  if (uid === null) return { ok: false, failure: 'unauthenticated' };
  const request = readStoreRequest(data);
  if (request === null) return { ok: false, failure: 'invalid-argument' };
  const uidHash = ports.hash(uid);
  const end = (outcome: 'refused' | 'failed', failure: StoreTokenFailure): StoreTokenOutcome => {
    ports.audit({ event: 'storeAppleToken', uidHash, outcome });
    return { ok: false, failure };
  };
  let subject: string | null;
  let exchanged: ExchangeResult;
  try {
    subject = await ports.appleSubject(uid);
    if (subject === null) return end('refused', 'permission-denied');
    exchanged = await ports.exchange(request.code, request.client);
  } catch {
    return end('failed', 'internal');
  }
  if (!exchanged.ok) {
    return exchanged.reason === 'rejected'
      ? end('refused', 'invalid-argument')
      : end('failed', 'unavailable');
  }
  if (exchanged.subject !== subject) return end('refused', 'permission-denied');
  try {
    await ports.save(uid, exchanged.refreshToken, request.client);
  } catch {
    return end('failed', 'internal');
  }
  ports.audit({ event: 'storeAppleToken', uidHash, outcome: 'stored' });
  return { ok: true };
}

/** A stored token as the database holds it: encrypted, with the client it was issued to. */
export interface StoredAppleToken {
  readonly ciphertext: string;
  /** Apple only accepts a revoke from the client that the token was issued to. */
  readonly clientId: string;
}

export interface RevokePorts {
  readonly load: (uid: string) => Promise<StoredAppleToken | null>;
  readonly decrypt: (stored: StoredAppleToken, uid: string) => Promise<string>;
  readonly revoke: (clientId: string, token: string) => Promise<RevokeResult>;
  readonly remove: (uid: string) => Promise<void>;
}

/**
 * Spec 9.7: revokes the user's Sign in with Apple token, if one is stored, and forgets it. A user
 * without one (a guest, an email or Google account) has nothing to do and nothing is contacted.
 * Throws when Apple could not be reached, so account deletion stops and the person can try again;
 * a token Apple already considers gone counts as done.
 */
export async function revokeStoredAppleToken(ports: RevokePorts, uid: string): Promise<void> {
  const stored = await ports.load(uid);
  if (stored === null) return;
  const token = await ports.decrypt(stored, uid);
  const result = await ports.revoke(stored.clientId, token);
  if (result === 'unavailable') throw new Error('apple.revoke_unavailable');
  await ports.remove(uid);
}

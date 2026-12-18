export const PAYLOAD_MAX = 16384;

/** Apple's event types we know by name; any other is counted as `other`. */
const KNOWN_EVENTS = [
  'consent-revoked',
  'account-delete',
  'email-enabled',
  'email-disabled',
] as const;
type KnownEvent = (typeof KNOWN_EVENTS)[number];

export interface NotificationAudit {
  readonly event: 'appleNotification';
  readonly type: KnownEvent | 'other';
  /** A one-way hash of the user's ID, never the ID itself (spec 13); null when no user matched. */
  readonly uidHash: string | null;
  readonly outcome: 'token_removed' | 'no_user' | 'ignored' | 'failed';
}

export interface NotificationPorts {
  /** Checks Apple's signature, issuer, audience and expiry; the claims, or null when invalid. */
  readonly verify: (jwt: string) => Promise<Readonly<Record<string, unknown>> | null>;
  /** The user whose Apple ID (`sub`) this is, or null when there is none. */
  readonly uidForSubject: (subject: string) => Promise<string | null>;
  /** Forgets the user's stored Apple token. */
  readonly remove: (uid: string) => Promise<void>;
  readonly hash: (uid: string) => string;
  readonly audit: (entry: NotificationAudit) => void;
}

/** The HTTP status the endpoint answers with: 200 handled, 400 not from Apple, 500 try again. */
export type NotificationStatus = 200 | 400 | 500;

/** The `payload` string in Apple's POST body, or null when it is missing or the wrong size. */
export function readPayload(body: unknown): string | null {
  if (typeof body !== 'object' || body === null || !('payload' in body)) return null;
  const { payload } = body as { readonly payload: unknown };
  if (typeof payload !== 'string' || payload.length === 0 || payload.length > PAYLOAD_MAX) {
    return null;
  }
  return payload;
}

/** The `type` and `sub` of the event inside a verified notification, or null when malformed. */
function readEvent(
  claims: Readonly<Record<string, unknown>>,
): { type: string; sub: string } | null {
  if (typeof claims.events !== 'string') return null;
  let event: unknown;
  try {
    event = JSON.parse(claims.events);
  } catch {
    return null;
  }
  if (typeof event !== 'object' || event === null) return null;
  const { type, sub } = event as { readonly type?: unknown; readonly sub?: unknown };
  return typeof type === 'string' && typeof sub === 'string' ? { type, sub } : null;
}

const known = (type: string): KnownEvent | 'other' =>
  KNOWN_EVENTS.find((name) => name === type) ?? 'other';

/**
 * Spec 12.2: what Apple tells the server (decision: drop the token and log, nothing more). When a
 * person withdraws the app's access in their Apple ID settings (`consent-revoked`) or deletes
 * their Apple ID (`account-delete`), the stored token is useless, so it is removed. No data is
 * deleted and nobody is signed out: the person may have other sign-in methods linked, and deleting
 * an account stays something the person does themselves. Other events are ignored.
 */
export async function handleAppleNotification(
  ports: NotificationPorts,
  body: unknown,
): Promise<NotificationStatus> {
  const payload = readPayload(body);
  if (payload === null) return 400;
  let claims: Readonly<Record<string, unknown>> | null;
  try {
    claims = await ports.verify(payload);
  } catch {
    return 500;
  }
  if (claims === null) return 400;
  const event = readEvent(claims);
  if (event === null) return 400;
  const type = known(event.type);
  if (type !== 'consent-revoked' && type !== 'account-delete') {
    ports.audit({ event: 'appleNotification', type, uidHash: null, outcome: 'ignored' });
    return 200;
  }
  let uidHash: string | null = null;
  try {
    const uid = await ports.uidForSubject(event.sub);
    if (uid === null) {
      ports.audit({ event: 'appleNotification', type, uidHash: null, outcome: 'no_user' });
      return 200;
    }
    uidHash = ports.hash(uid);
    await ports.remove(uid);
  } catch {
    ports.audit({ event: 'appleNotification', type, uidHash, outcome: 'failed' });
    return 500;
  }
  ports.audit({ event: 'appleNotification', type, uidHash, outcome: 'token_removed' });
  return 200;
}

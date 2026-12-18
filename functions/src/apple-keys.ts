import type { PublicJwk } from './apple-jwt.js';
import type { HttpFetch } from './http.js';

export const APPLE_KEYS_URL = 'https://appleid.apple.com/auth/keys';

/** Apple's published keys are re-read after an hour... */
export const KEYS_TTL_MILLIS = 60 * 60 * 1000;
/** ...or sooner when a token names a key not seen yet, but never more than once a minute. */
export const KEYS_MIN_REFETCH_MILLIS = 60 * 1000;

interface Cached {
  readonly at: number;
  readonly keys: ReadonlyMap<string, PublicJwk>;
}

/**
 * Apple's public keys for checking notifications, looked up by key ID and kept in memory. Apple
 * rotates them, so an unknown ID triggers one fresh read (rate-limited) before it is called unknown.
 */
export function appleKeyStore(
  http: HttpFetch,
  nowMillis: () => number,
): (kid: string) => Promise<PublicJwk | null> {
  let cache: Cached | null = null;

  async function read(at: number): Promise<Cached> {
    const response = await http(APPLE_KEYS_URL, { method: 'GET' });
    if (!response.ok) throw new Error('apple.keys_unavailable');
    const body = (await response.json()) as { readonly keys?: unknown };
    const keys = new Map<string, PublicJwk>();
    if (Array.isArray(body.keys)) {
      for (const entry of body.keys as readonly unknown[]) {
        const jwk = entry as PublicJwk & { readonly kid?: unknown };
        if (typeof jwk.kid === 'string') keys.set(jwk.kid, jwk);
      }
    }
    return { at, keys };
  }

  return async (kid) => {
    const now = nowMillis();
    if (cache !== null && now - cache.at < KEYS_TTL_MILLIS) {
      const known = cache.keys.get(kid);
      if (known !== undefined) return known;
    }
    if (cache === null || now - cache.at >= KEYS_MIN_REFETCH_MILLIS) cache = await read(now);
    return cache.keys.get(kid) ?? null;
  };
}

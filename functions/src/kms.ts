import type { HttpFetch } from './http.js';

export interface Kms {
  /** Encrypts `text`; `context` must be given again to decrypt it. Returns base64. */
  readonly encrypt: (text: string, context: string) => Promise<string>;
  readonly decrypt: (ciphertext: string, context: string) => Promise<string>;
}

export interface KmsDeps {
  /** The full key name: `projects/…/locations/…/keyRings/…/cryptoKeys/…`. */
  readonly keyName: string;
  /** A Google access token for the function's own service account. */
  readonly accessToken: () => Promise<string>;
  readonly http: HttpFetch;
}

const b64 = (text: string): string => Buffer.from(text, 'utf8').toString('base64');

/**
 * Cloud KMS over its REST API, so no extra package is needed (spec 12.2). The `context` goes in as
 * additional authenticated data: a stored token only decrypts for the user it was stored for, so
 * moving one user's stored token to another's record makes it fail rather than work. Errors carry
 * the HTTP status only, never what was sent or answered.
 */
export function createKms(deps: KmsDeps): Kms {
  async function call(
    action: 'encrypt' | 'decrypt',
    body: object,
  ): Promise<Record<string, unknown>> {
    const response = await deps.http(
      `https://cloudkms.googleapis.com/v1/${deps.keyName}:${action}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await deps.accessToken()}`,
        },
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) throw new Error(`kms.http-${String(response.status)}`);
    const answer = await response.json();
    if (typeof answer !== 'object' || answer === null) throw new Error('kms.bad_answer');
    return answer as Record<string, unknown>;
  }
  return {
    encrypt: async (text, context) => {
      const { ciphertext } = await call('encrypt', {
        plaintext: b64(text),
        additionalAuthenticatedData: b64(context),
      });
      if (typeof ciphertext !== 'string') throw new Error('kms.bad_answer');
      return ciphertext;
    },
    decrypt: async (ciphertext, context) => {
      const { plaintext } = await call('decrypt', {
        ciphertext,
        additionalAuthenticatedData: b64(context),
      });
      if (typeof plaintext !== 'string') throw new Error('kms.bad_answer');
      return Buffer.from(plaintext, 'base64').toString('utf8');
    },
  };
}

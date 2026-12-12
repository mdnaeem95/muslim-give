/** The part of `fetch` the call needs, so it is tested without a network. */
export type FetchLike = (
  url: string,
  init: {
    readonly method: 'POST';
    readonly headers: Readonly<Record<string, string>>;
    readonly body: string;
  },
) => Promise<{ readonly ok: boolean; readonly status: number }>;

export interface FunctionsDeps {
  readonly fetch: FetchLike;
  /** The Firebase project the app is configured for. */
  readonly projectId: string;
  /** The signed-in user's ID token: the call is refused without it. */
  readonly idToken: () => Promise<string>;
}

/** Spec 12.1: every function runs in Singapore. */
export const FUNCTIONS_REGION = 'asia-southeast1';

/**
 * Calls the `deleteGuest` function (spec 9.5 step 5) with the old anonymous user's ID token. It
 * speaks the callable protocol directly, so no native module is added. Rejects with an error
 * whose `code` is `functions/http-<status>`; the message never holds the tokens.
 */
export async function callDeleteGuest(deps: FunctionsDeps, guestIdToken: string): Promise<void> {
  const caller = await deps.idToken();
  const response = await deps.fetch(
    `https://${FUNCTIONS_REGION}-${deps.projectId}.cloudfunctions.net/deleteGuest`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${caller}` },
      body: JSON.stringify({ data: { guestIdToken } }),
    },
  );
  if (!response.ok) {
    throw Object.assign(new Error('functions.call_failed'), {
      code: `functions/http-${String(response.status)}`,
    });
  }
}

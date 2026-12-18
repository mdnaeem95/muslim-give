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
  /** The App Check token that proves this is the real app (spec 12.5); null when there is none. */
  readonly appCheckToken: () => Promise<string | null>;
}

/** Spec 12.1: every function runs in Singapore. */
export const FUNCTIONS_REGION = 'asia-southeast1';

/**
 * Posts to a callable function with the signed-in user's token. It speaks the callable protocol
 * directly, so no native module is added. Rejects with an error whose `code` is
 * `functions/http-<status>`, or `functions/network` when the request never got an answer; the
 * message never holds the tokens.
 */
async function postCallable(deps: FunctionsDeps, name: string, data: object): Promise<void> {
  const caller = await deps.idToken();
  const appCheck = await deps.appCheckToken();
  let response: Awaited<ReturnType<FetchLike>>;
  try {
    response = await deps.fetch(
      `https://${FUNCTIONS_REGION}-${deps.projectId}.cloudfunctions.net/${name}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${caller}`,
          ...(appCheck === null ? {} : { 'X-Firebase-AppCheck': appCheck }),
        },
        body: JSON.stringify({ data }),
      },
    );
  } catch {
    throw Object.assign(new Error('functions.call_failed'), { code: 'functions/network' });
  }
  if (!response.ok) {
    throw Object.assign(new Error('functions.call_failed'), {
      code: `functions/http-${String(response.status)}`,
    });
  }
}

/** Calls the `deleteGuest` function (spec 9.5 step 5) with the old anonymous user's ID token. */
export function callDeleteGuest(deps: FunctionsDeps, guestIdToken: string): Promise<void> {
  return postCallable(deps, 'deleteGuest', { guestIdToken });
}

/** Calls the `deleteAccount` function (spec 9.7): the signed-in user deletes their own account. */
export function callDeleteAccount(deps: FunctionsDeps): Promise<void> {
  return postCallable(deps, 'deleteAccount', {});
}

/**
 * Calls the `storeAppleToken` function (spec 12.2) with the one-time code from the Sign in with
 * Apple sheet or browser page, issued to `client`, so the server can revoke the person's Apple
 * authorisation when the account is deleted.
 */
export function callStoreAppleToken(
  deps: FunctionsDeps,
  code: string,
  client: 'app' | 'web',
): Promise<void> {
  return postCallable(deps, 'storeAppleToken', { code, client });
}

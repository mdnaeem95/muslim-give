/** Where the Apple sign-in page sends the person back to: the app, found by package and scheme. */
export interface CallbackConfig {
  /** The Android package of this project's app, e.g. `sg.muslimgive.app.staging`. */
  readonly androidPackage: string;
  /** The app's URL scheme, e.g. `muslimgive`. */
  readonly scheme: string;
}

export type CallbackOutcome =
  | { readonly status: 302; readonly location: string }
  | { readonly status: 400 };

const STATE_MAX = 256;
const CODE_MAX = 4096;
const ID_TOKEN_MAX = 8192;
const ERROR_MAX = 64;

const text = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.length > 0 && value.length <= max ? value : null;

/**
 * Spec 9.4: Android's Sign in with Apple. Apple's sign-in page, opened in a browser tab by the app,
 * ends by posting the result here (the return URL on the Services ID), and this hands it back to
 * the app. Chrome will not follow a redirect to a custom scheme after a POST, so the redirect is
 * an Android `intent:` link that names the app's package. The package and scheme come from this
 * project's settings, never from the request, so the page cannot be used to send anyone elsewhere.
 * Nothing is checked or kept here: the app signs in with the token through Firebase, which checks
 * it, and the code is useless to anyone without the key. Anything that does not look like Apple's
 * answer, or lacks the app's own `state`, gets a 400.
 */
export function handleAppleCallback(body: unknown, config: CallbackConfig): CallbackOutcome {
  if (typeof body !== 'object' || body === null) return { status: 400 };
  const fields = body as Readonly<Record<string, unknown>>;
  const state = text(fields.state, STATE_MAX);
  if (state === null) return { status: 400 };
  const error = text(fields.error, ERROR_MAX);
  const code = text(fields.code, CODE_MAX);
  const idToken = text(fields.id_token, ID_TOKEN_MAX);
  let params: Readonly<Record<string, string>>;
  if (error !== null) params = { state, error };
  else if (code !== null && idToken !== null) params = { state, code, id_token: idToken };
  else return { status: 400 };
  const query = new URLSearchParams(params).toString();
  return {
    status: 302,
    location: `intent://callback?${query}#Intent;package=${config.androidPackage};scheme=${config.scheme};end`,
  };
}

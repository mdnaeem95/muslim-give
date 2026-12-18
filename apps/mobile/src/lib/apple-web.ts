/** Where Apple's browser sign-in returns to: this app, by its URL scheme (`scheme` in app.config.ts). */
export const APPLE_RETURN_URL = 'muslimgive://callback';

const AUTHORIZE_URL = 'https://appleid.apple.com/auth/authorize';

/** Apple's browser sign-in for this build (Android), from the app config. */
export interface AppleWebConfig {
  /** The Services ID Apple knows the web sign-in by. */
  readonly servicesId: string;
  /** The `appleAuthCallback` function's address: the return URL set on the Services ID. */
  readonly callbackUrl: string;
}

/** The `appleWeb` setting in the app config, or null when this build has none. */
export function appleWebConfig(extra: unknown): AppleWebConfig | null {
  if (typeof extra !== 'object' || extra === null || !('appleWeb' in extra)) return null;
  const { appleWeb } = extra as { readonly appleWeb: unknown };
  if (typeof appleWeb !== 'object' || appleWeb === null) return null;
  const { servicesId, callbackUrl } = appleWeb as Readonly<Record<string, unknown>>;
  if (typeof servicesId !== 'string' || servicesId === '') return null;
  if (typeof callbackUrl !== 'string' || !callbackUrl.startsWith('https://')) return null;
  return { servicesId, callbackUrl };
}

const pair = (name: string, value: string): string => `${name}=${encodeURIComponent(value)}`;

/**
 * The Apple sign-in page to open in the browser tab. It asks for the email only, and for a code
 * together with an ID token, which Apple only allows with `form_post`: Apple posts the answer to
 * the callback function, which sends the person back to the app. `state` is checked when they
 * return; `nonce` is the SHA-256 of a secret kept in the app, so a stolen token cannot be replayed.
 */
export function appleAuthorizeUrl(
  config: AppleWebConfig,
  request: { readonly state: string; readonly nonce: string },
): string {
  const query = [
    pair('client_id', config.servicesId),
    pair('redirect_uri', config.callbackUrl),
    pair('response_type', 'code id_token'),
    pair('response_mode', 'form_post'),
    pair('scope', 'email'),
    pair('state', request.state),
    pair('nonce', request.nonce),
  ].join('&');
  return `${AUTHORIZE_URL}?${query}`;
}

export type AppleReturn =
  | { readonly status: 'ok'; readonly code: string; readonly idToken: string }
  | { readonly status: 'cancelled' }
  | { readonly status: 'failed' };

/** The `name=value` pairs after the `?` of a link, decoded; throws on a malformed escape. */
function fieldsOf(url: string): ReadonlyMap<string, string> {
  const fields = new Map<string, string>();
  const start = url.indexOf('?');
  if (start === -1) return fields;
  const rest = url.slice(start + 1);
  const end = rest.indexOf('#');
  for (const part of (end === -1 ? rest : rest.slice(0, end)).split('&')) {
    const equals = part.indexOf('=');
    const name = equals === -1 ? part : part.slice(0, equals);
    const value = equals === -1 ? '' : part.slice(equals + 1);
    fields.set(decodeURIComponent(name), decodeURIComponent(value.replace(/\+/g, ' ')));
  }
  return fields;
}

/**
 * Reads the link the callback function sent the person back with. Only an answer carrying the
 * `state` this app made counts; closing Apple's page is `cancelled`, not an error to report.
 */
export function parseAppleReturn(url: string, state: string): AppleReturn {
  let fields: ReadonlyMap<string, string>;
  try {
    fields = fieldsOf(url);
  } catch {
    return { status: 'failed' };
  }
  if (fields.get('state') !== state) return { status: 'failed' };
  const error = fields.get('error');
  if (error !== undefined) {
    return { status: error === 'user_cancelled_authorize' ? 'cancelled' : 'failed' };
  }
  const code = fields.get('code');
  const idToken = fields.get('id_token');
  return code !== undefined && idToken !== undefined
    ? { status: 'ok', code, idToken }
    : { status: 'failed' };
}

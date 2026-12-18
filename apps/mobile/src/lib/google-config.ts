/**
 * The Web client ID the Google sign-in step needs (Firebase console, Authentication, Google). It
 * is not a secret, and it differs by environment: an environment that has none yet gets no Google
 * button. Anything that is not a non-empty string counts as none.
 */
export function googleWebClientId(extra: unknown): string | null {
  if (typeof extra !== 'object' || extra === null || !('googleWebClientId' in extra)) return null;
  const { googleWebClientId: id } = extra as { readonly googleWebClientId: unknown };
  return typeof id === 'string' && id !== '' ? id : null;
}

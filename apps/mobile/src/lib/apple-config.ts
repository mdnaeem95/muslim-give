/**
 * Whether this build offers "Continue with Apple". It needs the Apple provider enabled in that
 * environment's Firebase project and Sign in with Apple on the app's identifier, so an environment
 * where that is not set up has no Apple button. Only an exact `true` counts.
 */
export function appleSignInEnabled(extra: unknown): boolean {
  if (typeof extra !== 'object' || extra === null || !('appleSignIn' in extra)) return false;
  return (extra as { readonly appleSignIn: unknown }).appleSignIn === true;
}

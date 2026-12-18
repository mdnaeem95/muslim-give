/** What passing Apple's code to the server needs from the phone, so it is tested without it. */
export interface AppleCodeDeps {
  /** Sends the code to the `storeAppleToken` function; rejects with a `functions/` code. */
  readonly store: (code: string) => Promise<void>;
  /** Records a failure by its code only (spec 13). */
  readonly report: (error: unknown) => void;
}

/**
 * iOS: hands the one-time authorisation code from the Sign in with Apple sheet to the server, which
 * keeps the means to revoke Apple's token when the account is deleted (spec 12.2). When signing in
 * or linking, a failure is reported and ignored: the account works without it, and deleting the
 * account asks for Apple again and passes a fresh code. At deletion `mustSucceed` is true, so no
 * account is deleted while Apple's token could be left behind.
 */
export async function passAppleCode(
  deps: AppleCodeDeps,
  code: string | null,
  mustSucceed: boolean,
): Promise<void> {
  if (code === null) {
    if (mustSucceed) throw Object.assign(new Error('apple.no_code'), { code: 'functions/no-code' });
    return;
  }
  try {
    await deps.store(code);
  } catch (error: unknown) {
    deps.report(error);
    if (mustSucceed) throw error;
  }
}

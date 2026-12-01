/** Retry delays for the silent guest sign-in (spec 9.1 step 4): 5 s, 30 s, 2 min, then on events. */
export const GUEST_RETRY_DELAYS_MS = [5_000, 30_000, 120_000] as const;

/** What the guest session needs from Firebase Authentication, so it is tested without it. */
export interface AuthPort {
  /** The signed-in Firebase user, or null. Survives app restarts, and on iOS can survive a reinstall. */
  currentUid(): string | null;
  signOut(): Promise<void>;
  /** Creates an anonymous user and returns its ID; rejects on failure. */
  signInAnonymously(): Promise<string>;
}

/** "Local only" until an anonymous user exists, then "guest" (spec 8.1). */
export type GuestState =
  | { readonly status: 'local_only' }
  | { readonly status: 'guest'; readonly uid: string };

export interface GuestDeps {
  readonly port: AuthPort;
  /** Runs `run` after `delayMs`; returns a function that cancels it. */
  readonly schedule: (run: () => void, delayMs: number) => () => void;
  readonly onChange: (state: GuestState) => void;
  /** Reports a failure by code only: never a message, never an ID (spec 13). */
  readonly report: (event: 'auth.signout_failed' | 'auth.signin_failed', code: string) => void;
}

export interface GuestSession {
  /**
   * Spec 9.1 steps 2 and 4: on a fresh install, signs out any user left in the Keychain by a
   * previous install, then signs in anonymously, retrying with back-off. The app is usable
   * throughout; nothing here blocks it.
   */
  start(freshInstall: boolean): void;
  /** The app returned to the foreground or the network came back: try again now. */
  retryNow(): void;
  stop(): void;
}

/** The error code of a failed Firebase call (`auth/network-request-failed`), or `auth.unknown`. */
export function errorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const { code } = error as { readonly code: unknown };
    if (typeof code === 'string' && code !== '') return code;
  }
  return 'auth.unknown';
}

export function createGuestSession(deps: GuestDeps): GuestSession {
  let failures = 0;
  let attempting = false;
  let stopped = false;
  let cancelRetry: (() => void) | null = null;
  let signedIn = false;

  const settle = (uid: string): void => {
    signedIn = true;
    failures = 0;
    deps.onChange({ status: 'guest', uid });
  };

  // Read through a function: TypeScript would otherwise keep the `false` it
  // learned at the top of attempt() across the awaits below.
  const isStopped = (): boolean => stopped;

  const attempt = async (): Promise<void> => {
    if (attempting || signedIn || stopped) return;
    attempting = true;
    cancelRetry = null;
    const existing = deps.port.currentUid();
    if (existing !== null) {
      attempting = false;
      settle(existing);
      return;
    }
    try {
      const uid = await deps.port.signInAnonymously();
      attempting = false;
      if (!isStopped()) settle(uid);
    } catch (error: unknown) {
      attempting = false;
      failures += 1;
      deps.report('auth.signin_failed', errorCode(error));
      const delay = GUEST_RETRY_DELAYS_MS[failures - 1];
      if (delay !== undefined && !isStopped()) {
        cancelRetry = deps.schedule(() => {
          void attempt();
        }, delay);
      }
    }
  };

  return {
    start: (freshInstall) => {
      const begin = async (): Promise<void> => {
        if (freshInstall && deps.port.currentUid() !== null) {
          try {
            await deps.port.signOut();
          } catch (error: unknown) {
            deps.report('auth.signout_failed', errorCode(error));
          }
        }
        await attempt();
      };
      void begin();
    },
    retryNow: () => {
      if (cancelRetry !== null) {
        cancelRetry();
        cancelRetry = null;
      }
      void attempt();
    },
    stop: () => {
      stopped = true;
      if (cancelRetry !== null) cancelRetry();
      cancelRetry = null;
    },
  };
}

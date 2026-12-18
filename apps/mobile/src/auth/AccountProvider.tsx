import { accountPromptDecision, type PromptState } from '@muslim-give/domain';
import {
  hasUserRecords,
  liveDonationCount,
  pendingCount,
  readPromptState,
  recordPromptShown,
  resetForAccount,
  wipeForDelete,
  wipeForSignOut,
} from '@muslim-give/local-db';
import { useRouter } from 'expo-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { dataSignal } from '../data/data-signal';
import { HOME_COUNTRY, HOME_CURRENCY, useDatabase } from '../data/DatabaseProvider';
import { syncPause } from '../data/sync-pause';
import { useProfile } from '../data/ProfileProvider';
import {
  linkEmailAccount,
  linkAppleAccount,
  linkGoogleAccount,
  type AccountMethod,
  type LinkResult,
} from '../lib/account';
import {
  requestReset,
  signInToAccount,
  signInWithAppleAccount,
  signInWithGoogleAccount,
  type ResetResult,
  type SignInDeps,
  type SignInResult,
} from '../lib/sign-in';
import { deleteMyAccount, type DeleteResult } from '../lib/delete-account';
import { signOutOfAccount, type SignOutResult } from '../lib/sign-out';
import { logger } from '../observability/logger';
import { deleteAccountOnServer } from '../platform/delete-account';
import { appleAvailable } from '../platform/apple-sign-in';
import { googleAvailable } from '../platform/google-sign-in';
import { newId } from '../platform/random';
import { removeAllReceiptFiles } from '../platform/receipt-wipe';
import { readSystemInstant, readSystemMillis } from '../platform/system-clock';
import {
  firebaseAccountPort,
  firebaseSignInPort,
  hasFirebaseUser,
  readAccountInfo,
  readGuestToken,
  reauthenticateWithApple,
  reauthenticateWithGoogle,
  reauthenticateWithPassword,
} from './firebase-auth';
import { useAdoptUser, useGuest, useStartNewGuest } from './GuestProvider';

/** Spec 9.2: the prompt shows 1.4 s after the save toast, so "recorded" lands first. */
const PROMPT_DELAY_MS = 1_400;

interface AccountApi {
  /** A sign-in method is linked to this install's user. */
  readonly linked: boolean;
  readonly email: string | null;
  /** How the person signs in (null for a guest). */
  readonly method: AccountMethod | null;
  /** This build can show the Google sheet (it has a Web client ID). */
  readonly googleAvailable: boolean;
  /** Sign in with Apple is set up for this build's environment. */
  readonly appleAvailable: boolean;
  readonly liveCount: number;
  readonly promptState: PromptState;
  /** Reads the account, the entry count and the prompt state again (after a save, say). */
  readonly refresh: () => void;
  /** Asks whether the "Create free account" prompt is due, and shows it if so (spec 9.2). */
  readonly evaluatePrompt: () => void;
  readonly linkEmail: (email: string, password: string) => Promise<LinkResult>;
  /** "Continue with Google" on a guest: links the chosen Google account (spec 9.3). */
  readonly linkGoogle: () => Promise<LinkResult>;
  /** "Continue with Apple" on a guest: links the chosen Apple ID (spec 9.3). */
  readonly linkApple: () => Promise<LinkResult>;
  /** Signs in to an existing account on a phone with no records (spec 9.5). */
  readonly signIn: (email: string, password: string) => Promise<SignInResult>;
  /** The same with the Google sheet (spec 9.5). */
  readonly signInWithGoogle: () => Promise<SignInResult>;
  /** The same with Apple (spec 9.5). */
  readonly signInWithApple: () => Promise<SignInResult>;
  readonly sendReset: (email: string) => Promise<ResetResult>;
  /** Signs out and returns the phone to a fresh guest start (spec 8.7). */
  readonly signOut: () => Promise<SignOutResult>;
  /** Deletes the account and all its data, then starts the phone again as a new guest (spec 9.7). */
  readonly deleteAccount: (password: string) => Promise<DeleteResult>;
}

const AccountContext = createContext<AccountApi | null>(null);

/**
 * What the app knows about the person's account and when to offer one (spec 9.2, 9.3). The prompt
 * is due after the 5th entry and again at the 15th entry or after 14 days, never once linked; it
 * waits while the Welcome card is open or no guest user exists yet.
 */
export function AccountProvider({ children }: { readonly children: ReactNode }): React.JSX.Element {
  const db = useDatabase();
  const guest = useGuest();
  const adopt = useAdoptUser();
  const startNewGuest = useStartNewGuest();
  const { profile } = useProfile();
  const router = useRouter();
  const [info, setInfo] = useState(readAccountInfo);
  const [liveCount, setLiveCount] = useState(() => liveDonationCount(db));
  const [promptState, setPromptState] = useState(() => readPromptState(db));
  const blocked = profile === null || !profile.welcomeSeen || guest.status !== 'guest';
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = useCallback((): void => {
    setInfo(readAccountInfo());
    setLiveCount(liveDonationCount(db));
    setPromptState(readPromptState(db));
  }, [db]);

  const evaluatePrompt = useCallback((): void => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      try {
        const now = readSystemInstant();
        const decision = accountPromptDecision({
          liveEntryCount: liveDonationCount(db),
          state: readPromptState(db),
          accountLinked: readAccountInfo().linked,
          now,
          modalOpen: blockedRef.current,
        });
        if (decision !== 'show') return;
        const shown = recordPromptShown(db, now, readSystemMillis());
        if (!shown.ok) {
          logger.error('account.prompt_failed', { code: shown.error.code });
          return;
        }
        refresh();
        router.push({ pathname: '/modals/create-account', params: { source: 'prompt' } });
      } catch (error: unknown) {
        logger.failure('account.prompt_failed', error);
      }
    }, PROMPT_DELAY_MS);
  }, [db, refresh, router]);

  // Spec 9.2: on every app open and whenever the app returns, and once the Welcome card closes or
  // the guest user appears, so a prompt that was due and deferred is not forgotten.
  useEffect(() => {
    refresh();
    evaluatePrompt();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') evaluatePrompt();
    });
    return () => {
      subscription.remove();
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, [blocked, evaluatePrompt, refresh]);

  const linkEmail = useCallback(
    async (email: string, password: string): Promise<LinkResult> => {
      const result = await linkEmailAccount(firebaseAccountPort, email, password, (event, code) => {
        logger.error(event, { code });
      });
      if (result.status === 'linked') refresh();
      return result;
    },
    [refresh],
  );

  const linkGoogle = useCallback(async (): Promise<LinkResult> => {
    const result = await linkGoogleAccount(firebaseAccountPort, (event, code) => {
      logger.error(event, { code });
    });
    if (result.status === 'linked') refresh();
    return result;
  }, [refresh]);

  const linkApple = useCallback(async (): Promise<LinkResult> => {
    const result = await linkAppleAccount(firebaseAccountPort, (event, code) => {
      logger.error(event, { code });
    });
    if (result.status === 'linked') refresh();
    return result;
  }, [refresh]);

  const signInDeps = useCallback(
    (): SignInDeps => ({
      port: firebaseSignInPort,
      hasRecords: () => hasUserRecords(db),
      guestToken: async () => {
        try {
          return await readGuestToken();
        } catch (error: unknown) {
          logger.failure('auth.guest_token_failed', error);
          return null;
        }
      },
      pauseSync: syncPause.pause,
      resumeSync: syncPause.resume,
      resetLocal: () => {
        const reset = resetForAccount(db);
        if (!reset.ok) logger.error('account.reset_failed', { code: reset.error.code });
        return reset.ok;
      },
      adopt,
      report: (event, code) => {
        logger.error(event, { code });
      },
    }),
    [adopt, db],
  );

  const signIn = useCallback(
    async (email: string, password: string): Promise<SignInResult> => {
      const result = await signInToAccount(signInDeps(), email, password);
      if (result.status === 'signed_in') refresh();
      return result;
    },
    [refresh, signInDeps],
  );

  const signInWithGoogle = useCallback(async (): Promise<SignInResult> => {
    const result = await signInWithGoogleAccount(signInDeps());
    if (result.status === 'signed_in') refresh();
    return result;
  }, [refresh, signInDeps]);

  const signInWithApple = useCallback(async (): Promise<SignInResult> => {
    const result = await signInWithAppleAccount(signInDeps());
    if (result.status === 'signed_in') refresh();
    return result;
  }, [refresh, signInDeps]);

  const sendReset = useCallback(
    (email: string): Promise<ResetResult> =>
      requestReset(firebaseSignInPort, email, (event, code) => {
        logger.error(event, { code });
      }),
    [],
  );

  const signOut = useCallback(async (): Promise<SignOutResult> => {
    const result = await signOutOfAccount({
      pending: () => pendingCount(db),
      pauseSync: syncPause.pause,
      resumeSync: syncPause.resume,
      authSignOut: () => firebaseSignInPort.signOut(),
      wipe: () => {
        const wallMillis = readSystemMillis();
        const wiped = wipeForSignOut(db, {
          installId: newId(wallMillis),
          now: readSystemInstant(),
          wallMillis,
          homeCountryCode: HOME_COUNTRY,
          homeCurrency: HOME_CURRENCY,
        });
        if (!wiped.ok) logger.error('account.signout_wipe_failed', { code: wiped.error.code });
        // The receipt files go too (spec 8.7); a file left behind counts as a failed wipe.
        return wiped.ok && removeAllReceiptFiles();
      },
      startNewGuest,
      report: (event, code) => {
        logger.error(event, { code });
      },
    });
    refresh();
    dataSignal.emit();
    return result;
  }, [db, refresh, startNewGuest]);

  const deleteAccount = useCallback(
    async (password: string): Promise<DeleteResult> => {
      const result = await deleteMyAccount(
        {
          hasFirebaseUser,
          linked: () => readAccountInfo().linked,
          // An account that signs in with Google or Apple confirms by choosing that account again.
          reauthenticate: (password) => {
            const { method } = readAccountInfo();
            if (method === 'google') return reauthenticateWithGoogle();
            if (method === 'apple') return reauthenticateWithApple();
            return reauthenticateWithPassword(password);
          },
          deleteOnServer: deleteAccountOnServer,
          pauseSync: syncPause.pause,
          resumeSync: syncPause.resume,
          authSignOut: () => firebaseSignInPort.signOut(),
          wipe: () => {
            const wallMillis = readSystemMillis();
            const wiped = wipeForDelete(db, {
              installId: newId(wallMillis),
              now: readSystemInstant(),
              wallMillis,
              homeCountryCode: HOME_COUNTRY,
              homeCurrency: HOME_CURRENCY,
            });
            return wiped.ok && removeAllReceiptFiles();
          },
          startNewGuest,
          report: (event, code) => {
            logger.error(event, { code });
          },
        },
        password,
      );
      refresh();
      dataSignal.emit();
      return result;
    },
    [db, refresh, startNewGuest],
  );

  // Records and the profile pulled from the account change what the account card shows.
  useEffect(() => dataSignal.subscribe(refresh), [refresh]);

  return (
    <AccountContext.Provider
      value={{
        linked: info.linked,
        email: info.email,
        method: info.method,
        googleAvailable,
        appleAvailable,
        liveCount,
        promptState,
        refresh,
        evaluatePrompt,
        linkEmail,
        linkGoogle,
        linkApple,
        signIn,
        signInWithGoogle,
        signInWithApple,
        sendReset,
        signOut,
        deleteAccount,
      }}
    >
      {children}
    </AccountContext.Provider>
  );
}

export function useAccount(): AccountApi {
  const api = useContext(AccountContext);
  if (api === null) throw new Error('account.missing_provider');
  return api;
}

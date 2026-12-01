import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { createGuestSession, type GuestState } from '../lib/guest-session';
import { logger } from '../observability/logger';
import { useFreshInstall } from '../data/DatabaseProvider';
import { firebaseAuthPort } from './firebase-auth';

const GuestContext = createContext<GuestState | null>(null);

/**
 * The silent anonymous account (spec 9.1 steps 2 and 4). It starts after the database is open and
 * never blocks the app: until a user exists the state is "local only", and every screen works.
 * It tries again when the app returns to the foreground. Records written meanwhile are already in
 * the outbox and upload once a user exists (spec 8.2).
 */
export function GuestProvider({ children }: { readonly children: ReactNode }): React.JSX.Element {
  const freshInstall = useFreshInstall();
  const [state, setState] = useState<GuestState>({ status: 'local_only' });

  useEffect(() => {
    const session = createGuestSession({
      port: firebaseAuthPort,
      schedule: (run, delayMs) => {
        const timer = setTimeout(run, delayMs);
        return () => {
          clearTimeout(timer);
        };
      },
      onChange: setState,
      report: (event, code) => {
        logger.error(event, { code });
      },
    });
    session.start(freshInstall);
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') session.retryNow();
    });
    return () => {
      subscription.remove();
      session.stop();
    };
  }, [freshInstall]);

  return <GuestContext.Provider value={state}>{children}</GuestContext.Provider>;
}

export function useGuest(): GuestState {
  const state = useContext(GuestContext);
  if (state === null) throw new Error('guest.missing_provider');
  return state;
}

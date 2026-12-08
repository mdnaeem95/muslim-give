import {
  readProfile,
  saveProfile,
  type ProfileChange,
  type StoredProfile,
} from '@muslim-give/local-db';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { logger } from '../observability/logger';
import { readSystemInstant, readSystemMillis } from '../platform/system-clock';
import { dataSignal } from './data-signal';
import { useDatabase } from './DatabaseProvider';

interface ProfileApi {
  /** Null only if the first open did not complete, which the database screen already reports. */
  readonly profile: StoredProfile | null;
  /** Saves the change and returns whether it was kept. The screens read the new profile at once. */
  readonly save: (change: ProfileChange) => boolean;
}

const ProfileContext = createContext<ProfileApi | null>(null);

/** One shared copy of the profile, so a change on one screen shows on the others (spec 10.12). */
export function ProfileProvider({ children }: { readonly children: ReactNode }): React.JSX.Element {
  const db = useDatabase();
  const [profile, setProfile] = useState(() => readProfile(db));
  // The account's profile can arrive after signing in on a new phone (spec 9.5).
  useEffect(
    () =>
      dataSignal.subscribe(() => {
        setProfile(readProfile(db));
      }),
    [db],
  );
  const save = (change: ProfileChange): boolean => {
    try {
      const result = saveProfile(db, change, readSystemInstant(), readSystemMillis());
      if (!result.ok) {
        logger.error('profile.save_failed', { code: result.error.code });
        return false;
      }
      setProfile(readProfile(db));
      return true;
    } catch (error: unknown) {
      logger.failure('profile.save_failed', error);
      return false;
    }
  };
  return <ProfileContext.Provider value={{ profile, save }}>{children}</ProfileContext.Provider>;
}

export function useProfile(): ProfileApi {
  const api = useContext(ProfileContext);
  if (api === null) throw new Error('profile.missing_provider');
  return api;
}

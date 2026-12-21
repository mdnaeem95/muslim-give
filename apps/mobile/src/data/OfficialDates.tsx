import { startsFor, type OfficialMonthStart } from '@muslim-give/domain';
import { readCachedOfficial, saveCachedOfficial } from '@muslim-give/local-db';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useToday } from '../clock/ClockProvider';
import { refreshOfficialDates } from '../lib/official-sync';
import { logger } from '../observability/logger';
import { readSystemInstant } from '../platform/system-clock';
import { officialPort } from '../sync/firestore-native';
import { useDatabase } from './DatabaseProvider';
import { useProfile } from './ProfileProvider';

const NONE: readonly OfficialMonthStart[] = [];

const OfficialContext = createContext<readonly OfficialMonthStart[] | null>(null);

/**
 * The month starts the home country's authority has announced (spec 10.9, R-HIJ-07): they come
 * first when the app works out a Hijri date, and "expected" goes once the month is announced. It
 * looks for new ones when the app opens, each time it comes to the front, when the day changes
 * and when the home country changes. A failure (no connection, a bad document) leaves what the
 * phone has, and what was fetched is kept on this phone, so it is there offline.
 */
export function OfficialDates({ children }: { readonly children: ReactNode }): React.JSX.Element {
  const db = useDatabase();
  const today = useToday();
  const { profile } = useProfile();
  const country = profile === null ? null : profile.homeCountryCode;
  const [cached, setCached] = useState(() => readCachedOfficial(db));
  useEffect(() => {
    if (country === null) return undefined;
    let running = false;
    let live = true;
    const refresh = (): void => {
      if (running) return;
      running = true;
      refreshOfficialDates(officialPort, readCachedOfficial(db), country, today, (document) => {
        saveCachedOfficial(db, document, readSystemInstant());
      })
        .then((result) => {
          if (result.skipped.length > 0) {
            logger.warn('official_dates.skipped', { count: result.skipped.length });
          }
          if (live && result.saved.length > 0) setCached(readCachedOfficial(db));
        })
        .catch((error: unknown) => {
          logger.failure('official_dates.refresh_failed', error);
        })
        .finally(() => {
          running = false;
        });
    };
    refresh();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      live = false;
      subscription.remove();
    };
  }, [db, country, today]);
  const starts = useMemo(
    () => (country === null ? NONE : startsFor(cached, country)),
    [cached, country],
  );
  return <OfficialContext.Provider value={starts}>{children}</OfficialContext.Provider>;
}

/** The announced month starts for the home country; empty when none are known. */
export function useOfficialStarts(): readonly OfficialMonthStart[] {
  const starts = useContext(OfficialContext);
  if (starts === null) throw new Error('official_dates.missing_provider');
  return starts;
}

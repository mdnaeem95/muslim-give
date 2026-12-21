import { currentLists, type ReferenceList } from '@muslim-give/domain';
import { readCachedLists, saveCachedList } from '@muslim-give/local-db';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { refreshReferenceLists } from '../lib/reference-sync';
import { logger } from '../observability/logger';
import { readSystemInstant } from '../platform/system-clock';
import { referencePort } from '../sync/firestore-native';
import { useDatabase } from './DatabaseProvider';

type Lists = Readonly<Record<string, ReferenceList>>;

const ReferenceContext = createContext<Lists | null>(null);

/**
 * The mosque and charity lists in use (spec 12.6): the ones bundled with the app, replaced by a
 * newer one from the server once it has been fetched. It looks for newer lists when the app opens
 * and each time it comes to the front, and a failure (no connection, a bad document) leaves the
 * lists as they were. What is fetched is kept on this phone, so it is there offline.
 */
export function ReferenceLists({ children }: { readonly children: ReactNode }): React.JSX.Element {
  const db = useDatabase();
  const [cached, setCached] = useState(() => readCachedLists(db));
  useEffect(() => {
    let running = false;
    let live = true;
    const refresh = (): void => {
      if (running) return;
      running = true;
      refreshReferenceLists(referencePort, readCachedLists(db), (list) => {
        saveCachedList(db, list, readSystemInstant());
      })
        .then((result) => {
          if (result.skipped.length > 0) {
            logger.warn('reference.lists_skipped', { count: result.skipped.length });
          }
          if (live && result.saved.length > 0) setCached(readCachedLists(db));
        })
        .catch((error: unknown) => {
          logger.failure('reference.refresh_failed', error);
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
  }, [db]);
  const lists = useMemo(() => currentLists(cached), [cached]);
  return <ReferenceContext.Provider value={lists}>{children}</ReferenceContext.Provider>;
}

/** The lists in use, by list ID. */
export function useReferenceLists(): Lists {
  const lists = useContext(ReferenceContext);
  if (lists === null) throw new Error('reference.missing_provider');
  return lists;
}

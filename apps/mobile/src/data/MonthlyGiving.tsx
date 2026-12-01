import { generateDue } from '@muslim-give/local-db';
import { useEffect, useState, type ReactNode } from 'react';
import { useToday } from '../clock/ClockProvider';
import { t } from '../i18n';
import { monthlyAddedMessage } from '../lib/monthly-view';
import { logger } from '../observability/logger';
import { readSystemInstant, readSystemMillis } from '../platform/system-clock';
import { useToast } from '../ui/Toast';
import { useDatabase } from './DatabaseProvider';

/**
 * R-REC-03, R-REC-04: adds the automatic monthly donations that have fallen due. It runs when the
 * app opens, before the screens are shown, so the log and the Dashboard already include them, and
 * again when the day changes. A failure is logged and never stops the app from opening.
 */
export function MonthlyGiving({ children }: { readonly children: ReactNode }): React.JSX.Element {
  const db = useDatabase();
  const today = useToday();
  const toast = useToast();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const result = generateDue(db, today, readSystemInstant(), readSystemMillis());
      if (result.ok) {
        const message = monthlyAddedMessage(result.value.logged, t);
        if (message !== null) toast(message);
      } else {
        logger.error('monthly.generate_failed', { code: result.error.code });
      }
    } catch (error: unknown) {
      logger.failure('monthly.generate_failed', error);
    }
    setReady(true);
  }, [db, today, toast]);

  return <>{ready ? children : null}</>;
}

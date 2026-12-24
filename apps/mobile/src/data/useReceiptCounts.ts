import { receiptCounts } from '@muslim-give/local-db';
import { useMemo } from 'react';
import { useDataVersion } from './data-signal';
import { useDatabase } from './DatabaseProvider';

/**
 * How many receipts each donation has, for the "📎" label on entries in the Log and Dashboard lists
 * (R-LOG-04). It is read again whenever the data changes, so attaching or removing a receipt on an
 * entry's own screen shows when the person comes back to a tab.
 */
export function useReceiptCounts(): ReadonlyMap<string, number> {
  const db = useDatabase();
  const dataVersion = useDataVersion();
  return useMemo(() => receiptCounts(db), [db, dataVersion]);
}

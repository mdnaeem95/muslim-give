import {
  exportDonations,
  exportReceipts,
  exportTables,
  setReceiptFile,
} from '@muslim-give/local-db';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useGuest } from '../auth/GuestProvider';
import { t } from '../i18n';
import { exportEverything, type EverythingOutcome } from '../lib/export-everything';
import { exportOutcomeKey } from '../lib/export-flow';
import { downloadReceipt } from '../lib/receipt-download';
import { logger } from '../observability/logger';
import { canShareFiles } from '../platform/export-file';
import { openZipOutput, readFileBytes, shareZip } from '../platform/export-zip';
import { createReceiptCloud } from '../platform/receipt-cloud';
import { discardFile, sha256OfFile } from '../platform/receipt-storage';
import { readSystemInstant } from '../platform/system-clock';
import { useToast } from '../ui/Toast';
import { HOME_COUNTRY, useDatabase } from './DatabaseProvider';
import { useProfile } from './ProfileProvider';

export interface EverythingProgress {
  readonly done: number;
  readonly total: number;
}

export interface EverythingRun {
  readonly progress: EverythingProgress;
  /** True from the moment Cancel is pressed until the export stops. */
  readonly cancelling: boolean;
  readonly cancel: () => void;
}

/**
 * "Export everything" (spec 10.13, R-EXP-04): starts when the screen opens, reports progress, can
 * be cancelled, and closes the screen when it ends with a message for anything but success.
 */
export function useExportEverything(): EverythingRun {
  const db = useDatabase();
  const router = useRouter();
  const toast = useToast();
  const guest = useGuest();
  const { profile } = useProfile();
  const [progress, setProgress] = useState<EverythingProgress>({ done: 0, total: 0 });
  const [cancelling, setCancelling] = useState(false);
  const cancelled = useRef(false);
  const started = useRef(false);

  const finish = useCallback(
    (outcome: EverythingOutcome): void => {
      router.back();
      if (outcome.status === 'shared') {
        if (outcome.missing === 1) toast(t('exportAll.missing.one'), 'over');
        else if (outcome.missing > 1) {
          toast(t('exportAll.missing.other', { count: outcome.missing }), 'over');
        }
      } else if (outcome.status === 'cancelled') {
        toast(t('exportAll.cancelled'));
      } else {
        toast(t(exportOutcomeKey(outcome.status)), 'over');
      }
    },
    [router, toast],
  );

  const start = useCallback((): void => {
    const cloud = guest.status === 'guest' ? createReceiptCloud(guest.uid) : null;
    void exportEverything({
      donations: () => exportDonations(db),
      tables: () => exportTables(db),
      receipts: () => exportReceipts(db),
      homeCountryCode: profile?.homeCountryCode ?? HOME_COUNTRY,
      say: (key) => t(key),
      now: readSystemInstant,
      open: openZipOutput,
      readFile: readFileBytes,
      fetchReceipt: (receipt) =>
        cloud === null
          ? Promise.resolve({ ok: false, failure: 'failed' })
          : downloadReceipt(
              {
                fetch: cloud.download,
                sha256: sha256OfFile,
                discard: discardFile,
                save: (id, path) => {
                  setReceiptFile(db, id, path);
                },
                report: (event, code) => {
                  logger.error(event, { code });
                },
              },
              receipt,
            ),
      canShare: canShareFiles,
      share: shareZip,
      cancelled: () => cancelled.current,
      progress: (done, total) => {
        setProgress({ done, total });
      },
      report: (code) => {
        logger.error(code, { code });
      },
    }).then(finish);
  }, [db, finish, guest, profile]);

  useEffect(() => {
    // The export starts once, however often the things it reads change while it runs.
    if (started.current) return;
    started.current = true;
    start();
  }, [start]);

  const cancel = useCallback((): void => {
    cancelled.current = true;
    setCancelling(true);
  }, []);

  return { progress, cancelling, cancel };
}

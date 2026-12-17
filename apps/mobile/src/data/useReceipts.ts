import {
  nextHlc,
  receiptsOf,
  addReceipt,
  removeReceipt,
  setReceiptFile,
  type StoredReceipt,
} from '@muslim-give/local-db';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useGuest } from '../auth/GuestProvider';
import { t } from '../i18n';
import type { CopyKey } from '../lib/log-view';
import { downloadReceipt, type DownloadFailure } from '../lib/receipt-download';
import { attachReceipt, type PickedFile } from '../lib/receipt-intake';
import { opensInApp, receiptFailureKey } from '../lib/receipt-view';
import { logger } from '../observability/logger';
import {
  pickReceiptFile,
  pickReceiptPhoto,
  takeReceiptPhoto,
  type PickedUri,
} from '../platform/receipt-pickers';
import { createReceiptCloud } from '../platform/receipt-cloud';
import { openWithSystem } from '../platform/receipt-open';
import {
  discardFile,
  fileSizeOf,
  processReceiptImage,
  sha256OfFile,
  storeReceiptFile,
} from '../platform/receipt-storage';
import { newId } from '../platform/random';
import { readSystemInstant, readSystemMillis } from '../platform/system-clock';
import { useToast } from '../ui/Toast';
import { dataSignal, useDataVersion } from './data-signal';
import { useDatabase } from './DatabaseProvider';

const DOWNLOAD_COPY: Readonly<Record<DownloadFailure, CopyKey>> = {
  offline: 'receipts.fail.offline',
  unavailable: 'receipts.fail.unavailable',
  corrupt: 'receipts.fail.corrupt',
  failed: 'receipts.open.failed',
};

export type ReceiptSource = 'camera' | 'library' | 'file';

export interface ReceiptsApi {
  readonly receipts: readonly StoredReceipt[];
  readonly add: (source: ReceiptSource) => void;
  readonly open: (receipt: StoredReceipt) => void;
  readonly remove: (receipt: StoredReceipt) => void;
}

/** The receipts of one donation, and attaching, opening and removing them (spec 10.11). */
export function useReceipts(donationId: string): ReceiptsApi {
  const db = useDatabase();
  const router = useRouter();
  const toast = useToast();
  const guest = useGuest();
  const version = useDataVersion();
  const [receipts, setReceipts] = useState<readonly StoredReceipt[]>(() =>
    receiptsOf(db, donationId),
  );
  const reload = useCallback(() => {
    setReceipts(receiptsOf(db, donationId));
  }, [db, donationId]);
  useEffect(reload, [reload, version]);

  const fail = (code: string, failure: unknown): void => {
    logger.failure(code, failure);
  };

  const attach = async (picked: PickedUri): Promise<void> => {
    const file: PickedFile = { donationId, uri: picked.uri, name: picked.name };
    const outcome = await attachReceipt(
      {
        attachedCount: (id) => receiptsOf(db, id).length,
        newId: () => newId(readSystemMillis()),
        processImage: processReceiptImage,
        fileSize: fileSizeOf,
        sha256: sha256OfFile,
        store: storeReceiptFile,
        discard: discardFile,
        add: (receipt) => {
          const hlc = nextHlc(db, readSystemMillis());
          if (!hlc.ok) return hlc;
          return addReceipt(db, { receipt, now: readSystemInstant(), hlc: hlc.value });
        },
        report: (code) => {
          logger.error(code, { code });
        },
      },
      file,
    );
    // The temporary copy the picker made is no longer needed, whatever happened.
    try {
      discardFile(picked.uri);
    } catch (failure: unknown) {
      fail('receipt.cleanup_failed', failure);
    }
    if (outcome.saved) {
      dataSignal.emit();
      toast(t('receipts.added'));
    } else {
      toast(t(receiptFailureKey(outcome.failure), { name: picked.name }), 'over');
    }
  };

  const add = (source: ReceiptSource): void => {
    const choose = async (): Promise<void> => {
      const picked =
        source === 'camera'
          ? await takeReceiptPhoto()
          : source === 'library'
            ? await pickReceiptPhoto()
            : await pickReceiptFile();
      if (picked === 'denied') {
        toast(t('receipts.camera.denied'), 'over');
        return;
      }
      if (picked !== null) await attach(picked);
    };
    choose().catch((failure: unknown) => {
      fail('receipt.pick_failed', failure);
      toast(t('receipts.fail.failed'), 'over');
    });
  };

  const show = (receipt: StoredReceipt, path: string): void => {
    if (opensInApp(receipt.mimeType)) {
      router.push({ pathname: '/modals/receipt', params: { uri: path, name: receipt.fileName } });
      return;
    }
    openWithSystem(path, receipt.mimeType)
      .then((opened) => {
        if (!opened) toast(t('receipts.open.failed'), 'over');
      })
      .catch((failure: unknown) => {
        fail('receipt.open_failed', failure);
        toast(t('receipts.open.failed'), 'over');
      });
  };

  /** R-RCP-06: a receipt from another phone is downloaded the first time it is opened, then kept. */
  const fetchThenShow = (receipt: StoredReceipt, uid: string): void => {
    const cloud = createReceiptCloud(uid);
    toast(t('receipts.downloading'));
    downloadReceipt(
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
    )
      .then((outcome) => {
        if (outcome.ok) {
          reload();
          show(receipt, outcome.path);
        } else {
          toast(t(DOWNLOAD_COPY[outcome.failure]), 'over');
        }
      })
      .catch((failure: unknown) => {
        fail('receipt.download_failed', failure);
        toast(t('receipts.open.failed'), 'over');
      });
  };

  const open = (receipt: StoredReceipt): void => {
    if (receipt.localPath !== null) {
      show(receipt, receipt.localPath);
    } else if (guest.status === 'guest') {
      fetchThenShow(receipt, guest.uid);
    } else {
      toast(t('receipts.open.failed'), 'over');
    }
  };

  const remove = (receipt: StoredReceipt): void => {
    try {
      const removed = removeReceipt(db, receipt.id, readSystemInstant(), readSystemMillis());
      if (!removed.ok) {
        logger.error('receipt.remove_failed', { code: removed.error.code });
        toast(t('receipts.remove.failed'), 'over');
        return;
      }
      reload();
      toast(t('receipts.removed'));
      // The record is already marked removed; a file that cannot be deleted now is only logged.
      if (removed.value !== null) {
        try {
          discardFile(removed.value);
        } catch (failure: unknown) {
          fail('receipt.cleanup_failed', failure);
        }
      }
    } catch (failure: unknown) {
      fail('receipt.remove_failed', failure);
      toast(t('receipts.remove.failed'), 'over');
    }
  };

  return { receipts, add, open, remove };
}

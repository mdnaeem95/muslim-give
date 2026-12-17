import { deleteObject, getStorage, putFile, ref } from '@react-native-firebase/storage';
import type { UploadJob } from '@muslim-give/local-db';
import { nativePath, storageCode } from '../lib/receipt-upload';

/** Where a user's receipt file lives in Cloud Storage (spec 12.4): the name is the receipt's ID. */
const objectPath = (uid: string, id: string): string => `users/${uid}/receipts/${id}`;

export interface ReceiptCloud {
  readonly upload: (job: UploadJob) => Promise<void>;
  readonly remove: (id: string) => Promise<void>;
}

/** Uploads and deletes one signed-in user's receipt files. Uploads can be resumed by the native SDK. */
export function createReceiptCloud(uid: string): ReceiptCloud {
  return {
    upload: async (job) => {
      await putFile(ref(getStorage(), objectPath(uid, job.id)), nativePath(job.localPath), {
        contentType: job.mimeType,
      });
    },
    remove: async (id) => {
      try {
        await deleteObject(ref(getStorage(), objectPath(uid, id)));
      } catch (failure: unknown) {
        // A copy that was never uploaded, or is already gone, is exactly what removal wants.
        if (storageCode(failure) !== 'storage/object-not-found') throw failure;
      }
    },
  };
}

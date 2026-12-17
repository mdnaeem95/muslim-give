import { Directory, Paths } from 'expo-file-system';
import { logger } from '../observability/logger';

/**
 * Deletes every receipt file on this phone, by removing the private receipts folder (R-RCP-04,
 * spec 9.7, 8.7). Called after the database was wiped, so no record points at a file any more.
 * Returns false, with the error code only, when the folder could not be deleted; a phone with no
 * receipts folder is already clean.
 */
export function removeAllReceiptFiles(): boolean {
  try {
    const folder = new Directory(Paths.document, 'receipts');
    if (folder.exists) folder.delete();
    return true;
  } catch (failure: unknown) {
    logger.failure('receipt.wipe_failed', failure);
    return false;
  }
}

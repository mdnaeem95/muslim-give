import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { ZipOutput } from '../lib/export-everything';
import { logger } from '../observability/logger';
import { discardFile } from './receipt-storage';

/**
 * Starts the ZIP file in the cache, replacing an older export. Bytes are written as they come, so
 * the whole export is never in memory. `close` and `discard` log a failure and never throw.
 */
export function openZipOutput(name: string): ZipOutput {
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  const handle = file.open();
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    try {
      handle.close();
    } catch (failure: unknown) {
      logger.failure('export.close_failed', failure);
    }
  };
  return {
    sink: { write: (chunk) => handle.writeBytes(chunk) },
    uri: file.uri,
    close,
    discard: () => {
      close();
      try {
        discardFile(file.uri);
      } catch (failure: unknown) {
        logger.failure('export.discard_failed', failure);
      }
    },
  };
}

/** The bytes of a file on this phone. */
export const readFileBytes = (path: string): Promise<Uint8Array> => new File(path).bytes();

/** Opens the share sheet for the ZIP. */
export const shareZip = (uri: string): Promise<void> =>
  Sharing.shareAsync(uri, { mimeType: 'application/zip', UTI: 'public.zip-archive' });

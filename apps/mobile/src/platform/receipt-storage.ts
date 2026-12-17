import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { IMAGE_LONG_EDGE, IMAGE_QUALITY, type ProcessedImage } from '../lib/receipt-intake';

/** The app's private receipts folder (R-RCP-04). It is created on first use. */
const receiptsFolder = (): Directory => {
  const folder = new Directory(Paths.document, 'receipts');
  folder.create({ idempotent: true, intermediates: true });
  return folder;
};

/** Where a receipt file called `name` goes in the private folder; the folder is created if needed. */
export const receiptTarget = (name: string): string => new File(receiptsFolder(), name).uri;

/** Copies a picked file into the private folder as `<id>.<extension>` and returns where it is. */
export async function storeReceiptFile(
  uri: string,
  id: string,
  extension: string,
): Promise<string> {
  const target = new File(receiptsFolder(), `${id}.${extension}`);
  await new File(uri).copy(target);
  return target.uri;
}

/** Deletes a stored or temporary file; a file that is already gone is not an error. */
export function discardFile(uri: string): void {
  const file = new File(uri);
  if (file.exists) file.delete();
}

export const fileSizeOf = (uri: string): number => new File(uri).size;

/** Lower-case hex SHA-256 of a file's bytes. */
export async function sha256OfFile(uri: string): Promise<string> {
  const bytes = await new File(uri).bytes();
  const digest = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * R-RCP-02: shrinks the long edge to 1,600 px and saves a JPEG at quality 0.82. Re-encoding writes
 * a new file from the pixels only, so EXIF, including the GPS location, is not carried over. HEIC
 * becomes JPEG here too. The temporary file is left for the system to clear.
 */
export async function processReceiptImage(uri: string): Promise<ProcessedImage> {
  const context = ImageManipulator.manipulate(uri);
  const original = await context.renderAsync();
  const needsResize = Math.max(original.width, original.height) > IMAGE_LONG_EDGE;
  const rendered = needsResize
    ? await (
        original.width >= original.height
          ? context.resize({ width: IMAGE_LONG_EDGE })
          : context.resize({ height: IMAGE_LONG_EDGE })
      ).renderAsync()
    : original;
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: IMAGE_QUALITY });
  return {
    uri: saved.uri,
    width: saved.width,
    height: saved.height,
    sizeBytes: fileSizeOf(saved.uri),
  };
}

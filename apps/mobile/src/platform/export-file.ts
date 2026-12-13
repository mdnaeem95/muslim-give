import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/** Writes a text file in the cache, replacing an older export, and returns where it is. */
export async function writeCacheFile(name: string, text: string): Promise<string> {
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(text);
  return file.uri;
}

export const canShareFiles = (): Promise<boolean> => Sharing.isAvailableAsync();

export const shareCsv = (uri: string): Promise<void> =>
  Sharing.shareAsync(uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text' });

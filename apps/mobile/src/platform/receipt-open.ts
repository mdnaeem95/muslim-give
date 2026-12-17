import * as Sharing from 'expo-sharing';

/** Opens a receipt that is not an image through the system's own sheet; the app never reads it (R-RCP-05). */
export async function openWithSystem(uri: string, mimeType: string): Promise<boolean> {
  if (!(await Sharing.isAvailableAsync())) return false;
  await Sharing.shareAsync(uri, { mimeType });
  return true;
}

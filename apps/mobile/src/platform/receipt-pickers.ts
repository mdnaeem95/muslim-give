import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';

/** What a picker hands back: where the temporary copy is and the name to show. Null when cancelled. */
export interface PickedUri {
  readonly uri: string;
  readonly name: string;
}

/** The camera gives no file name, so one is made up; the extension is what decides the type. */
const CAMERA_NAME = 'receipt-photo.jpg';

type PickerResult = ImagePicker.ImagePickerResult;

function fromImage(result: PickerResult, fallback: string): PickedUri | null {
  const [asset] = result.canceled ? [] : result.assets;
  return asset === undefined ? null : { uri: asset.uri, name: asset.fileName ?? fallback };
}

/** Asks for the camera only now, when the person chooses to take a photo (spec 14.1). */
export async function takeReceiptPhoto(): Promise<PickedUri | null | 'denied'> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) return 'denied';
  return fromImage(await ImagePicker.launchCameraAsync({ mediaTypes: ['images'] }), CAMERA_NAME);
}

/** The system photo picker: it needs no photo library permission on either platform (R-RCP-01). */
export async function pickReceiptPhoto(): Promise<PickedUri | null> {
  return fromImage(
    await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: false,
    }),
    CAMERA_NAME,
  );
}

/** The system document picker. Any file can be chosen; the app refuses the types it does not accept. */
export async function pickReceiptFile(): Promise<PickedUri | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    multiple: false,
    copyToCacheDirectory: true,
  });
  const [asset] = result.canceled ? [] : result.assets;
  return asset === undefined ? null : { uri: asset.uri, name: asset.name };
}

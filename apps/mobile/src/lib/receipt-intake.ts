import { MAX_RECEIPTS, MAX_RECEIPT_BYTES, type NewReceipt } from '@muslim-give/local-db';
import type { AppError, Result } from '@muslim-give/domain';

/** R-RCP-01: what can be attached, by file extension. Images are re-encoded; the rest are kept as they are. */
const ACCEPTED = new Map<string, { readonly mimeType: string; readonly image: boolean }>([
  ['jpg', { mimeType: 'image/jpeg', image: true }],
  ['jpeg', { mimeType: 'image/jpeg', image: true }],
  ['png', { mimeType: 'image/png', image: true }],
  ['heic', { mimeType: 'image/heic', image: true }],
  ['heif', { mimeType: 'image/heif', image: true }],
  ['webp', { mimeType: 'image/webp', image: true }],
  ['pdf', { mimeType: 'application/pdf', image: false }],
  ['eml', { mimeType: 'message/rfc822', image: false }],
  ['msg', { mimeType: 'application/vnd.ms-outlook', image: false }],
  ['doc', { mimeType: 'application/msword', image: false }],
  [
    'docx',
    {
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      image: false,
    },
  ],
]);

/** R-RCP-02: the long edge of a stored image, and the JPEG quality it is saved at. */
export const IMAGE_LONG_EDGE = 1600;
export const IMAGE_QUALITY = 0.82;

const MAX_NAME_LENGTH = 100;
const UNSAFE_CHARACTERS = '<>:"|?*';

/** The part of a name after its last dot, in lower case, or '' when there is none. */
const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
};

/** The extension a stored file of this type gets, or null for a type the app does not accept. */
export function extensionForMime(mimeType: string): string | null {
  for (const [extension, kind] of ACCEPTED) {
    if (kind.mimeType === mimeType) return extension;
  }
  return null;
}

/** What kind of file this is, or null when it cannot be attached (R-RCP-01). */
export function classifyReceipt(
  name: string,
): { readonly extension: string; readonly mimeType: string; readonly image: boolean } | null {
  const extension = extensionOf(name);
  const found = ACCEPTED.get(extension);
  return found === undefined ? null : { extension, ...found };
}

/**
 * A file name that is safe to store and show: no folders, no control characters or characters
 * that break file systems, at most 100 characters with the extension kept (spec 7.3).
 */
export function receiptFileName(raw: string): string {
  const last = raw.slice(Math.max(raw.lastIndexOf('/'), raw.lastIndexOf('\\')) + 1);
  const cleaned = Array.from(last)
    .filter(
      (c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127 && !UNSAFE_CHARACTERS.includes(c),
    )
    .join('')
    .trim();
  if (cleaned === '' || cleaned === '.') return 'receipt';
  if (cleaned.length <= MAX_NAME_LENGTH) return cleaned;
  const extension = extensionOf(cleaned);
  const tail = extension === '' || extension.length > 10 ? '' : `.${extension}`;
  return cleaned.slice(0, MAX_NAME_LENGTH - tail.length) + tail;
}

/** The name an image is stored under after it was re-encoded as JPEG. */
export const jpegName = (name: string): string => {
  const dot = name.lastIndexOf('.');
  const stem = dot <= 0 ? name : name.slice(0, dot);
  return receiptFileName(`${stem.slice(0, MAX_NAME_LENGTH - 4)}.jpg`);
};

export const RECEIPT_FAILURES = [
  'unsupported',
  'too_many',
  'too_big',
  'donation_missing',
  'failed',
] as const;

/** Why a file was not attached (R-RCP-01, R-RCP-03). */
export type ReceiptFailure = (typeof RECEIPT_FAILURES)[number];

export type IntakeOutcome =
  | { readonly saved: true }
  | { readonly saved: false; readonly failure: ReceiptFailure };

/** A picked file, as the system picker hands it over. */
export interface PickedFile {
  readonly donationId: string;
  /** Where the picker left the file (a temporary copy). */
  readonly uri: string;
  /** The name the person sees; the picker's own name, or the camera's. */
  readonly name: string;
}

/** An image after it was resized and re-encoded as JPEG without metadata (R-RCP-02). */
export interface ProcessedImage {
  readonly uri: string;
  readonly width: number;
  readonly height: number;
  readonly sizeBytes: number;
}

/** What attaching needs from the phone, so the sequence is tested without a file system or camera. */
export interface IntakeDeps {
  /** How many live receipts the donation has. */
  readonly attachedCount: (donationId: string) => number;
  readonly newId: () => string;
  /** Resizes to `IMAGE_LONG_EDGE`, re-encodes as JPEG at `IMAGE_QUALITY`, drops all metadata. */
  readonly processImage: (uri: string) => Promise<ProcessedImage>;
  readonly fileSize: (uri: string) => number;
  /** Lower-case hex SHA-256 of the file's bytes. */
  readonly sha256: (uri: string) => Promise<string>;
  /** Copies the file into the app's private receipts folder and returns where it is now. */
  readonly store: (uri: string, id: string, extension: string) => Promise<string>;
  readonly discard: (path: string) => void;
  /** Saves the record and queues it, in one step (`addReceipt`). */
  readonly add: (receipt: NewReceipt) => Result<void, AppError>;
  readonly report: (code: 'receipt.intake_failed') => void;
}

/**
 * Attaches a picked file to a donation: the file goes to private storage first, so this works
 * offline (R-RCP-04), and only then is the record saved. A file that cannot be recorded is removed
 * again, so no orphan stays on the phone.
 */
export async function attachReceipt(deps: IntakeDeps, picked: PickedFile): Promise<IntakeOutcome> {
  const kind = classifyReceipt(picked.name);
  if (kind === null) return { saved: false, failure: 'unsupported' };
  if (deps.attachedCount(picked.donationId) >= MAX_RECEIPTS) {
    return { saved: false, failure: 'too_many' };
  }
  let stored: string | null = null;
  try {
    const processed = kind.image
      ? await deps.processImage(picked.uri)
      : { uri: picked.uri, width: null, height: null, sizeBytes: deps.fileSize(picked.uri) };
    if (processed.sizeBytes > MAX_RECEIPT_BYTES) return { saved: false, failure: 'too_big' };
    const id = deps.newId();
    const extension = kind.image ? 'jpg' : kind.extension;
    const sha256 = await deps.sha256(processed.uri);
    stored = await deps.store(processed.uri, id, extension);
    const added = deps.add({
      id,
      donationId: picked.donationId,
      fileName: kind.image ? jpegName(receiptFileName(picked.name)) : receiptFileName(picked.name),
      mimeType: kind.image ? 'image/jpeg' : kind.mimeType,
      sizeBytes: processed.sizeBytes,
      sha256,
      width: processed.width,
      height: processed.height,
      localPath: stored,
    });
    if (added.ok) return { saved: true };
    deps.discard(stored);
    return {
      saved: false,
      failure: added.error.code === 'receipt.too_many' ? 'too_many' : 'donation_missing',
    };
  } catch {
    if (stored !== null) deps.discard(stored);
    deps.report('receipt.intake_failed');
    return { saved: false, failure: 'failed' };
  }
}

/** Spec 10.11 R-RCP-03 and decision D-14: the most one file and one user may hold. */
export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;
export const USER_QUOTA_BYTES = 500 * 1024 * 1024;

/**
 * The quota to enforce: `RECEIPT_QUOTA_BYTES` when it is a whole number of at least 1, otherwise 500 MB.
 * Only staging sets it, to try the "storage full" message without uploading 500 MB.
 */
export function userQuotaBytes(setting: string | undefined): number {
  if (setting === undefined || !/^\d+$/.test(setting)) return USER_QUOTA_BYTES;
  const bytes = Number(setting);
  return bytes >= 1 ? bytes : USER_QUOTA_BYTES;
}

/** The bytes at the start of a file that a check looks at. */
export const HEADER_BYTES = 12;

/** `users/{uid}/receipts/{receiptId}`: the only path a receipt file can have (spec 12.4). */
const RECEIPT_PATH = /^users\/([A-Za-z0-9]{1,128})\/receipts\/([A-Za-z0-9-]{1,64})$/;

/** The content types Storage rules allow (`storage.rules`), each with how its first bytes must look. */
type Signature = (head: Uint8Array) => boolean;

const startsWith =
  (...bytes: number[]): Signature =>
  (head) =>
    bytes.every((byte, index) => head[index] === byte);

const ascii = (text: string): number[] => Array.from(text, (char) => char.charCodeAt(0));

const OLE = startsWith(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);

const SIGNATURES: ReadonlyMap<string, Signature> = new Map<string, Signature>([
  ['image/jpeg', startsWith(0xff, 0xd8, 0xff)],
  ['image/png', startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)],
  [
    'image/webp',
    (head) =>
      startsWith(...ascii('RIFF'))(head) && ascii('WEBP').every((byte, i) => head[8 + i] === byte),
  ],
  ['application/pdf', startsWith(...ascii('%PDF-'))],
  ['application/msword', OLE],
  ['application/vnd.ms-outlook', OLE],
  [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    startsWith(0x50, 0x4b, 0x03, 0x04),
  ],
  // An email is plain text with no fixed marker; a NUL byte in the start means it is not one.
  ['message/rfc822', (head) => head.length > 0 && !head.includes(0)],
]);

export const REJECTIONS = ['too_big', 'type_not_allowed', 'type_mismatch', 'over_quota'] as const;

/** Why an uploaded file was deleted. */
export type Rejection = (typeof REJECTIONS)[number];

export interface ReceiptAudit {
  readonly event: 'receiptChecked';
  /** A one-way hash of the owner's ID, never the ID, the receipt ID or a file name (spec 13). */
  readonly uidHash: string;
  readonly outcome: 'kept' | Rejection;
}

/** What the check needs from Cloud Storage, so the rules are tested without it. */
export interface ReceiptPorts {
  /** What one user may hold under `users/{uid}/receipts/`, in bytes (`userQuotaBytes`). */
  readonly quotaBytes: number;
  /** The first `count` bytes of the file. */
  readonly readHead: (name: string, count: number) => Promise<Uint8Array>;
  /** The bytes held under `users/{uid}/receipts/`, this file included. */
  readonly usedBytes: (uid: string) => Promise<number>;
  readonly deleteFile: (name: string) => Promise<void>;
  /** Records that this receipt's file was refused, for the app to read (`users/{uid}/receiptRejections/{id}`). */
  readonly flag: (uid: string, receiptId: string, reason: Rejection) => Promise<void>;
  /** Removes the record of an earlier refusal of this receipt. */
  readonly clearFlag: (uid: string, receiptId: string) => Promise<void>;
  readonly hash: (uid: string) => string;
  readonly audit: (entry: ReceiptAudit) => void;
}

/** The file Storage reports as finalised. */
export interface UploadedFile {
  readonly name: string;
  readonly size: number;
  readonly contentType: string | undefined;
}

export type ReceiptCheck = 'ignored' | 'kept' | Rejection;

/** Why a file is refused, or null when it passes; the quota is checked last because it costs a listing. */
async function judge(
  ports: ReceiptPorts,
  file: UploadedFile,
  uid: string,
): Promise<Rejection | null> {
  if (file.size > MAX_RECEIPT_BYTES) return 'too_big';
  const signature = file.contentType === undefined ? undefined : SIGNATURES.get(file.contentType);
  if (signature === undefined) return 'type_not_allowed';
  const head = await ports.readHead(file.name, HEADER_BYTES);
  if (!signature(head)) return 'type_mismatch';
  return (await ports.usedBytes(uid)) > ports.quotaBytes ? 'over_quota' : null;
}

/**
 * Spec 12.2, `onReceiptUploaded`. A file that is too big, of a type the rules do not allow, whose
 * first bytes do not match its declared type, or that takes its owner over the quota is deleted, and
 * the refusal is recorded for the app, which then says the file is not in the cloud (spec 10.11).
 * A file that passes clears any earlier record for that receipt. Anything outside `users/{uid}/receipts/{id}` is left alone. Nothing but the outcome and a hash of
 * the owner is logged.
 */
export async function checkReceipt(ports: ReceiptPorts, file: UploadedFile): Promise<ReceiptCheck> {
  const match = RECEIPT_PATH.exec(file.name);
  const uid = match?.[1];
  if (uid === undefined) return 'ignored';
  const rejection = await judge(ports, file, uid);
  const receiptId = file.name.slice(file.name.lastIndexOf('/') + 1);
  if (rejection === null) {
    await ports.clearFlag(uid, receiptId);
  } else {
    await ports.deleteFile(file.name);
    await ports.flag(uid, receiptId, rejection);
  }
  ports.audit({ event: 'receiptChecked', uidHash: ports.hash(uid), outcome: rejection ?? 'kept' });
  return rejection ?? 'kept';
}

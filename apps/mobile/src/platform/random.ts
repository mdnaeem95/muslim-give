import { uuidV7 } from '@muslim-give/domain';
import { getRandomBytes } from 'expo-crypto';

/** A new time-ordered ID (UUID v7) from the phone's secure random source (spec 7.2). */
export function newId(wallMillis: number): string {
  const id = uuidV7(wallMillis, Array.from(getRandomBytes(10)));
  if (!id.ok) throw new Error(id.error.code);
  return id.value;
}

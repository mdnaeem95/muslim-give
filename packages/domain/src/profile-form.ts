import { err, ok, type AppError, type Result } from './result.js';

/** Spec 7.5: the longest name the profile keeps. The text box stops typing here too. */
export const NAME_MAX = 30;

/** The name as it will be saved: trimmed, and no longer than 30 characters. */
export function checkName(text: string): Result<string, AppError> {
  const name = text.trim();
  return name.length > NAME_MAX ? err({ code: 'profile.name_too_long' }) : ok(name);
}

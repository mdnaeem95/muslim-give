import type { Tell } from './dashboard-view';
import type { CopyKey } from './log-view';

/** R-REC-04: what the toast says after automatic months were added; nothing when none were. */
export function monthlyAddedMessage(logged: number, tell: Tell): string | null {
  if (logged === 0) return null;
  const key: CopyKey = logged === 1 ? 'monthly.added.one' : 'monthly.added.other';
  return tell(key, { count: logged });
}

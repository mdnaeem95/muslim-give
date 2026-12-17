import type { SqlExecutor } from './executor.js';
import { requeueAll } from './merge.js';

/**
 * Spec 9.6: the guest's user was removed on the server, and the phone is about to sign in as a new
 * anonymous user. Everything queued for the old user is dropped, the pull positions start over
 * (the new user's account is empty), and every record on the phone, receipt files included, is
 * queued again to upload as the new user. All in one transaction, so a failure changes nothing.
 */
export function restartAsNewUser(db: SqlExecutor): void {
  db.transaction(() => {
    db.run('delete from outbox');
    db.run('delete from sync_state');
    requeueAll(db);
  });
}

import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { parseArguments, repeatDeletions } from './restore-deletions.js';

/**
 * Connects `repeatDeletions` to a restored Firestore database and to Firebase Auth. It is run by
 * hand after a restore (docs/runbooks/restore-and-drill.md) and is never deployed as a function;
 * `index.ts` does not import it. All of its rules are in `restore-deletions.ts`, which has the tests.
 */
async function main(argv: readonly string[]): Promise<void> {
  const parsed = parseArguments(argv);
  if (!parsed.ok) {
    process.stderr.write(`${parsed.message}\n`);
    process.exitCode = 2;
    return;
  }
  const { project, database } = parsed.options;
  const app = initializeApp({ projectId: project });
  const restored = getFirestore(app, database);
  const auth = getAuth(app);
  const outcome = await repeatDeletions(
    {
      listRestoredUids: async () => {
        const refs = await restored.collection('users').listDocuments();
        return refs.map((ref) => ref.id);
      },
      findExisting: async (uids) => {
        const found = await auth.getUsers(uids.map((uid) => ({ uid })));
        return found.users.map((user) => user.uid);
      },
      deleteRestored: async (uid) => {
        await restored.recursiveDelete(restored.doc(`users/${uid}`));
      },
      report: (line) => {
        process.stdout.write(`${line}\n`);
      },
    },
    parsed.options,
  );
  if (outcome.refused !== null || outcome.failed > 0) process.exitCode = 1;
}

main(process.argv.slice(2)).catch((error: unknown) => {
  process.stderr.write(`Stopped: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});

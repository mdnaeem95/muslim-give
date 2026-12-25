# Restore, and the quarterly restore drill

Spec 20.3, decision D-31. Read it all once now, before you need it. Run the drill every quarter and record it in the evidence file for the phase.

## What is protected, and what is not

| What                                             | Protected by                                                    | Restore with                                             |
| ------------------------------------------------ | --------------------------------------------------------------- | -------------------------------------------------------- |
| Firestore: records, plans, lists, official dates | Point-in-time recovery (7 days) and a daily backup kept 35 days | This runbook                                             |
| Receipt files (Cloud Storage)                    | 7-day soft delete only                                          | `gcloud storage restore` within 7 days; not covered here |
| Accounts (Firebase Authentication)               | Nothing                                                         | Cannot be restored. A deleted account stays deleted      |
| The phone's own copy                             | Weekly local copies and the person's phone backup               | The app, on that phone                                   |

A restore **never** goes over the live database. It always goes into a new database in the same project, which you then check and bring things back from.

Two things a restore gets wrong, which the steps below deal with:

1. It brings back people who deleted their account after the backup date. Their data must stay gone (privacy policy, PDPA). Step 4 removes them before anyone is let back in.
2. A restored database has the data but not the rules or the indexes. Those belong to a database, and a new one starts without them (step 6).

## Before you start

On your Mac, in the repository:

```sh
cd ~/muslim-give
git checkout main
git pull origin main
pnpm install
pnpm --filter @muslim-give/functions build
gcloud auth login
gcloud auth application-default login
gcloud config set project muslimgive-prod
```

You need to be an owner of `muslimgive-prod`. There are two sign-ins on purpose: `gcloud auth login` is for the `gcloud` commands, and `gcloud auth application-default login` is for the repeat-deletions script, which reads Firebase Authentication and Firestore as you. If the script complains about a quota project, run `gcloud auth application-default set-quota-project muslimgive-prod`.

## A real restore

1. **Write it down.** Open an incident note (spec 20.4): the time, what was seen, who saw it. Do not restore on a hunch. If it is a bad write or an accidental delete in the last 7 days, use the point-in-time route in step 2. For anything older, or the whole database lost, use a backup.

2. **Restore into a new database.** Use the date as the name, for example `restore-20261225`. Database names are lower-case letters, digits and hyphens.

   From a backup (pick one from the list; it prints the snapshot time of each):

   ```sh
   gcloud firestore backups list --location=asia-southeast1 --project muslimgive-prod --format='table(name,snapshotTime)'
   gcloud firestore databases restore \
     --source-backup=projects/muslimgive-prod/locations/asia-southeast1/backups/BACKUP_ID \
     --destination-database=restore-20261225 --project muslimgive-prod
   ```

   Or from a moment in the last 7 days (a whole minute, in UTC, with `Z`, not in the future and not more than 7 days ago; the live database is not changed):

   ```sh
   gcloud firestore databases clone \
     --source-database='(default)' --snapshot-time=2026-12-25T01:30:00Z \
     --destination-database=restore-20261225 --project muslimgive-prod
   ```

   Then wait until the operation is done. It can take from minutes to much longer for a large database:

   ```sh
   gcloud firestore operations list --database=restore-20261225 --project muslimgive-prod
   ```

   Look for `done: true`. Do not carry on before that.

3. **Look at it.** In the Firebase console, open Firestore for `muslimgive-prod` and choose `restore-20261225` from the database list. Check that the data you wanted back is there and complete. If it is not, the restore point was wrong: delete this database (step 8) and restore from another.

4. **Repeat the deletions.** This removes the restored records of everyone whose account no longer exists, whether they deleted it or `retentionSweep` removed the guest. It reads the Authentication accounts and the restored database, and changes only the restored database.

   First a dry run, which deletes nothing:

   ```sh
   cd ~/muslim-give
   node functions/lib/repeat-deletions-cli.js --project muslimgive-prod --database restore-20261225
   ```

   It prints the number of restored users, how many still have an account, how many do not, and the one-way hashed ID of each one it would delete. The hashes are the same ones the `deleteAccount` log lines carry, so you can search the logs for any of them. Check that the number is believable: it should be about the number of people who deleted their account since the backup. Then delete for real:

   ```sh
   node functions/lib/repeat-deletions-cli.js --project muslimgive-prod --database restore-20261225 --apply
   ```

   Run the dry run once more. It must say there are no users without an account, and nothing is to be deleted. Do not go on until it does.

   The script stops, and changes nothing, in three cases. It will say which:
   - **The restored database has no users:** the database name is wrong.
   - **No restored user has an account:** the project is wrong, or you do not have access.
   - **More than half have no account:** most likely the wrong project or a failed lookup. Only if you have checked and it is really right, add `--allow-many`.

   It never runs on `(default)`.

5. **Decide what comes back, and get the owner's approval.** Bringing back one person's records at their request has its own runbook (owner approval and a log entry are required). Bringing back many records or the whole database needs the owner's decision in the incident note first.

6. **Bring it back.** Export the restored database to a temporary bucket and import it into the database that needs it. Importing writes every document in the export over the document with the same ID and does not delete anything else, so import into `(default)` only when that is what you want:

   ```sh
   gcloud storage buckets create gs://muslimgive-prod-restore-tmp --location=asia-southeast1 --project muslimgive-prod --uniform-bucket-level-access
   gcloud firestore export gs://muslimgive-prod-restore-tmp/restore-20261225 --database=restore-20261225 --project muslimgive-prod
   gcloud firestore import gs://muslimgive-prod-restore-tmp/restore-20261225/EXPORT_FOLDER --database='(default)' --project muslimgive-prod
   ```

   `EXPORT_FOLDER` is the folder the export created; list it with `gcloud storage ls gs://muslimgive-prod-restore-tmp/restore-20261225/`. To bring back only some collections, add `--collection-ids=donations,receipts` to both commands.

   **Replacing the whole live database has not been rehearsed.** The apps, rules, indexes and functions all use `(default)`, so a cutover means deleting `(default)` (delete protection must be turned off first) and restoring into a database with that name, or importing into a fresh `(default)`. Whether a restore can target the name `(default)` is the first thing to check in the drill below. Until the drill has answered it, do not plan an incident around it. A database that starts empty has no rules and no indexes: deploy them with `cd ~/muslim-give/firebase && npx firebase deploy --only firestore --project muslimgive-prod` before anyone is let back in.

7. **Check and let people back in.** Open the app on a test phone against production and see a known account's records. Look at the function error rate and the rule denials for a few minutes (spec 20.2).

8. **Clean up.** Restored databases and the bucket are billed while they exist:

   ```sh
   gcloud firestore databases delete --database=restore-20261225 --project muslimgive-prod
   gcloud storage rm --recursive gs://muslimgive-prod-restore-tmp
   gcloud storage buckets delete gs://muslimgive-prod-restore-tmp
   ```

9. **Write the post-incident review** within 5 working days (spec 20.4), including anything in this runbook that was wrong.

## Known limits

- **Records a person deleted one by one** after the backup date are not repeated by the script, which works on whole accounts. They stay as tombstones for 90 days, and the phone that deleted them still has its own copy, so a signed-in phone corrects the cloud copy at its next sync. Do not promise anyone more than that.
- **Receipt files** are not in a Firestore backup. A restored receipt record can point at a file that was deleted since. The file's own 7-day soft delete is the only way back.
- **A restored database starts with no rules and no indexes** (step 6).
- Restoring takes the time it takes. Nothing here has a promised recovery time yet; the drill below measures one.

## Quarterly drill

The drill is steps 2, 3, 4 and 8, plus a rehearsal of step 6 into a second throwaway database so the live one is never involved. Allow a couple of hours the first time. The first time, it also answers the open question about a cutover. Use your own production account as the "known account": sign in on your phone, make sure it has a few donations, and note how many.

1. **Start the clock.** Write down the time.
2. **Restore the newest backup into `restore-drill`** (step 2, from a backup) and wait for `done: true`. Note how long it took and which backup (its snapshot time) you used.
3. **Look at it** (step 3). Find your known account's `users/{uid}` document in the console and count its donations. They should match what the backup had, which can be a day old.
4. **Run the repeat-deletions dry run** against `restore-drill` (step 4). Write down the three counts. Then run it with `--apply` and a second dry run, which must find nothing. This is safe: it only changes `restore-drill`.
5. **Rehearse the export and import into a second database**, never `(default)`:

   ```sh
   gcloud firestore databases create --database=import-drill --location=asia-southeast1 --project muslimgive-prod
   gcloud storage buckets create gs://muslimgive-prod-restore-tmp --location=asia-southeast1 --project muslimgive-prod --uniform-bucket-level-access
   gcloud firestore export gs://muslimgive-prod-restore-tmp/drill --database=restore-drill --project muslimgive-prod
   gcloud storage ls gs://muslimgive-prod-restore-tmp/drill/
   gcloud firestore import gs://muslimgive-prod-restore-tmp/drill/EXPORT_FOLDER --database=import-drill --project muslimgive-prod
   gcloud firestore operations list --database=import-drill --project muslimgive-prod
   ```

   When the import is done, look at `import-drill` in the console and check that your known account's donations are there. If the export or import fails with a permission error, copy the message exactly (without any tokens) so the missing role can be named.

6. **The cutover question (first drill only).** In a throwaway project or only after reading Google's current documentation, find out whether `gcloud firestore databases restore --destination-database='(default)'` is accepted when no `(default)` database exists. Do **not** test it on `muslimgive-prod`. Record what you found in the evidence entry and change step 6 above to say it.
7. **Clean up** (step 8), and also `gcloud firestore databases delete --database=import-drill --project muslimgive-prod`. Run `gcloud firestore databases list --project muslimgive-prod` and check that only `(default)` is left.
8. **Stop the clock and record it** in `docs/evidence/phase-1.md` (or the current phase file): the date, the backup used, the time each step took, the three counts from step 4, whether the import matched, what went wrong, and what you changed in this runbook.

If a step does not work as written, fix this runbook in the same pull request that records the drill. A runbook that was never followed is not a runbook.

# Restoring a person's records from tombstones

Spec 12.2, 20.5. Use this only when a person asks for records back that were deleted, most often after choosing "Keep the records on this phone" when merging two accounts (spec 8.x), or after deleting a donation by mistake.

**This is manual, and it has not been rehearsed.** No script does it. Treat the first real request as the rehearsal: go slowly, write down what you did, and fix this file afterwards.

## What exists to restore

- A deleted record is not removed. It stays as a document with `_deleted: true`, in `users/<uid>/<collection>/<id>`. The collections are `donations`, `receipts`, `recurringRules`, `recurringOccurrences`, `reminders`, `eidPlans`, `eidPeople` and `eidPacketGroups`.
- The nightly retention sweep removes tombstones **90 days** after they were written (`TOMBSTONE_DAYS`). The spec promises 30 days for records replaced in a merge; in practice the sweep keeps them 90, so 30 days is the safe thing to tell the person.
- A receipt's **file** is a separate matter: when a receipt is deleted the file in Storage may already have been removed. Check `users/<uid>/` in Storage before you promise a receipt's picture.
- If the person **deleted their account**, nothing is restorable from tombstones: the data and the Auth user are gone. The only copy is a backup (see `restore-and-drill.md`), and it is not restored for one person.

## Before you touch anything

1. **The owner approves each request** (you, as the DPO), and writes down: the date, why, which records, and who asked. This log has no names or email addresses of other people in it, and the person is identified only by the hash of their ID (below).
2. **Verify the requester.** The app has no support login. Accept a request only from the email address on the account (a person signed in with email, Google or Apple), by replying to a message you send to that address that asks for the date and rough amount of the records. A **guest** account has no email, so a request cannot be verified: decline, and say why.
3. **Find the user ID.** Firebase console, Authentication, search the email. Copy the UID. Never paste it into chat, issues or the log; the log holds its hash. To get the hash: `printf %s '<uid>' | shasum -a 256 | cut -c1-16`.

## Steps

1. In Firestore for `muslimgive-prod`, open `users/<uid>/<collection>` and find the documents with `_deleted: true`. Look at `updatedAt` to match the day the person remembers. Do not read more of the person's data than you need to find the right records.
2. For each record to bring back, edit the document in the console:
   - `_deleted`: set to `false`.
   - `_hlc`: must be **higher than the value it has now**, or the server rules refuse the write and phones ignore it. It is `<15-digit millis>-<5-digit counter>-<device id>`. Use the current time in milliseconds, padded to 15 digits, then `-00000-support`. Example: `001798000000000-00000-support`. Get the current millis from a terminal: `printf '%015d\n' $(($(date +%s) * 1000))`.
   - `_serverUpdatedAt`: set to the current time (a timestamp field). Phones fetch changes by this field, so a document whose time is old is never fetched.
   - Leave every other field alone.
3. The phone picks the record up the next time it syncs (on opening the app). Ask the person to open the app, wait a minute, and check the Log tab.
4. If a record comes back but looks wrong, set `_deleted` back to `true` with another higher `_hlc` and `_serverUpdatedAt`, and stop. Do not guess at fields.

Note: the Firebase console edits through admin access, so the security rules do not check what you write. A wrong `_hlc` fails silently on the phone, not here. That is why step 3 is checked with the person.

## Afterwards

Write the log entry: date, the hash of the ID, how many records, the reason in a few words, and the outcome. Tell the person it is done. If this was needed more than twice, build a script (the aim is the same as the repeat-deletions one: dry run first, counts only).

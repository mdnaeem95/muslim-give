# Runbooks

Spec 20.5. Each runbook is a procedure to follow when something specific happens. They are written for the owner, who is the only operator, so each one says exactly where to click or what to type, how to check it worked, and how to undo it.

| When                                                                  | Runbook                                                               |
| --------------------------------------------------------------------- | --------------------------------------------------------------------- |
| An authority announces the start of a Hijri month                     | `publish-official-dates.md`                                           |
| Adding, fixing or retiring a mosque or charity; undoing a list change | `publish-reference-list.md`                                           |
| A person asks for deleted records back                                | `restore-user-records.md`                                             |
| Sign in with Apple server messages fail                               | `apple-notification-failure.md`                                       |
| A key or token must change or may have leaked                         | `rotating-keys.md`                                                    |
| The App Store or Google Play rejects a build                          | `store-rejection.md`                                                  |
| A bad version must stop being used                                    | `minimum-supported-version.md` (the gate is not built; read it first) |
| Something has gone wrong and you do not know yet how bad              | `incident-response.md`                                                |
| Restoring from a backup, and the quarterly drill                      | `restore-and-drill.md` (added in the restore-drill pull request)      |

## The ops log

Keep one running note outside the repository (a private file or note) with a line per operation: the date, what you did, the version or hash it produced, and anything odd. It holds no personal data, no keys and no user IDs. The runbooks tell you when to add to it.

## Keeping them true

A runbook that is wrong is worse than none. After each use, fix any step that was wrong or unclear, in a small pull request. The monthly backup check (`docs/firebase-setup.md`, section 19) is the time to reread the ones you have not used.

## Not rehearsed

Only the staff console steps have been run for real (on staging and production, E-19 and the rollback rehearsal). The rest are written from the code and the spec and are untested until used. Each file says so where it matters.

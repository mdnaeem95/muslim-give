# Incident response

Spec 20.4. One page to follow when something has gone wrong. Take it one step at a time; write as you go.

## 1. Detect and open a note

Start a note (any file or a private issue) with the time, how you found out (an alert, a report, your own testing), and what you can see. Add to it as you go. Keep personal data out of the note: use the hash of a user ID, not the ID, and no names or emails.

## 2. Triage

| Level | Means                                                        | Aim                      |
| ----- | ------------------------------------------------------------ | ------------------------ |
| P1    | Data loss, a security or privacy breach, or the app unusable | Act now, until contained |
| P2    | A major feature broken                                       | Fix in days              |
| P3    | Everything else                                              | Normal queue             |

## 3. Contain

Use what exists (and see `minimum-supported-version.md` for what does not):

- Pause the phased release or halt the staged rollout in the stores.
- Revoke access: disable a staff user, rotate a key (`rotating-keys.md`).
- Switch a feature off with a rules or functions change as a small pull request.
- To go back to earlier data: `restore-and-drill.md`.

## 4. Personal data impact

If personal data may have been exposed, changed, lost or reached by someone who should not have it, **start the PDPA breach assessment the same day.** The app holds donation records, receipts, and sign-in details, which are personal data under the PDPA.

- Assess quickly; the PDPC expects an assessment to take no more than 30 days.
- A breach is notifiable if it is likely to cause significant harm or affects 500 or more people. A notifiable breach must be reported to the PDPC within 3 calendar days of the assessment, and affected people told at the same time or after.
- Take advice if you are unsure whether it is notifiable. This file is not legal advice.
- The Data Protection Officer is the owner (you). The contact address in the privacy policy must be one you read.

## 5. Fix and verify

Fix through a pull request, as for any change. Verify the fix on staging first, with the failing case. Then deploy.

## 6. Review

Within 5 working days, write a short review that blames no one: what happened, what you saw first, what made it worse or better, what you will change. Each action becomes an issue and is tracked until done. Add a line to the ops log.

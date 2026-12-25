# Cost review

Spec 21 (Phase 5), 20.2. A rough monthly bill for the backend at three sizes, so no month is a surprise. All amounts are US dollars and are **estimates from stated assumptions**, not a quote. The first thing to do with this page is check the assumptions against the real usage after the first month of beta.

## Where the prices came from

Read on 24 December 2026 (the fetch tool returned stored copies dated 24 Dec, 27 Oct and 27 Oct 2026, so a price may have moved since; recheck before relying on a number):

- Firebase pricing: https://firebase.google.com/pricing
- Firestore Standard edition: https://cloud.google.com/firestore/pricing
- Identity Platform (Firebase Authentication above the free tier): https://cloud.google.com/identity-platform/pricing
- Sentry: https://sentry.io/pricing/ and https://docs.sentry.io/pricing

**One gap:** Google's Firestore page lists Singapore (asia-southeast1) as a location but shows one general table of rates, not a separate Singapore column in what I could read. The numbers below use that table. Open the Google Cloud pricing calculator for Firestore, choose Singapore, and check them. Cloud Storage and Cloud Functions rates for Singapore were not read either: the Firebase page gives only the first-tier prices and refers to Google Cloud for the rest.

## The rates used

| What                                        | Free each month or day                 | Beyond free                                             |
| ------------------------------------------- | -------------------------------------- | ------------------------------------------------------- |
| Firestore reads                             | 50,000 a day                           | $0.03 per 100,000                                       |
| Firestore writes                            | 20,000 a day                           | $0.09 per 100,000                                       |
| Firestore deletes                           | 20,000 a day                           | $0.01 per 100,000                                       |
| Firestore stored data                       | 1 GiB                                  | about $0.15 per GiB a month ($0.000205479 per GiB-hour) |
| Point-in-time recovery data                 | none                                   | about $0.15 per GiB a month                             |
| Backup data                                 | none                                   | about $0.03 per GiB a month ($0.000041096 per GiB-hour) |
| Restore or clone                            | none                                   | $0.20 per GiB                                           |
| Firestore network out (Singapore)           | 10 GiB a month                         | $0.14 per GiB to 1,024 GiB                              |
| Authentication (email, social, anonymous)   | 50,000 monthly active users            | $0.0055 per user from 50,000 to 100,000                 |
| Cloud Functions                             | 2 million invocations a month          | $0.40 per million                                       |
| Cloud Storage (receipts), older bucket type | 5 GB                                   | $0.026 per GB a month                                   |
| Hosting                                     | 10 GB stored, 360 MB a day of transfer | $0.026 per GB; $0.15 per GB transferred                 |
| Sentry Developer                            | 5,000 errors a month, 1 user           | Team plan $26 a month with 50,000 errors                |

The Firebase page says the free Storage quota for the newer `*.firebasestorage.app` bucket type applies only in three US regions. Our bucket is in Singapore, so assume **no free storage**: price all receipt storage.

Identity Platform says anonymous users count as monthly active users unless automatic clean-up is on. Guest accounts are cleaned up by the retention sweep after 365 days, which is the app's own rule, not that setting. At the sizes below the 50,000 free users are not reached either way.

## Assumptions (change these first)

A typical **active** user, each month:

- 20 document writes (a few donations, edits, reminder and Eid changes), 150 document reads (syncing on opening, reference and date refreshes).
- About 0.3 MB of Firestore data for a year of use, including indexes.
- About 10 receipt photos a year, about 1.5 MB each, so 15 MB of Storage per user per year.
- Every user is active every month, which overstates cost: many installs go quiet.
- Functions: each user causes a few invocations a month (receipts, deletion, Apple token), far under 2 million.

## Estimates

|                                                 | About 10 users   | About 1,000 users                                         | About 10,000 users                                                                                            |
| ----------------------------------------------- | ---------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Firestore writes a day (average)                | under 10         | about 700 (free to 20,000)                                | about 7,000 (free)                                                                                            |
| Firestore reads a day (average)                 | under 100        | about 5,000 (free to 50,000)                              | about 50,000 (at the free edge)                                                                               |
| Firestore data, with PITR and 35 days of backup | pennies          | about 0.3 GiB: free storage, PITR and backups under $0.50 | about 3 GiB: storage about $0.30, PITR about $0.45, backups $0.03 to $3 depending on how snapshots are stored |
| Receipts in Storage (after year one)            | free or pennies  | 15 GB: about $0.26                                        | 150 GB: about $3.80                                                                                           |
| Authentication                                  | free             | free                                                      | free                                                                                                          |
| Functions                                       | free             | free                                                      | free                                                                                                          |
| Hosting (the website, privacy, staff console)   | free             | free                                                      | free                                                                                                          |
| Sentry                                          | free (Developer) | free (Developer)                                          | free, or $26 if errors pass 5,000 a month                                                                     |
| **Total, rounded**                              | **$0**           | **under $2**                                              | **about $5 to $10, plus $26 if Sentry moves up**                                                              |

Reads dominate Firestore cost only well beyond 10,000 users: 100,000 reads cost three cents. Receipt photos are the part that grows steadily with age, not with users, so the bill keeps climbing slowly even with no new users, until old guest accounts are swept.

## Fixed costs outside Firebase

- Apple Developer Program: US$99 a year. Google Play developer registration: US$25 once. The domain `muslimgive.app`: the registrar's yearly price. These are not from the pages above; check your own invoices.
- A Google Cloud billing account is required for the Blaze plan (needed for Functions and a named Firestore database). The staging project follows the same rules.

## What would make it jump

- **A runaway client**: a bug that syncs in a loop, or an unbounded query, multiplies reads and writes. The 20.2 alert on functions errors does not catch this. A budget alert does (below).
- **Backup and PITR on a database that grows quickly**: both are billed on size, with no free quota.
- **A restore**: $0.20 per GiB, small, but also the temporary bucket and the second database during a drill (`restore-and-drill.md`). Delete them afterwards.
- **App Check or auth abuse**: a flood of anonymous sign-ins counts as users. Rules and App Check are the guard, not a bill cap.
- **Sentry**: a crash loop on a new release can use the free 5,000 errors in a day. Sentry stops accepting events when the quota is spent unless pay-as-you-go is on; leave it off.

## Set a budget alert

Google Cloud does not stop spending at a budget; it only emails. Create one for the production project's billing account, with thresholds at 50%, 90% and 100%:

```
gcloud billing budgets create --billing-account=<BILLING_ACCOUNT_ID> --display-name="muslimgive-prod monthly" --budget-amount=25USD --filter-projects=projects/muslimgive-prod --threshold-rule=percent=0.5 --threshold-rule=percent=0.9 --threshold-rule=percent=1.0
```

The billing account ID is in the Google Cloud console, Billing. The flags were checked against `gcloud billing budgets create --help` only; the command has not been run. `$25` is a starting point: about double the 10,000-user estimate, so a normal month never trips it. Set the same for staging with a lower amount.

## What to review, and when

1. After the first full month of beta: read the real Firestore reads, writes and storage in the console (Usage), and the real bill. Replace the assumptions above with what you see.
2. Before launch: confirm the budget alert exists and that its email goes to an address you read.
3. Each quarter, with the restore drill: reread the "What would make it jump" list.

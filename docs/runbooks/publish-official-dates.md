# Publishing official Islamic dates

Spec 10.9, 12.7, D-07. Use this when the authority for a country (MUIS for Singapore) announces the start of a Hijri month, most often Ramadan (month 9), Syawal (month 10) and Zulhijjah (month 12). Until you publish, the app uses the Umm al-Qura calculation. Phones take a published date the next time they refresh, which is on opening the app and in the daily background task.

## Before you start

- You hold the `reviewer` role and have your authenticator app. If you cannot sign in, see `docs/firebase-setup.md`, section 11.
- You have the announcement itself open: the authority's page or statement, with its date. If you cannot cite it, do not publish.
- Announcements usually come the evening before the month starts. Publish as soon as it is announced, so phones have refreshed by the morning. The wait below is 15 minutes, so do not leave it to the last minute.

## Steps

1. Open `https://muslimgive.app/staff` and sign in with your password and an authenticator code.
2. In **Official dates**, choose the country code (`SG`) and the Hijri year (`1448`).
3. In the month starts box, type the dates as announced, with the month number as the key: `{ "9": "2027-02-08" }`. If the year already has published dates, press **Load the published dates** first and add to what it shows, so you do not lose months that were announced earlier.
4. In the source box, write who announced it and when, for example `MUIS, announced 7 Feb 2027, <link>`.
5. Look at the distance from the calculated date, which the console shows:
   - Up to 2 days: fine as it is.
   - 3 to 5 days: write the reason in the Reason box (for example, the authority's sighting result).
   - More than 5 days: the server refuses it, because the app would not use it. Check the date and the year again.
6. Press **Save draft**. The draft is kept on the server, so you can close the page.
7. Wait 15 minutes. This wait and the checklist stand in for a second person (D-07), so use the time to check the draft against the announcement once more, from scratch: the month, the year, the day.
8. Reload the draft, tick all three points (`dates-checked-against-announcement`, `country-and-year-checked`, `source-recorded`) and press **Publish the draft**. The console shows the new version number.

## Check that it worked

1. In the Firebase console, Firestore for `muslimgive-prod`, open `officialDates/SG_1448`: the month starts are there, with the source.
2. Open `config/app`: `officialDatesVersions` has the same version for `SG_1448`.
3. Open `adminAudit`: the newest entry is your publish, with a hash of your ID and the version.
4. On your own phone, open the app. The Dashboard date line and the next Islamic day should follow the new date. The app re-plans its reminders after the refresh.

## If it is wrong

Use the **Roll back official dates** card in the console: choose the country and year, type the version to put back and press **Roll back**. It needs the `reviewer` role and no wait. It publishes the old dates again as a **new, higher version** (phones only take a newer one), and the audit entry records it. A rollback needs an earlier version below the current one. If this was the first publish (version 1), there is nothing to put back: save a corrected draft and publish it after the 15 minutes. Known quirk: the version box in the console will not accept 1, although the server would; if you need version 1 back, publish it again as a draft instead.

Phones that already took the wrong dates take the corrected ones the next time they refresh. Reminders they already planned are replaced then.

## Afterwards

Add a line to your ops log (see the README): the date, the source link and the version. If a refusal message was confusing or the steps here were wrong, fix this file.

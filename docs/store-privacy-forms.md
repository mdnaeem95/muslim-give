# Store privacy forms: Google Play "Data safety" and Apple "App Privacy"

Prepared 20 December 2026 for the app as it is now: sign-in and guest accounts, donation records,
receipts, settings, sync to Google Cloud (Singapore), crash reports to Sentry (United States). It
has **no analytics, no notifications and no advertising**. Both forms must match the privacy policy
(`firebase/hosting/public/privacy/index.html`) and the app; both stores compare them. Fill them in
from this page, then re-check against "When to update these answers" at the end.

Sources, read on 19 and 20 December 2026: Google's
[Data safety help page](https://support.google.com/googleplay/android-developer/answer/10787469),
[Firebase's disclosure for Android](https://firebase.google.com/docs/android/play-data-disclosure),
and Apple's [app privacy details](https://developer.apple.com/app-store/app-privacy-details/). These
are self-declarations: nobody certifies them, and the person who submits them is responsible for
their accuracy.

## 1. What the app collects (the facts both forms come from)

"Collected" in both stores means sent off the phone and kept. Anything that stays only on the phone
is not collected.

| Data                                                                                                                                                                         | Where it goes                                   | Source                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | -------------------------------- |
| Email address (only for an account; guests have none), sign-in provider IDs, the Firebase user ID (guests get an anonymous ID)                                               | Firebase Authentication (Google)                | `AccountProvider`, spec 14.1     |
| Apple sign-in refresh token, encrypted, kept to revoke access on deletion                                                                                                    | Firestore `appleTokens`                         | `functions/src/apple-token.ts`   |
| Donation records: amount, currency, date, country, recipient name (free text), category, relationship, occasion, giving type, on-behalf name, a note of up to 120 characters | Firestore (Singapore)                           | `firestore.rules`, `donations`   |
| Receipts: photos taken with the camera, and PDFs the person picks                                                                                                            | Cloud Storage (Singapore)                       | `receipt-cloud.ts`               |
| Recurring rules, reminders, Eid plans and people, budget                                                                                                                     | Firestore (Singapore)                           | `firestore.rules`                |
| First name (optional), marital status (optional), home country and currency, Islamic date adjustment                                                                         | Firestore (Singapore)                           | `singletons/profile`             |
| Crash reports: operating system name and version, device model, app version, a fixed error code. No user ID, no screenshots, no performance traces                           | Sentry (United States), IP storage switched off | `crash-reporting.ts`, `scrub.ts` |
| Added automatically by Firebase: installation ID, IP address (to deliver and secure requests), app ID, user agent                                                            | Google                                          | Firebase's Android disclosure    |
| Android only: a Play Integrity token so Google can tell the app is genuine                                                                                                   | Google (App Check)                              | `app-check.ts`                   |

**Not collected:** location, contacts, calendar, health data, messages, microphone, advertising ID,
analytics events, browsing or search history. Search inside the app runs on the phone. The only
permission the app asks for is the camera, to photograph a receipt. The net-income figure in the
calculator is never stored.

**Not "sharing":** Google (Firebase and Cloud), Apple (Sign in with Apple) and Sentry only process
data for the app, on its behalf. Google Play does not count a transfer to a service provider as
sharing, and Apple counts partners' collection as ours, which is why Sentry appears in section 3.

## 2. Google Play: Data safety

**Overview questions**

| Question                                           | Answer                                                                                                                                                                                            |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does the app collect or share required data types? | Yes                                                                                                                                                                                               |
| Is all user data encrypted in transit?             | Yes (TLS to Firebase, Cloud Storage, Cloud Functions and Sentry)                                                                                                                                  |
| Can users request that data be deleted?            | Yes. In the app (Profile, "Delete my account & data") and on `https://muslimgive.app/delete-account`. Where Play's App content section asks for a web address for account deletion, use that page |
| Independent security review                        | No                                                                                                                                                                                                |
| Families Policy                                    | Not committed: the app is not designed for children                                                                                                                                               |

**Data types.** Shared is **No** for every row. Purposes not listed are not ticked: no analytics,
no advertising or marketing, no personalisation, no developer communications.

| Category                 | Type                           | Collected | Required or optional                   | Purposes                                                                         |
| ------------------------ | ------------------------------ | --------- | -------------------------------------- | -------------------------------------------------------------------------------- |
| Personal info            | Email address                  | Yes       | Optional (guests have no email)        | App functionality, Account management                                            |
| Personal info            | Name                           | Yes       | Optional (first name, recipient names) | App functionality                                                                |
| Personal info            | User IDs                       | Yes       | Required                               | App functionality, Account management, Fraud prevention, security and compliance |
| Personal info            | Political or religious beliefs | Yes       | Required                               | App functionality                                                                |
| Personal info            | Other info                     | Yes       | Optional (marital status)              | App functionality                                                                |
| Financial info           | Other financial info           | Yes       | Required (donation and budget amounts) | App functionality                                                                |
| Photos and videos        | Photos                         | Yes       | Optional (receipts)                    | App functionality                                                                |
| Files and docs           | Files and docs                 | Yes       | Optional (receipt PDFs)                | App functionality                                                                |
| App activity             | Other user-generated content   | Yes       | Optional (notes, reminders, plans)     | App functionality                                                                |
| App info and performance | Crash logs                     | Yes       | Required (no switch in the app)        | App functionality, Analytics                                                     |
| Device or other IDs      | Device or other IDs            | Yes       | Required                               | App functionality, Fraud prevention, security and compliance                     |

Everything else on Google's list (Location, Health and fitness, Messages, Audio files, Calendar,
Contacts, Web browsing, App interactions, Diagnostics, Purchase history, Payment info, Race and
ethnicity, Sexual orientation, Address, Phone number) is **not collected**.

## 3. Apple: App Privacy (App Store Connect)

Privacy Policy URL: `https://muslimgive.app/privacy`. User Privacy Choices URL (optional):
`https://muslimgive.app/delete-account`.

**Do you or your third-party partners collect data from this app?** Yes.
**Is any of it used to track you?** **No** for every type. Nothing is combined with other
companies' data, nothing goes to a data broker, there is no advertising ID, and the app does not
show the tracking prompt.

| Category       | Type                 | Linked to the person | Purpose           |
| -------------- | -------------------- | -------------------- | ----------------- |
| Contact Info   | Email Address        | Yes                  | App Functionality |
| Contact Info   | Name                 | Yes                  | App Functionality |
| Financial Info | Other Financial Info | Yes                  | App Functionality |
| Sensitive Info | Sensitive Info       | Yes                  | App Functionality |
| User Content   | Photos or Videos     | Yes                  | App Functionality |
| User Content   | Other User Content   | Yes                  | App Functionality |
| Identifiers    | User ID              | Yes                  | App Functionality |
| Other Data     | Other Data Types     | Yes                  | App Functionality |
| Diagnostics    | Crash Data           | **No**               | App Functionality |

Crash data is **not linked**: the crash reports carry no user ID, and the app strips everything
except the system, device model, app version and a fixed code before it leaves the phone. Every
other category in Apple's list (Health and Fitness, Location, Contacts, Browsing History, Search
History, Purchases, Usage Data, Surroundings, Body, Device ID, Payment Info, Credit Info) is **not collected**.

Also for the first iOS submission: Apple's guideline on account deletion and Sign in with Apple
token revocation is already met (spec 14.3). Check the app's `PrivacyInfo.xcprivacy` privacy
manifest in the first iOS build, and check the data Firebase says its Apple SDKs and App Attest
collect (Firebase publishes a page for it, like the Android one) before submitting.

## 4. Judgement calls, and why they were made this way

1. **Religious beliefs (Play) and Sensitive Info (Apple) are declared.** Google defines the first as
   information about a person's beliefs, and Apple lists "religious or philosophical beliefs" under
   Sensitive Info. A record of zakat, wakaf, mosque donations and prayer occasions can reveal a
   person's religion. Declaring it costs only a longer label; leaving it out is the riskier
   mistake if a reviewer or the PDPC disagrees. This is the one answer I would put in front of a
   lawyer.
2. **IP addresses are not declared as Location.** Google asks for location only when it is
   inferred from the IP address. Firebase uses the IP address to deliver and secure requests, and
   the app does not infer or use a location from it.
3. **Crash logs carry the purpose "Analytics" as well as "App functionality" on Play.** Google
   defines analytics to include measuring an app's performance. This is the cautious reading.
4. **Marital status** is "Other info" on Play, the closest fit in Google's list, and "Other Data
   Types" on Apple, which has no category for it.
5. **Firebase installation ID** is declared under Device or other IDs on Play because Google's list
   names it. Firebase says it does not uniquely identify a person or device, so on Apple only the
   User ID is declared.
6. **Email is "optional" on Play** because the app works without an account. Google allows
   "optional" only when every user can choose, and they can.

## 5. Publishing in every country

The policy is written for Singapore's PDPA. Publishing everywhere brings other privacy laws (for
example the EU's and the UK's), which can ask for more than this policy says, such as the legal
basis for each use of data and a right to complain to a local authority. The forms above are the
same worldwide.

Both stores also ask you to declare whether you are a **trader** under EU and UK consumer law.
Google says every active developer account must declare it, that the declaration is shown to
buyers where the law requires it, and that an account which does not distribute in the EEA or the
UK can declare non-trader. Apple asks even if you do not distribute in the EU, and shows a
verified trader's contact details on the EU product page; its guidance says a business activity
suggests trader status. A free app with no income may qualify as a non-trader, but that is a legal
judgement, and both stores tell you to consult a professional if unsure. If you cannot decide, the
simplest safe course for the first production release is to choose the countries you want in the
store listing (Singapore first) and widen it later.

## 6. When to update these answers

Change the forms, the policy and this page together whenever any of these ship:

| Change                                       | What changes                                                                                          |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Analytics (spec D-18)                        | Play: App activity, Device IDs and Analytics purposes; Apple: Usage Data, tracking review; the policy |
| Reminders or push notifications              | Play and Apple: the device token and notification data (Firebase's disclosure lists it); the policy   |
| Daily Firestore exports (backups)            | The policy's retention section                                                                        |
| A new field in a record, or a new SDK        | The data table in section 1, then every row it touches                                                |
| Sentry settings or the crash-report scrubber | Crash data: linked or not linked on Apple                                                             |
| Opening the app to the EU or UK              | Section 5: trader status, privacy law review                                                          |

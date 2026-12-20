# Google Play closed test

Why this exists: the author's Play account is a personal account created after 13 November 2023 (spec 22.3, D-01). Google will not let the app go to production until a closed test has run with at least 12 testers opted in, continuously, for the 14 days before the application. This file is the plan for that test. Google's own page is the source of truth for the rule: <https://support.google.com/googleplay/android-developer/answer/14151465>.

## The rule, exactly

- At least 12 testers opted in **at the time you apply**, and each opted in for the **previous 14 days in a row**.
- A tester who opts out and in again must still have 14 consecutive days. One who leaves early does not count.
- It must be a **closed** test. Internal testing and open testing do not count.
- Aim for 15 or more testers, so a few dropping out does not restart the clock (spec 22.3).
- Google's page does not say whether releasing a new build during the test restarts the 14 days. Treat it as unknown: ship one good build at the start and avoid pointless updates.

## Timeline

| Step                                                             | Who     | Time                                   |
| ---------------------------------------------------------------- | ------- | -------------------------------------- |
| Set up the app in Play Console (section 2) and the store listing | Author  | A day or two                           |
| Release to the closed track; Google reviews it                   | Google  | Not published; allow a few days        |
| Recruit 15+ testers and get them opted in                        | Author  | Start now; it is the slowest part      |
| Run the test, keep testers opted in                              | Testers | 14 days from the last tester opting in |
| Apply for production access; Google reviews it                   | Google  | Usually 7 days or less                 |
| First production release                                         | Author  | After approval                         |

Plan on about four weeks from today to a production release if nothing is rejected. The 14 days count from when the **twelfth** tester opted in, not from the first.

## 1. Before you release to the closed track

- [ ] The build is the **production** profile (`sg.muslimgive.app`), because Play only knows that app: `eas build --profile production --platform android`. The version code goes up by itself (`autoIncrement`).
- [ ] The Play-signing fingerprints are registered everywhere (`docs/firebase-setup.md`, section 18). This is done and was proven on 19 December.
- [ ] App Check enforcement for Firestore and Storage stays **off** (section 18 of that file). Turn it on only after several days of verified requests.
- [ ] Anything you would be embarrassed by in a tester's hands is fixed first. The Eid screen styling is the known gap. Fix it before the build, not during the test.
- [ ] Every screen reachable by a tester works without signing in (guest) and with each sign-in method.

## 2. Play Console: set up the app

Play Console, the app, Dashboard, "Set up your app" lists the required tasks. Draft answers, from what the app does today:

| Task                  | Answer                                                                                                                                                          |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Privacy policy        | `https://muslimgive.app/privacy`                                                                                                                                |
| App access            | No login is needed to use the app (guest use is complete). Say so; no test account is required                                                                  |
| Ads                   | No ads                                                                                                                                                          |
| Content rating        | Answer the questionnaire honestly: no violence, no user-to-user content, no gambling, no purchases                                                              |
| Target audience       | Adults. Choose 18 and over. The policy says the app is not designed for children under 13; picking an under-13 age group would trigger Google's Families rules  |
| Data safety           | The answers in `docs/store-privacy-forms.md`, section 2                                                                                                         |
| Account deletion      | In-app deletion (Profile) and the web page `https://muslimgive.app/delete-account`                                                                              |
| Financial features    | The app records donations and does not move money, hold money or process payments. Answer the form to say that; read each question rather than skipping through |
| Government, health    | Not government, not health                                                                                                                                      |
| News, COVID           | Not applicable                                                                                                                                                  |
| Category and contacts | Category: Finance or Lifestyle (author's call). Contact email `support@muslimgive.app`; website `https://muslimgive.app`                                        |
| Countries (test)      | The countries your testers are in. Singapore at least. The production release is all countries (decided 20 December)                                            |

Not verified: Google changes these forms. The Console's own descriptions beat this table where they differ.

## 3. Store listing

Needed before production, and worth doing now so the test shows the real listing. Assets (check each size against the limits the Console shows beside the upload):

- App icon, 512 x 512 PNG. The production icon files are in `apps/mobile/assets/icons/production/` (how they are made: `apps/mobile/assets/icons/README.md`); Play wants a 512 x 512 PNG, so export one from the same artwork.
- Feature graphic, 1024 x 500.
- Phone screenshots, at least 2. Take them from a **production** build: Dashboard, Log, a donation with a receipt, Eid planner, Budget. Use the staging/production icon rather than anything with a "Staging" badge.

Short description (up to 80 characters), a draft:

> Track your zakat, sadaqah and every gift you give, privately.

Full description, a draft. It names only what is built today (the policy forbids promising notifications or analytics, and so should the listing):

> Muslim Give is a simple, private record of the giving you do through the year.
>
> - Log a donation in seconds: amount, where it went, the occasion, a note.
> - Keep the receipt: attach a photo or file to any donation.
> - See where your giving goes on the Dashboard.
> - Plan Eid: list the people you give to and what you plan to give.
> - Set a giving budget and see how far you are in it.
> - Use it as a guest with no account, or sign in with email, Google or Apple to keep your records safe if you change phones.
> - Export everything, or delete your account and all your data, from the Profile tab.
>
> We never sell your data or use it for advertising.

Check every line against the build before publishing. Remove a line the app does not do.

## 4. Testers

- [ ] 15 or more people on **Android**, each with a Google account (a Gmail address, or the Google account their Android phone uses). iPhone users cannot join this test.
- [ ] In Play Console: Testing, Closed testing, the track, Testers: create an email list and add the addresses. Then share the track's **opt-in link**. Testers must open it **while signed in to the same Google account**, tap "Become a tester", and install from the Play Store link it gives them.
- [ ] Tell each tester plainly: stay opted in and keep the app installed for at least 14 days; do not leave the test or uninstall; open and use the app now and then.
- [ ] Keep a simple list: name, Google address, date opted in. The date matters for the 14-day count.
- [ ] Ask each tester to try the main flows once: log a donation, attach a receipt, make an Eid plan, set a budget, sign in, sign out.

Where to find testers: family, friends, a mosque group chat, a community WhatsApp group. Do not pay a service for testers: Google asks how you recruited them and how they used the app, and a purchased group risks a rejection that costs more time.

## 5. Collect feedback (Google asks about it)

The production application asks: how easy recruiting was, whether testers used all the features and whether that matched real use, what feedback came in and how you collected it, what you changed because of it, and how you decided the app was ready. Answers are not shown to the public.

- [ ] One short feedback form (a Google Form is fine) linked in the invitation message: what worked, what confused you, anything broken, which features you used.
- [ ] Keep every piece of feedback and what you did about it, in a list with dates. Fixes made during the test are exactly what the "changes you made" question wants.
- [ ] Watch Play Console, Android vitals and Sentry for crashes and fix real ones.

## 6. Applying for production access

After the 14 days and at least 12 testers still opted in: Play Console, Dashboard, "Apply for production". Answer from the feedback list. Google's review is usually 7 days or less. If it is refused for too few testers or too little use, keep the closed test running and fix what Google names before trying again.

## 7. After approval

- [ ] Create the production release (countries: all), with release notes.
- [ ] Staged rollout is optional: start at a small percentage and watch crashes (target: ANR rate under 0.47%, spec 3.2).
- [ ] The first production iOS submission, with its own checks (`docs/store-privacy-forms.md`, section 3), is a separate piece of work.

# App Store listing (iOS)

Everything to enter in App Store Connect for the first submission. Drafted 24 December 2026. Limits are from Apple's pages (<https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information>, read 24 December 2026). Every line of copy names only what is built on `main`. Check each line against the build before you submit, and delete any the app does not do.

## 1. Text fields

| Field                      | Limit           | Value                                                                    |
| -------------------------- | --------------- | ------------------------------------------------------------------------ |
| Name                       | 30 characters   | `Muslim Give` (if taken: `Muslim Give: Donation Tracker`, 29 characters) |
| Subtitle                   | 30 characters   | `Track your zakat and sadaqah`                                           |
| Promotional text           | 170 characters  | see below (it can be changed later without a new build)                  |
| Keywords                   | 100 bytes       | see below                                                                |
| Support URL                |                 | `https://muslimgive.app`                                                 |
| Marketing URL              |                 | `https://muslimgive.app`                                                 |
| Privacy Policy URL         |                 | `https://muslimgive.app/privacy`                                         |
| User Privacy Choices URL   | optional        | `https://muslimgive.app/delete-account`                                  |
| Copyright                  |                 | `2026 <your name as on your Apple Developer account>`                    |
| What's New (first version) | 4000 characters | `First release.`                                                         |

Promotional text:

> Log your sadaqah and zakat, keep the receipts, plan Eid and set a giving budget. Private by design, and it works offline.

Keywords (99 bytes; no spaces, and none that repeat the name or subtitle):

```
zakat,sadaqah,donation,charity,eid,ramadan,tracker,budget,receipts,hijri,wakaf,infaq,giving,islamic
```

Description (1481 characters):

```
Muslim Give is a calm, private record of the giving you do through the year.

LOG A GIFT IN SECONDS
Amount, where it went, the occasion and a short note. Every gift is saved on your phone first, so it works offline.

KEEP THE RECEIPT
Attach a photo or a file to any donation, so the proof stays with the gift.

SEE WHERE IT GOES
A Dashboard of your totals shows the shape of your giving across the year.

PLAN EID
List the people you give to, count the packets for the children and elders you may meet, and tick them off as you give.

SET A GIVING BUDGET
Decide what you plan to give and watch the meter, with a gentle note as you get close.

GENTLE REMINDERS
Special Islamic days, yearly reminders, a Friday note and monthly giving. Reminders are scheduled on your phone, never show an amount, and show a name only if you choose.

GIVING ABROAD
Log a gift in another currency and see it in its own totals.

HIJRI DATES YOU CAN TRUST
Islamic dates come from the calendar, and Ramadan and the two Eids switch to the official announcement once it is published.

PRIVATE BY DESIGN
- Use it as a guest, with no account.
- Sign in with email, Google or Apple only if you want your records kept safe when you change phones.
- No advertising and no analytics. We never sell your data.
- Records you sync are kept in Singapore.
- Export everything, or delete your account and all your data, from the Profile tab.

Built and run by one person in Singapore. Questions: support@muslimgive.app
```

## 2. App information

| Field                  | Value                                       | Why                                                                                                                                                                                 |
| ---------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Primary category       | Lifestyle                                   | The app records giving; it moves no money.                                                                                                                                          |
| Secondary category     | Finance                                     | It tracks amounts and a budget. This is a judgement call: Finance is optional, and Lifestyle alone is enough.                                                                       |
| Price                  | The author's choice                         | Nothing in the app takes a payment. If it is free, no tax or banking forms are needed.                                                                                              |
| Availability           | See `docs/store-privacy-forms.md` section 5 | The same countries as the privacy answers assume.                                                                                                                                   |
| Content rights         | Does not contain third-party content        | The app shows only the person's own entries and the public lists of mosques and charities.                                                                                          |
| Advertising identifier | Not used                                    | No ads, no tracking prompt.                                                                                                                                                         |
| Export compliance      | Already answered in the build               | `ITSAppUsesNonExemptEncryption` is NO (HTTPS and standard iOS libraries only).                                                                                                      |
| Version                | `0.1.0` today                               | The first App Store version number is the author's choice. To show `1.0.0`, change `version` in `apps/mobile/app.config.ts` and make a new build; the build number rises by itself. |

## 3. Age rating

Apple asks a short questionnaire (<https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions>). The answer I expect for every item is **None** or **No**, which gives the lowest rating (4+). I could not see the answer choices, so read each question and tell me anything that does not fit.

| Question group                                    | Answer                                                                       |
| ------------------------------------------------- | ---------------------------------------------------------------------------- |
| In-app controls: parental controls, age assurance | None                                                                         |
| Unrestricted web access                           | No. The app opens no web pages inside itself.                                |
| User-generated content                            | No. Entries are the person's own and private; nothing is shared with others. |
| Social media, messaging and chat, shared location | No                                                                           |
| Advertising                                       | No                                                                           |
| Mature themes, sexuality or nudity, violence      | None                                                                         |
| Medical or wellness                               | None                                                                         |
| Gambling, contests, loot boxes                    | None                                                                         |

## 4. App Privacy

Use the table in `docs/store-privacy-forms.md` section 3 exactly. In short: data is collected (email, name, financial info, sensitive info, photos, other user content, user ID, other data), every item is **linked to the person** except crash data, every purpose is **App Functionality**, and **no data is used to track**. Before submitting, also check:

- the `PrivacyInfo.xcprivacy` privacy manifest in the build;
- the data that Firebase says its Apple SDKs and App Attest collect (Firebase publishes a page for it).

The privacy policy now has a section on reminders, matching the app. The author is still to have the policy reviewed by a data-protection professional (`docs/hosting.md`).

## 5. App Review information

Sign-in required: **No** (guest use covers every feature). So no demo account is needed.

Contact: your name, phone number and email (Apple requires a phone number; it is not shown to the public).

Notes (the text below is 1043 bytes of 4000):

```
Muslim Give is a private giving tracker. No account is needed: open the app and choose to continue as a guest. All features work as a guest.

How to try the main flows (about 3 minutes):
1. Log tab: enter an amount, pick a type and an occasion, and save. Attach a receipt photo if you like.
2. Dashboard tab: see the totals update.
3. Eid tab: set a budget, add a person with an amount, and tick them off.
4. Profile tab: set the Friday reminder time (the app asks for notification permission when a reminder is switched on).

Sign-in is optional (email, Google and Sign in with Apple). To check account deletion: Profile tab, Delete account. It deletes the account and all its data and revokes the Sign in with Apple token. The same is possible on the web at https://muslimgive.app/delete-account.

There are no in-app purchases, no advertising and no subscriptions. The app uses no analytics. Reminders are local notifications scheduled on the device. The privacy policy is at https://muslimgive.app/privacy.

Contact: support@muslimgive.app
```

## 6. Screenshots

Apple's rules (<https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications>, read 24 December 2026):

- 1 to 10 per size, in `.png`, `.jpg` or `.jpeg`, with **no transparency** (no alpha channel).
- **Required:** at least one screenshot in the 6.3-inch class, at **1206 x 2622** or **1179 x 2556** pixels (portrait).
- **Optional but worth giving:** the 6.9-inch class at **1320 x 2868** (or 1290 x 2796). If it is left out, Apple scales the others.
- The app does not support iPad (`supportsTablet` is false), so no iPad screenshots are needed.

The banners are made from the author's own raw screenshots, framed in a phone and set on a coloured background with a headline, and each is saved at 1206 x 2622 and at 1320 x 2868.

### The raw screenshots needed

Take them on an iPhone with a Dynamic Island, from the **production** build (the production icon, no "Staging" badge). Use a clean test account or a guest with believable sample data: generic names ("Mother", "Neighbour"), no real people, amounts that look normal. Use the light theme. Side button plus volume up takes the screenshot; send the original files, uncropped and unedited.

| #   | Screen         | What it must show                                                                                                                                                                                    | Banner headline                               |
| --- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| 1   | Dashboard      | A year of sample gifts: a total, the chart, and a budget meter around 60 to 80 percent                                                                                                               | Keep track of your giving, quietly            |
| 2   | Log            | A filled-in form: an amount, a type, an occasion, a receipt attached, before pressing Save                                                                                                           | Log a gift in seconds                         |
| 3   | Donations list | Four or five entries, one with the receipt marker                                                                                                                                                    | Keep every receipt                            |
| 4   | Eid planner    | A plan with a budget, three people (two ticked), and the packet counters                                                                                                                             | Plan Eid with ease                            |
| 5   | Giving abroad  | The Dashboard or Log after an overseas gift in another currency (for example 50 SAR), with the Singapore dollar total beside it. The Budget screen is blocked from screenshots, so it cannot be used | Give in any currency                          |
| 6   | Reminders      | Profile, Reminders, with the Friday time chips showing                                                                                                                                               | Gentle reminders, kept on your phone          |
| 7   | Profile        | The export and delete options visible                                                                                                                                                                | Private by design. Yours to export or delete. |

Notes:

- The Budget screen cannot be captured (`protectScreen` in `apps/mobile/app/(tabs)/budget.tsx`), and it is the only screen that is protected. The budget still shows on the Dashboard and on the Eid planner, so shots 1 and 4 carry it.
- A spare if a screen does not look good: the Dashboard card that shows the next Islamic day or Ramadan countdown. Headline: "Know the days that matter".
- No keyboard open, no toast on screen, no error text, and no real notification banners.
- Turn off Do Not Disturb and Focus badges. The status bar is replaced on the banner by a clean one, so battery and time do not matter.
- One screenshot per screen is enough. If a screen scrolls, show the top.

### Header and search results (optional, not for the first release)

App Store Connect also has a "Header and Search Results" section. These are optional creative assets for the product page header and for search results on iOS 27 and later; screenshots still show the real app. The sizes are 3840 x 1646 for the header, or one 5244 x 2950 PNG that can serve both placements, with no transparency (<https://developer.apple.com/help/app-store-connect/reference/app-information/creative-assets-specifications>, read 24 December 2026). If they are left out, the screenshots, previews and in-app events are shown instead (<https://developer.apple.com/app-store/asset-best-practices/>). The first release does not need them. They are submitted from the Asset Library, apart from the app version, so they can be added later without a new build.

## 7. Before you press Submit for Review

- [ ] The privacy policy page shows the "Reminders and notifications" section (merged; check it is live on `muslimgive.app`).
- [ ] The home page is live at the support and marketing URL.
- [ ] A build has processed and is attached to the version (App Store tab, Build, Add Build). The icon then replaces the grid.
- [ ] App Privacy is published with the answers above.
- [ ] Age rating questionnaire answered.
- [ ] Screenshots uploaded for the 6.3-inch class (and the 6.9-inch class if made).
- [ ] The review contact has a phone number and email.
- [ ] The charity list from #131 has been reviewed by the author. It ships in the build.
- [ ] Release option chosen: manual release is safest for a first version.

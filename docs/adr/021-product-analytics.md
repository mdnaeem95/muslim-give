# ADR 021: product analytics (D-18)

- Status: accepted
- Date: 2026-11-29

## Context

Spec 6.4 (decision 009) allows no analytics SDK except an approved, minimal event list. Decision D-18 asked whether to have analytics at all and through which processor. The author chose a minimal approved list through Firebase Analytics with advertising ID collection off.

## Decisions

1. **Firebase Analytics is the only analytics processor.** It is already inside the Google project the app uses, so the privacy policy adds no new company. Google is named as the processor and the retention is set to 14 months.
2. **Only four events exist** (`donation_saved`, `account_prompt_shown`, `account_created` with a `provider` of `google`, `apple` or `email`, `export_done`), listed in spec 20.1. No event carries an amount, recipient, occasion, type or text.
3. **No user ID and no user properties.** Only Firebase's anonymous app-instance ID exists. Automatic screen tracking is off.
4. **Advertising ID collection is off on both platforms** and the Android `AD_ID` permission is removed. This is verified in the first build that contains analytics, not assumed.
5. **Collection is on in production builds only**, so development and staging use never reaches the real counts.
6. **One typed function sends events** and accepts only the approved names; a test fails if any other name or property is passed, like the logger. Changing the list is a pull request that edits spec 20.1 and gets a privacy review.

## Consequences

- Nothing is built yet. The first piece is the typed function and its test, with the Firebase module added through `docs/dependencies.md` (need, maintenance, New Architecture support, licence, privacy manifest).
- The iOS privacy manifest and the App Store privacy answers must list analytics data as not linked to the person and not used for tracking.
- The privacy policy (section 14) names Firebase Analytics, the four events, the 14 months retention, and that no advertising ID is collected.
- If the minimal list proves to be too little, adding an event is cheap; removing analytics later means removing the SDK.

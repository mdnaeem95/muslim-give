# Responding to a store rejection

Spec 21 (Phase 5 gate), 14. Applies to App Store review (Apple) and Google Play review. The review notes already given to Apple are in `docs/app-store-listing.md`, section 5; the privacy answers are in `docs/store-privacy-forms.md`.

## First, three rules

1. **Read the whole message, twice**, and note the guideline or policy number it cites. Do not change anything before you know which rule it is.
2. **Do not argue by reflex.** Most rejections are a misunderstanding of one thing (a missing way to try a feature, a mismatch between the privacy answers and the app) that one clear reply fixes.
3. **Never change the privacy policy, the store forms or the app to say something untrue to get through.** If the reviewer found a real mismatch, fix the real thing.

## Apple (App Store Connect)

1. Open the rejection in App Store Connect, App Review, and the Resolution Center. It names the guideline (for example 5.1.1 for data collection and account deletion, 2.1 for crashes or missing information, 4.8 for sign-in options).
2. Decide which case it is:
   - **Needs information** (the reviewer could not find or try something): reply in the Resolution Center, without a new build, with the exact steps (the app needs no sign-in; use guest). Reuse the notes in `docs/app-store-listing.md`.
   - **A real defect or policy gap**: fix it through a pull request, as for any change, build with `eas build --profile production --platform ios`, submit the new build, and reply with what changed.
   - **You disagree with the finding**: reply politely with the specific part of the guideline and what the app does. If that fails, Apple's App Review Board appeal is the next step (App Store Connect has the link in the rejection).
3. Common ones for this app, to check first:
   - Account deletion and Sign in with Apple token revocation (5.1.1(v)): Profile, Delete account, works for guest, email, Google and Apple accounts.
   - Privacy labels mismatch: compare `docs/store-privacy-forms.md` with what the app collects; update whichever is wrong.
   - Sign in with Apple required alongside Google (4.8): both are offered.
   - Notification permission asked without a reason: it is asked only when a reminder is switched on.

## Google Play

1. Play Console, Policy and programs, App content or the Inbox. The email names the policy.
2. For Data safety or privacy policy mismatches: correct the Data safety form to match the app, then resubmit.
3. For the closed-test requirement (12 testers, 14 days): see `docs/play-closed-test.md` (it needs updating; it is stale). Production access is applied for in the console once the test period is met.
4. Appeal from the same page if you believe the finding is wrong.

## Afterwards

Write the date, the guideline number, what you changed and what the reviewer said back, in the ops log. Add the item to this file if it will probably come up again.

# Phase 1: Log and Home, evidence log

Gate (spec 21): see the Phase 1 gate in the spec. Status: in progress. Entries follow `README.md`.

## PR #38: Log form rules (domain)

- Requirement or rule IDs: R-LOG-01, R-LOG-02, R-MON-5, R-REL-01 to R-REL-03, R-CTY-01, spec 7.5 text limits, spec 10.1 validation messages
- CI run: PR #38 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 36 in `donation-form.test.ts`, run in the sandbox with a Node test-runner stand-in for Jest; Node coverage shows 100% for `donation-form.ts`
- What the tests prove: a fresh form's defaults; the occasion default following category and place without overwriting a chosen one; changing "Given to" and "Where" clears what should not carry over; choosing a country fills the currency and clears an amount typed in another currency; a valid form becomes the `donations` columns (home and overseas, trimmed text, side and line only where they apply); every validation message from spec 10.1, all reported at once; every text limit at the limit and one over; the confirmation above 1,000,000
- Manual or device checks: none; no screen yet
- Not verified, and why: ESLint with typescript-eslint cannot run in the sandbox (rules most likely to fire: `no-unnecessary-condition`, `restrict-template-expressions`, `no-confusing-void-expression`); Jest's own branch counts were not run, only Node's
- Assumptions to confirm: the line defaults to paternal and the side to mine when a relationship needs one and none was chosen; mosque and charity are free text until reference lists exist; "amount_invalid" ("Enter a valid amount") is not in the spec's message table
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #39: Donation repository, and decisions D-25 and Play account

- Requirement or rule IDs: R-LOG-01, spec 7.2 (payload fields), spec 8.2 (outbox), spec 22.4 (D-25, D-01)
- CI run: PR #39 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 13 in `packages/local-db/src/donations.test.ts`, run in the sandbox with a Node test-runner stand-in for Jest over `node:sqlite`; Node coverage shows 100% for `donations.ts` and `row.ts`
- What the tests prove: saving a donation writes the row and one outbox row; the queued payload is the whole record in camelCase plus `_hlc` and `_deleted`; if the outbox insert fails, or the database refuses the row (a mosque with no name), neither the row nor the upload is kept; a duplicate id is refused and the first donation and its upload stay; latest donations come back newest first (gift date, then saved time, then id), respect the limit and skip deleted rows; every field reads back; a corrupt row (wrong type, unknown code, bad date, missing field) is reported with `row.corrupt`
- Manual or device checks: none; the app does not call the repository yet
- Not verified, and why: ESLint with typescript-eslint cannot run in the sandbox (rules most likely to fire: `no-unnecessary-condition`, `no-unsafe-*`, `restrict-template-expressions`); Jest branch counts were not run, only Node's; the app's `expo-sqlite` adapter for `SqlExecutor` is not built, so this runs only over `node:sqlite`
- Assumptions to confirm: the queued payload leaves `_deviceId`, `_schema` and `_serverUpdatedAt` to the uploader; the id, time and clock reading are passed in, not read inside the repository
- Decisions recorded: D-25 is SGD 50 a month; the Play account was created after 2023, so the closed-test rule applies (risk row and D-01 row updated); D-24 (production domain) stays open
- Spec or docs updated: `docs/technical-spec.md` (22.4, risks), `docs/firebase-setup.md`, `docs/evidence/phase-1.md`

## PR #40: First-open setup (device, clock, profile)

- Requirement or rule IDs: spec 9.1 step 1, spec 7.2 (clock and IDs), spec 7.5 (`device`, `profile`)
- CI run: PR #40 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 12 new in `packages/local-db/src/device.test.ts` and `profile.test.ts` (25 with the donation tests), run in the sandbox with a Node test-runner stand-in for Jest over `node:sqlite`; Node coverage shows 100% for `device.ts`, `profile.ts`, `donations.ts`
- What the tests prove: the install ID is kept from the first call; the change clock is later on every call, counts up inside one millisecond, never goes back when the phone clock does, is saved, and reports an install ID it cannot carry without saving anything; first open creates the device, a profile (Singapore and SGD in the test, no name or marital status, welcome not seen) and its queued upload; later launches change nothing; a profile that is deleted or has an unknown marital status is handled
- Manual or device checks: none yet; needs a new build because `expo-crypto` is a native module
- Not verified, and why: ESLint with typescript-eslint and the app's own type check cannot run in the sandbox (the app wiring in `DatabaseProvider.tsx`, `platform/random.ts` and `platform/system-clock.ts` was read, not compiled); Jest branch counts were not run, only Node's; the `expo-crypto` import (`getRandomBytes`) is from memory and unproved until the build
- Assumptions to confirm: home country and currency start as Singapore and SGD (the launch market, spec 1) and are changed in Profile later; `expo-crypto` is the secure random source
- Decisions: none new
- Spec or docs updated: `docs/dependencies.md`, `docs/evidence/phase-1.md`

## PR #41: Log screen

- Requirement or rule IDs: R-LOG-01, R-LOG-03, R-LOG-04 (display only), R-MON-5, R-REL-01 to R-REL-04, spec 10.1, spec 6.6 (spoken amounts)
- CI run: PR #41 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: domain `donation-form.test.ts` 38 (2 new, reset after save); `local-db` `save.test.ts` 5; app `log-view.test.ts` 18 and `money-format.test.ts` 6 (copy exists for every code; money text; relationship text; list filtering; recent-entry lines; date stepping); all run in the sandbox with a Node test-runner stand-in for Jest; Node coverage shows 100% for `donation-form.ts`, `save.ts`, `log-view.ts` and `money-format.ts`
- What the tests prove: saving checks the form, asks to confirm an amount above 1,000,000 and then saves, reports every field error, and writes nothing unless it saves; after a save the form keeps Where and Given to; every relationship, occasion, giving type, on-behalf choice and error code has copy; amounts show as "S$12.50" and are spoken as "12.50 Singapore dollars"
- Manual or device checks: none yet. The screen was type-checked in the sandbox against stand-ins for React Native, so its own calls to the app code are checked, not its React Native props. It needs a build (`expo-crypto` from PR #40 is also not in a build yet)
- Not verified, and why: ESLint with typescript-eslint cannot run in the sandbox; the screen has never been rendered, so layout, keyboard behaviour, the date buttons and the "Is this amount right?" dialog are unproved; Jest branch counts were not run, only Node's
- Not built, and why: the budget level in the toast (no budget exists yet, so every save shows the plain toast); mosque and charity lists (free text until the reference lists exist); receipts, monthly giving, yearly reminder, edit and delete of entries; a calendar date picker (the date moves a day at a time with two buttons, and needs a native module for a calendar)
- Assumptions to confirm: the message for a missing mosque is "Type the mosque name" (the spec says "Choose a mosque", which fits a list that does not exist yet); the quick amounts show for every currency; the labels for occasions and giving types are my wording and need a read-through
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #42: Welcome card and Profile

- Requirement or rule IDs: F-02, spec 9.1 step 3, spec 10.12, R-REL-01 (spouse choices hidden for single), spec 7.5 `profile`
- CI run: PR #42 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: `local-db` `profile.test.ts` 13 (7 new for `saveProfile`); domain `profile-form.test.ts` 3 and `donation-form.test.ts` 39 (1 new); app `profile-view.test.ts` 6 (30 in the app lib); all run in the sandbox with a Node test-runner stand-in for Jest; Node coverage shows 100% for `profile.ts`, `profile-form.ts`, `donation-form.ts` and `profile-view.ts`
- What the tests prove: a profile change writes the row and queues the whole record in one step (neither if the upload cannot be queued), later changes replace the waiting upload with the newest, a missing profile or unreadable clock is reported and saves nothing; names are trimmed and limited to 30; the three Welcome toasts are the spec's words; changing home country picks that country's currency; a relationship that is no longer offered (Spouse, once single) is asked for again
- Manual or device checks: simulator steps are in the PR description; no iPhone check needed
- Not verified, and why: ESLint with typescript-eslint cannot run in the sandbox; the screens were type-checked only against stand-ins for React Native; Jest branch counts were not run, only Node's; the Welcome modal's presentation (full screen, no swipe to close) and the Android back button are unproved
- Not built, and why: Islamic date adjustment, reminders, account and data cards of Profile (later phases); the one-line privacy notice in the Welcome flow (it needs the privacy policy link, which does not exist yet); Android back button on the Welcome card does not mark it seen, so it shows again on the next cold start
- Assumptions to confirm: Welcome shows after the Dashboard renders (the Dashboard tab runs the check); a home country change sets that country's currency, which can then be changed on its own
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #43: Dashboard

- Requirement or rule IDs: spec 10.3 (greeting, totals, overseas tiles, month chart, breakdowns, History), R-TOT-01 to R-TOT-04, spec 6.6 (spoken amounts, "View as list"), spec 3.2 (totals for 5,000 entries within 100 ms)
- CI run: PR #43 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: domain `dashboard.test.ts` 18; `local-db` `donations.test.ts` 15 (2 new for `allDonations`); app `dashboard-view.test.ts` 13; all run in the sandbox with a Node test-runner stand-in for Jest; Node coverage shows 100% for `dashboard.ts`, `donations.ts` and `dashboard-view.ts`
- What the tests prove: year totals and breakdowns count home-currency gifts only and other currencies get their own tile, never converted; Eid gifts are in the year total; the count covers every currency; "none" occasions are left out of the occasion breakdown; recipients are grouped ignoring case and accents; every breakdown shows at most 6 rows, biggest first; the twelve month columns start at January; the current month is marked only in the current year; the year label names the currency only when other currencies are in the year; History is newest first and filtered by who it was given to; every month name and Dashboard string has copy
- Performance: building the whole Dashboard for 5,000 entries took about 3 ms in the sandbox (a laptop-class machine, not a phone). The 100 ms budget on a low-end Android phone is not proved
- Manual or device checks: simulator steps are in the PR description; no iPhone check needed
- Not verified, and why: ESLint with typescript-eslint cannot run in the sandbox; the screen was type-checked only against stand-ins for React Native, so layout, the charts' look at large text sizes and the reload when switching tabs are unproved; Jest branch counts were not run, only Node's
- Not built, and why: special-day and Friday cards, dates to remember, monthly-giving confirmations, the account bar, the budget "This month" card (no budget exists yet) and "See all" for History (no History screen yet)
- Assumptions to confirm: the Dashboard shows an empty message and no charts until the first entry is saved; the History list shows the latest 10 entries; the overseas tiles show the year chosen at the top; year chips appear for the current year and every year with entries
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #44: Budget tab and the budget-aware save toast

- Requirement or rule IDs: R-BUD-01, R-BUD-02 (used), R-BUD-03 (messages), R-BUD-05 (calculator, income never stored), R-BUD-06 (paused budget in another currency), R-TOT-03 (this month's spend), R-LOG-01 (save toast levels), spec 7.5 `budget`
- CI run: PR #44 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: `local-db` `budget.test.ts` 7; app `budget-view.test.ts` 20 (13 for the Budget tab, 5 for the save toast, copy checks); all run in the sandbox with a Node test-runner stand-in for Jest; Node coverage shows 100% for `budget.ts` and `budget-view.ts`
- What the tests prove: saving a budget writes the row and queues the whole record in one step (neither if it cannot be queued), a later save replaces the amount and currency and keeps the creation time, 0 means no budget, negative or fractional amounts are refused; this month's spend counts home-currency gifts of the month only and leaves out Eid Planner gifts, other months and other currencies; a budget set in another currency is paused and not counted; the five meter messages are the spec's words; the calculator gives income times share rounded to a whole amount and nothing for an empty or invalid income; the save toast says "over" every time the month is over, warns about 80% once when it is first crossed, celebrates reaching the budget once, and otherwise says "May it be accepted"; the calculator note is the spec's text, word for word
- Manual or device checks: simulator steps are in the PR description; no iPhone check needed. Whether the keyboard really learns nothing from the income box (R-BUD-05) can only be shown on a real device keyboard and is left to the iPhone checks before the Phase 1 gate
- Not verified, and why: ESLint with typescript-eslint cannot run in the sandbox; the screens were type-checked only against stand-ins for React Native; Jest branch counts were not run, only Node's
- Not built, and why: "{amount} a month is already set as monthly giving" (R-BUD-04) and the live budget hint under the Log amount (R-LOG-02) wait for monthly giving and a later Log change; the Dashboard "This month" card; a slider (the share moves with minus and plus buttons in half-percent steps, plus quick chips for 0, 2.5, 5, 10, 15 and 20 percent, because there is no slider component yet); the "confirm" step of R-BUD-06 (the paused notice asks the person to enter the budget again in the new currency)
- Assumptions to confirm: the paused-budget wording ("Your budget was set in {old}, but your home currency is now {home}, so it isn't being counted. Enter your budget again in {home}."); the budget field stays empty while paused; saving 0 or an empty box removes the budget ("Budget removed")
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #45: Dashboard "This month" card and the live budget hint on Log

- Requirement or rule IDs: spec 10.3 item 4 ("This month"), R-LOG-02, R-BUD-02, R-BUD-03, R-TOT-03
- CI run: PR #45 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: app `budget-view.test.ts` 25 (5 new for the hint) and `dashboard-view.test.ts` 14 (1 new for the month name); all run in the sandbox with a Node test-runner stand-in for Jest; Node coverage shows 100% for `budget-view.ts` and `dashboard-view.ts`
- What the tests prove: before an amount is typed the hint says what is left of this month's budget; with an amount it says what is left after the gift, or how far over the gift takes the month; a gift in another currency or country says it is kept separately; a gift dated outside this month and a missing budget give no hint; the month name for any date is the right one
- Manual or device checks: simulator steps are in the PR description; no iPhone check needed
- Not verified, and why: ESLint with typescript-eslint cannot run in the sandbox; the screens were type-checked only against stand-ins for React Native; Jest branch counts were not run, only Node's
- Not built, and why: "Plus {x} from your Eid Planner, counted in your Eid budget instead." (the Eid Planner does not exist yet); "{pct}% of yearly budget" on the year KPI and the yearly budget on the month chart (not asked for in this slice)
- Assumptions to confirm: the card shows on the Dashboard even before the first entry, so a new person sees "Set a budget"; "Change budget" and "Set a budget" open the Budget tab
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #46: Donation detail and delete

- Requirement or rule IDs: R-LOG-04 (delete from Latest entries, via the detail), R-LOG-06 (confirmation, delete queued for upload), spec 7.2 (delete payload carries `_deleted: true`), spec 8.2 (row and outbox change together), `/donation/[id]` route (spec 5)
- CI run: PR #46 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: `local-db` `donations.test.ts` 21 (8 new: `readDonation` and `deleteDonation`); app `donation-detail.test.ts` 5; all run in the sandbox with a Node test-runner stand-in for Jest; Node coverage shows 100% for `donations.ts` and `donation-detail.ts`
- What the tests prove: a delete keeps a tombstone row (with the new update time and the old creation time) and hides the entry from `readDonation`, `allDonations` and `latestDonations`; one `delete` item is queued with the whole record in camelCase, `_deleted: true`, a new clock reading, and none of the internal `hlc` and `deleted` columns; an unknown or already deleted entry is reported as `donation.not_found` and writes nothing; an unreadable clock keeps the entry; a failure to queue the delete keeps the entry; the detail shows only fields that were filled in, with the right words for relationships, countries, occasions, type of giving and on-behalf, and a typed "other" occasion
- Manual or device checks: simulator steps are in the PR description; no iPhone check needed
- Not verified, and why: ESLint with typescript-eslint cannot run in the sandbox; the screens were type-checked only against stand-ins for React Native and expo-router (the dynamic route call `useLocalSearchParams<{ id: string }>()` could not be checked against the real types); the native confirmation dialog and the back swipe were not run; Jest branch counts were not run, only Node's
- Not built, and why: Edit (R-LOG-05) is the next PR because it reuses the whole Log form; receipts on the detail screen, "unticked in your Eid Planner" and "that month becomes declined" (R-LOG-06) wait for receipts, the Eid Planner and monthly giving; "attach" on Latest entries waits for receipts
- Assumptions to confirm: the detail screen is reached by tapping a row in Latest entries or History; it has its own Back button because the app has no top bar; "Delete this entry" asks "Delete this entry?" with "Keep it" and "Delete"
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #47: Edit a saved donation

- Requirement or rule IDs: R-LOG-05 (edit from the detail screen, same ID so links survive), R-LOG-01 (same checks as a new entry), R-MON-5 (large-amount confirmation), R-CTY (an old home gift edited after a country change stays in its own country and currency), spec 8.2 (change and upload written together)
- CI run: PR #47 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: domain `donation-form.test.ts` 45 (6 new) and `money.test.ts` 15 (2 new); `local-db` `save.test.ts` 11 (6 new for `editDonation`) and `donations.test.ts` 21; app `budget-view.test.ts` 25 (unchanged, now through the domain's `majorText`); all run in the sandbox with a Node test-runner stand-in for Jest; Node coverage shows 100% for `donation-form.ts`, `money.ts`, `donations.ts` and `save.ts` (the two `local-db` files together)
- What the tests prove: a saved entry loaded into the form and checked again gives back exactly the same donation (individual, mosque with "other" occasion, overseas); after a home-country change an old home gift loads as overseas with its own country and currency, so saving it does not change its currency; an edit changes only what the form edits and keeps the ID, creation time, source and links to a monthly rule; the queued upload carries the whole record with the new update time and clock reading; an invalid form, a very large amount that is not yet confirmed, a deleted or unknown entry, and an install without a clock all write nothing
- Manual or device checks: simulator steps are in the PR description; no iPhone check needed
- Not verified, and why: ESLint with typescript-eslint cannot run in the sandbox; the screens (including the form moved out of Log into `src/forms/DonationForm.tsx`) were type-checked only against stand-ins for React Native and expo-router, so Log behaving exactly as before is proved by type-check and by the simulator steps, not by tests; Jest branch counts were not run, only Node's
- Not built, and why: the live budget hint and the budget toast on Edit (the old amount would have to be taken out of the month's spend first); a "discard changes?" question when leaving Edit with Back; editing receipts, Eid or monthly links (those features do not exist yet)
- Assumptions to confirm: Edit is reached from the detail screen ("Edit this entry"); Back on Edit discards changes without asking; saving shows "Entry updated" and returns to the detail, which shows the new values
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #48: Monthly giving, part 1: rules, automatic entries on app open

- Requirement or rule IDs: R-REC-01 (a monthly rule is stored and queued for upload), R-REC-03 (due months are generated, dated the due day, last day in short months), R-REC-04 (automatic months logged, confirm months wait; toast "{n} monthly donations added to your log automatically"), R-REC-07 and R-REC-08 (paused and stopped rules generate nothing), R-LOG-06 (deleting an automatic entry declines that month), spec 7.3 (deterministic IDs, so a second run or second device adds nothing twice), spec 8.2 (each change and its upload in one transaction)
- CI run: PR #48 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: `local-db` `recurring.test.ts` 15 (new), `donations.test.ts` and `save.test.ts` unchanged and passing; app `monthly-view.test.ts` 3 (new); all run in the sandbox with a Node test-runner stand-in for Jest; Node coverage shows 100% for `recurring.ts`, `occurrences.ts`, `payload.ts`, `donations.ts` and `monthly-view.ts`
- What the tests prove: a rule is stored and read back with one queued upload; running generation twice adds nothing the second time and queues nothing; a due date still ahead waits and then arrives; day 31 becomes the 28th in February; automatic months create a donation (source `recurring`, linked to the rule and month) and a logged occurrence, confirm months create only a pending occurrence; paused, stopped and deleted rules generate nothing; deleting an automatic entry turns its month into `declined`, queues that change and is never made again; a missing clock writes nothing
- Manual or device checks: simulator steps are in the PR description; no iPhone check needed
- Not verified, and why: ESLint with typescript-eslint cannot run in the sandbox; the new `MonthlyGiving` component and the layout change were type-checked only against stand-ins for React Native and expo-router; Jest branch counts were not run, only Node's
- Not built, and why: there is no way yet to create a rule in the app (setup in the Log form, back-fill question R-REC-05 come next), confirm cards (R-REC-06), pause/resume/stop/change amount (R-REC-07..10), the 🔁 tag (R-REC-11); generation runs when the app opens and when the day changes, but screens that are already open only show new entries when you return to them
- Assumptions to confirm: one clock reading is shared by a month's donation and its occurrence; a failure to generate is logged and the app still opens
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #49: Monthly giving, part 2: set up a monthly donation from the Log form

- Requirement or rule IDs: R-REC-01 (a rule is created from the Log form with "Repeats every month", storing recipient fields, amount, currency, country, day, start month and mode), R-REC-02 (29 to 31 say "or last day"), R-REC-05 (back-fill asked once, only when earlier months are due; Yes adds them, No starts from the current month; the "set up" message), spec 10.1 (date hidden, button "Save monthly donation", Friday prayer reset, "Start month can't be in the future"), R-MON-5 (large-amount confirmation)
- CI run: PR #49 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: domain `monthly-form.test.ts` 13 (new); `local-db` `save.test.ts` 11 new for `saveMonthly` (plus the earlier ones), `recurring.test.ts` 15; app `monthly-view.test.ts` 9; all run in the sandbox with a Node test-runner stand-in for Jest; Node coverage shows 100% for `monthly-form.ts`, `save.ts`, `recurring.ts` and `monthly-view.ts`
- What the tests prove: the day and start-month steppers stay in range (start month never after this month); switching on resets a Friday-prayer occasion; a rule is built from the form with the hidden date ignored and a future start month refused alongside any other problem; a rule starting this month names its first date, or logs this month at once if its day has passed; earlier months trigger the question before anything is written; Yes adds each earlier month, No starts from this month and is remembered as decided; confirm mode leaves months pending instead of logging them; the rule and everything it made are queued together; a very large amount asks for confirmation; no clock writes nothing; a failure while adding the due months undoes the rule too
- Manual or device checks: simulator steps are in the PR description; no iPhone check needed
- Not verified, and why: ESLint with typescript-eslint cannot run in the sandbox; the Log screen, the form and the new `Stepper` were type-checked only against stand-ins for React Native (the native `Switch` and the two-button alert were not run); Jest branch counts were not run, only Node's
- Not built, and why: the confirm cards for pending months (R-REC-06, next PR, so Ask me each month months wait unseen until then); the list to pause, resume, stop or change a rule (R-REC-07 to 10); the 🔁 tag (R-REC-11); the budget line (R-BUD-04); the yearly reminder and receipts, which the spec also hides for monthly gifts, do not exist yet
- Assumptions to confirm: the earliest start month offered is January 2000; the alert buttons read "No, start from now" and "Yes, add them"; the "waiting for you to confirm" wording in the set-up message for Ask me each month is mine, the spec only gives the other two messages
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #50: Monthly giving, part 3: "Did it go out?" cards for Ask me each month

- Requirement or rule IDs: R-REC-06 (per rule, the oldest waiting month: "Did your {amount} to {recipient} go out on {date}?"; "Yes, log it" creates the donation with the month's own amount; "It didn't" declines the month), R-REC-09 (a month keeps the amount it was made with, so a later change to the rule does not alter it), R-LOG-06 (a logged month deleted afterwards stays declined), spec 8.2 (change and upload written together)
- CI run: PR #50 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: `local-db` `confirmations.test.ts` 10 (new), `recurring.test.ts` 15 and `save.test.ts` unchanged and passing; app `monthly-view.test.ts` 12 (3 new); all run in the sandbox with a Node test-runner stand-in for Jest; Node coverage shows 100% for `confirmations.ts`, `occurrences.ts`, `recurring.ts` and `monthly-view.ts`
- What the tests prove: each Ask-me-each-month rule shows only its oldest waiting month, with that month's amount and due date, and keeps the old amount after the rule changes; automatic, stopped and deleted rules and answered months show nothing; "Yes, log it" adds one donation dated the due day with the month's amount, linked to the rule and month, links the month to it and queues both; "It didn't" adds no donation, never comes back and the next month then shows; deleting a logged month keeps it declined; answering twice, an unknown month, a deleted rule and a missing clock write nothing; the question reads the recipient by name or by relationship, and the spoken form reads the amount as money
- Manual or device checks: simulator steps are in the PR description; no iPhone check needed
- Not verified, and why: ESLint with typescript-eslint cannot run in the sandbox; the Dashboard was type-checked only against stand-ins for React Native and expo-router; Jest branch counts were not run, only Node's
- Not built, and why: the monthly list to pause, resume, stop and change amount (R-REC-07 to 10, next PR); the 🔁 tag (R-REC-11); a pending month is not shown for a paused rule's months any differently; months are only generated when the app opens or the day changes, so a month falling due while the app is open appears at the next open
- Assumptions to confirm: the cards sit at the top of the Dashboard, under the date; "Yes, log it" shows the usual "{amount} recorded. May it be accepted." toast and "It didn't" shows "Okay, that month is skipped"; the budget is not asked about because the entry is dated in the past or this month, and the Dashboard reads it again at once
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #51: Monthly giving, part 4: manage monthly gifts (pause, resume, stop, change amount)

- Requirement or rule IDs: R-REC-07 (pause; resume starts next month if this month's day has passed, else this month; skipped months stay skipped), R-REC-08 (stop asks "Past entries stay", declines waiting months, hides the rule), R-REC-09 (new amount from next time; made and waiting months keep their amount), R-REC-10 (the Monthly giving card: amount, day, mode, paused state, monthly total with home currency first), R-REC-11 (🔁 Monthly tag on history rows), R-BUD-04 ("{amount} a month is already set as monthly giving ({pct}% of your budget)"), spec 8.2 (each change and its upload together)
- CI run: PR #51 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: `local-db` `rule-changes.test.ts` 13 (new), `confirmations.test.ts` 10, `recurring.test.ts` 15, `save.test.ts` and `donations.test.ts` unchanged and passing (81 together); app `monthly-view.test.ts` 22 (10 new); all run in the sandbox with a Node test-runner stand-in for Jest; Node coverage shows 100% for `rule-changes.ts`, `occurrences.ts`, `payload.ts` and `monthly-view.ts`
- What the tests prove: pausing stops new entries and queues the whole rule; resuming after the day starts next month and before it starts this month, and the paused months are never added; only an active rule can be paused and only a paused one resumed; stopping declines every waiting month (each queued), keeps logged entries and cannot be repeated; a new amount applies to later months only, never to made or waiting ones; zero, negative and fractional amounts and unknown, stopped or deleted rules write nothing; no clock writes nothing; the card lists each rule with amount, day ("or last day" from the 29th), mode and "Paused", hides stopped rules, totals active rules per currency with home first, and the budget line counts only active home-currency rules and gives the percentage of the budget
- Manual or device checks: simulator steps are in the PR description; no iPhone check needed
- Not verified, and why: ESLint with typescript-eslint cannot run in the sandbox; the Budget tab, the new `MonthlyGivingCard` and `ListRow` tag were type-checked only against stand-ins for React Native; the native stop confirmation was not run; Jest branch counts were not run, only Node's
- Not built, and why: attaching receipts to generated entries (R-REC-11, waits for receipts); the budget line on the Dashboard card; editing a rule's recipient, day or mode (the spec only lists amount); a reminder notification for Ask me each month (notifications are a later phase)
- Assumptions to confirm: the Monthly giving card lives on the Budget tab under "This month"; with no budget set the line reads "{amount} a month is already set as monthly giving." without a percentage; stopping shows the title "Stop this monthly gift?" and "Past entries stay."; a stopped rule disappears from the list at once; pausing keeps the waiting months of a confirm-mode rule on the Dashboard
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #52: Sync, part 1: the push engine

- Requirement or rule IDs: spec 8.2 (rows leave the outbox only after Firestore acknowledges them), spec 8.3 (batches of up to 400 in order; a refused batch retried one row at a time; a row the remote copy has overtaken is dropped, any other refused row is parked; transient failures back off and stop the push), spec 8.8 (a crash at any point resends rather than loses)
- CI run: PR #52 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: `local-db` `sync-push.test.ts` 12 (new); run in the sandbox with a Node test-runner stand-in for Jest; Node coverage shows 100% for `sync-push.ts`
- What the tests prove: with a stand-in for Firestore, everything is sent in outbox order in one batch and the outbox is cleared only after the acknowledgement; more than 400 rows go in several batches; an offline or failing network keeps every row, records the attempt and error code, schedules a later try and the rows are sent on the next run; a retry date outside the supported years parks the row; when a batch is refused the rows are sent one by one and the accepted ones go through; a refused row is dropped when the remote copy is newer and parked (never retried, other rows unaffected) when it is not newer, when there is no remote copy and when the remote stamp is not a valid clock reading; a network failure during the one-by-one retry or the remote lookup stops the push and keeps the rows
- Manual or device checks: none; nothing visible changes in the app yet
- Not verified, and why: ESLint with typescript-eslint cannot run in the sandbox; Jest branch counts were not run, only Node's; the real Firestore behaviour (how it reports a refused batch) is not tested here and belongs to the adapter PR with the emulator
- Not built, and why: the pull engine, the Firestore adapter, anonymous sign-in and the sync schedule (next PRs); fault injection at every step and the two-device property test of spec 8.8 come with the pull engine, when there is something to converge
- Assumptions to confirm: the adapter adds `_deviceId`, `_schema` and `_serverUpdatedAt` to each write; a refused write is told apart as "stale" or "invalid" by reading the remote `_hlc`, because Firestore does not say why the rules refused a batch
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #53: Firebase app config files for each build

- Requirement or rule IDs: spec 9.1 (guest sign-in needs the app registered with Firebase), spec 13.3 (configuration out of the repository), spec 19.1 (one app and one Firebase project per environment)
- CI run: PR #53 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: none added; `app.config.ts` and `eas.json` have no tests, and the change does nothing until the Firebase packages are added in the next PR
- What the tests prove: nothing new; the config keeps building without the files (the paths are added only when EAS sets them), so CI and local runs are unaffected
- Manual or device checks: the author ran the registration of all six apps and has the six files; the commands in `docs/firebase-setup.md` section 7 upload them to EAS; `eas env:list` per environment is the check
- Not verified, and why: that an EAS build picks the right file for each profile cannot be run in the sandbox; it is proved by the first development build in the next PR
- Not built, and why: the Firebase packages, the config plugins and the connection (next PR)
- Assumptions to confirm: the three EAS environments (`development`, `preview`, `production`) match the three Firebase projects; the `development` profile now names its environment explicitly so development builds read the development variables; the files are stored with visibility `sensitive`, because a config plugin cannot read a `secret` one
- Spec or docs updated: `docs/firebase-setup.md` (new section 7), `docs/evidence/phase-1.md`

## PR #54: Guest mode: the silent anonymous sign-in

- Requirement or rule IDs: spec 9.1 steps 2 and 4 (a user left in the iOS Keychain by a previous install is signed out on a fresh install; sign in anonymously in the background, retrying after 5 s, 30 s and 2 min, then on every return to the foreground), spec 8.1 (local only until an anonymous user exists), spec 13 (failures reported by code only), E-01 (first open offline works; the anonymous account is created once online)
- CI run: PR #54 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: app `guest-session.test.ts` 15 (new); run in the sandbox with a Node test-runner stand-in for Jest; Node coverage shows 100% for `guest-session.ts`
- What the tests prove: with a stand-in for Firebase Authentication, the app signs in anonymously and reports the guest; an existing user is kept; on a fresh install a leftover user is signed out first, and with nobody signed in nothing is signed out; a failed clean-up is reported by code and the app carries on; failed sign-ins retry after 5 s, 30 s and 2 min and then wait; returning to the foreground retries at once, cancelling a pending timer, and still works after the timed retries ran out; nothing happens once signed in; two events at once make one attempt; after stopping, no retry is scheduled, a late failure schedules nothing and a late success is not reported; error codes are read from Firebase errors and anything else is `auth.unknown`, never a message
- Manual or device checks: simulator steps are in the PR description; the reinstall case (a new anonymous user after delete and reinstall) needs a real iPhone later, because the simulator keeps the Keychain differently
- Not verified, and why: ESLint with typescript-eslint cannot run in the sandbox; the real `@react-native-firebase` types could not be installed, so the adapter `firebase-auth.ts` was type-checked against a hand-written stand-in (`getAuth`, `signInAnonymously`, `signOut`, `currentUser.uid`) taken from the library's documentation; the plugins and the native build were not run; Jest branch counts were not run, only Node's
- Not built, and why: Firestore, the upload of the outbox and pull (next PRs); the `users/{uid}` document; any guest message in Profile (spec 8.1 wording comes with the account screens in Phase 2); detecting a lost network to retry (the app retries on return to the foreground and by timer; a network listener needs another package)
- Assumptions to confirm: "fresh install" means the launch that finds no profile in the new database; if that very first launch is killed before the clean-up runs, a leftover Keychain user would survive (rare, and only after a reinstall); `expo-build-properties` is set to dynamic frameworks because React Native Firebase 27 asks for that and refuses static
- Spec or docs updated: `docs/dependencies.md`, `docs/evidence/phase-1.md`

## PR #55: Upload to Firestore

- Requirement or rule IDs: spec 8.2 (outbox), 8.3 (push), 8.5 (when sync runs: start, foreground, 2 s after a write, back-off timer; one run at a time), 7.6 (cloud paths and the `users/{uid}` document), 12.3 (rules the upload must satisfy)
- CI run: PR #55 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: local-db `sync-paths.test.ts` 3 (new), `outbox.test.ts` +2, `device.test.ts` +1, `sync-push.test.ts` +1; app `firestore-port.test.ts` 14 (new), `sync-runner.test.ts` 10 (new), `sql-executor.test.ts` +4; run in the sandbox with a Node test-runner stand-in for Jest; Node coverage 100% for the new files
- What the tests prove: every local table maps to its Firestore path, the three one-row tables sit under `singletons/`, and an unknown name has no path; a batch is written with `_deviceId`, `_schema` and a server timestamp added; a refusal by the rules (permission-denied, invalid-argument) is told apart from an outage, by code only; a write that never answers becomes `deadline-exceeded`; a row whose remote copy has the very same clock counts as sent (so a write that lands after a timeout is not parked); the 0/1 columns (`fridayReminder`, `welcomeSeen`, `backfillDecided`) go up as true/false, which the rules require, and `firebase/test/drift.test.ts` keeps that list equal to the rules; parked rows get another try at each app start; the sync runs once at a time, a request meanwhile makes one more run, writes wait 2 s and a newer write restarts the wait, a waiting back-off gets a timer, an unexpected failure is reported by code and retried after 30 s, and nothing runs after stop; the executor tells the sync after a committed transaction that queued something, and not for the sync's own deletes, rollbacks or other tables
- Manual or device checks: simulator steps are in the PR description
- Not verified, and why: ESLint with typescript-eslint cannot run in the sandbox; `@react-native-firebase/firestore` could not be installed, so `firestore-native.ts` was checked against a hand-written copy of its modular API (`initializeFirestore`, `doc`, `getDoc`, `setDoc`, `writeBatch`, `serverTimestamp`) taken from the library's documentation; the security rules were not run against this upload in an emulator here (the existing rules tests still cover the rules); Jest branch counts were not run, only Node's
- Not built, and why: pulling remote changes, the reconcile step and the two-device convergence tests (next PR); a network listener to sync the moment the connection returns (needs another package; for now the app retries on return to the foreground and on its back-off timer); the daily background sync (spec 11.5, Phase 3)
- Assumptions to confirm: Firestore's own offline cache is switched off (`persistence: false`) because the outbox is the queue; `users/{uid}.createdAt` is set on first use; a write that times out after 20 s is tried again and recognised if it landed
- Spec or docs updated: `docs/dependencies.md`, `docs/evidence/phase-1.md`

## PR #56: Download from Firestore, reconcile, and the convergence tests

- Requirement or rule IDs: spec 8.4 (pull: per-table cursor, 60 s overlap, pages of 500, newer clock wins), 8.5 (pull runs with every sync), 8.6 (reconcile after a pull, monthly-giving fixes), 8.8 (two phones converge; clock skew; kills mid-sync; monthly giving on two offline phones is one donation), 7.2 (the change clock follows what was pulled)
- CI run: PR #56 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: local-db `sync-pull.test.ts` 12 (new), `reconcile-local.test.ts` 7 (new), `sync-convergence.test.ts` 2 (new; 300 seeded runs of 45 steps), `device.test.ts` +3, `sync-paths.test.ts` +2; app `firestore-port.test.ts` +8, `sync-runner.test.ts` +1; run in the sandbox with a Node test-runner stand-in for Jest; Node coverage 100% for every new file
- What the tests prove: a new document is written, an older or equal one is ignored, a newer one overwrites, a delete stays a tombstone, and nothing pulled is queued for upload; unknown fields from a newer app are ignored and true/false become 1/0; a document that cannot be stored (no ID, unreadable clock, no delete flag, a nested value, a value the database refuses) is counted and the rest of the page still applies; the cursor starts empty, restarts 60 s before the saved value, never moves back, and moves in the same transaction as its page; a full page makes the next request; tables are read parents first; a failure stops the pull and keeps the earlier tables; the clock of a phone is moved past anything pulled, so a change made after seeing a version is later than it even when the other phone's clock runs 3 days ahead; two phones making random creates, edits and deletes, going offline, with clocks up to 3 days apart and syncs cut short at random points, end with identical donation and occurrence tables, the newest change of every record kept, and empty outboxes; monthly giving generated for the same month on two offline phones leaves one donation and one occurrence everywhere; reconcile declines a logged month whose donation was deleted elsewhere, creates a missing occurrence for a live monthly donation, and is finished after one pass
- Mutation checks (done by hand in the sandbox, not in CI): removing the clock update makes the convergence test fail; removing "same clock counts as sent" makes it fail
- Manual or device checks: simulator steps are in the PR description
- Not verified, and why: ESLint with typescript-eslint cannot run in the sandbox; `@react-native-firebase/firestore` query functions (`collection`, `query`, `where`, `orderBy`, `documentId`, `startAfter`, `limit`, `getDocs`, `Timestamp`) could not be installed, so `firestore-native.ts` was checked against a hand-written copy of the modular API; the real Firestore index for the pull query (server time, then document ID) was not tried; Jest branch counts were not run, only Node's
- Not built, and why: live listeners for near-instant updates between two phones (spec 8.4, 3.2: next PR); the Eid and receipt reconcile fixes, because those records cannot exist yet; a network listener; the full 10,000-run property test (this runs 300 so CI stays fast; raise `RUNS` for a long local run); fault injection inside a pull page (a page is one transaction, and the kill test covers push and the points between push and pull)
- Assumptions to confirm: a newly installed phone keeps the profile it created at first open and ignores an older remote profile; this only matters once accounts exist (Phase 2, spec 9.5); each pull re-reads documents from the last 60 s before the cursor, as spec 8.4 says, which costs a few reads per sync
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #57: Live listeners and "network regained" sync

- Requirement or rule IDs: spec 8.4 (while the app is in the foreground, listeners give a second phone near-instant updates, target 10 s or less), 8.5 (sync also when the network comes back), 3.2
- CI run: PR #57 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: app `change-watch.test.ts` 9 (new); run in the sandbox with a Node test-runner stand-in for Jest; Node coverage 100% for the new file
- What the tests prove: every synced table is watched (eight collections by name, the three one-row tables by their `singletons/` path); the first event of each listener is ignored because it only describes what already exists; every later event is reported; a listener failure reaches the caller; a table the cloud does not know is skipped; stopping stops all eleven listeners; the network trigger fires when a connection returns after being lost, not on repeated "connected" reports, and treats a report with no value as offline
- Mutation checks: not done for this PR
- Manual or device checks: two-device steps are in the PR description; the 10 s target is only measured by hand
- Not verified, and why: ESLint with typescript-eslint cannot run in the sandbox; `onSnapshot` and the `'desc'` order of `@react-native-firebase/firestore` and `expo-network` could not be installed, so they were checked against hand-written type stand-ins; the real timing from a change on one phone to the other was not measured; Jest branch counts were not run, only Node's
- Not built, and why: restarting a listener after an error (the error is logged by code and the other triggers still sync); the daily background task and silent push (Phase 3, spec 11.5); the full 10,000-run property test and fault injection inside a pull page
- Assumptions to confirm: one document per collection (the newest by server time) is enough to notice any change, because a delete is a changed document (a tombstone); a phone's own upload makes its listeners fire once, which causes one extra pull and no upload
- Spec or docs updated: `docs/evidence/phase-1.md`, `docs/dependencies.md`

## PR #58: Phase 1 acceptance tests E-10, E-11, E-12, E-15, E-23

- Requirement or rule IDs: R-BUD-05 and spec 20.1 (income never stored or logged, screen protected), E-10, E-11, E-12, E-15, E-23 (spec 17.2)
- CI run: PR #58 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: observability `fields.test.ts` +1 (E-23 income figures refused as a log code)
- What was checked (E-23): the income lives only in the Budget screen's component state; no logger call on that screen or anywhere else takes the income; the logger accepts only fixed field names with fixed value rules (an income figure, a currency string or free text is dropped and counted); thrown errors are logged as a code, never the message; no analytics exists in the app; the field and the share slider reset when the tab loses focus; the field turns off autofill, spelling, correction and keyboard learning (`MoneyInput private`). Added in this PR: while the Budget screen is in front, screenshots and recordings are blocked and the app switcher shows no content (Android FLAG_SECURE, iOS blur), through `expo-screen-capture`
- Mutation checks: not done for this PR
- Manual or device checks: steps are in the PR description (E-23 needs the phone; E-10, E-11, E-12 and E-15 are device walk-throughs of behaviour the domain and convergence tests already cover)
- Not verified, and why: ESLint with typescript-eslint and the real `expo-screen-capture` types cannot run in the sandbox; the screen protection and the focus clearing are native and cannot run under Jest; the debug-log capture for E-23 is a device step
- Not built, and why: nothing for E-01 (covered by the Phase 1 device checks)
- Assumptions to confirm: SDK 58's `preventScreenCaptureAsync` blurs the iOS app switcher as its documentation says
- Spec or docs updated: `docs/evidence/phase-1.md`, `docs/dependencies.md`

## PR #59: Security rules evidence and the long convergence run

- Requirement or rule IDs: spec 8.8 (two phones converge: the full 10,000-run property test), 12.3 and 17 (security rules tested against the emulators), Phase 1 gate
- CI run: PR #59 checks (copy the numbers from the "Test evidence" summary at merge); the `rules` job (`pnpm test:rules`, Firestore and Storage emulators) is a CI job on every PR and passed on `main` at the merge of PR #58 (commit 0555642)
- Tests: `sync-convergence.test.ts` now reads `CONVERGENCE_RUNS` (default 300, so CI is unchanged); no new test cases
- What the tests prove: the rules suite (`firebase/test`, 26 groups across all synced collections and the singletons, with the drift test that ties the 0/1 flag list to the rules) passes in CI; the random two-phone test passes at 10,000 seeded runs of 45 steps with clock skew up to 3 days, offline spells and syncs cut short at random points
- Long run: `CONVERGENCE_RUNS=10000` passed in the sandbox in 3 min 14 s (both tests green); the command for anyone who wants to repeat it is in the test file
- Mutation checks: not repeated (PR #56 recorded two)
- Manual or device checks: none
- Not verified, and why: the rules emulator cannot run in the sandbox (no `firebase-tools`, no network), so the rules result is CI's, not mine; the long run used a Node test-runner stand-in for Jest in the sandbox, so the Jest timeout (set to 100 ms per run) was not exercised
- Not built, and why: fault injection inside a pull page (a page is one transaction and the kill test covers the points around it)
- Assumptions to confirm: CI's `rules` job is required to pass before merge, as the Phase 1 gate needs
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #60: Visual redesign ("calm emerald")

- Requirement or rule IDs: spec 6.5 (design system, updated), 6.6 (contrast, touch targets, text size, colour never the only signal), ADR 022
- CI run: PR #60 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: palette tests (60) and token tests now cover the hero, `onHero`, `textSecondary` on `noteBackground` and `onDanger` pairs in light and dark; `toast.test.ts` covers the new toast styles; `meter.test.ts` covers `heroTone`
- What the tests prove: every text and background pair in `TEXT_PAIRS` is at least 4.5:1 in both palettes; each toast level and each budget level maps to the documented colours and icon; `heroTone` maps ok, done and none to emerald, near to amber-brown and over to dark red
- Mutation checks: not run for this change
- Manual or device checks: the visual result. Checklist in the PR description (physical iPhone is enough; no Android-only behaviour changed)
- Not verified, and why: ESLint with typescript-eslint and the real `@expo-google-fonts/fraunces` types cannot run in the sandbox (no network); how the screens look cannot be seen in the sandbox; the `src/ui` and screen code is not under the coverage gate
- Not built, and why: Eid screen styling (placeholder until Phase 4); `react-native-svg` star (would add a dependency)
- Assumptions to confirm: Fraunces SemiBold exports as `Fraunces_600SemiBold` from `@expo-google-fonts/fraunces/600SemiBold`; text at the largest size does not clip in the hero panel
- Spec or docs updated: `docs/technical-spec.md` (6.5), `docs/adr/022-visual-redesign.md`, `docs/dependencies.md`, `docs/evidence/phase-1.md`

## PR #61: Active tab pill fix

- Requirement or rule IDs: spec 6.5 (design system), ADR 022
- CI run: PR #61 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: none new; the change is layout only and `app/` is outside the coverage gate
- What the tests prove: nothing new; the existing suites still run unchanged
- Mutation checks: not applicable
- Manual or device checks: physical iPhone, see the PR description; the bug was found there (the active tab drew a flat, edge-to-edge tinted block instead of a rounded pill)
- Not verified, and why: the look, and ESLint, cannot run in the sandbox
- Not built, and why: the native tab bar (ADR 012) stays for later
- Assumptions to confirm: `tabBarActiveBackgroundColor` ignores the item's radius and margins in the JavaScript tab bar, so the pill is drawn behind the icon instead
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #62: Record D-24 (production domain)

- Requirement or rule IDs: D-24, spec 14.4 and 19.1
- CI run: PR #62 checks
- Tests: none; documentation only
- Manual or device checks: none
- Not verified, and why: the domain registration is the author's statement; no DNS or Hosting is set up yet
- Not built, and why: Firebase Hosting, the privacy page and the app-link files wait for the app ID decision and the store accounts' IDs
- Spec or docs updated: `docs/technical-spec.md` (22.4), `docs/evidence/phase-1.md`

## PR #63: Record the budget alerts and the closed-test plan

- Requirement or rule IDs: D-25, the Play closed-test risk row (spec 22.3 and 22.4), Phase 1 gate
- CI run: PR #63 checks
- Tests: none; documentation only
- Manual or device checks: none
- Not verified, and why: the budget alerts, the SGD billing account and the Blaze plans are the author's statement; I cannot open the Google Cloud or Firebase consoles
- Not built, and why: nothing; Firebase Hosting for D-24 waits for its own PR
- Spec or docs updated: `docs/technical-spec.md` (22.3, 22.4), `docs/evidence/phase-1.md`

## PR #64: Firebase Hosting for muslimgive.app

- Requirement or rule IDs: D-24, spec 14.4 (privacy and deletion pages for the Play listing), 19.1 (app-link files on the production domain)
- CI run: PR #64 checks
- Tests: `firebase/test/hosting.test.ts` (12 cases)
- What the tests prove: the `hosting` block points at a folder that exists and uses clean URLs; each of the four pages has a language, a title and the stylesheet, loads nothing from another site and has no inline script or style (so the strict content security policy holds); the placeholder pages are kept out of search results; every page gets the security headers; both app-link files are served as JSON
- Mutation checks: not run
- Manual or device checks: after merge, deploy to the dev project and open the four pages (steps in `docs/hosting.md`)
- Not verified, and why: Firebase's own validation of `firebase.json` and the real deploy cannot run in the sandbox (no network, no `firebase-tools`); ESLint cannot run; the tests ran in a Node stand-in runner, not Jest
- Not built, and why: the privacy policy text (needs professional review), the working deletion page (Phase 2), the two `.well-known` files (need the Apple Team ID and the Play signing fingerprint), a CI deploy job for hosting (production is deployed by CI only, spec 12.1)
- Assumptions to confirm: `cleanUrls` serves `/privacy` from `privacy/index.html`; the CSP `default-src 'none'` with `style-src 'self'` lets the stylesheet load and blocks everything else
- Spec or docs updated: `docs/hosting.md`, `docs/evidence/phase-1.md`

## PR #65: Kotlin 2.4 for the Android build

- Requirement or rule IDs: Phase 1 gate (low-end Android speed check needs an Android release build), ADR 023
- CI run: PR #65 checks
- Tests: none; build configuration only, and `app.config.ts` is outside the coverage gate
- What the tests prove: nothing new; the proof is the EAS build
- Manual or device checks: run `eas build --profile staging --platform android` and install the APK (steps in the PR description)
- Not verified, and why: the EAS build cannot run in the sandbox (no network); that Kotlin 2.4.0 builds with Expo SDK 58's other native modules (reanimated, worklets, screens, Sentry) is unproven until the build finishes
- Not built, and why: the BoM 34.19.0 override (see ADR 023)
- Assumptions to confirm: the other native modules compile under Kotlin 2.4.0; the first failure after this one, if any, is a different module
- Spec or docs updated: `docs/adr/023-android-kotlin-version.md`, `docs/evidence/phase-1.md`

## PR #66: Staging-only "Add 5,000 test entries" button

- Requirement or rule IDs: spec 3.2 and 16 (performance targets measured with 5,000 entries on the reference low-end Android), Phase 1 gate
- CI run: PR #66 checks
- Tests: `src/lib/test-data.test.ts` (8 cases)
- What the tests prove: the generator makes exactly the number asked for (none for zero); every date is real, newest first, from today back about three years, including a leap day; amounts are positive whole numbers in SGD; every category and giving type is used; 40 recipient names; the result is the same on every run; `pick` wraps and throws on an empty list
- Mutation checks: not run
- Manual or device checks: on the Pixel, Profile > "Add 5,000 test entries (staging only)", then the speed checks (steps in the PR description)
- Fix after the first CI run: the generator used `new Date`, which the lint rule `no-restricted-syntax` forbids outside the domain's date files; it now uses the domain's `addDays`. I had not read the restricted-syntax rules in `eslint.config.mjs` before writing it (CLAUDE.md step 3)
- Not verified, and why: the write of 5,000 rows through the real SQLite (`seed-test-data.ts` and the button are outside the coverage gate and need a device); how long the write takes on the Pixel; ESLint cannot run in the sandbox. `test-data.ts` is at 100% in a Node stand-in runner, not Jest
- Not built, and why: a "remove test entries" button (clear the app's data, or reinstall); the entries sync to the staging Firestore project like real ones
- Assumptions to confirm: `db.transaction` rolls back when the callback throws, and a transaction inside `nextHlc`'s own transaction is allowed (the Log form already nests them)
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #68: Record D-17 (password) and the deferred internal builds

- Requirement or rule IDs: D-17, spec 9.4; Phase 1 gate (internal builds with Isa)
- CI run: PR #68 checks (documentation only)
- Tests: none
- Also fixed: spec 22.4 held the D-25 row twice (the second without the 2026-12-02 confirmation); the stale copy is removed
- Not verified, and why: decisions as stated by the author; nothing to run
- Not built, and why: Phase 2 work has not started; it follows in its own PRs
- Spec or docs updated: `docs/technical-spec.md` (22.4), `docs/evidence/phase-1.md`

## PR #67: Android speed check on a Pixel 4a (Phase 1 gate)

- Requirement or rule IDs: spec 3.2 and 16 (cold start, History scrolling and Dashboard totals with 5,000 entries), Phase 1 gate
- CI run: PR #67 checks (documentation only)
- Tests: none
- What was measured, by the author on 2026-12-02: Pixel 4a, Android 13, `staging` release build (PR #65 build fix, PR #66 test entries); five cold starts with an empty history, each under one second (the author timed by eye against the screen recording, no per-run figures); 5,000 test entries added in about one to two seconds; the Dashboard felt instant with 5,000 entries; no major slowness while using the app
- Mutation checks: not applicable
- Not verified, and why: the Pixel 4a (6 GB RAM, mid-range chipset) is faster than the spec's reference low-end phone (3 GB or less), so this is a good sign, not proof of the targets; cold start was not timed with 5,000 entries; no frame rate was recorded for the History scroll (the author reports no jank, no screenshot of the GPU bars); numbers are the author's observation, not a trace
- Not built, and why: automated startup and scroll benchmarks (spec 16.2 device-farm job) are Phase 5 work
- Assumptions to confirm: that a 3 GB phone stays within the targets; recheck on a weaker phone if one turns up, or in the Phase 5 device-farm run
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #69: Phase 2, account core: "Create free account" with email and password

- Requirement or rule IDs: spec 9.2 (the prompt), 9.3 (linking, error table), 9.4 (email provider, password rules, D-17); E-02 and E-03 partly (the merge screen is not built)
- CI run: PR #69 checks
- Tests: `apps/mobile/src/lib/account.test.ts` (21 cases) and `packages/local-db/src/prompt.test.ts` (9 cases)
- What the tests prove: email and password checks (8 to 128 characters, no composition rules, common passwords refused in any case, empty or malformed emails refused); every Firebase error code in the 9.3 table maps to the right failure and each has a message; linking trims the email, sends the verification, reports failures by code only, and a failed verification email does not undo the link; the prompt state is stored as a synced singleton (one ask each time, stamped when shown, created time kept, third call stays at two, queued for upload in the same transaction, nothing written when the change clock is missing, corrupt or deleted rows handled); the live donation count skips deleted entries
- Mutation checks: not run
- Manual or device checks: yes, on the Pixel and an iPhone, with a staging build (steps in the PR description)
- Fix after the first CI run: Prettier 3.10.1 in CI keeps a two-member object union on one line after `=` (as `GuestState` and `Result` already are); the sandbox's 3.8.1 split it. Fixed by hand to the repo's existing style; I scanned the other new files for unions and found none of that shape
- Not verified, and why: the real Firebase linking (`linkWithCredential`, `sendEmailVerification`) and `user.isAnonymous` / `user.email` on the real `@react-native-firebase/auth` types cannot be checked in the sandbox (no network, stub types); the screens, the modal, the 1.4 s prompt timing and the Dashboard bar are device checks; ESLint cannot run; the tests ran in a Node stand-in runner (both new files at 100% there), not Jest
- Not built, and why: the merge screen for an email that already has an account (spec 9.5; for now the user sees "This email already has an account. Signing in to it comes in a later update."), Google and Apple sign-in, sign out, sign in on a new phone, delete and export (later Phase 2 PRs); a unit test for `AccountProvider` and the screens (outside the coverage gate)
- Assumptions to confirm: `EmailAuthProvider`, `linkWithCredential` and `sendEmailVerification` are exported by `@react-native-firebase/auth` 27 as its documentation shows; `isAnonymous` exists on its `User`; the Firebase email-enumeration protection can make `auth/email-already-in-use` come back as another code, in which case the user sees the generic "Something went wrong" and I need the code from the log
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #70: Phase 2, sign in to an existing account on a phone with no records, and forgot password

- Requirement or rule IDs: spec 9.4 (password reset, no account enumeration), 9.5 (empty-phone sign-in: the phone receives the account's records), 9.6 partly; E-02 partly (the merge screen for a phone with records is not built)
- CI run: PR #70 checks
- Tests: `apps/mobile/src/lib/sign-in.test.ts` (17 cases) and `packages/local-db/src/account-switch.test.ts` (9 cases)
- What the tests prove: every Firebase sign-in code maps to a failure with a message (wrong password and unknown email read the same); a phone with records is refused before anything is sent; the local reset runs only after a successful sign-in and before the app adopts the new user; a failed sign-in leaves the phone untouched; a failed reset signs out again and does not adopt; the reset email goes to the trimmed address and reports "sent" for an address with no account; `hasUserRecords` is false on a new install and true for each of donations, recurring rules, Eid plans and receipts, and false again once deleted; `resetForAccount` gives profile, budget and prompt state the oldest clock so the account's copies win, empties the outbox and the pull cursors, keeps the device row, and changes nothing when the device row or install ID is bad
- Mutation checks: not run
- Manual or device checks: yes, two phones or a phone and an account made on the other (steps in the PR description)
- Not verified, and why: ESLint cannot run here; the real `signInWithEmailAndPassword` and `sendPasswordResetEmail` from `@react-native-firebase/auth` 27 and `router.dismissAll()` from Expo Router are checked only against documentation; the screens, the provider wiring and the refresh after the first pull are device checks; the tests ran in a Node stand-in runner (both new files at 100% there), not Jest
- Not built, and why: the merge screen for a phone that has records (spec 9.5, next PR) with `deleteGuest`; Google and Apple sign-in; sign out; the orphaned anonymous user is left for the later cleanup
- Assumptions to confirm: with email enumeration protection on, a wrong password and an unknown email both return `auth/invalid-credential`; Budget and the donation detail screen still read the database on focus only, so they show the account's records after the next visit
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #71: Phase 2, merge screen for an account that already has records

- Requirement or rule IDs: spec 9.5 steps 1 to 4 and 6 (steps 5, `deleteGuest`, is the next PR), E-02 and E-03 partly (the likely-duplicates review list is not built)
- CI run: PR #71 checks
- Tests: `packages/local-db/src/merge.test.ts` (19 cases), `apps/mobile/src/lib/merge-flow.test.ts` (8 cases), `apps/mobile/src/lib/sign-in.test.ts` (updated)
- What the tests prove: the account's records are read page by page into memory and a transient failure stops it; counts of live records on each side; "combine" keeps both sets, the account's profile, budget and prompt state win (and the phone's stay when the account has none), the phone's records are queued for upload and the clock is moved past everything pulled; "keep the account" removes the phone's records and queues nothing; "keep the phone" keeps the phone's records and settings, turns the account-only records into tombstones, gives every phone record a clock newer than any account record (including ones that were not applied), and queues everything; a clock or value the database refuses undoes the whole choice; "likely duplicates" groups live entries by date, amount, currency and recipient; Cancel signs out, signs in as a new guest, queues every record and adopts the guest, and can be retried; signing in on a phone with records returns "needs merge" with nothing reset, and sync is paused from the start of every sign-in
- Mutation checks: not run
- Manual or device checks: yes, two phones with a staging build (steps in the PR description)
- Bug found while testing: the first "keep the phone" gave the phone's copies clocks that could be older than the account's when the account's copy of the same record was not applied; fixed by moving the clock past the newest account clock first, covered by a test
- Decision recorded: the account's records are staged in memory, not in SQLite `staging_*` tables (author's choice, 2026-12-12); spec 9.5 step 2 updated
- Not verified, and why: ESLint and the real Firebase, Firestore and Expo Router types cannot run in the sandbox; the merge screen, the Android back button block, the sync pause and the first sync after a choice are device checks; the tests ran in a Node stand-in runner (merge.ts, merge-flow.ts and sign-in.ts at 100% there), not Jest
- Not built, and why: `deleteGuest` and the Cloud Functions package (next PR, needs an install); the old guest user is left in Firebase until then; the screen that lists likely duplicates (the Log shows a message with the count); restoring tombstoned records by support
- Assumptions to confirm: closing the app mid-merge leaves the phone unchanged and the next launch syncs as the account with every record read again; account-only records tombstoned by "keep the phone" are purged by the existing tombstone sweep, not kept 30 days as spec 9.5 says
- Spec or docs updated: `docs/technical-spec.md` (9.5 step 2), `docs/evidence/phase-1.md`

## PR #72: Phase 2, `deleteGuest` Cloud Function and the app call

- Requirement or rule IDs: spec 9.5 step 5, 12.2 (`deleteGuest`), threat T11; first code in `functions/`
- CI run: PR #72 checks
- Tests: `functions/src/delete-guest.test.ts` (11 cases), `apps/mobile/src/lib/functions-call.test.ts` (3), `apps/mobile/src/lib/merge-flow.test.ts` and `sign-in.test.ts` (updated)
- What the tests prove: the function refuses an unsigned caller, a missing or wrongly sized token, a token that does not verify, any token of a linked account (password, Google, Apple) and the caller's own token; for an anonymous token it deletes the data first and the user second, so a failed data deletion leaves the user in place and a retry can finish; the audit entry holds a hash, never the ID; the "no such user" error counts as already deleted; the app reads the guest token before signing in, sends it with the account user's token to the Singapore function, never puts a token in an error, and a failed call is reported by code without troubling the person; after a choice and after Cancel the old guest is deleted without waiting
- Mutation checks: not run
- Manual or device checks: partly, see the PR description (the call needs the function deployed to staging)
- Not verified, and why: `functions/src/index.ts` (the connection to `firebase-admin` 14.6.0 and `firebase-functions` 7.4.0: `verifyIdToken`, `recursiveDelete`, `deleteFiles`, `onCall` options) cannot be type-checked or run here (no network to install them); `@react-native-firebase/app`'s `getApp().options.projectId`; ESLint; the tests ran in a Node stand-in runner (delete-guest.ts, functions-call.ts, merge-flow.ts and sign-in.ts at 100% there), not Jest; `pnpm-lock.yaml` could not be updated here
- Not built, and why: deploying functions (no deploy job exists; the `firebase.json` functions block, a build step and CI deploy come with the deploy PR); App Check in the app (a native module and console setup, its own PR); the emulator test for the function against real Auth, Firestore and Storage (a later PR with the deletion function); `deleteAccount`, `retentionSweep` and the others
- Assumptions to confirm: the callable protocol over `fetch` (body `{data: ...}`, Bearer token) matches what `onCall` v2 expects; the `ENFORCE_APP_CHECK=false` deploy setting is read at deploy time from the functions environment; `users/{uid}/` is the Storage prefix (spec 12.2)
- Spec or docs updated: `docs/technical-spec.md` (12.2, repository layout), `docs/evidence/phase-1.md`

## PR #73: Phase 2, sign out

- Requirement or rule IDs: spec 8.7, E-26 (sign out with unsent changes offline); E-08 partly (records return on the next sign-in, already built in PR #70)
- CI run: PR #73 checks
- Tests: `packages/local-db/src/sign-out.test.ts` (4 cases), `apps/mobile/src/lib/sign-out.test.ts` (5 cases)
- What the tests prove: sign-out is refused while any change waits to upload and nothing is touched; otherwise the donations and every other record table, the upload queue, the pull positions, the caches and the old install identity are wiped and the phone starts again with a new install ID and a first-open profile (welcome not seen, name empty), with only that profile queued for upload; a profile that cannot be stored undoes the whole wipe; the app signs out of Firebase before it wipes, so a failed sign-out never leaves an empty phone signed in to the account; a failed wipe still starts a new guest and reports failure; every failure has a message
- Mutation checks: not run
- Manual or device checks: yes, with a staging build (steps in the PR description)
- Not verified, and why: ESLint; the screens, the confirmation, the new guest sign-in after sign-out and the Welcome card coming back are device checks; the tests ran in a Node stand-in runner (both new files at 100% there), not Jest
- Not built, and why: wiping receipt files, scheduled notifications and secure-store entries (spec 8.7), because none of those exist yet; each feature must add its own wipe when it is built
- Assumptions to confirm: signing out of Firebase works offline (the native SDK clears the local session); the 2-second upload delay after a save means "Sign out" right after logging an entry can show the "not saved yet" message for a moment
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #74: Phase 2, export my data

- Requirement or rule IDs: spec 10.13 R-EXP-01 to R-EXP-03 (donations CSV only), 9.7 ("Export my data first" is offered by the delete screen in the next PR)
- CI run: PR #74 checks
- Tests: `packages/local-db/src/export-rows.test.ts` (2 cases), `apps/mobile/src/lib/export-csv.test.ts` (19), `apps/mobile/src/lib/export-flow.test.ts` (6)
- What the tests prove: only live donations are listed, oldest first; monthly-giving and Eid-plan flags and the count of live receipts are right; a cell starting with `=`, `+`, `-`, `@`, tab or CR gets an apostrophe, and a cell with a comma, quote or line break is quoted with quotes doubled; the file starts with a UTF-8 byte-order mark and uses CRLF; amounts are decimal text in the currency's precision; labels, not codes, are written; empty names, relationships and occasions leave empty cells; an empty list, a phone that cannot share, a write failure and a rejected share sheet each end with a message and a code-only report, never the error text
- Mutation checks: not run
- Manual or device checks: yes, with a staging build (steps in the PR description)
- Not verified, and why: ESLint; `expo-file-system` (`File`, `Paths`) and `expo-sharing` could not be installed here, so `src/platform/export-file.ts` and the Profile card are device checks; the tests ran in a Node stand-in runner (new files at 100% there), not Jest
- Not built, and why: the "Everything" ZIP (all tables as CSV and JSON plus receipt files), because receipts do not exist yet; the `export_done` analytics event, because analytics does not exist yet
- Assumptions to confirm: `file.exists`, `file.delete()` and `file.create()` are synchronous and `file.write(text)` returns a Promise in `expo-file-system` ~58.0.17; the Android share sheet opens a `text/csv` file from the cache
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #75: Phase 2, delete my account & data

- Requirement or rule IDs: spec 9.7, 12.2 (`deleteAccount`), threat T11; E-09 partly (guest and password-linked; Apple-linked comes with Apple sign-in)
- CI run: PR #75 checks
- Tests: `functions/src/delete-account.test.ts` (10 cases), `packages/local-db/src/sign-out.test.ts` (2 new), `apps/mobile/src/lib/delete-account.test.ts` (16), `functions-call.test.ts` (3 new)
- What the tests prove: the function answers a missing caller with `unauthenticated` and touches nothing; a linked user (password, Google, Apple) whose sign-in is more than 5 minutes old is refused, at the exact edge still accepted, and a guest is exempt; Apple token, data and user are deleted in that order, a failure at any step stops there, audits the stage and a hash (never the ID or the error) and a retry finishes; on the phone nothing is removed before the server confirms; a linked user's password is checked first and each failure (wrong password, offline, too many tries, other) has its own message and sends nothing; offline, a stale sign-in and a server error leave the phone as it was and resume sync; a failed sign-out of the deleted user does not stop the wipe; the wipe is tried twice, and if both fail sync stays paused and no new guest is started, so the old records cannot upload to a new user; a phone with no Firebase user is wiped at once; the wipe ignores unsent changes and is undone as a whole if the new profile cannot be stored
- Mutation checks: not run
- Manual or device checks: yes, with a staging build and a staging deploy of the function (steps in the PR description)
- Not verified, and why: ESLint; `functions/src/index.ts` against the real `firebase-admin` and `firebase-functions` types (`auth.token.auth_time`, `auth.token.firebase.sign_in_provider`); `reauthenticateWithCredential` from `@react-native-firebase/auth`; the screen, the confirmation and the restart as a new guest are device checks; the tests ran in a Node stand-in runner (all new logic files at 100% there), not Jest
- Not built, and why: Apple token revocation (no Apple sign-in yet, so no token is stored; the port is in place and does nothing); re-authentication for Google and Apple users (their sign-in is not built; password users only for now); the web deletion page (next PR); deleting receipt files, scheduled notifications and secure-store entries from the phone (none exist yet; each feature adds its own wipe); the emulator test of the function against real Auth, Firestore and Storage; deploy of functions
- Assumptions to confirm: the callable `auth_time` claim is the time of the last sign-in or re-authentication, and the app forces a new ID token (`getIdToken(true)`) after re-authenticating so the claim is current; a callable returns HTTP 401 for `unauthenticated`
- Spec or docs updated: `docs/technical-spec.md` (12.2 `deleteAccount` row), `docs/evidence/phase-1.md`

## PR #76: Phase 2, deploy the functions to staging

- Requirement or rule IDs: spec 12.1 (functions in Singapore), 12.2 (`deleteGuest`, `deleteAccount`, App Check enforcement, threat T11), 19.2 (deploy functions; CI deploy not yet built)
- CI run: PR #76 checks
- Tests: none new; the new `pnpm build` step in `pnpm verify` and CI compiles `functions/` with Node's ESM rules, which is what Google will run
- What this proves: the functions compile to `functions/lib/` with every import resolvable by Node (checked in the sandbox for the three files that do not need Firebase packages: `delete-account`, `delete-guest`, `system-clock` emit and load)
- Mutation checks: not run
- Manual or device checks: yes, a staging deploy and a `curl` check (steps in `docs/firebase-setup.md` section 8)
- Not verified, and why: that `index.ts` compiles under NodeNext against the real `firebase-admin` and `firebase-functions` types (not installable here; CI's `pnpm build` is the check); that Firebase CLI 15 installs only `dependencies` with npm from the generated `package.json` (no lockfile is uploaded); the first attempt with `source: "../functions"` failed ("outside of project directory"), so `scripts/prepare-functions-deploy.mjs` now builds into `firebase/functions-deploy/`; the second attempt failed with "Failed to find location of Firebase Functions SDK" because the CLI loads the code locally, so the script also runs `npm install --omit=dev` there; ESLint
- Not built, and why: a CI deploy job (spec 19.2 "Merge to main"), because it needs a deploy service account and a GitHub secret the author must create first; production deploy (two approvers, later); the App Check client
- Assumptions to confirm: `functions/.env.staging` is loaded by `firebase deploy --project staging` because `staging` is the alias in `.firebaserc`; if the CLI only loads files named with the project ID, rename it to `.env.muslimgive-staging`
- Spec or docs updated: `docs/firebase-setup.md` (section 8), `docs/evidence/phase-1.md`

## PR #77: Phase 2, functions deploy fix (what PR #76 missed)

- Requirement or rule IDs: spec 12.1, 19.2; follow-up to PR #76
- CI run: PR #77 checks
- Why this exists: PR #76 was merged before its last two commits were pushed, so `main` kept the first version of the deploy setup (`source: "../functions"`), which the Firebase CLI refuses ("outside of project directory"). The two missing commits are applied here unchanged: `scripts/prepare-functions-deploy.mjs` builds into `firebase/functions-deploy/` and runs `npm install --omit=dev` there, and `firebase.json` points at that folder
- Manual or device checks: done by the author on the PR #76 branch before this PR: `pnpm prepare:functions`, `npx firebase deploy --only functions --project staging` succeeded, and the `curl` check on `deleteAccount` answered `{"error":{"message":"unauthenticated","status":"UNAUTHENTICATED"}}`; the in-app delete of a guest on the staging build removed the Auth user
- Not verified, and why: ESLint; the code is the same as on the PR #76 branch the author already ran

## PR #78: Phase 2, web deletion page

- Requirement or rule IDs: spec 9.7 (web deletion), 14.4, Google Play account deletion rule, decision D-24
- CI run: PR #78 checks
- Tests: `firebase/test/delete-account-core.test.ts` (34 cases), `firebase/test/hosting.test.ts` (changed and 3 added)
- What the tests prove: each known address maps to its project and an unknown one (another site, localhost) to nothing, and an environment with no API key is "not ready" and sends nothing; the page signs in, then calls `deleteAccount` in Singapore with the signed-in person's token; wrong email or password (four sign-in service answers), too many attempts, a disabled account, an unrecognised answer, a body that is not JSON, a missing or empty token, no connection at either step and a refused call each give their own plain message and delete nothing unless the sign-in worked; no message holds a token or an address; the deletion page has exactly one script from its own site and no inline script, every other page has none; the page's security policy allows only its own script and three named addresses, and comes after the strict rule that covers every page
- Mutation checks: not run
- Manual or device checks: yes, after deploying hosting to dev (steps in the PR)
- Not verified, and why: ESLint; that Firebase Hosting applies the later, more specific header rule over the `**` rule (its documentation says only that matching rules apply in order; if it does not, the page's script is blocked and it fails closed, and the `curl -I` check in the PR shows it); the page in a real browser; `connect-src` against the real sign-in and function calls
- Not built, and why: Google and Apple sign-in on the web (no such sign-in in the app yet); the three web API keys (the author supplies them, they are public); a Playwright test of the page
- Spec or docs updated: `docs/hosting.md`, `docs/evidence/phase-1.md`

## PR #79: Phase 2, web API keys for the deletion page

- Requirement or rule IDs: spec 9.7 (web deletion), follow-up to PR #78
- CI run: PR #79 checks
- Tests: `firebase/test/delete-account-core.test.ts` (2 new cases)
- What the tests prove: each project has a well-formed, different web API key (`AIza` and 35 characters), and the page is ready (not "not available") on the dev, staging, prod and custom-domain addresses
- Mutation checks: not run
- Manual or device checks: yes, after deploying hosting to staging (steps in the PR)
- Not verified, and why: that the keys are accepted by Google's sign-in service (only a real sign-in shows that); ESLint
- Notes: a Firebase web API key is public by design (it ships inside every app and web page and only names the project; passwords are still checked by the sign-in service), so it is committed. The keys were created by registering a web app in each Firebase project
- Spec or docs updated: `docs/hosting.md`, `docs/evidence/phase-1.md`

## PR #80: Phase 2, receipts data layer

- Requirement or rule IDs: spec 10.11 R-RCP-03, R-RCP-04, R-RCP-07; R-LOG-06; 7.2 (what is uploaded)
- CI run: PR #80 checks
- Tests: `packages/local-db/src/receipts.test.ts` (14 cases)
- What the tests prove: attaching saves the row with its local file path and queues an upload that holds only the synced fields (no local path, upload state, attempts or error code); a donation that does not exist or was deleted is refused and nothing is queued; the eleventh receipt on a donation is refused, and removed receipts do not count toward ten; lists are oldest first and counts are per donation; a receipt pulled from the account has no local path and still reads; removing a receipt queues a delete and hands back the file path (or nothing when the file is not on this phone); a missing or already removed receipt is reported; deleting a donation removes every one of its receipts, queues each delete and leaves other donations alone; a clock failure keeps everything as it was
- Mutation checks: not run
- Manual or device checks: none, there is no screen yet
- Not verified, and why: Jest branch counts and ESLint (stand-in runner only; 100% lines and branches there for `receipts.ts`)
- Not built, and why: the attach, view and remove screens, file processing (resize, JPEG re-encode, EXIF removal), the upload queue, the Storage upload, `onReceiptUploaded`, and receipt files in wipes and exports; they are the next PRs
- Notes: `payloadFields` now leaves out `local_path`, `upload_state`, `attempts` and `last_error_code`, because the Firestore rules refuse any field outside the receipt's key list
- Manual verification recorded from earlier PRs (staging, by the author): PR #76/#77 `deleteAccount` deployed and answered `unauthenticated` without a token; in-app deletion of a guest removed the Auth user; PR #78/#79 web deletion works with a wrong and a right password; `curl` shows the deletion page has `script-src 'self'` and `connect-src`, and `/privacy` keeps the strict policy, so Firebase Hosting applies the later, more specific rule; the staging page holds three `AIza` keys
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #81: Phase 2, receipt intake logic

- Requirement or rule IDs: spec 10.11 R-RCP-01, R-RCP-02 (settings), R-RCP-03, R-RCP-04; 7.3 (file names)
- CI run: PR #81 checks
- Tests: `apps/mobile/src/lib/receipt-intake.test.ts` (18 cases)
- What the tests prove: the eleven accepted types in any letter case and nothing else (including names with no extension); file names lose folders, control characters and characters that break file systems, fall back to "receipt", and are cut to 100 characters with their extension kept; a photo is processed, stored privately and recorded as a JPEG with its pixel size, and a PDF is stored as it is with no pixel size; an unsupported type and an eleventh receipt are refused before any file is touched; the 10 MB limit is checked after processing (10 MB exactly is accepted, one byte more is refused and nothing is stored); a record the database refuses removes the stored file again; an unexpected error is reported by code only, with no path or message, and removes any stored file
- Mutation checks: not run
- Manual or device checks: none, there is no screen and no picker yet
- Not verified, and why: Jest branch counts and ESLint (stand-in runner only: 100% lines, branches and functions for `receipt-intake.ts`); that a re-encoded image carries no EXIF (needs the real image manipulator, next PR)
- Not built, and why: the picker, camera, image processing and file storage adapters and the screens, because they need native packages whose versions could not be looked up here (no registry access)
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #82: Phase 2, receipt screens (attach, view, remove)

- Requirement or rule IDs: spec 10.11 R-RCP-01, R-RCP-02, R-RCP-03, R-RCP-04, R-RCP-05, R-RCP-07; R-LOG-06; 14.1 (camera permission only when used)
- CI run: PR #82 checks
- Tests: `apps/mobile/src/lib/receipt-view.test.ts` (3 cases)
- What the tests prove: every failure has its own words; sizes read as bytes, kilobytes and megabytes; images open in the app and every other type in the system sheet
- Mutation checks: not run
- Manual or device checks: yes, on the staging build (steps in the PR). The camera needs a physical phone
- Not verified, and why: that a re-encoded photo carries no EXIF and no GPS (the real image manipulator only runs on a phone; checked by hand in the PR steps); the calls into `expo-image-picker`, `expo-image-manipulator`, `expo-document-picker`, `expo-file-system` and `expo-crypto` against their real types (not installable here; `pnpm typecheck` is the check, and the method names used for the manipulator, `manipulate`, `renderAsync`, `resize`, `saveAsync`, and for files, `copy`, `bytes`, `size`, are from memory of the SDK 58 API); Jest branch counts; ESLint
- Deviations from the spec: PDFs open through the system share sheet, not in an in-app viewer (R-RCP-05 asks for QuickLook or the Android renderer); receipts are shown on the donation's own screen, not at `/modals/receipts/[donationId]` (spec 10.11 route); the "saving" mark (R-RCP-04) comes with the upload queue
- Not built, and why: upload to Cloud Storage, download on a second phone, `onReceiptUploaded`, receipt files in sign-out and delete wipes, the "Everything" ZIP export; they are the next PRs. Until then a receipt exists only on the phone it was attached on, and signing out or deleting the account does not yet delete its files
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #83: Phase 2, receipt files removed on sign-out and account deletion

- Requirement or rule IDs: spec 8.7 (sign-out wipes receipt files), 9.7 and E-09 (delete removes receipts), R-RCP-04
- CI run: PR #83 checks
- Tests: none new; the change is one phone-only function (`platform/receipt-wipe.ts`) joined to the existing wipe step, and the flows that call the wipe are already tested (`sign-out.test.ts`, `delete-account.test.ts` cover a wipe that returns false)
- What this proves: nothing new by test; the wipe step now returns false, so sign-out reports "failed" and delete retries once, when the receipts folder cannot be removed
- Mutation checks: not run
- Manual or device checks: yes, on the staging build (steps in the PR)
- Not verified, and why: that `Directory.delete()` removes a folder with files in it on both platforms (the real file package only runs on a phone; checked by hand in the PR steps); ESLint
- Not built, and why: upload, download and the cloud copy; `deleteAccount` already deletes everything under `users/{uid}` in Storage, so nothing changes on the server
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #84: Phase 2, receipt upload to Cloud Storage

- Requirement or rule IDs: spec 10.11 R-RCP-04 (upload queue, back-off, "saving" mark), R-RCP-07 (cloud deletion), 9.5 (merge), 12.4 (Storage path)
- CI run: PR #84 checks
- Tests: `packages/local-db/src/receipt-queue.test.ts` (9 cases), `sync-pull.test.ts` (2 added), `merge.test.ts` (2 added), `apps/mobile/src/lib/receipt-upload.test.ts` (14 cases)
- What the tests prove: the queue lists receipts with a file that is not in the cloud, oldest first, including failed ones and ones left mid-upload by a closed app, and leaves out uploaded, removed and fileless ones; upload states change only on the phone (nothing is queued for sync); a removed receipt that was uploaded or mid-upload is listed for cloud deletion, and a finished removal is not listed again; a receipt that arrives from the account is marked uploaded with no file here, and a newer copy of a receipt this phone made does not change its upload state; after a merge ("combine" or "keep phone") every receipt file goes back in the queue; a failed upload is counted by error code only, waits 5 seconds doubling to one hour, and does not stop the other receipts, except for "no connection", which stops the pass; a receipt that is still waiting is skipped; a failed cloud deletion, or a phone file that cannot be deleted, is kept and tried again after 30 seconds; no path or message is reported
- Mutation checks: not run
- Manual or device checks: yes, on a rebuilt staging app (steps in the PR)
- Not verified, and why: the calls into `@react-native-firebase/storage` (`getStorage`, `ref`, `putFile`, `deleteObject`) against the real package types (not installable here); that `putFile` accepts a path without `file://` on both platforms; that the Storage error codes the code expects (`storage/object-not-found`, `storage/retry-limit-exceeded` for no connection) are what the package raises; the Storage rules against a real upload (`firebase/test/storage.rules.test.ts` covers the rules in the emulator); ESLint; Jest branch counts
- Known gaps: choosing "Keep the account's records" in a merge deletes the phone's receipt rows but leaves their files in the app's folder until sign-out or account deletion; `onReceiptUploaded` (size, file type, quota) and downloading a receipt on a second phone are the next PRs, so until then a receipt can be uploaded but not yet read back on another phone, and the server does not yet check what was uploaded
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #85: Phase 2, `onReceiptUploaded` (server check of uploaded receipts)

- Requirement or rule IDs: spec 12.2 (`onReceiptUploaded`), 12.4 (Storage rules), decision D-14 (10 MB per file, 500 MB per user), threat T5
- CI run: PR #85 checks
- Tests: `functions/src/receipt-check.test.ts` (21 cases)
- What the tests prove: a real JPEG, PNG, WebP, PDF, Word (old and new), Outlook and email file is kept; a file of exactly 10 MB and a user at exactly 500 MB are kept; a file over 10 MB, a type the rules do not allow, no type at all, first bytes that do not match the declared type (nine mismatches, including an empty email and a WebP that is really a WAVE file), and an upload that takes its owner over 500 MB are each deleted; the size and type checks run before the file is read, and the quota listing runs last and only for the owner; paths outside `users/{uid}/receipts/{id}` (other folders, extra levels, spaces, odd characters) are left alone; the log holds only the outcome and a hash of the owner, never a path, ID or file name
- Mutation checks: not run
- Manual or device checks: yes, a staging deploy and an upload test (steps in the PR)
- Not verified, and why: that the trigger compiles under NodeNext against the real `firebase-functions` and `firebase-admin` types (not installable here; CI's `pnpm build` is the check); that a first Storage-triggered deploy needs no extra permission grant; ESLint
- Not built, and why: the "flag" that lets the app say "Your receipt storage is full" (spec 12.4). Writing a flag into the receipt's Firestore document from the server could create a half-empty document before the phone's own record arrives, which the pull would reject; it needs its own place and rule first. Until then an over-quota file is deleted and the phone still shows it as saved, and a receipt whose file the server deleted cannot be opened on a second phone
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #86: Phase 2, open a receipt on a second phone (download on demand)

- Requirement or rule IDs: spec 10.11 R-RCP-06, E-08 (receipts arrive on demand on a new phone), R-RCP-05
- CI run: PR #86 checks
- Tests: `apps/mobile/src/lib/receipt-download.test.ts` (8 cases), `receipt-intake.test.ts` (1 added), `packages/local-db/src/receipt-queue.test.ts` (2 added), `receipts.test.ts` (changed: receipts now carry their hash)
- What the tests prove: a receipt is downloaded under its own ID with the right extension, its hash is checked against the record, and only then is the file recorded; a type the app never stores is refused without a download; "no connection" gives the offline message, a missing file the "not available yet" message, and any other Storage error a general failure, each reported by code only; a file whose hash does not match the record is deleted and refused ("could not be verified"); a file that cannot be read or recorded fails without being recorded; recording a downloaded file queues nothing, leaves the upload state alone and ignores a removed receipt
- Mutation checks: not run
- Manual or device checks: yes, with two phones or a phone and a simulator (steps in the PR)
- Not verified, and why: the call into `writeToFile` from `@react-native-firebase/storage` against the real types and on both platforms; ESLint; Jest branch counts
- Not built, and why: evicting cached receipt files when the cache passes 200 MB (R-RCP-06 says "can be evicted"; nothing grows without limit yet, because each file is at most 10 MB and a user at most 500 MB); the "Everything" ZIP export; the "storage full" message
- Spec or docs updated: `docs/firebase-setup.md` (first deploy of a Storage trigger: wait about five minutes and deploy again, what to grant if that is not enough), `docs/evidence/phase-1.md`
- Manual verification recorded from PR #84 and #85 (staging, by the author): a receipt file attached in the app appeared in Storage under `users/<uid>/receipts/`; `onReceiptUploaded` deployed on the second attempt after the first-deploy permission wait

## PR #87: Phase 2, App Check client

- Requirement or rule IDs: spec 12.5, 12.2 (callable functions enforce App Check), threats T2, T10, T11
- CI run: PR #87 checks
- Tests: `apps/mobile/src/lib/app-check-config.test.ts` (4 cases), `functions-call.test.ts` (2 added, 1 changed)
- What the tests prove: production, a missing environment and any environment other than exactly `development` or `staging` get Play Integrity and App Attest with the DeviceCheck fallback, and a debug token is ignored there; development and staging get the debug provider with the given token, or none when no usable token was given; a callable function call carries the App Check token in `X-Firebase-AppCheck` when there is one and no such header when there is none
- Mutation checks: not run
- Manual or device checks: yes, on a rebuilt staging app (steps in the PR)
- Not verified, and why: the calls into `@react-native-firebase/app-check` (`initializeAppCheck`, `ReactNativeFirebaseAppCheckProvider.configure`, `getToken`) against the real types, that the debug token reaches the build through `app.config.ts`; ESLint; Jest branch counts
- Not built, and why: the App Attest entitlement and Play Integrity registration (production builds do not exist yet, and a wrong entitlement would fail the iOS build); turning enforcement on anywhere (spec 12.5 says to watch metrics first); an App Check token for the web deletion page
- Decision for the author: with App Check enforced, the web deletion page cannot call `deleteAccount` (a plain web page has no attestation). Options are an exemption for `deleteAccount` (it still needs a password sign-in within 5 minutes for linked accounts), a reCAPTCHA-based App Check provider on the page, or keeping the page and enforcing only in the app. Nothing is enforced yet, so nothing breaks today
- Spec or docs updated: `docs/firebase-setup.md` (section 9), `docs/evidence/phase-1.md`

## PR #88: Phase 2, session rules (a user removed on the server)

- Requirement or rule IDs: spec 9.6 (sessions), 8.7, 9.7
- CI run: PR #88 checks
- Tests: `apps/mobile/src/lib/session-check.test.ts` (12 cases), `packages/local-db/src/session.test.ts` (3 cases)
- What the tests prove: a phone with no user and a user that still exists change nothing; no connection changes nothing; any other error (a disabled user, an unknown error) is reported by code only and changes nothing; for a guest whose user is gone (three error codes), everything is queued again before signing out, then the phone signs in as a new guest, in that order, and if queuing fails or signing out fails nothing is signed out and sync resumes; for an account that was deleted, nothing happens until the person confirms, "not now" changes nothing, a confirmed clear signs out (a sign-out failure does not stop it), wipes and starts a new guest, and a failed wipe keeps sync paused and starts no guest; restarting as a new user drops what was queued for the old user, restarts the pull positions, queues every record and every receipt file again, and leaves the records as they were
- Mutation checks: not run
- Manual or device checks: yes, with a real deleted user (steps in the PR)
- Not verified, and why: that Firebase's `reload()` fails with `auth/user-not-found`, `auth/user-token-expired` or `auth/invalid-user-token` for a user deleted on the server (the codes are from the Firebase documentation and the React Native package, not seen on a device; the PR steps show which one appears); ESLint; Jest branch counts
- Not built, and why: updating `users/{uid}.lastSeenAt` once a day, which belongs with `retentionSweep` (spec 12.2); a re-check when a sync call is refused (only app open and return to the foreground, at most every 10 minutes, are checked)
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #89: Phase 2, `deleteAccount` without App Check enforcement

- Requirement or rule IDs: spec 9.7 (web deletion page), 12.2, 12.5, threat T11, decision D-27
- CI run: PR #89 checks
- Tests: `functions/src/delete-account.test.ts` (4 cases added or changed, 13 in total)
- What the tests prove: a linked user without App Check can still delete after a recent sign-in; an attested guest can delete; a guest call without a verified App Check token is refused with nothing touched and nothing audited when App Check is required; the same guest call is accepted where it is not required (staging)
- Mutation checks: not run
- Manual or device checks: yes, staging (steps in the PR)
- Not verified, and why: that `request.app` is set for a call with a valid token when `enforceAppCheck` is false (from the Firebase documentation, not seen running); ESLint; Jest branch counts
- Not built, and why: enforcement itself (staging still has `ENFORCE_APP_CHECK=false`, and spec 12.5 says to watch the metrics first)
- Spec or docs updated: `docs/technical-spec.md` (12.2 function table, decision D-27), `docs/firebase-setup.md`, `docs/evidence/phase-1.md`

## PR #90: Phase 2, `retentionSweep` (inactive guests and old tombstones)

- Requirement or rule IDs: spec 12.2 (`retentionSweep`), 7.6, decision D-23, privacy retention limits (13)
- CI run: PR #90 checks
- Tests: `functions/src/retention-sweep.test.ts` (25 cases)
- What the tests prove: a guest is removed (data, then user) only when every known time (Auth creation, sign-in, token refresh, `lastSeenAt`) is older than the cutoff of exactly 365 days; one recent time keeps it, and a guest with no usable time is kept; linked accounts are never read or touched; all pages of users are read; at most 200 guests a run; a failed lookup or failed step is counted, audited by stage with a hashed ID and no error text, and does not stop the other guests; a failure to list users does not stop the tombstone purge; every collection is queried with the 90-day cutoff, found tombstones are deleted and counted, a receipt's file is deleted before its document and a failed file delete keeps the document for the next run, pages continue while full and stop when short or at the per-run limit, one failing collection does not stop the others; the last audit line is a summary; the day settings accept only whole numbers of at least 1
- Mutation checks: not run
- Manual or device checks: yes, staging (steps in `docs/firebase-setup.md`, section 10)
- Not verified, and why: `functions/src/index.ts` (the Firebase Admin and scheduler calls: `listUsers`, the collection-group query with `select()`, `Timestamp.fromMillis`, `onSchedule` options) against the real types, and the Firestore indexes against the real query, because neither package can be installed here; that deploying a scheduled function works with the project's permissions; ESLint; Jest branch counts
- Not built, and why: the once-a-day limit for `lastSeenAt` (the app already writes it once per app start, when sync prepares the user document, which is a handful of small writes a day at most; the job only needs the date); removing merge staging leftovers (the merge flow keeps staging in memory, so none exist); the failed-job alert (spec 17, with monitoring); a rules or emulator test of the tombstone query
- Spec or docs updated: `docs/technical-spec.md` (12.2 table), `docs/firebase-setup.md` (section 10), `docs/evidence/phase-1.md`

## PR #91: Phase 2, review of entries that look the same (after "Combine both")

- Requirement or rule IDs: spec 9.5 step 3 ("likely duplicates are listed afterwards for the user to review"), E-02 and E-03 (the list was the missing part), R-LOG-06
- CI run: PR #91 checks
- Tests: `apps/mobile/src/lib/duplicates-view.test.ts` (6 cases)
- What the tests prove: a group shows who it went to, the amount and date, and one numbered entry per donation with its note (or "No note") and where it came from; groups keep their order; a group the person chose to keep is left out, and shows again once an entry has left it (its key changed); a group with fewer than two entries still on the phone is skipped; no groups, no cards
- Mutation checks: not run
- Manual or device checks: yes, with two phones or a phone and a simulator (steps in the PR)
- Not verified, and why: the new screen `app/modals/duplicates.tsx` and the hand-off from the merge screen (`dismissAll` then `push`) against the real React Native and Expo Router; ESLint; Jest branch counts
- Not built, and why: remembering "Keep all" after the screen is closed (it would need a column or a table, and a migration; the list is shown once, right after the merge, and the screen is not reachable from anywhere else); a "Review duplicates" entry in Profile
- Spec or docs updated: `docs/evidence/phase-1.md`; the copy for the merge toast no longer mentions the Log (`merge.done.duplicates.*` removed, `duplicates.*` added)

## PR #92: Phase 2, rules tests for every field

- Requirement or rule IDs: spec 12.3 and 17 ("every allow and deny path has a test", "100% of rule functions exercised"), threats T1 and T2
- CI run: PR #92 checks (`pnpm test:rules`, against the emulators)
- Tests: `firebase/test/firestore.fields.rules.test.ts` with the cases in `firebase/test/field-cases.ts`: for each of the 11 synced collections and singletons, a test per required field (refused when left out), one test that all optional fields can be left out, the limits and wrong types of each field (one test each), the limits of the sync columns (hlc, device id, schema, created and updated times), the `users/{uid}` limits, and listing and first writes of the public collections
- What the tests prove: every field the rules check is checked at both of its edges; no required field can be missing; every optional field can be missing; a client can never create into the server-managed paths
- Mutation checks: not run
- Manual or device checks: not applicable
- Not verified, and why: the new tests were not run against the emulator (no firebase-tools in the sandbox; the author's `pnpm test:rules` and CI do that). To catch wrong expectations before then, every case, new and old, was run through a hand-written JavaScript copy of the rules in `firestore.rules`: 441 checks, no mismatches, and the 100-odd old cases agree with it. A copy is not the emulator, so a failing case in CI means my reading of one rule was wrong, not that a rule is broken; it needs a look at that rule
- Not built, and why: a numeric rules-coverage gate (the emulator's coverage report is an HTTP endpoint whose format I could not check here); a rules test for `retentionSweep`, which uses the admin SDK and bypasses the rules
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #93: Phase 2, "Export everything" (ZIP with all tables and receipt files)

- Requirement or rule IDs: spec 10.13 R-EXP-01, R-EXP-03, R-EXP-04 (PDPA access request), R-RCP-06
- CI run: PR #93 checks
- Tests: `apps/mobile/src/lib/zip.test.ts` (10 cases), `apps/mobile/src/lib/export-everything.test.ts` (16 cases), `packages/local-db/src/export-rows.test.ts` (5 cases added)
- What the tests prove: the ZIP writer produces a plain ZIP that an independent reader (written in the test) reads back file by file, with the right CRC-32 (the standard check value), sizes, offsets, UTF-8 names, a date stamp from 1980, files handed to the sink as they are added, and refusals past 65,535 files or 4 GiB; every synced table is exported with the person's columns only (no clocks, deleted rows or upload bookkeeping), oldest first, with headers for empty tables, and a column named like a keyword (`group`) works; live receipts of live donations come in date order with where each file is; the export holds README, the readable donations.csv, every table as CSV (BOM, quoting, formula protection) and JSON, and the receipt files named by date and ID (an ID cannot leave the folder); receipts missing on this phone are downloaded, a receipt that cannot be had is listed in `receipts/MISSING.txt` and counted while the rest is exported; Cancel closes and deletes the partial file and shares nothing; no donations, no share sheet, a failure and a failed share each give the right outcome, report only a code, and clean up
- Mutation checks: not run
- Manual or device checks: yes (steps in the PR)
- Verified here beyond the tests: a ZIP made by the writer, with a 300 KB binary file and non-ASCII names, passes `python3 -m zipfile -t` and `unzip -t`
- Not verified, and why: the platform file `export-zip.ts` (`File.open()`, `FileHandle.writeBytes`, `close`, `Sharing.shareAsync` for `application/zip`) against the real Expo types and on both platforms, the new screen and the hook against React Native and Expo Router; ESLint; Jest branch counts. Compression is not used: receipts are already compressed, and the other files are small
- Not built, and why: ZIP64 (a phone export under 4 GiB is far beyond the 500 MB a user can store), downloading receipts in parallel, a "resume" for an interrupted export (it starts again), saving the ZIP to Files or Downloads directly (the share sheet offers that)
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #94: Phase 2, "storage full" and other refused receipt files

- Requirement or rule IDs: spec 12.4 (500 MB quota, D-14), 12.2 `onReceiptUploaded`, 10.11 R-RCP-04
- CI run: PR #94 checks (`pnpm verify`, `pnpm test:rules`)
- Tests: `functions/src/receipt-check.test.ts` (3 cases added, including the staging-only `RECEIPT_QUOTA_BYTES` setting), `packages/local-db/src/receipt-queue.test.ts` (4 cases added) and `receipts.test.ts`, `apps/mobile/src/lib/receipt-upload.test.ts` (6 cases added, existing ones changed for the new third argument and the 30-second wait), `apps/mobile/src/lib/receipt-view.test.ts` (3 cases), `firebase/test/firestore.rules.test.ts` (2 cases)
- What the tests prove: a refused file is recorded under the right receipt with its reason, and a file that passes clears an earlier record; the app reads the records when the queue first runs and 30 seconds after an upload, retries a failed read after a minute, reports only a code, and ignores a reason it does not know; a refused receipt stays on the phone, is not uploaded again, and shows the right note; reading the same record twice changes nothing; the owner reads the records and no phone can write them
- Mutation checks: not run
- Manual or device checks: yes (steps in the PR)
- Not verified, and why: ESLint; the real Jest branch counts; `readReceiptRejections` and the `SyncProvider` wiring against the real React Native Firebase types; the new rules cases against the emulator (`pnpm test:rules`)
- Staging only: `RECEIPT_QUOTA_BYTES` (docs/firebase-setup.md section 11) lowers the quota so the message can be tried without 500 MB; production never sets it
- Not built, and why: a "Try again" button (a refused receipt is removed and attached again after space is freed); a banner outside the receipt list; changing the 500 MB quota
- Spec or docs updated: `docs/technical-spec.md` (12.2 and 12.4), `docs/evidence/phase-1.md`

## PR #95: Phase 2, CI deploy job for staging

- Requirement or rule IDs: spec 12.1 ("all configuration is deployed from the repository by CI"), 19.2 ("Merge to main")
- CI run: PR #95 checks; the deploy job itself first runs after merge, once the author has set the two repository variables
- Tests: none (a workflow file and documentation). The workflow was parsed as YAML and checked with Prettier; the `if` expression keeps `main` green while the variables are unset
- What the tests prove: not applicable
- Mutation checks: not run
- Manual or device checks: yes, the author creates the identity and variables (`docs/firebase-setup.md` section 12), then watches the first run
- Not verified, and why: the deploy itself, the Google sign-in step and the exact roles, because none of it can run outside the author's Google project and GitHub; `actionlint` is not installed here
- Not built, and why: production deploys and hosting (production is not set up yet; it will get its own narrower identity and a manual approval); deleting removed functions (needs `--force` by hand on purpose)
- Spec or docs updated: `docs/firebase-setup.md` (section 8 text and new section 12), `docs/evidence/phase-1.md`

## PR #96: Phase 2, Continue with Google (staging)

- Requirement or rule IDs: spec 9.3, 9.4 (Google), 9.5 (sign in and merge), 9.7 (re-authenticate before deleting), 13 (codes only in logs)
- CI run: PR #96 checks (`pnpm verify`)
- Tests: `account.test.ts` (`linkGoogleAccount`, `accountMethod`, new failure codes), `sign-in.test.ts` (`signInWithGoogleAccount`: sign-in order, merge, cancel, other failure), `delete-account.test.ts` (Google cancel, wrong Google account), `google-config.test.ts`
- What the tests prove: a Google link or sign-in follows the same steps as email (pause sync, sign in, reset, adopt, resume, or hand the choice to the merge screen); closing the sheet is silent and reported nowhere; any other failure is reported by code only; a Google account that already has an account is told to sign in instead; an account with no password is confirmed for deletion by choosing the Google account again, and another account is refused; a build with no Web client ID gets no Google button
- Mutation checks: not run
- Manual or device checks: yes (steps in the PR; needs a new staging build)
- Not verified, and why: ESLint; the Google sheet itself, `GoogleAuthProvider`, `signInWithCredential` and the config plugin against the real packages (they cannot be installed here, so `pnpm-lock.yaml` also needs the author's commit); the exact shape of the package's `signIn()` result
- Not built, and why: Sign in with Apple (the next change; no store build may ship Google without it, guideline 4.8); Google for dev and production (no Web client ID yet); signing in with Google when the same address already has an email and password account (Firebase's one-account-per-email rule decides; not tried)
- Spec or docs updated: `docs/technical-spec.md` (9.4), `docs/firebase-setup.md` (section 13), `docs/evidence/phase-1.md`

## PR #97: Phase 2, Continue with Apple (staging, phone side)

- Requirement or rule IDs: spec 9.3, 9.4 (Apple), 9.5 (sign in and merge), 9.7 (re-authenticate before deleting), 13 (codes only in logs); Apple guideline 4.8
- CI run: PR #97 checks (`pnpm verify`)
- Tests: `account.test.ts` (`linkAppleAccount`, `isCancelled`, `accountMethod` with Apple), `sign-in.test.ts` (`signInWithAppleAccount`), `delete-account.test.ts` (closed Google or Apple sheet, closed browser tab), `apple-config.test.ts`
- What the tests prove: an Apple link or sign-in follows the same steps as Google and email; closing the Apple sheet (iOS) or Firebase's browser tab (Android) is silent and reported nowhere; an Apple ID that already has an account is told to sign in instead; an account that signs in with Apple is recognised as one; a build that does not have Apple set up gets no Apple button
- Mutation checks: not run
- Manual or device checks: yes (steps in the PR; needs a new staging build on both platforms)
- Not verified, and why: ESLint; `expo-apple-authentication`, `OAuthProvider`, `signInWithPopup`, `linkWithPopup` and `reauthenticateWithPopup` against the real packages (they cannot be installed here); that the Android browser flow works with the Services ID and key (only a device shows it); whether passing the provider to the popup calls type-checks (React Native Firebase's own docs cast it)
- Not built, and why: revoking Apple's token when an account is deleted and Apple's server notifications (the next change; needs a key in Google Cloud); Apple's official button styling (the buttons match the Google one for now); Apple for dev and production
- Spec or docs updated: `docs/technical-spec.md` (9.4), `docs/firebase-setup.md` (section 14), `docs/evidence/phase-1.md`

## PR #98: Phase 2, revoking Apple's token on deletion

- Requirement or rule IDs: spec 9.4, 9.7, 12.2, 12.3 (no client access to `appleTokens`), 13 (nothing about the person in logs); decisions D-28, D-29; Apple guideline 5.1.1(v)
- CI run: PR #98 checks (`pnpm verify`, `pnpm test:rules`)
- Tests: `apple-jwt.test.ts` (the client secret is a real ES256 token that verifies; notifications are accepted only with a valid RS256 signature, issuer, audience and expiry), `apple-api.test.ts` (code exchange and revoke against a fake Apple, every answer shape), `kms.test.ts`, `apple-keys.test.ts` (key cache, rotation, hourly refresh), `apple-token.test.ts` (`storeAppleToken` rules: signed in, Apple ID linked to the caller, the code must belong to that Apple ID; revocation order and failure), `apple-notifications.test.ts`, `apple-code.test.ts`, and new cases in `delete-account.test.ts`, `functions-call.test.ts` and `firestore.rules.test.ts`
- What the tests prove: nobody can attach another person's Apple code; Apple's refresh token is stored encrypted and bound to the user; deleting an account revokes it first and stops, keeping everything, if Apple cannot be reached; a token Apple already considers gone does not block deletion; notifications not signed by Apple for one of our clients do nothing; no log entry holds a code, token or user ID; no phone can read `appleTokens`
- Mutation checks: not run
- Manual or device checks: yes (steps in the PR; the key, the KMS setup and the notification address are the author's, `docs/firebase-setup.md` section 15)
- Not verified, and why: ESLint; `index.ts` (the connection to `firebase-functions`, `firebase-admin`, `fetch` and Secret Manager) against the real packages; the rules case against the emulator; Apple's real answers, KMS and the deploy identity's Secret Manager role, because none of it can run outside the author's accounts
- Not built, and why: revocation for accounts made with Apple on Android (Firebase's browser flow never gives the app the code; D-29, a later change); Apple's official button styling; production setup (not created yet)
- Spec or docs updated: `docs/technical-spec.md` (9.4, 12.2 function table, decisions D-28 and D-29), `docs/firebase-setup.md` (sections 14 and 15), `docs/evidence/phase-1.md`

## PR #99: Phase 2, Apple sign-in and revocation on Android

- Requirement or rule IDs: spec 9.4 (Android), 9.7, 12.2; decision D-29; Apple guideline 5.1.1(v)
- CI run: PR #99 checks (`pnpm verify`)
- Tests: `apple-callback.test.ts` (what the callback function forwards and refuses, encoding, destination never taken from the request), `apple-web.test.ts` (the authorise link, reading the return link, state, cancel, malformed links, the config), `apple-token.test.ts` (the `client` field and that it reaches the exchange and the stored record), `apple-code.test.ts` and `functions-call.test.ts` (the client is sent)
- What the tests prove: the callback can only send a person back to this project's own app; a return link counts only with the `state` the app made; closing Apple's page is a silent cancel; the code is exchanged and stored for the client it was issued to, so revoke uses the right one; nothing about a person or a token reaches a log
- Mutation checks: not run
- Manual or device checks: yes (steps in the PR; needs a new Android staging build, and the return URL added on the Services ID)
- Not verified, and why: ESLint; `expo-web-browser`, the router route and `index.ts` against the real packages; above all Apple's real answer and Chrome's handling of the `intent:` redirect, which only an Android phone and Apple can show
- Not built, and why: Apple's official button styling (next change); dev and production setup
- Spec or docs updated: `docs/technical-spec.md` (9.4, function table, D-29), `docs/firebase-setup.md` (sections 14 and 15), `docs/dependencies.md`, `docs/evidence/phase-1.md`

## PR #100: Phase 2, Apple's own button on iOS

- Requirement or rule IDs: spec 9.4; Apple's Human Interface Guidelines for Sign in with Apple (the button must be Apple's own or follow its rules)
- CI run: PR #100 checks (`pnpm verify`)
- Tests: none. The change is a screen component (not in the coverage set) that swaps the app's text button for the system's `AppleAuthenticationButton` on iOS; no logic changed
- What the tests prove: not applicable
- Mutation checks: not run
- Manual or device checks: yes (an iPhone with a staging build; the development simulator build has no Apple button because Apple is off in that environment)
- Not verified, and why: ESLint; the component against the real `expo-apple-authentication` types
- Not built, and why: Apple's logo on Android and Google's "G" on both platforms, which need the official artwork files from Apple's and Google's brand resources (not drawn by hand); Apple and Google for dev and production (those environments have no Firebase or Apple setup yet)
- Spec or docs updated: `docs/evidence/phase-1.md`

## PR #101: Phase 2, production deploy job

- Requirement or rule IDs: spec 12.1 ("deployed from the repository by CI"), 19.2 (production deploys); decision D-30
- CI run: PR #101 checks. The new job is skipped on pull requests and until the repository variable is set, so these checks are unchanged
- Tests: none (a workflow file, an environment file and documentation). The workflow was parsed as YAML and checked with Prettier
- What the tests prove: not applicable
- Mutation checks: not run
- Manual or device checks: yes, the author creates the identity, the key and encryption setup, the GitHub environment and the variables (`docs/firebase-setup.md` section 16), then approves the first run
- Not verified, and why: the deploy itself, the exact roles of the narrower identity and the Workload Identity condition for an environment, because none of it can run outside the author's Google project and GitHub; `actionlint` is not installed here
- Not built, and why: production App Check enforcement (needs the app on Google Play and App Attest); the production Apple and Google identifiers (the next change); `.well-known` files and the privacy policy (need the store accounts)
- Spec or docs updated: `docs/technical-spec.md` (19.2, D-30), `docs/firebase-setup.md` (sections 12 and 16), `docs/hosting.md`, `docs/evidence/phase-1.md`

## PR: Phase 2, production deploy troubleshooting notes

- Requirement or rule IDs: spec 12.1, 19.2; follows PR #101
- CI run: this PR's checks (`pnpm verify`)
- Tests: none (documentation only)
- What the tests prove: not applicable
- Mutation checks: not run
- Manual or device checks: no. The commands are the ones that fixed the first production deploy on the author's project; the Workload Identity subject command was not re-run from scratch
- Not verified, and why: that a brand new project passes with these steps alone (only the real project showed it)
- Not built, and why: nothing
- Spec or docs updated: `docs/firebase-setup.md` (section 16: cloudbilling API, zsh-safe variables, the repository's immutable subject, both runtime accounts, the one-time service-agent grants, and a table of the first deploy's errors), `docs/evidence/phase-1.md`

## PR: Phase 2, cleanup policy command needs the region

- Requirement or rule IDs: spec 12.1; follows the production deploy troubleshooting notes
- CI run: this PR's checks (`pnpm verify`)
- Tests: none (documentation only)
- What the tests prove: not applicable
- Mutation checks: not run
- Manual or device checks: no. The command with `--location asia-southeast1` is the one the author ran on the real project before the deploy went green
- Not verified, and why: nothing further
- Not built, and why: nothing
- Spec or docs updated: `docs/firebase-setup.md` (section 16 table), `docs/evidence/phase-1.md`

## PR: Phase 2, production Apple and Google sign-in

- Requirement or rule IDs: spec 9.4 (Apple guideline 4.8), 9.7, 12.2
- CI run: this PR's checks (`pnpm verify`)
- Tests: none new. The change is configuration: the production entry in `ENVIRONMENTS` (Web client ID, `appleSignIn`, `appleWeb`) and the production Key ID. The logic it switches on is covered by the existing tests for `google-config`, `apple-config` and `apple-web`
- What the tests prove: that a configured environment gets the buttons and an unconfigured one does not; not that the production identifiers work
- Mutation checks: not run
- Manual or device checks: yes, only a production build can show it; none exists yet (steps in section 17)
- Not verified, and why: that Apple accepts the production key and identifiers, and that Google sign-in works for production, because both need a production build; ESLint; the Android signing fingerprints do not exist yet
- Not built, and why: the Android Apple logo and Google "G" (official artwork files are needed); dev environment sign-in
- Spec or docs updated: `docs/firebase-setup.md` (sections 13, 14 and new 17), `docs/evidence/phase-1.md`

## PR #105: Phase 2, Google's own sign-in button

- Requirement or rule IDs: spec 9.4; Google's branding guidelines for Sign in with Google (use Google's button as supplied)
- CI run: PR #105 checks (`pnpm verify`)
- Tests: none. The change is a screen component and image files (neither is in the coverage set); the i18n key text changed from "Continue with Google" to "Sign in with Google" so the spoken label matches the words in Google's image
- What the tests prove: not applicable
- Mutation checks: not run
- Manual or device checks: yes (an iPhone and an Android phone with a staging build, because the Google button shows only where Google is configured)
- Not verified, and why: ESLint; the image import against real Metro and the `.png` type declaration; how the image looks on each screen, which only a device shows
- Not built, and why: the Apple button on Android (needs Apple's official logo file, not yet supplied); the dev environment
- Spec or docs updated: `apps/mobile/assets/brand/google/README.md`, `docs/evidence/phase-1.md`

## PR #106: Phase 2, Apple's button on Android

- Requirement or rule IDs: spec 9.4; Apple's Human Interface Guidelines for custom Sign in with Apple buttons (only Apple's downloaded logo artwork; 44-point height for the PNG files; title and colour rules)
- CI run: PR #106 checks (`pnpm verify`)
- Tests: none. The change is a screen component and image files (neither is in the coverage set); no logic changed
- What the tests prove: not applicable
- Mutation checks: not run
- Manual or device checks: yes (an Android phone or emulator with a staging build; Apple is on in staging)
- Not verified, and why: ESLint; the image import against real Metro; how the button looks and whether its title fits in one line on narrow screens, which only a device shows
- Not built, and why: the dev environment; the Android signing fingerprints and the Play signing certificate (section 17)
- Spec or docs updated: `apps/mobile/assets/brand/apple/README.md`, `docs/evidence/phase-1.md`

## PR: Phase 2, production domain and support email recorded

- Requirement or rule IDs: spec 14.4, 19.1, D-24
- CI run: this PR's checks (`pnpm verify`)
- Tests: none (documentation only)
- What the tests prove: not applicable
- Mutation checks: not run
- Manual or device checks: yes, by the author on 19 December 2026: `curl -I https://muslimgive.app` (200, no Cloudflare headers), `curl -I https://www.muslimgive.app` (301 to the main address), the three pages open, a test email to `support@muslimgive.app` arrived
- Not verified, and why: the deletion page signing in and deleting a real production account, which needs a production build; replying from `support@` (not set up)
- Not built, and why: the `.well-known` files (need the Play signing fingerprint) and the real privacy policy
- Spec or docs updated: `docs/hosting.md`, `docs/evidence/phase-1.md`

## PR: Phase 2, the app link files

- Requirement or rule IDs: spec 15.2 (deep links: Universal Links and verified App Links, both files on the production domain)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `firebase/test/hosting.test.ts` gains four tests: the Android package and relation, four distinct well-formed SHA-256 certificates, the iOS app ID and the single claimed path `/app/*`, and that no site page sits under that path
- What the tests prove: the two files exist, parse and say what the spec needs; they do not prove that Google or Apple accept them
- Mutation checks: not run
- Manual or device checks: after the production deploy, `curl` both files (content type `application/json`); Google's Digital Asset Links checker and Apple's validator only mean something once the apps declare the domain, which is not built
- Not verified, and why: ESLint and the real Jest run (the stand-in run checked the same conditions in plain Node); which of the three Play certificates a given phone sees
- Not built, and why: Associated Domains and Android intent filters in `app.config.ts`, and the allow-listed link handler they need
- Spec or docs updated: `docs/hosting.md`, `docs/firebase-setup.md` (section 17: the three Play certificates and Firebase's limit), `docs/evidence/phase-1.md`

## PR: Phase 2, commit the production functions env file

- Requirement or rule IDs: spec 9.4, 12.1
- CI run: this PR's checks (`pnpm verify`)
- Tests: `functions/src/env-files.test.ts` (new, five tests): neither env file is ignored by Git, each has exactly the five Apple settings, the staging and production values are the right project's, production has its own key and does not turn App Check off
- What the tests prove: the file is part of the repository and complete; they do not prove the deployed functions have the values (the production deploy after this PR does)
- Mutation checks: not run
- Manual or device checks: yes, on an Android phone with the Play build after the production deploy: "Continue with Apple" returns to the app signed in, the Apple token appears in `appleTokens/<uid>` and disappears on deleting the account
- Not verified, and why: ESLint and the real Jest (a stand-in Node check ran the same conditions); the deploy itself
- Not built, and why: nothing
- Spec or docs updated: `docs/firebase-setup.md` (section 16 table), `docs/evidence/phase-1.md`. The mistake: PRs #101 and #104 said the file was in the PR, but `.gitignore` had skipped it, and the Android Apple sign-in 405 on production found it

## PR: Phase 2, the privacy policy page

- Requirement or rule IDs: spec 14.1, 14.2, 14.4 (Play needs a public policy link), 20.1
- CI run: this PR's checks (`pnpm verify`)
- Tests: `firebase/test/hosting.test.ts` (changed): the 404 stays out of search results and the privacy page no longer is; five new tests for the policy page: no placeholder text and a date, all eleven sections in order, the processors and Singapore named, contact address and deletion-page link, the retention periods, and no mention of analytics, notifications or backups, which the app does not have yet
- What the tests prove: the page is the real policy, complete in structure, and consistent with the spec's retention figures; they do not prove the policy is legally sufficient or that the app and servers behave as it says
- Mutation checks: not run
- Manual or device checks: yes, open `/privacy` on the staging site after deploy and read it on a phone; in the production deploy, check it at `muslimgive.app/privacy`
- Not verified, and why: ESLint and the real Jest (a stand-in Node check ran the same conditions); a legal review, which the spec requires before launch
- Not built, and why: the in-app links to the policy (Profile, Welcome flow, spec 14.2), because they are app changes with a new build; the policy text for analytics, notifications and backups, because those features do not exist yet (`docs/hosting.md` lists what to add back when each ships)
- Spec or docs updated: `docs/hosting.md`, `docs/eas-sentry-setup.md` (records the Sentry region: United States), `docs/evidence/phase-1.md`

## PR: Phase 2, app icon, splash screen and badges for the three apps

- Requirement or rule IDs: spec 15.1 (app icon row: adaptive icon with a monochrome layer), 19.1 (each app has its own icon badge)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `apps/mobile/src/lib/brand-assets.test.ts` (new, five tests, run against the real `app.config.ts` and the real image files): the iOS icon of each app is 1024 square with no alpha channel; each adaptive icon has a foreground and a monochrome layer, both transparent 1024 squares, and a hex background; the three apps differ in icon and background; the splash options and image; `expo-splash-screen` is a `~58` dependency
- What the tests prove: the files exist, have the sizes and transparency the stores and Android require, and are wired to the right environment; they do not prove how the icon looks on a phone
- Mutation checks: not run
- Manual or device checks: yes, a physical phone with a new EAS build: icon on the home screen and in the app drawer (round and square launchers), the Android 13 themed icon, the splash on a cold start (and that it stays up until the first screen draws), and the staging and dev builds beside production
- Not verified, and why: ESLint and the real Jest (a plain Node run of the same checks against the real config and files passed); how the icons and splash look on the real launchers; the native splash plugin, which only runs in a build
- Not built, and why: iOS dark and tinted icon variants (`assets/icons/README.md`), an in-app animated loading screen, and a web favicon
- Spec or docs updated: `apps/mobile/assets/icons/README.md` (new), `docs/evidence/phase-1.md`

## PR: Phase 2, App Check on Android: the three Play signing keys (docs)

- Requirement or rule IDs: spec 12.5 (App Check), 12.2 (`storeAppleToken`), 9.7 (deleting an Apple account)
- CI run: this PR's checks (`pnpm verify`)
- Tests: none; documentation only
- What the tests prove: nothing new; the fix itself was console configuration, so it is proved by the device check below
- Mutation checks: not applicable
- Manual or device checks: done by the author on 19 December 2026 on an Android 13 phone with the Play internal-test build: after the previous Play signing key's SHA-256 was added, the function log showed `app=VALID;auth=VALID`, `appleTokens/<uid>` was created, and deleting the Apple account removed all its data
- Not verified, and why: which of the two console changes (Project settings or App Check list) was needed on its own, because both were changed at once; the Project settings list was not screenshotted after the change; Google sign-in on a phone that uses the post-quantum certificate, because the post-quantum SHA-1 was removed to stay within five fingerprints and no such phone was tested
- Not built, and why: D-28 (`storeAppleToken` not enforcing App Check), because the cause was found and fixed
- Spec or docs updated: `docs/firebase-setup.md` (sections 9, 16, 17 and the new section 18), `docs/evidence/phase-1.md`

## PR: Phase 2, full-width Google button and the in-app privacy-policy links

- Requirement or rule IDs: spec 9.4 (Google and Apple sign-in), 14.2 (privacy notice in the Welcome flow and in Profile), 6.5 (bundled fonts)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `apps/mobile/src/lib/google-button.test.ts` (new): for Android and iOS the G sits where Google's padding says (12 and 16 before it) and the text starts after it; the image is the G plus its inset; Google's padding values; the button's wording is one of the three Google permits; the six G images are Google's sizes at 1x, 2x and 3x; the neutral fill; the bundled font is a small static TrueType file (not the 5 MB variable font) with its licence beside it. `apps/mobile/src/lib/legal.test.ts` (new): the policy link is on the app's own domain over https, the page it names exists on the website, the five new copy lines exist, and the Welcome line says what the policy says (no selling, no advertising)
- What the tests prove: the numbers and files the button is built from match Google's rules, and the policy link and wording are consistent with the website; they do not prove how the button looks, that the font loads on a phone, or that the policy opens
- Mutation checks: not run
- Manual or device checks: yes, a phone with a new EAS build (steps in the PR): the Google button is as wide and as tall as the Apple button on both platforms, the text is in Google Sans (not the system font), the G is crisp, and the Welcome and Profile privacy links open the policy
- Not verified, and why: ESLint, the real Jest and Metro (a plain Node run of the same conditions against the real files passed); that Metro bundles the `.ttf` and the `@2x`/`@3x` images; how the button looks on the phone. Whether Google accepts a full-width custom button is not stated on its guidelines page, which says nothing about width; the button follows every rule it does state
- Not built, and why: Google Sans for scripts other than Latin (the app has English only); a dark theme for the button (the app has no dark mode yet)
- Spec or docs updated: `apps/mobile/assets/brand/google/README.md`, `apps/mobile/assets/fonts/google-sans/README.md` (new, with the commands that made the font), `docs/evidence/phase-1.md`

## PR: Phase 2, privacy policy names the operator and DPO; store privacy-form answers (docs)

- Requirement or rule IDs: spec 14.1, 14.2 (accountability: a Data Protection Officer with a published business contact), 14.3 (Apple privacy labels), 14.4
- CI run: this PR's checks (`pnpm verify`)
- Tests: `firebase/test/hosting.test.ts`, new test: the policy says the app is run by one individual based in Singapore, that the person who runs it is also the Data Protection Officer, and gives the contact address in the contact section. The existing policy tests still apply (11 sections, no placeholder, no unbuilt features, retention periods)
- What the tests prove: the page contains those statements; not that they are legally sufficient
- Mutation checks: not run
- Manual or device checks: author confirmed on 20 December 2026: operator is the author alone (an individual, no company); the author is the DPO; server logs are kept 30 days (`_Default` log bucket `retentionDays` = 30); the author accepts the 30-day reply commitment and the "not designed for children under 13" line
- Not verified, and why: the policy and the form answers have not had a legal review; Firebase's disclosure for the Apple SDKs and App Attest was not read (the app has no iOS production build yet), so the Apple answers need that check at the first iOS submission; the author has not yet registered the DPO with the PDPC
- Not built, and why: no app code changed; the Play and Apple forms themselves are filled in on the consoles by the author
- Spec or docs updated: `firebase/hosting/public/privacy/index.html` (who we are, contact, date), `docs/store-privacy-forms.md` (new), `docs/evidence/phase-1.md`

## Daily Firestore backups (D-31)

- Spec items: 12.2 (functions table), 20.2 (alerts), 20.3 (backup and recovery), 22.4 (D-31), 14.1 (retention wording)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `firebase/test/hosting.test.ts`: the policy now has to name the 35-day backup period (the retention test lists `35 days` with the others), and `backups? made` is no longer banned in the page
- What the tests prove: the policy text says backups are deleted after 35 days; not that the backups exist
- Mutation checks: not run
- Manual or device checks: none yet. The author runs the commands in `docs/firebase-setup.md` section 19 on `muslimgive-prod`: switch on PITR, create the daily 35-day schedule, then check. Merging this PR publishes the policy text on the next production deploy, so run the commands first
- Not verified, and why: that PITR and the schedule exist in production (only the author can run gcloud there); the `gcloud` flags were read from Google's reference pages (`--enable-pitr`, `backups schedules create --recurrence=daily --retention=35d`, `databases restore --source-backup --destination-database`), not run; no restore has been tried, so the post-restore deletion script is not written (the doc says to write and rehearse it in the first drill)
- Not built, and why: no `exportFirestore` function, no bucket and no lifecycle rule. The spec asked for them; D-31 replaces them with Firestore's managed schedule, which needs none. Receipt files (Storage) and Firebase Auth accounts are not in a Firestore backup
- Spec or docs updated: `docs/technical-spec.md`, `docs/firebase-setup.md` (section 19), `docs/hosting.md`, `docs/store-privacy-forms.md`, `firebase/hosting/public/privacy/index.html`, `firebase/test/hosting.test.ts`

## Play closed-test plan

- Spec items: 22.3 (risk row: personal Play account needs a closed test), D-01, D-26
- CI run: this PR's checks (`pnpm verify`)
- Tests: none; documentation only (`docs/play-closed-test.md`)
- What the tests prove: nothing new; Prettier passes on the file
- Mutation checks: not applicable
- Manual or device checks: none yet. The rule was read from Google's help page on 20 December 2026 (12 testers, opted in for the previous 14 days in a row, closed track only, review usually 7 days or less)
- Not verified, and why: the Play Console task list, the content answers, the financial-features form and the asset sizes were not checked against the live Console (no access); the file says to follow the Console where it differs. Google's page does not say whether a new build mid-test restarts the 14 days
- Not built, and why: no app change; the listing text, screenshots and feature graphic are drafts or not yet made
- Spec or docs updated: `docs/play-closed-test.md` (new), `docs/evidence/phase-1.md`

## Remove the photo-library permissions on Android

- Spec items: 14.1 (the camera is the only permission asked for), 19.1
- CI run: this PR's checks (`pnpm verify`)
- Tests: `apps/mobile/src/lib/android-permissions.test.ts`: all three environments block `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO` and `READ_MEDIA_VISUAL_USER_SELECTED`; the camera is not blocked
- What the tests prove: the config lists those permissions as blocked; not that the built manifest has them removed
- Mutation checks: not run
- Manual or device checks: pending. After the next production build, the Play Console's app bundle explorer should list no photo or video permission, and the Photo and video permissions task should no longer ask for a reason. On a phone: choose a receipt photo from the gallery, take one with the camera, and attach a file; all three should still work
- Not verified, and why: which library added `READ_MEDIA_IMAGES` (the Play Console says the uploaded build uses it; dependencies are not installed in my sandbox, so I could not read the library manifests). Blocking removes it whichever library it is. ESLint and Jest did not run here
- Not built, and why: no justification text for Google; the permission is not needed, so removing it is the honest answer
- Spec or docs updated: `docs/evidence/phase-1.md`

## First iOS TestFlight build: App Attest and export flag

- Spec items: 12.5 (App Check), 14.3 (Apple privacy), 19.1
- CI run: this PR's checks (`pnpm verify`)
- Tests: `apps/mobile/src/lib/ios-config.test.ts`: the production build has the App Attest entitlement set to `production`; development and staging have no entitlements; all three environments set `usesNonExemptEncryption` to false
- What the tests prove: the Expo config has those values; not that Apple's signing accepts them or that the built app contains them
- Mutation checks: not run
- Manual or device checks: pending, on a real iPhone after the first production build (the nine checks in `docs/ios-testflight.md`, section 7)
- Not verified, and why: whether EAS syncs the App Attest capability onto the App ID (needs a real build); App Store Connect behaviour and screens (no Apple account access here); Apple's facts (TestFlight limits, SDK minimum) were read from Apple's pages on 20 December 2026, not tried. ESLint and Jest did not run here; Prettier passes
- Not built, and why: no DeviceCheck key and no Firebase DeviceCheck registration (a secret `.p8` file; enforcement is off, so a phone without a token is not refused); no external TestFlight or App Store listing (the author asked for internal TestFlight only)
- Spec or docs updated: `docs/ios-testflight.md` (new), `docs/firebase-setup.md` (section 9), `docs/evidence/phase-1.md`

## iOS submit: use the production environment

- Spec items: 19.1 (one app per environment)
- CI run: this PR's checks (`pnpm verify`)
- Tests: none; documentation only
- What the tests prove: nothing new; Prettier passes
- Manual or device checks: done by the author on 20 December 2026. `eas submit` without `APP_ENV=production` prepared the development App Store Connect record (`sg.muslimgive.app.dev`) for a production build; with the prefix and the build ID it prepared `sg.muslimgive.app`, and the build appeared in TestFlight
- Not verified, and why: a code change that would make `eas submit` safe without the prefix (not built; not asked for)
- Spec or docs updated: `docs/ios-testflight.md` (section 5), `docs/evidence/phase-1.md`

## iOS App Check: register the module before Firebase starts

- Spec items: 12.5 (App Check), 9.7 (Apple token on deletion)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `apps/mobile/src/lib/ios-config.test.ts`: all three environments list the `@react-native-firebase/app-check` plugin
- What the tests prove: the config lists the plugin; not that the built app registers the module first or that App Attest then works
- Mutation checks: not run
- Manual or device checks: pending, on a real iPhone with the next TestFlight build: create an Apple account; the function log must say `app=VALID;auth=VALID`; `appleTokens/<uid>` must appear; deleting the account must work (`docs/firebase-setup.md`, section 20)
- Not verified, and why: that this is the cause. The evidence is the phone log (`exchangeDeviceCheckToken`, app not registered), the missing plugin, and React Native Firebase's documentation that Expo apps need the plugin; the next build is the proof. ESLint and Jest did not run here; Prettier passes
- Not built, and why: no DeviceCheck key and no change to the provider choice; App Attest stays the primary provider
- Spec or docs updated: `docs/firebase-setup.md` (section 20), `docs/evidence/phase-1.md`

## Eid Planner: data layer

- Spec items: 10.8 (R-EID-01, R-EID-02, R-EID-04, R-EID-05, R-EID-07, R-EID-09 data side), 7.3 (`don_eid_<personId>`), 7.5 (Eid tables), 8.2 (change and upload queued together)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `packages/domain/src/eid-person.test.ts` (person, packet and budget checks); `packages/local-db/src/eid-plan.test.ts` (plans, budget, people, packet groups, copy from last year, a clock that cannot be read); `packages/local-db/src/eid-gifts.test.ts` (tick, untick, tick again, a gift deleted from the Log, "+ Gave one", "Undo one", missing profile or group)
- What the tests prove: against a real SQLite schema (every migration applied), ticking writes the gift and the link in one transaction and queues both; the gift ID is `don_eid_<personId>` and survives untick and re-tick; a gift deleted from the Log shows the person as unticked; packets stop at the count; nothing is written when a check or the clock fails. They do not prove any screen, or that Firestore accepts these records (the rules for them already exist and are tested in `firebase/`)
- Mutation checks: not run
- Manual or device checks: none needed yet; no screen uses this code. The Eid tab is still the placeholder until the next PR
- Not verified, and why: ESLint with typescript-eslint and real Jest coverage did not run here (no packages could be installed). The new files were run under Node's test runner with Node's coverage: 100% lines, branches and functions for the three new source files. Jest counts a few more branches, so `pnpm verify` is the check. The first `pnpm verify` found two lint errors (a number in a template literal, an `any` from `JSON.parse`), fixed together after scanning every new file for both
- Not built, and why: screens (next PR); editing a person's amount while ticked (not in the spec's planner flow; remove and add again); deleting a plan (the spec has no such action)
- Spec or docs updated: `docs/evidence/phase-1.md`

## Eid Planner: screens

- Spec items: 10.8 (R-EID-01 to R-EID-07, R-EID-09, copy people from last year), 6.5 and 6.6 (touch targets, spoken labels), 6.7 (all copy from the catalog)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `apps/mobile/src/lib/eid-view.test.ts` (planned, given, KPIs, alerts, groups, packet progress, copy offer, year list, relationship order, error words); `packages/local-db/src/eid-gifts.test.ts` (given read back from the log; remove a ticked person together with their log entry)
- What the tests prove: the numbers and words the Eid tab shows come from tested functions, and removing a ticked person removes both records or neither. They do not prove how the screen looks or behaves: React components are not covered by Jest here
- Mutation checks: not run
- Manual or device checks: pending, on a simulator (see the PR description for the exact list)
- Not verified, and why: ESLint with typescript-eslint, real Jest coverage, Metro and the real React Native types did not run here. The screen was type-checked against the real local code with stand-ins for `react`, `react-native` and Expo, so only errors from my own props, data calls and copy keys are trusted. Nothing was rendered
- Not built, and why: editing a person's name, amount or group after adding (not in R-EID-04 to R-EID-06; remove and add again); a custom amount on the Add someone form (the spec lists chips only); notifications about Eid (Phase 3 notification work)
- Spec or docs updated: `docs/evidence/phase-1.md`

## Islamic dates: Dashboard card and Profile adjustment

- Spec items: 10.9 (R-HIJ-02, R-HIJ-03, R-HIJ-04, R-HIJ-06, the "expected" tag), 10.3 (greeting line and special-day card with "Log a donation" preset), E-20 (adjustment +1)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `packages/domain/src/hijri/islamic-day.test.ts` (event days, Ramadan days, Laylatul Qadr from day 21, coming up, adjustment, outside the table); `apps/mobile/src/lib/islamic-view.test.ts` (card words, expected note by country, greeting line, adjustment choices, occasion from the route, every event code is a Log occasion); `packages/local-db/src/profile.test.ts` (adjustment saved, read, queued, unchanged by other saves, corrupt value refused)
- What the tests prove: given a date and an adjustment, the card, the greeting line and the saved setting are right, including the day-before-Eid case with +1. They do not prove how the card looks, that the Log tab applies the occasion when opened, or that official dates replace the calculation (official dates are not built yet, so every announced date is shown as expected)
- Mutation checks: not run
- Manual or device checks: pending, on a simulator with the date changed (see the PR description)
- Not verified, and why: ESLint with typescript-eslint, real Jest coverage and the real React Native and Expo Router types did not run here. The three changed screens were type-checked against the real local code with stand-ins for the platform packages. Nothing was rendered
- Not built, and why: official month starts per country (the server list and its publishing come later in Phase 4; until then every announced date is "expected"); the Friday card, yearly reminders and notifications (separate PRs)
- Spec or docs updated: `docs/evidence/phase-1.md`

## Yearly reminders: Log tick, Dates to remember, Profile list

- Spec items: 10.6 (R-YR-01, R-YR-02, R-YR-03, R-YR-04, R-YR-06), R-LOG-07 (preset from a reminder, source `reminder`); R-YR-05 (notifications) is not in this PR
- CI run: this PR's checks (`pnpm verify`)
- Tests: `packages/domain/src/reminder-form.test.ts` (name chosen, cut at 40 characters without splitting a character, month-day); `packages/local-db/src/reminders.test.ts` (make, same date and name updates, capitals ignored, other name or other day is a second reminder, remove, list order, bad name refused, no device clock, damaged rows); `packages/local-db/src/save.test.ts` (entry and reminder saved together and both queued, second save updates the same reminder, nothing saved when the reminder fails, entry source); `apps/mobile/src/lib/reminder-view.test.ts` (suggested name, dates, Today / Tomorrow / in n days, due list within 7 days and soonest first, 29 February on 28 February, preset from a reminder, route parameter)
- What the tests prove: a gift saved with the tick writes the donation, the reminder and both uploads in one transaction, or none of them; logging the same date and name again changes the one reminder; the Dashboard list holds exactly the reminders due in the next 7 days, in order; removing a reminder leaves donations alone and is queued for upload; the Log form comes back filled from a reminder and updates it when saved. They do not prove how any screen looks, that the tick is easy to find, that the Log tab applies the preset when opened from the Dashboard, or that the reminder reaches another device
- Mutation checks: not run
- Manual or device checks: pending, on a simulator (see the PR description)
- Not verified, and why: ESLint with typescript-eslint, real Jest coverage and the real React Native and Expo Router types did not run here. The four changed screens and the form were type-checked against the real local code with stand-ins for the platform packages. Nothing was rendered
- Not built, and why: notifications 7 days before and on the day (R-YR-05, the notification PRs later in Phase 3 and 4); repeating by Islamic date (open decision D-04, later release); a reminder keeps no country, so a last gift in another currency than the home one is not copied into the Log amount
- Spec or docs updated: `docs/evidence/phase-1.md`

## Friday card on the Dashboard and the Profile switch

- Spec items: 10.7 (R-FRI-01, R-FRI-02, R-FRI-03), R-LOG-07 (preset from last Friday's gift, source `repeat_friday`); R-FRI-04 (the Friday notification) is not in this PR
- CI run: this PR's checks (`pnpm verify`)
- Tests: `packages/local-db/src/profile.test.ts` (the switch and the dismissal day are saved, read, queued with the whole profile and kept when something else is saved; a dismissal date that is not a real day is refused); `apps/mobile/src/lib/friday-view.test.ts` (card shows on a Friday only when on, not dismissed today and with no entry dated today; the button repeats the most recent home-currency Friday gift and skips overseas and Eid Planner gifts; plain "Log a donation" otherwise; words for a screen reader; the Log form from last Friday's gift dated today)
- What the tests prove: given the profile, the entries and today's date, the card and its button are right. They do not prove how it looks, that Dismiss feels reachable, that the Log tab applies the preset when opened from the card, or that the setting reaches another device
- Mutation checks: not run
- Manual or device checks: pending, on a simulator with the date changed to a Friday (see the PR description)
- Not verified, and why: ESLint with typescript-eslint, real Jest coverage and the real React Native and Expo Router types did not run here. The three changed screens were type-checked against the real local code with stand-ins for the platform packages. Nothing was rendered
- Not built, and why: the Friday notification at the chosen time, skipped when an entry was already logged (R-FRI-04), comes with the notification PRs; the time choice with it
- Spec or docs updated: `docs/evidence/phase-1.md`

## Notification planner (pure rules)

- Spec items: 11.2 (what is sent, when, privacy), 11.3 (`planNotifications`, deterministic keys, 60-day window, soonest 50), R-YR-05, R-FRI-04 (skip today when an entry is logged), R-REC-06 (confirm-mode due dates)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `packages/domain/src/notifications/plan.test.ts` (39 tests: the window and order, keys that stay the same from one day to the next, the 50 cap, anything already past today is dropped; Islamic days at 08:00 and the evening before for Ramadan and both Eids, the adjustment moving them, the table's edge; yearly dates 7 days before and on the day at 09:00, 29 February, a week-before-only date near the window's end; Fridays at the chosen time and skipped today when an entry exists; monthly confirm dates at 10:00 for active confirm-mode rules only, answered months skipped, resume month, the 31st clamped; names off by default; no amounts anywhere in a plan)
- What the tests prove: given what the phone holds and the local date and time, the plan is the right list, in order, with stable keys, no amounts and no names unless allowed. They do not prove anything is scheduled with the phone: nothing in this PR talks to the operating system
- Mutation checks: not run
- Manual or device checks: none possible, this PR changes nothing on screen. The device checks for E-17 and E-18 (including the iOS 64-pending limit and Samsung and Xiaomi phones) come with the platform PR that schedules these
- Not verified, and why: ESLint with typescript-eslint and real Jest coverage did not run here. Nothing was rendered
- Not built, and why: the platform layer (permission pre-prompt, channels, comparing the plan with what is scheduled, tap routing, the "Yes, log it" and "It didn't" actions, the hidden lock-screen preview) is the next PR; official dates replacing "expected" arrive with the official-dates PR; the Friday time picker and "Show names in notifications" switch in Profile come with the platform PR, as nothing uses them before it
- Spec or docs updated: `docs/evidence/phase-1.md`

## Notifications on the phone (platform layer)

- Spec items: 11.1 (permission asked in context, never again after a refusal, Profile notice with a way to Settings), 11.2 (words on the lock screen, generic when names are off, no amounts), 11.3 (diff against `notification_schedule`, no exact-alarm permission, re-plan triggers), R-YR-05, R-FRI-04 (the notification, at the default 11:00), R-REC-06 (the confirm-mode reminder, text only)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `apps/mobile/src/lib/notification-view.test.ts` (19 tests: every message type in words, expected and official, with and without a name; the id changing when words or time change; the diff leaving alone what the table and the system both hold, replacing what changed, adding what either lost, cancelling what is no longer wanted even if the table forgot it, never touching another app's identifiers; one failed call not stopping the rest; the permission steps and the Profile notice); `packages/local-db/src/notification-snapshot.test.ts` (reminders, rules and months read as facts with no amount; entries dated today, deleted ones ignored); `packages/local-db/src/notification-schedule.test.ts` (the table is replaced as a whole and queues nothing for upload); `apps/mobile/src/lib/android-permissions.test.ts` (the exact-alarm permissions are blocked in every environment, notifications and the restart receiver are not, `expo-notifications` is registered)
- What the tests prove: given the plan, the table and what the system holds, the right notifications are added and cancelled, and the words never carry an amount or a name that was not allowed. They do not prove that a notification appears on a phone, at the right minute, after a restart, with the app closed, or that the permission dialog shows
- Mutation checks: run by hand on the compiled stand-in: ignoring what the system lost, showing the generic text when a name exists, ignoring our own orphaned ids, and leaving the time out of the id each made a test fail; reverted
- Manual or device checks: pending, on a real iPhone and a real Android phone (see the PR description). The simulator cannot prove E-17 and E-18
- Not verified, and why: ESLint with typescript-eslint, real Jest coverage, the real `expo-notifications` and `expo-sqlite/kv-store` types and Metro did not run here (no packages could be installed); the provider, the platform file and the changed screens were type-checked only against stand-ins. `pnpm-lock.yaml` is not updated for the new package
- Not built, and why: tapping a notification to open the matching screen, the "Yes, log it" and "It didn't" buttons and the iOS hidden-preview placeholder (next PR, they need the response listener and a native category); the daily background task and the reboot check; the Friday time choice (default 11:00 as the spec says); official dates and remote push
- Spec or docs updated: `docs/evidence/phase-1.md`, `docs/dependencies.md`

## Notifications: taps and the monthly buttons

- Spec items: 11.2 (a tap opens the matching screen with presets; "Yes, log it" and "It didn't" open the app and apply the choice; the iOS hidden-preview placeholder), R-REC-06 (answering a month), R-LOG-07 (preset from a reminder)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `apps/mobile/src/lib/notification-tap.test.ts` (each kind of notification leads to the right screen and preset; a notification that lost its detail opens the Dashboard; one that is not ours does nothing; the two buttons name the rule and month and mean yes and no; a button with an unusable rule or month opens the Dashboard instead of guessing; what the person is told afterwards); `apps/mobile/src/lib/notification-view.test.ts` (what a tap carries holds no name or amount; only the monthly question has the buttons); `packages/local-db/src/confirmations.test.ts` (a waiting month is found by rule and month, and not once answered)
- What the tests prove: the decision from "what the notification carried and which button" to "what the app does" is right, and that a button answers exactly the month it names. They do not prove that the buttons appear, that pressing one reaches the app when it was closed, or that the iOS placeholder shows
- Mutation checks: run by hand on the compiled stand-in: swapping yes and no, and letting any tap answer, each made a test fail; reverted
- Manual or device checks: pending, on a real iPhone and Android phone (see the PR description)
- Not verified, and why: ESLint with typescript-eslint, real Jest coverage and the real `expo-notifications` types (categories, `useLastNotificationResponse`) did not run here; the component and platform file were type-checked only against stand-ins. Nothing was rendered
- Not built, and why: the daily background task and the reboot check; official dates and remote push; the Friday time choice. A Friday note opens the Dashboard, where its card and "Log again" button are, rather than the Log
- Spec or docs updated: `docs/evidence/phase-1.md`

## Daily background task

- Spec items: 11.5 (one task, 24 h minimum, finishes within 25 s, steps in order, nothing relies on it), 11.3 (re-plan on the daily task)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `apps/mobile/src/lib/background-run.test.ts` (steps run in order; a failing step does not stop the next; what is left is skipped once 25 s are used up, and not before; the budget is a parameter; the system is told "failed" only when nothing got done)
- What the tests prove: the order, the time limit and the failure handling of the task. They do not prove the system ever starts it, that the database opens in the background, or that notifications are re-planned by it
- Mutation checks: run by hand on the compiled stand-in: starting a step at exactly the limit, and stopping at the first failure, each made tests fail; reverted
- Manual or device checks: pending, on real phones. iOS background tasks do not run on simulators (see the PR description)
- Not verified, and why: ESLint with typescript-eslint, real Jest coverage, Metro, the real `expo-background-task` and `expo-task-manager` types, and the custom entry file did not run here; `pnpm-lock.yaml` is not updated
- Not built, and why: the sync step. It would be a second copy of the app's sync set-up (sign-in, the pause during a merge or sign-out, the receipt queue) that cannot be checked without a phone, and the app already syncs when it opens. The reference and official-dates step comes with the official-dates PR, as there is nothing to refresh yet. Neither is needed for the notifications to stay planned
- Spec or docs updated: `docs/evidence/phase-1.md`, `docs/dependencies.md`

## Country and currency change message

- Spec items: R-CTY-03 (the toast after a change, with the budget reminder), R-BUD-06 (already built: the budget in another currency is paused)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `apps/mobile/src/lib/profile-view.test.ts` (the message for a country change and for a currency change; the budget reminder only when a budget exists in another currency)
- What the tests prove: the wording and when the budget reminder is added. They do not prove the toast shows, or that the Budget tab asks for the budget again (that is covered by the earlier budget work)
- Mutation checks: run by hand on the compiled stand-in: always adding the budget reminder made a test fail; reverted
- Manual or device checks: pending, on a simulator (see the PR description)
- Not verified, and why: ESLint with typescript-eslint, real Jest coverage and the real React Native types did not run here. The Profile screen was not type-checked against the real packages. Nothing was rendered
- Not built, and why: the Singapore mosque and charity lists with "Other", the Saudi symbolic mosques and the note "Mosque and charity lists are only for Singapore for now" (R-CTY-05, spec 12.6). They need the reference-list data and picker, which is the next PR
- Spec or docs updated: `docs/evidence/phase-1.md`

## Mosque and charity lists

- Spec items: 10.1 (Mosque and Charity pickers, "Other", "Used before", Masjid al-Haram preselected), R-CTY-05 (the note where there is no list), 12.6 (a bundled snapshot of each list, with stable IDs and an `active` flag)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `packages/domain/src/reference/lists.test.ts` (which list a gift uses; the bundled lists, their IDs and the 70 mosques; the Saudi default; search order, accents and retired items; "Used before"), `packages/domain/src/donation-form.test.ts` (the recipient follows the country and category), `packages/local-db/src/donations.test.ts` (`recipientNames`), `apps/mobile/src/lib/recipient-view.test.ts` (the setup, the sections, what a tap means, when the text box starts open)
- What the tests prove: the rules for choosing and searching a list, and what the picker would show and fill in. They do not prove the sheet renders, scrolls or opens on a phone, or that the list matches what Muis publishes today
- Mutation checks: run by hand on the compiled stand-in: showing "Used before" for a mosque, and putting word matches before prefix matches, each made tests fail; reverted
- Manual or device checks: pending, on a simulator (see the PR description)
- Not verified, and why: ESLint with typescript-eslint, real Jest coverage and the real React Native types did not run here. `RecipientField`, `DonationForm` and the two screens were type-checked only against stand-ins. Nothing was rendered
- Not built, and why: fetching lists from the server, `config/app.referenceVersions` and the publish and rollback path (the next PR). Because of that the bundled list is the only list. The saved gift keeps the name only; the list item ID (`recipient_ref_id`) is not stored yet. The charity list is a starter set that needs the author's review, as the sources confirm these organisations exist but not that the list is complete
- Spec or docs updated: `docs/evidence/phase-1.md`

## Reference lists from the server

- Spec items: 12.6 (a bundled snapshot of each list, the app compares versions with `config/app.referenceVersions` on foreground and fetches only the lists that changed), 12.3 (the `reference` and `config` paths are readable by anyone and writable by no client; already in `firebase/firestore.rules`)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `packages/domain/src/reference/lists.test.ts` (reading a list from the server whole or not at all; which version is held; which lists are fetched), `packages/local-db/src/ref-cache.test.ts` (keep, replace and read back; a bad row is skipped), `apps/mobile/src/lib/reference-sync.test.ts` (only newer lists are fetched; a failing, missing, broken or not-newer list is skipped and the others still saved; no versions is not an error; a failed read of the versions is reported), `apps/mobile/src/lib/recipient-view.test.ts` (a served list replaces the bundled one)
- What the tests prove: the rules for what is fetched and kept, and that a bad document never replaces a good list. They do not prove that Firestore returns these shapes, that the app asks when it comes to the front, or that the cache survives an app restart
- Mutation checks: run by hand on the compiled stand-in: keeping a list that is not newer than held, and fetching a list at the version already held, each made tests fail; reverted
- Manual or device checks: pending (see the PR description). The app cannot be tested against a real list until the publish function exists, so the manual check writes one by hand in the Firebase console
- Not verified, and why: ESLint with typescript-eslint, real Jest coverage and the real `@react-native-firebase/firestore` types did not run here. `ReferenceLists.tsx`, `firestore-native.ts` and `_layout.tsx` were type-checked only against stand-ins. The Firestore rules were not changed and no rules test ran
- Not built, and why: `publishReferenceList` (with the audit entry and rollback), the admin console, and the rollback rehearsal. They are the next PRs, and until they are in nobody can publish a list except by hand in the console. The ID of the chosen item is still not saved with a gift
- Spec or docs updated: `docs/evidence/phase-1.md`

## Publishing reference lists

- Spec items: 12.6 (versions that only go up, retired items stay), 12.7 (the console never writes Firestore; staff roles by custom claim), 11.4 and the function table in 12.2 (`publishReferenceList`), 13.1 T9 (versioned documents with rollback), decision D-07 (answered for a single operator: one person, two steps)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `functions/src/reference-admin.test.ts` (who may call what; the checks on items; saving a draft; publishing with the checklist, the waiting period, the retired-items guard and a list that changed underneath; rolling back)
- What the tests prove: the rules of the three functions against stand-in ports. They do not prove that the Firestore transaction writes what the rules say it does, that the claim reaches the token, or that a phone then picks the new version up
- Mutation checks: run by hand on the compiled stand-in: allowing a publish at exactly the waiting period, and allowing a rollback to the current version, each made tests fail; reverted
- Manual or device checks: pending. Nothing can call the functions until the admin console exists (next PR), so the check after deploy is only that they are listed and refuse an anonymous call (see the PR description)
- Not verified, and why: ESLint with typescript-eslint, real Jest coverage, and the real `firebase-admin` and `firebase-functions` types did not run here. `functions/src/index.ts` was not type-checked at all, because the packages are not installed in the sandbox. The Firestore transaction in `index.ts` is excluded from coverage like the rest of that file and was not run, not even on the emulator
- Deviation from the spec: D-07 and 12.7 name a separate editor and reviewer. For a single operator the second pair of eyes is replaced by a one-hour wait between draft and publish and a three-point checklist. Spec 12.7's multi-factor sign-in is not yet enforced by the functions; it comes with the console and its access review
- Not built, and why: the admin console (next), official dates and `publishOfficialDates`, the remote push topic, and the rollback rehearsal. A rollback can only return to a version published by this function, not the version bundled in the app
- Spec or docs updated: `docs/evidence/phase-1.md`, `docs/firebase-setup.md` (section 11), `firebase/firestore.rules` (a comment only)

## Staff console

- Spec items: 12.7 (a small web app on Firebase Hosting at an unlisted address, behind staff sign-in with a second factor; the console never writes Firestore, it calls the publish functions), 12.6 (lists are drafted, published and rolled back), 13.1 T6 and T9, the Phase 4 gate "admin console reviewed for access control" (not yet done: see below)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `firebase/test/staff-core.test.ts` (sign-in, the second-factor step, adding an authenticator, calling the functions and passing their refusal reasons on, reading a list from Firestore's REST interface, the items text box, that every reason the functions give has words, that the checklist and the bundled lists equal the function's and the app's), `firebase/test/hosting.test.ts` (the console page has one script of its own and is not indexed; its security policy), `functions/src/reference-admin.test.ts` (a sign-in without a second factor is refused by all three functions)
- What the tests prove: the requests the console sends and how it reads the answers, that nothing but our own addresses can be reached, and that the functions refuse a password-only token. They do not prove that Google's sign-in service answers in the shapes assumed, that the authenticator can be added, or that the page renders and its buttons work
- Mutation checks: not run by hand for this PR; the second-factor refusal is tested for each function, and the reason words are checked against the function's source text
- Manual or device checks: pending, in a desktop browser on the staging project (see the PR description). The whole sign-in, enrolment, draft, publish and rollback path has never run against the real services
- Not verified, and why: ESLint with typescript-eslint, real Jest, and the real Firebase types did not run here. The Identity Platform request and response shapes for authenticator sign-in and enrolment (`mfaSignIn:finalize`, `mfaEnrollment:start` and `:finalize`) were written from memory of the REST reference and are the most likely thing to need a fix. The page script was type-checked against the DOM types only. Firestore may refuse the console's read of a list if App Check is enforced on Firestore (the REST read cannot attest); the built-in list still loads
- Deviations: the console is plain TypeScript with no framework, like the account deletion page, not the React app the spec names; the items are edited as text (one JSON line per item) rather than in a table; a list with no published version starts from a copy of the app's built-in list served with the console
- Not built, and why: official dates and their screens (next PR); the access review and the rollback rehearsal, which need the console to run on staging first
- Spec or docs updated: `docs/evidence/phase-1.md`, `docs/firebase-setup.md` (section 11), `docs/hosting.md`

## Official Hijri dates on the phone

- Spec items: 10.9 (order of truth: the home country's announced month start first, never labelled "expected"; then the Umm al-Qura table shifted by the person's adjustment, where Ramadan, both Eids and Arafah say "expected"), R-HIJ-07 (a new announcement changes the dates shown and the notifications), 12.6 (`officialDates/{countryCode}_{hijriYear}` with `monthStarts` and `version`, versions named in `config/app`), 11.3 (the plan is made from the phone's records)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `packages/domain/src/hijri/official.test.ts` (counting from an announced start a day later or earlier than the table; the adjustment moving only months that were not announced; "expected" going on the Dashboard card, in "coming up" and in the planned notifications), `official-dates.test.ts` (reading a document whole or not at all; the five-day sanity bound; which documents are held and fetched), `packages/local-db/src/official-cache.test.ts`, `notification-snapshot.test.ts` (starts for the home country only), `apps/mobile/src/lib/official-sync.test.ts` (fetching only newer documents for the home country; one failing document not stopping the others)
- What the tests prove: the rules for which date a day has once a month start is announced, that "expected" goes only for the announced month, that a document with a bad month, date, version or a start far from the table is never kept, and that a failed fetch leaves what the phone has. They do not prove that Firestore returns these shapes, that the app asks when it comes to the front, or that the notifications are re-planned on the device
- Mutation checks: run by hand on the compiled stand-in: ignoring announced starts, keeping "expected" once announced, and widening the sanity bound each made tests fail; reverted
- Manual or device checks: pending (see the PR description). No one can publish official dates yet, so the check writes a document by hand in the Firebase console on staging
- Not verified, and why: ESLint with typescript-eslint, real Jest coverage, Metro and the real `@react-native-firebase/firestore` types did not run here. `OfficialDates.tsx`, `Notifications.tsx`, `dashboard.tsx`, `firestore-native.ts` and `_layout.tsx` were checked only against stand-in types
- Spec note: the data model line in 12.2 shows `officialDates` as `{ events: {...} }`, while 12.6 says `monthStarts` (Hijri month number to Gregorian date). This PR follows 12.6, because month starts are what the authority announces and the events follow from them
- Not built, and why: `publishOfficialDates` with the two-day guard, the console screen for it and rollback (next PR); the remote push topic `official-dates-<country>`, which needs a new messaging package and a native build; the background task fetching the dates (the app fetches them when it opens or comes to the front). Until the server side exists the dates arrive only from a hand-written document
- Spec or docs updated: `docs/evidence/phase-1.md`

## Publishing official dates from the console

- Spec items: 10.9 and 12.6 (`officialDates/{countryCode}_{hijriYear}` with `monthStarts`, `source`, `version`, `enteredBy`, `reviewedBy`; a start more than 2 days from the calculated one is rejected unless an override reason is recorded), 11.4 and 12.2 (`publishOfficialDates`), 12.7 (staff roles by custom claim, a second factor, the console never writes Firestore)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `functions/src/official-admin.test.ts` (real dates and the calculated calendar; the 2-day guard and the 5-day limit; two months in a row 29 or 30 days apart; who may call what; the hour's wait; the checklist; a draft that drops a published month; versions only going up, first publish version 1; rollback to a version published here), `firebase/test/staff-core.test.ts` (reading official dates from Firestore's REST interface, words for every reason the new functions give, the checklist points equal the functions', the service error code shown only when it has the shape of a code), `firebase/test/copies.test.ts` (the calendar table copied into the functions equals the domain's; the console page has every element its script looks for)
- What the tests prove: the rules of the three functions against stand-in ports, and that the console sends and reads what they expect. They do not prove that the Firestore transaction writes what the rules say, that the claim reaches the token, or that the page works in a browser
- Mutation checks: run by hand on the compiled stand-in: a guard that allows exactly 2 days only from 3, a limit that allows 6 days, a publish at exactly the waiting period, a first version of 2, a month gap of 29 only, and a rollback to the current version each made tests fail; reverted
- Manual or device checks: pending, in a desktop browser on the staging project (see the PR description): save a draft, publish too early (refused), publish after an hour, check the app picks it up, roll back
- Not verified, and why: ESLint with typescript-eslint, real Jest coverage, and the real `firebase-admin` and `firebase-functions` types did not run here. `functions/src/index.ts` (the three exports and the Firestore transaction) was not type-checked
- Deviations: as for the reference lists, D-07's editor and reviewer pair is replaced for one operator by the hour's wait and a three-point checklist. The functions cannot import the domain package (they deploy on their own), so the Umm al-Qura table is a copy, kept equal by a test. A published month cannot be dropped from a later draft, which the spec does not say; it keeps a wrong announcement from silently disappearing (change it or roll back)
- Also in this PR: the console shows the service's error code after "That did not work"; the empty sign-in card is hidden after sign-in; `docs/firebase-setup.md` gives the Admin SDK command that turns on the authenticator app (there is no console switch); `firebase/.firebase/` (the hosting deploy cache) is no longer tracked
- Not built, and why: the remote push topic `official-dates-<country>` (needs a new messaging package and a native build) and fetching in the background task, so a phone sees new dates when the app opens or comes to the front; the access review and rollback rehearsal, which need the console run on staging first; deploying hosting from `deploy-staging` (needs a check that staging's deploy identity may deploy hosting)
- Spec or docs updated: `docs/evidence/phase-1.md`, `docs/firebase-setup.md` (section 11), `firebase/firestore.rules` (a comment only)

## Daily background task fetches dates and lists

- Spec items: 11.5 (the daily task: generate, plan again, within 25 seconds, nothing relies on it), 10.9 and R-HIJ-07 (a new announcement reaches a phone that is not opened), 12.6 (reference lists kept up to date)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `apps/mobile/src/lib/background-refresh.test.ts` (a fetch answers how many documents it kept; one that kept some and skipped some warns and still counts the kept; a failure such as no signal is a warning and keeps nothing)
- What the tests prove: that a failed fetch in the background is a warning and not an error, and that the caller learns how many documents were kept. They do not prove that the system runs the task, that Firestore can be read while the app is in the background, or that the plan is made again afterwards
- Mutation checks: not run; the module is a single try and catch, covered on both sides
- Manual or device checks: pending, on a phone with a staging build. A simulator cannot run the system's background task on its schedule, though the task can be started by hand (see the PR description)
- Not verified, and why: ESLint with typescript-eslint, real Jest coverage and Metro did not run here. `background-task.ts` is not covered by Jest (it is platform code) and was not compiled against the real `expo-background-task` and `expo-sqlite` types
- Not built, and why: the remote push topic `official-dates-<country>` (it needs a new messaging package, a native build and APNs and FCM set-up, which is its own PR); the Friday time choice
- Order of the steps and why: generate, plan, then fetch dates, then lists, then plan again only if new dates were kept. Fetching comes after the plan so a missing connection (each read can wait up to 20 seconds) cannot cost the phone its plan
- Spec or docs updated: `docs/evidence/phase-1.md`

## Friday reminder time

- Spec items: 10.7 R-FRI-04 (the Friday note comes at the chosen time, 11:00 by default), 10.12 (Profile, Reminders: "notification time"), 11.3 (the plan is made from this phone's records and settings)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `apps/mobile/src/lib/friday-time.test.ts` (the default is 11:00 and equals the planner's default; the times offered; how each is written; a kept value that is missing or not one of the times offered gives 11:00; a chip reads back to its time). The planner already took the minutes and is covered by `packages/domain/src/notifications/plan.test.ts`
- What the tests prove: the choices, their words, and that a damaged kept value cannot move the reminder to a strange hour. They do not prove that the Profile chips change the scheduled notification, or that the phone shows it at that hour
- Mutation checks: not run; the module is small and each branch is asserted
- Manual or device checks: pending (see the PR description); a simulator is enough
- Not verified, and why: ESLint with typescript-eslint, real Jest coverage and Metro did not run here. `Notifications.tsx`, `profile.tsx`, `notifications.ts` and `background-task.ts` were not compiled against the real types
- Deviation: the time is kept on this phone only, as "Show names in notifications" is, and is not part of the synced profile. The spec's data model for `profile` has no field for it, and adding one would change the synced schema, the Firestore rules and the migrations for a setting that only matters to the phone that schedules the notification. If the time should follow the account to a new phone, that is a separate change
- Choices offered: every two hours from 7:00 am to 7:00 pm (7, 9, 11, 1, 3, 5, 7). The spec does not name a list
- Not built, and why: the remote push topic `official-dates-<country>` (a new messaging package, a native build and push set-up, its own PR)
- Spec or docs updated: `docs/evidence/phase-1.md`

## Staff console fixes found in the staging test

- Spec items: 12.6 (retired items stay in a list so old entries keep resolving), 12.7 (staff changes go through checked functions), 11.4
- CI run: this PR's checks (`pnpm verify`)
- Tests: `functions/src/reference-admin.test.ts` (a draft for a list that has never been published is refused if it drops an item the app ships, and accepted if the item is only retired; the same check at the first publish), `firebase/test/copies.test.ts` (the shipped ids in the functions equal `bundled-lists.json`)
- What the tests prove: that the removal rule holds before the first publish, as it does after it, and that the copy of the ids cannot drift from the lists the console loads. `bundled-lists.json` is kept equal to the domain's lists by an existing test. They do not prove the console's busy state or toast: `staff-page.ts` has no Jest tests and was only type-checked
- Mutation checks: the baseline for an unpublished list was set to empty, and the new tests failed as expected
- Manual or device checks: pending, in a desktop browser on staging (see the PR description). Press each button and confirm it shows "Working...", that every button is off meanwhile, and that the message appears as a toast in the corner without scrolling
- Found by: step 1.3 of the staging test, where a draft that dropped a mosque from a never-published list was saved. The server held no copy to compare against
- Not verified, and why: ESLint with typescript-eslint, real Jest coverage and the real `firebase-admin` types did not run here
- Deviation: none. The toast is shown for 8 seconds and the status line at the top keeps the same text
- Spec or docs updated: `docs/evidence/phase-1.md`

## Staff console keeps the sign-in alive past the one-hour wait

- Spec items: 12.7 (staff sign in with a second factor), 11.4 (a draft waits an hour before it can be published)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `firebase/test/staff-core.test.ts` (a refresh token gives a new ID token without a new code, in the form the token service expects; a refused or unreadable answer is "sign-in ended", offline and not-ready are named; a sign-in answer without a refresh token is not a sign-in), `firebase/test/hosting.test.ts` (the console's content security policy allows the token service and nothing else new)
- What the tests prove: the page's helper builds the refresh request and reads its answer. They do not prove that the token service accepts the request, that the refreshed token keeps the second-factor claim the functions require, or the page's own wiring (`staff-page.ts` has no Jest tests and was only type-checked)
- Mutation checks: not run; each branch of the new helper is asserted
- Manual or device checks: pending, in a desktop browser on staging (see the PR description). The point to see is a publish more than an hour after sign-in, without signing in again
- Found by: staging test Part 2. The ID token lasts one hour, the same as the wait, so the sign-in was over when the draft became publishable. Saving the draft again restarted the wait
- Not verified, and why: ESLint with typescript-eslint, real Jest coverage, and `hosting.test.ts` (it did not run under the stand-in used here)
- Deviation: the page asks for a new ID token before every staff call, not on a timer, because the page may not use `Date`. The refresh token stays in the page's memory only, never in storage
- Spec or docs updated: `docs/evidence/phase-1.md`

## The wait before a draft can be published is 15 minutes

- Spec items: 12.7 (staff changes are checked before they reach phones), 11.4, D-07 (one person holds both roles; the checklist and the wait stand in for a second reviewer)
- CI run: this PR's checks (`pnpm verify`)
- Tests: no new tests. `functions/src/reference-admin.test.ts` and `functions/src/official-admin.test.ts` build their drafts from `REVIEW_WAIT_MS` (exactly that old publishes, one millisecond less is `too-early`), so they follow the constant
- What the tests prove: that the wait is enforced at whatever `REVIEW_WAIT_MS` is. They do not fix the number at 15 minutes
- Mutation checks: not run; the change is one constant in each of the two functions files, plus the words shown on the console and in `docs/firebase-setup.md`
- Manual or device checks: pending, in a desktop browser on staging (see the PR description)
- Not verified, and why: ESLint with typescript-eslint, real Jest coverage and the real `firebase-admin` types did not run here
- Deviation: the wait was one hour, a figure chosen when the console was built and not named by the spec. The author asked for 15 minutes. The same wait is used for lists and for official dates. A wrong official date reaches every phone's reminders, so a longer wait for dates alone is possible later
- Spec or docs updated: `docs/evidence/phase-1.md`, `docs/firebase-setup.md` (section 11)

## Phase 4 gate record (spec 21)

- Spec items: 21 (Phase 4 exit criteria: E-13, E-14, E-16, E-19 pass; admin console reviewed for access control; reference list rollback rehearsed), 17.2 (E-13, E-14, E-16, E-19), 12.6, 12.7, D-07
- CI run: not applicable; this entry records checks made by the author on staging and production, and changes no code
- Gate results, all reported by the author on the iOS staging build, on a phone and not in a simulator:
  - E-13 (Eid: tick a person, delete the entry from the log): passed as written
  - E-14 (Eid: packets up to the count, then "−"): passed as written
  - E-16 (overseas gift in SAR, then home country to Saudi Arabia): passed as written
  - E-19 (official Eid date published for Singapore): passed. Before publishing, Eid al-Fitr showed the calculated date 2027-03-09 as "expected". After publishing month 10 starting 2027-03-10 and bringing the app to the foreground, it moved to 2027-03-10 without the "expected" tag, and the reminders matched
  - Admin console access reviewed: on staging and on production, the only user with a role claim is one `reviewer` with one enrolled authenticator, listed with the Admin SDK. Production's functions refused a publish with no checklist, so the role is accepted there
  - Reference-list rollback rehearsed: on staging, a list was published (version 2), published again (version 3), rolled back to version 2 (kept as version 4), and a rollback to the current version was refused. Official dates were rolled back the same way (version 2 to version 3 holding version 1's content), and a bad rollback was refused
- Console fixes found by this rehearsal, each its own PR with its own evidence entry: a draft could drop shipped items from a never-published list (#139), buttons showed no sign of work and messages were out of view (#139), the sign-in ended before the publishing wait did (#140), and the wait was shortened from one hour to 15 minutes (#141)
- Not recorded: whether the scenarios also pass on Android. They were run on iOS only
- Not verified, and why: the staging data from E-19 was removed by the author (the published dates, their version in `config/app` and their history; the draft is deleted by the publish itself). Nothing was published to production, so production has no lists or official dates yet, and E-19 has not been run against production. The Phase 3 gates E-17, E-18, E-20 on Samsung and Xiaomi devices and the iOS 64-notification limit test are not covered by this entry and remain open
- Not built, and why: the remote push topic `official-dates-<country>` (on hold by the author: a new messaging package, a native build and push set-up); until it exists, a new official date reaches a phone the next time the app is opened or the daily background task runs
- Spec or docs updated: `docs/evidence/phase-1.md`

## Production backups checked, and the iOS App Check fix confirmed (23 December 2026)

- Spec items: 20.3 (D-31, backups and recovery), 12.1 (App Check on iOS), 11.x (deleting an account removes its Apple token)
- CI run: not applicable; this entry records checks made by the author on production, and changes no code
- Backups, checked with the three commands in `docs/firebase-setup.md` section 19 on 23 December 2026:
  - Point-in-time recovery is enabled with a retention of 7 days (`604800s`)
  - One backup schedule exists: daily, retention 35 days (`3024000s`), created 20 December 2026
  - Three backups, all `READY`, one a day from 20 December; the newest was taken at 18:55 UTC on 22 December (about 13 hours before the check) and expires 35 days after its snapshot, on 26 January 2027
- App Check on iOS (PR #120): the author created an Apple account in the new production TestFlight build and then deleted it. The function log said `app=VALID;auth=VALID`, `appleTokens/<uid>` appeared, and the deletion worked. This confirms the fix on a real phone
- Not verified, and why:
  - No restore has been run; the first restore drill (section 19, "Quarterly drill") is still to do, and with it the script that repeats deletions after a restore
  - Receipt photos in Cloud Storage are covered only by the 7-day soft delete, and accounts in Firebase Authentication are not in the backups
  - There is no alert for a missed backup, so the check must be repeated monthly; the next is due about 23 January 2027
  - Database delete protection (the optional command in section 19) was not checked
- Spec or docs updated: `docs/evidence/phase-1.md`

## Privacy policy: reminders and notifications

- Spec items: 14.1, 14.2, 14.4 (the policy matches the app), 11.2 (what notifications show), `docs/hosting.md` ("lines to add back when a feature ships")
- CI run: this PR's checks (`pnpm verify`)
- Tests: `firebase/test/hosting.test.ts` (the policy has the new section in its place among the headings; the section says reminders are scheduled on the phone, a notification never shows an amount, names appear only with "Show names in notifications", and the lock screen can be seen by others; the check that the policy describes no unbuilt feature now forbids analytics, usage counts and push messages, which are still not built)
- What the tests prove: the page contains these statements. They do not prove the statements are true of the app. I checked them against the notification code and the Profile settings as they are on `main`, and the test for the code is in the earlier notification PRs
- Mutation checks: not run; the checks are plain text matches
- Manual or device checks: pending, after the hosting deploy: open `https://muslimgive.app/privacy` and read the new section
- Not verified, and why: `hosting.test.ts` did not run here (the stand-in for Jest does not run it), so the regular expressions were run by hand with Node against the page. ESLint with typescript-eslint did not run
- Not changed: the store privacy answers. Reminders are local notifications, so nothing about them is collected, and no device token exists because remote push is not built. They must change when remote push ships (`docs/store-privacy-forms.md`, section 6)
- Still to do: review of the policy by a data-protection professional (spec 14), listed in `docs/hosting.md`
- Spec or docs updated: `docs/evidence/phase-1.md`, `docs/hosting.md` (the table of lines to add back), `docs/store-privacy-forms.md` (the introduction)

## Home page for muslimgive.app

- Spec items: 14.4 (the site), 14.1 and 14.2 (nothing on the page contradicts the privacy policy), 19.1; the support URL and marketing URL that an App Store listing needs
- CI run: this PR's checks (`pnpm verify`)
- Tests: `firebase/test/hosting.test.ts` (the home page: says the app is not in the stores yet and has no store button, form or sign-up; links to the policy, the deletion page and the support address; makes the promises the policy makes and none it does not, such as encryption claims, "free" or a zakat calculator; labels its drawn screens as examples; gives each picture a text alternative; links its own stylesheet, which exists). The existing page tests also run on it: language, title, shared stylesheet, nothing loaded from another site, no inline style, no script
- What the tests prove: the page's text and structure. They do not prove how it looks. I looked at it in headless Chrome at desktop width (1280 px) and phone width (390 px) before writing the tests
- Mutation checks: not run; the checks are plain text matches
- Manual or device checks: pending, after the hosting deploy: open `https://muslimgive.app` on a phone and a desktop browser, tick through the links, open each question in the list, and check the text reads true of the app
- Not verified, and why: `hosting.test.ts` did not run here (the stand-in for Jest does not run it), so its new checks were run by hand with Node against the page. ESLint with typescript-eslint did not run. The page was not checked with a screen reader or at the largest text size
- Claims to confirm against the build: the features listed are those on `main` (logging, receipts, Dashboard, Eid plan, budget, reminders, giving abroad, official Hijri dates). The three drawn screens are illustrations with example figures, not screenshots; the sample chips and figures are made up
- Not built, and why: store buttons (the app is not in the stores), a sign-up or contact form (it would collect data the policy does not describe), screenshots (none supplied; the author chose drawn screens), Malay (the author chose English only)
- Spec or docs updated: `docs/evidence/phase-1.md`

## Eid: a typed amount when adding someone (issue #146)

- Spec items: R-EID-04 (Add someone: name, relationship, group and amount), R-EID-07 (the packets already take a typed amount)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `apps/mobile/src/lib/eid-view.test.ts` (a typed amount is read in the plan's currency, with decimals where the currency has them, including a currency with none and one with three; an empty box, spaces, letters and too many decimals are 0, which the domain already refuses as `eid.amount_invalid`; a quick chip is highlighted only while its amount is what is typed, and not for 15, 7.50, an empty box or letters)
- What the tests prove: the two helpers the form now uses, `personAmountMinor` and `chipForAmount`. The refusal of a zero amount is the domain's existing rule and test. They do not prove the form: `EidPersonForm.tsx` is outside the coverage rules and has no component tests
- Mutation checks: not run; each branch of both helpers is asserted
- Manual or device checks: pending, on a phone (see the PR description). The point to see is a custom amount saved against a person, the chip highlight following the typing, and the error on an empty box
- Found by: the author, on the production TestFlight build; raised as issue #146
- Not verified, and why: ESLint with typescript-eslint, real Jest and Metro did not run here, and `EidPersonForm.tsx` was not type-checked against the real React Native types
- Deviation: none. The quick chips stay, now as shortcuts that fill the box
- Spec or docs updated: `docs/evidence/phase-1.md`

## App Store listing document

- Spec items: 14.4, 19.1 (store listing), `docs/ios-testflight.md` section 8; the App Store fields, age rating, App Privacy and App Review information for the first submission
- CI run: this PR's checks (`pnpm verify`)
- Tests: none. This is a document
- What the tests prove: not applicable. I checked each text field against Apple's limits with a script (name 11 of 30 characters, subtitle 28 of 30, promotional text 121 of 170, keywords 99 of 100 bytes, description 1481 of 4000, review notes 1043 of 4000 bytes) and checked the screenshot sizes against Apple's specification page, read on 24 December 2026
- Mutation checks: not applicable
- Manual or device checks: pending. The author reads every line against the build and removes any that the app does not do. The screenshots are still to be taken
- Not verified, and why: Apple's age-rating answer choices were not visible on the page I could read, so the table gives the answer I expect (none or no everywhere, so 4+) and asks the author to read each question. The privacy and listing wording has not been reviewed by a lawyer. The Finance secondary category is a judgement call
- Changed after review: the Budget screen is blocked from capture (the only protected screen), so its screenshot is replaced by a giving-abroad screen; a note on the optional header and search-results assets was added
- Spec or docs updated: `docs/app-store-listing.md` (new), `docs/evidence/phase-1.md`

## Receipt marker on entries, and a date picker on the Log form

- Spec items: R-LOG-04 (Latest entries, each with attach), R-RCP-04 (the tag on an entry with receipts), R-REC-11 (the 🔁 tag, which must stay), 10.1 and 15 (a platform date picker for the donation date, never after today)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `apps/mobile/src/lib/receipt-view.test.ts` (`entryTag`: no label for no receipts, 0 or an entry with no count; "📎 1 receipt" and "📎 3 receipts" written and spoken; the monthly label alone; the monthly label and receipts together) and `apps/mobile/src/lib/log-view.test.ts` (`pickerParts` and `pickedDate`: a date is split and put back, a leap day is kept, a day after today becomes today, an impossible date such as 30 February or month 13 becomes today, and an unreadable date starts from today)
- What the tests prove: the wording of the label, the joining of the two labels, and that a picked date can never be after today or invalid. They do not prove that the lists show the label or that the picker opens: `useReceiptCounts`, `DateButton`, `DonationForm`, `log.tsx` and `dashboard.tsx` are outside the coverage rules
- Mutation checks: not run; every branch of the new helpers is asserted
- Manual or device checks: pending, on a phone (see the PR description). The points to see are the 📎 label appearing on Log and Dashboard after a receipt is attached and going after it is removed, and the date picker on iOS and Android, with a future day not choosable
- Found by: the author, on the production TestFlight build; raised as issues #149 and #150
- Not verified, and why: ESLint with typescript-eslint, real Jest and Metro did not run here. The new screens and `DateButton.tsx` were not type-checked, because React Native, Expo and `@react-native-community/datetimepicker` are not installed in the working environment, so the calls to the picker were written from the library's documented API. The author's `pnpm verify` then type-checked them and ESLint rejected the picker's deprecated `onChange` (library version 9.2.1), so the code uses `onValueChange` instead. The lockfile was not updated here (no network), so the author commits it after `pnpm install`
- Not built, and why: the "Saving" mark on the tag while a receipt uploads (R-RCP-04). The tag now shows the count only
- Deviation: the arrows for the previous and next day stay beside the date as shortcuts, which the spec does not mention
- Spec or docs updated: `docs/evidence/phase-1.md`

## Restore runbook, the repeat-deletions script and the restore drill

- Spec items: 20.3 (backup and recovery, the quarterly restore drill, repeating deletions after a restore), 20.5 (runbooks), 13 (deletions must stay deleted), D-31, phase 5 gate (restore drill)
- CI run: this PR's checks (`pnpm verify`)
- Tests: `functions/src/restore-deletions.test.ts` (the ID hash is the first 16 characters of the SHA-256; the argument reader accepts both switches in any order and refuses a missing project or database, the live `(default)` database in both spellings, a flag with no value, a flag followed by a flag, and an unknown flag; the plan deletes only users with no account, has nothing to do when all have one, refuses an empty restore, refuses when no account is found, refuses above half gone unless told to go on and allows exactly half; the run reports hashed IDs only and never a raw ID, deletes nothing without `--apply`, deletes the right users with it, finds nothing the second time, counts a failure and goes on with the rest, looks accounts up 100 at a time, reports progress every 25, and changes nothing when it refuses)
- What the tests prove: the rules of the script, with fake ports: which users it picks, when it stops, that it is a dry run unless told otherwise, and that it prints only hashes. They do not prove the connection to Firebase: `repeat-deletions-cli.ts` (the reading of the restored `users` collection, the Auth lookup and the recursive delete) is outside the coverage rules and has not run against a real database
- Mutation checks: not run; every branch of the new module is asserted
- Manual or device checks: pending, by the author, as the first drill (`docs/runbooks/restore-and-drill.md`, "Quarterly drill"). The script must be run once on a real restored database, with at least one deleted account in it, before it is relied on. Nothing in the runbook's gcloud commands has been run: they were checked against `gcloud ... --help` for the flags, not against the project
- Not verified, and why: no network here, so `firebase-admin` was not installed and `repeat-deletions-cli.ts` and the one-line change in `index.ts` (the ID hash now comes from `restore-deletions.ts`, with the same formula) were not type-checked; ESLint and real Jest did not run. The claim that an export is imported over documents with the same ID without deleting the rest is from Google's documentation and has not been tried here
- Not built, and why: repeating the removal of single records a person deleted after the backup date (the script works on whole accounts; the runbook says so); a whole-database cutover (replacing `(default)`), which the first drill is to find out about before it is planned
- Spec or docs updated: new `docs/runbooks/restore-and-drill.md`; `docs/firebase-setup.md` section 19 (no longer says no script exists) and `docs/technical-spec.md` 20.3 (a pointer); `docs/evidence/phase-1.md`

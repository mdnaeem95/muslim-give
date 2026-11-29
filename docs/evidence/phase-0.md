# Phase 0: Foundations, evidence log

Gate (spec 21): CI green on both platforms; domain at 100% branch coverage; Hijri oracle test passing; a development build runs on one iPhone and one Android phone. Status: signed off, see "Sign-off".

## Gate checklist

- [x] CI green on both platforms. Read as: the CI checks (`verify`, `rules`, the Metro `bundle` job) are green, and EAS builds for iOS and Android succeed. There are no native build jobs in CI; the author accepted this reading at sign-off
- [x] Domain at 100% branch coverage (enforced by the Jest threshold; see PR #1 and PR #2)
- [x] Hijri oracle test passing (PR #2)
- [x] A build runs on one iPhone and one Android device. iPhone: the staging build runs on a real iPhone, including the Sentry test report (PR #32). Android: the staging build runs on the Android emulator (PR #25); the author has no physical Android phone, and accepted the emulator as the Android evidence at sign-off. Both are staging builds, not development-client builds
- [x] Domain rules: money, dates, Hijri, totals, budget, recurring, reminders, Friday, Eid, account prompt (PRs #1, #2, #4)
- [x] Design tokens with contrast checks (PR #5)
- [x] SQLite schema v1 with migrations, outbox, logger, Sentry, core components, Firebase projects, EAS set-up, fonts, the sync convergence property test (PRs #5 to #32)
- [x] Spec follow-ups: 6.1 layout, 12.3 and 12.4 outlines, 20.1 (PR #34); decisions D-10 and D-18 (PR #35, ADR 021)

## Sign-off

Phase 0 signed off on 2026-11-29 by the author, with the exceptions above (the CI reading, and the emulator as the Android evidence).

### Carried into Phase 1

- **Reference low-end Android:** the Phase 1 gate needs startup and Dashboard performance measured on a reference low-end Android device. An emulator does not give real performance numbers; a physical device (borrowed or bought) is needed before that gate.
- **Decisions the spec marks "needed by Phase 0" with no record in the repo:** D-01 (who owns the App Store and Play accounts), D-02 (budget, timeline and maintenance), D-24 (production domain) and D-25 (monthly cloud budget ceiling and alerts). Record each in section 22.4 when decided.
- **Traces:** Sentry performance traces stay off until a transaction scrubber exists (ADR 019).
- **Open evidence items:** the event carried no breadcrumbs, so the logger-to-Sentry breadcrumb path is unproved end to end; the release tag arrives as `0.1.0`, not `muslim-give@0.1.0` (PR #25 entry).
- **Sync tests (8.8):** the convergence property is covered (PR #30); kill-at-every-step fault injection, the real outbox against SQLite with the engine, and monthly giving on two offline devices wait for the sync engine, and are part of the Phase 1 gate.
- **Analytics (ADR 021):** not built; the first piece is the typed send function and its test.

## PR #1: monorepo scaffold, CI, money and civil dates

- Requirement or rule IDs: R-MON-1 to R-MON-5, R-DATE-1, R-DATE-2; spec 18.2 and 19.2 (tooling and pipeline)
- CI run: PR #1 checks, all green after the formatting and lint fixes
- Tests: 19 passed of 19 (2 suites), from the author's terminal run with the pinned dependencies
- Coverage: 100% statements, branches, functions and lines (terminal run, `pnpm test`)
- What the tests prove: money parses without floating point and rejects extra decimals; currencies never mix; the sanity bound applies per currency exponent; civil dates reject impossible dates; leap-year and month-end arithmetic; the 29 February anchor falls on 28 February in non-leap years
- Manual or device checks: none (no UI yet)
- Not verified, and why: the ISO 4217 exponent table is a default-2 rule plus known exceptions, not the CLDR-generated table the spec calls for (follow-up)
- Spec or docs updated: `docs/dependencies.md` records the TypeScript 5.9, Node 22 and pnpm 10 decisions

Issues found and fixed while closing the PR: TypeScript 7 broke ts-jest and typescript-eslint, so 5.9 is pinned in both the root and the domain package; Jest needs the VM modules flag for ESM; a formatter version mismatch reverted one file, which CI caught.

## PR #2: Umm al-Qura Hijri table with ICU oracle test

- Requirement or rule IDs: R-HIJ-01, R-HIJ-02, R-HIJ-04, R-HIJ-05, R-HIJ-06
- CI run: PR #2 checks, green after three lint fixes
- Tests: 35 passed of 35 in the domain package (19 existing, 15 unit tests, 1 oracle test), counted from the local run; CI enforces the 100% threshold and the job was green
- Coverage: 100% on the new module in the local run; the CI threshold would have failed the build otherwise
- What the tests prove: the table spans 1356 to 1500 AH; every one of about 52,000 days matches Node's full-ICU `islamic-umalqura` (ICU 78.3) and round-trips; dates outside the table return no Hijri date; the plus or minus one day adjustment looks up the shifted civil date; the nine special days and the 14-day look-ahead behave per spec
- Manual or device checks: none. The oracle compares against desktop Node ICU, not against Hermes on a phone, which is the point of the in-house table, but it is not yet run on a device.
- Not verified, and why: official month starts per country and the "expected" tag are not built (they need the reference-data model); behaviour on a real iPhone and Android phone is not yet tested
- Spec or docs updated: none needed

Issues found and fixed while closing the PR: three strict lint rules (`prefer-optional-chain`, `non-nullable-type-assertion-style`, `restrict-template-expressions`) were fixed after CI reported them. The local environment could not run ESLint, which is why they reached CI.

## PR #3: delivery evidence process

- Requirement or rule IDs: spec 18.3 and 18.5 (PR checklist, Definition of Done)
- CI run: PR #3 checks. The first run with the new "Test evidence" step is the proof that the summary and artifact work.
- Tests: no new tests; the existing 35 run under the new JSON reporter
- Coverage: unchanged
- What this proves: each CI run now records test and coverage numbers in the job summary and keeps the report for 90 days
- Manual or device checks: none
- Not verified, and why: the summary step has only been run on sample data locally; confirm it on the first CI run of this PR
- Spec or docs updated: the spec's Definition of Done (section 18.5) should gain "evidence entry added" in the Claude Doc and the repo snapshot; not done in this PR

## PR #4: totals, budget, monthly giving, reminders, Friday, Eid and account-prompt rules

- Requirement or rule IDs: R-TOT-01 to 04; R-BUD-02 to 06; R-REC-02, 03, 05, 07, 10; R-YR-02 to 05; R-FRI-02, 03; R-EID-01, 02, 03, 05, 07, 09; spec 9.2 (account prompt)
- CI run: PR #4 checks (the "Test evidence" job summary holds the authoritative numbers; copy them here at merge)
- Tests: 108 passed across the domain package, counted from the local run before CI
- Coverage: 100% statements, branches, functions and lines on every source file in the local run; the Jest threshold enforces it in CI
- What the tests prove: money totals never mix currencies; overseas is derived from the current home country; Eid Planner entries stay out of monthly budget spend; budget levels use exact integer maths at the 80%, 100% and over boundaries; monthly giving generates each due month once (running twice or after a sync adds nothing), clamps day 31 to short months, and treats 29 February correctly; reminders repeat on the Gregorian month-day with the 29 February rule and list the next 7 days soonest first; the Friday card and repeat gift follow the exclusions; the Eid plan adds up, reads "given" back from the log, and packet counters stop at the count; the account prompt asks at 5 entries, then at 15 entries or 14 days, then never, and defers behind a modal
- Manual or device checks: none (no UI yet)
- Not verified, and why: ESLint and the pinned Prettier were not run locally (no network installs here), so CI is the first lint run; six interpretations of ambiguous spec wording are listed in the PR description and await sign-off; Eid person and packet transactions and export belong with the data layer
- Spec or docs updated: none needed

## PR #5: design tokens with WCAG AA contrast checks

- Requirement or rule IDs: spec 6.5 (design system tokens, colour never the only signal, contrast test), 6.6 (touch targets, dynamic type limit), R-BUD-03 (meter colours)
- CI run: PR #5 checks (the "Test evidence" summary now lists both packages; copy the numbers here at merge)
- Tests: 46 passed in `packages/ui-tokens`, counted from the local run before CI
- Coverage: 100% on every source file in the local run
- What the tests prove: the light palette uses the prototype's exact hex values; light and dark define the same tokens; all 17 text pairings meet WCAG AA (4.5:1) in both modes (34 checks); the contrast maths matches the published 4.54:1 reference; the type scale, weights, spacing grid, square corners and touch targets match the spec
- Manual or device checks: none (no UI yet). Contrast is computed, not eyeballed, but real-device readability in sunlight is not yet checked.
- Not verified, and why: ESLint and the pinned Prettier were not run on this package locally; dark mode values are new (the prototype has none) and need a design review before dark mode is enabled; the package's test dependencies and lockfile need the author's `pnpm add` step
- Finding: the prototype's green text on its light-green tint is 3.95:1, below AA, so the `primaryText` token uses the dark green for text
- Spec or docs updated: none needed

## PR #6: shared vocabulary, relationship rules and input schemas

- Requirement or rule IDs: R-REL (relationship selectors, spouse hidden for single users, in-law labels), R-MON (integer minor units), R-REC-02, R-YR, R-EID-04 and R-EID-07 input validation, spec 7.5 (profile and prompt state), spec 10.1 (Log Donation validation)
- CI run: PR #6 checks (the "Test evidence" summary now lists three packages; copy the numbers here at merge)
- Tests: 35 passed in `packages/schema` plus new relationship tests in `packages/domain`, counted from the local run before CI
- Coverage: 100% statements, branches, functions and lines in `packages/schema` in the local run; the Jest threshold enforces it in CI
- What the tests prove: every cross-field donation rule is rejected with a stable error code (mosque and charity names, relationship only for individuals, side and line only where they apply, spouse options hidden for single or unset users, Others-only free text, on-behalf name rules); dates cannot be in the future; amounts are positive integers; unknown fields are rejected; monthly giving allows days 1 to 31 and no future start month; Eid people exclude Stranger; packet counts stay between 0 and 999
- Manual or device checks: none (no UI yet)
- Not verified, and why: the schemas were run here against zod 3.25's `zod/v4` build, not the pinned zod 4 release, and ESLint and the pinned Prettier were not run locally, so CI is the first real run; the package's dependencies and lockfile need the author's `pnpm add` step
- Spec or docs updated: none needed

## PR #7: local database schema v1 (`packages/local-db`)

- Requirement or rule IDs: spec 7.1 (money), 7.2 (dates), 7.3 (deterministic IDs, singletons), 7.4 (stable codes), 7.5 (SQLite schema and indexes), 8.2 (outbox columns), R-REC-02, R-EID-04, R-EID-07, R-REL
- CI run: PR #7 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 24, counted from the local run before CI
- Coverage: the Jest threshold enforces 100% in CI; not measured locally for this package
- What the tests prove: the migrations create exactly the tables the Drizzle schema defines; the database refuses what the domain refuses (non-positive amounts, lower-case or wrong-length currency and country codes, malformed dates, missing mosque or charity names, relationship fields on non-individuals, free text on the wrong occasion or on-behalf value, day of month outside 1 to 31, Friday prayer in monthly giving, Stranger in the Eid Planner, packet counts outside 0 to 999); one monthly-giving gift per rule per month; one Eid plan per year; singleton tables hold only their fixed ID; foreign keys are enforced; every code in the domain vocabulary is accepted, and a display label is refused
- Manual or device checks: none. Tests run on Node's SQLite, not on `expo-sqlite` on a phone.
- Not verified, and why: the migration SQL had to be generated by the author (`drizzle-kit` could not be installed here); the tests were first run against SQL emitted by a local stand-in for Drizzle, so CI on the real generated SQL is the first genuine run. Migration from an older schema version, the migration runner with its backup and restore, and `expo-sqlite` behaviour are not built yet.
- Spec or docs updated: ADR 010 added; spec 6.1 should show `packages/local-db` (not done in this PR)

## PR #9: hybrid logical clock and identifiers

- Requirement or rule IDs: spec 7.2 (HLC format), 7.3 (UUIDv7, deterministic IDs, singletons), 8.3 and 8.4 (HLC comparison and the apply rule), 8.8 (clock skew, convergence)
- CI run: PR #9 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 25 new, counted from the local run before CI
- Coverage: 100% statements, branches, functions and lines on the new files in the local run; the Jest threshold enforces it in CI
- What the tests prove: HLC text is fixed width, so text order is time order, with a stable tie-break by device; a stamp made after a local change or after receiving a remote one is always greater than both, including when the wall clock goes backwards, when one device is 3 days fast, and when the counter runs out; two simulated devices that receive the same changes in opposite orders end with identical records (200 seeded runs each); UUIDv7 values have the right version and variant bits and sort by time; monthly giving gets the same donation ID on every device; singleton IDs match the database constraints
- Manual or device checks: none
- Not verified, and why: ESLint was not run locally (no `typescript-eslint` in the sandbox); the simulations are seeded loops, not the 10,000-run `fast-check` property test in spec 8.8, which belongs with the sync engine; secure random bytes and the clock come from the app and are not built yet
- Spec or docs updated: none needed

## PR #10: the outbox

- Requirement or rule IDs: spec 8.2 (outbox, coalescing, same-transaction writes), 8.3 (batch size 400, backoff 2 s to 15 min with jitter, permanent errors never block other rows), 8.7 (sign-out needs an empty outbox)
- CI run: PR #10 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 23 new in `packages/local-db` (outbox), 6 new in `packages/domain` (backoff, instant arithmetic), counted from the local run before CI
- Coverage: 100% on the new files in the local run; the Jest threshold enforces it in CI
- What the tests prove: ten edits to one record leave one queued row; a record change and its outbox row commit or roll back together, including when nested inside a larger transaction; a row replaced by a newer edit while its older version is uploading is not removed by the old acknowledgement; retries wait 2, 4, 8 s and so on, never more than 15 minutes, with jitter between half and all of each delay; a backed-off row is hidden until due; a parked row stays in the outbox, is never offered again, and does not stop other rows; a corrupt database row raises an error instead of being guessed at
- Manual or device checks: none. Tests run on Node's SQLite, not `expo-sqlite`.
- Not verified, and why: the app's `expo-sqlite` adapter for `SqlExecutor` is not built, and its transaction and savepoint behaviour must be checked on a device; ESLint was not run locally
- Note: permanent failures are parked with a far-future retry time (`PARKED_UNTIL`) instead of a new column, so no migration is needed. If a separate flag is preferred, it is a one-column migration.
- Spec or docs updated: none needed

## PR #11: reconcile and the pull apply rule

- Requirement or rule IDs: spec 8.6 (the five reconcile invariants), 8.4 (apply rule, 60-second overlap), 8.8 (sync tests)
- CI run: PR #11 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 19 new in `packages/domain`, counted from the local run before CI
- Coverage: 100% on the new files in the local run; the Jest threshold enforces it in CI
- What the tests prove: each of the five invariants produces exactly its fix and nothing for consistent data (Eid person with a deleted donation shows as not given; a gift whose Eid person was deleted keeps the gift and loses the link; a logged occurrence with no live donation becomes declined; a live monthly-giving donation without an occurrence gets one, including reviving a deleted one under the same ID; a receipt of a deleted donation is deleted); fixes come out in a stable order; across 300 seeded random inconsistent snapshots, applying the fixes leaves nothing more to fix; a pulled page applies only newer or unknown records, breaks same-time ties by device, skips documents with an invalid timestamp without stopping, and is harmless to plan twice; the pull window re-reads 60 seconds before the cursor
- Manual or device checks: none
- Not verified, and why: ESLint was not run locally; the data layer that applies the fixes and the pulled documents (and writes them through the outbox rules) is not built yet, so the property test uses a stand-in `applyFixes` that lives in the test file
- Spec or docs updated: none needed

## PR #12: redacting logger and Sentry scrubber (`packages/observability`)

- Requirement or rule IDs: spec 18.1 (logging only through the redacting logger), 20.1 (Sentry allow-list, "a unit test asserts no event carries a field outside the allow-list"), threat T8 (personal data in logs and crash reports)
- CI run: PR #12 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 25 in `packages/observability`, counted from the local run before CI
- Coverage: 100% statements, branches, functions and lines in the local run; the Jest threshold enforces it in CI
- What the tests prove: log fields not on the allow-list (amounts, names, notes, emails, income, receipt names, record IDs, even `constructor`) are dropped and counted, and their names and values appear nowhere in the output; allowed fields with wrong values (free text, unknown provider, out-of-range numbers) are dropped too; an event name that is not a stable code is replaced; an error is logged by its code only, never its message; the Sentry scrubber removes message, user, request, extra, local variables, source lines, free-text exception values, free-text breadcrumb messages and unrecognised context fields, and every key left in a deliberately hostile event is on the allow-list; ten strings standing in for personal data (amount, name, mosque, email, note, receipt name, record ID, IP address, URL) do not appear anywhere in the scrubbed event
- Manual or device checks: none. Sentry itself is not wired in; the scrubber is tested on plain objects shaped like Sentry events, not on events from the real SDK.
- Not verified, and why: ESLint was not run locally; the real Sentry event shape may carry fields this allow-list drops, which is the safe direction, but the first device build should be checked to confirm crash reports still contain a usable stack trace and release; product analytics are not built because decision D-18 is open
- Spec or docs updated: ADR 011 added; spec 6.1 should show `packages/observability` (not done in this PR)

## PR #13: Expo app shell (`apps/mobile`)

- Requirement or rule IDs: spec 6.2 (clock provider, no component reads the system clock), 6.3 (error boundary per tab), 6.4 (five tabs in order, Dashboard default route, unknown links open the Dashboard), 6.6 (dynamic type limit, accessibility labels), 6.7 (no string literals in components, `en-SG` date format), 18.1 (logging only through the logger), 19.1 (three app IDs by `APP_ENV`), ADR 012
- CI run: PR #13 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 11 in `apps/mobile/src/lib`, counted from the local run before CI
- Coverage: the Jest threshold enforces 100% on `src/lib` in CI; screens, providers and the error boundary are not covered by unit tests yet
- What the tests prove: the clock turns the device day into a civil date and follows midnight; dates format as "5 Mar 2027" without `Intl`; Hijri dates show the Malay month names; the translator fills placeholders, keeps unfilled ones visible and shows the key for a missing one
- Manual or device checks: none done by the author of this PR. To run: `pnpm --filter @muslim-give/mobile bundle:check`, then a development build on one iPhone and one Android phone, and confirm the five tabs, the Dashboard showing today's Gregorian and Hijri date, and the accessibility labels with VoiceOver and TalkBack.
- Not verified, and why: nothing here was run through Metro, a simulator or a phone (no network installs in the sandbox), so the Metro `.js` resolution, Expo Router wiring and the tab layout are untested; ESLint was not run locally; app icon, splash and Noto Sans are not bundled; component tests are not set up
- Spec or docs updated: ADR 012 added; spec 6.4 (native tabs) and 6.1 (`packages/observability`, `packages/local-db`) should be updated in the Doc

## PR #14: database wiring and the migration runner

- Requirement or rule IDs: spec 7.7 (migrations run before the first screen, backup first, restore on failure, newer database refused), 6.3 (expected failures are values), 18.1 (only codes logged), ADR 013
- CI run: PR #14 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 12 new in `packages/local-db` (runner and generated module), 5 new in `apps/mobile/src/lib` (executor), counted from the local run before CI
- Coverage: 100% on the new files in the local run; the Jest threshold enforces it in CI
- What the tests prove: a fresh database gets every migration and no backup; a second run does nothing; an upgrade backs up at the current version and applies only the pending ones; a failing migration rolls back everything from that run (including earlier migrations in the same run) and restores the backup; a failed backup leaves the database untouched; a failed restore is reported as its own error; a database from a newer app and a history that does not match are refused untouched; the real checked-in migrations build the same schema through the runner as through plain execution; the generated module equals the SQL files; the executor uses BEGIN/COMMIT at the top level and savepoints inside, and an inner failure does not stop the outer transaction
- Bug caught by the tests: a database from a newer app was first reported as a history mismatch; the prefix check now compares only the overlap
- Manual or device checks: none done by the author of this PR. To run: build on a phone, confirm the app opens and the "Opening your records" text is brief; then add a throwaway migration that fails, confirm the app shows the failure screen and a relaunch with the migration removed still opens with the data intact; downgrade check: run a build with fewer migrations and confirm "Please update the app"
- Not verified, and why: `expo-sqlite` calls (`openDatabaseAsync`, `backupDatabaseSync`, `deleteDatabaseAsync`, `getAllSync`) and the provider were not run (no network installs, no device); restoring through the backup API on a real device is untested; ESLint was not run locally
- Spec or docs updated: ADR 013 added; spec 7.7 should say the runner is ours and not Drizzle's migrator

## PR #15: tab icons, no top bar, safe-area screen

- Requirement or rule IDs: spec 6.4 (five tabs), 6.6 (text scales to 200% without loss), ADR 014
- CI run: PR #15 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 3 new in `apps/mobile/src/lib` (tab definitions), counted from the local run before CI
- Coverage: the Jest threshold enforces 100% on `src/lib` in CI
- What the tests prove: the five tabs are in the specified order; every tab has label and accessibility copy in the catalog; each tab has a distinct icon on iOS and on Android
- Evidence from the simulator, before this PR: at the largest system text size the top bar title was clipped ("Profile" cut off at the top), the tab icons were placeholder shapes, and dark mode did not apply because the app is locked to light. The first two are what this PR fixes.
- Manual or device checks: author's check on the simulator. Open each of the five tabs at the default and at the largest text size (`xcrun simctl ui booted content_size accessibility-extra-extra-extra-large`) and confirm: five different icons, no cut-off heading, content clear of the status bar and the notch. Repeat on Android.
- Not verified, and why: the `expo-symbols` types and names (SF Symbol and Material Symbol names are checked by `tsc` only on the author's machine), and nothing was run in a simulator or on Android; ESLint was not run locally
- Spec or docs updated: ADR 014 added

## PR #16: shared UI components, batch 1

- Requirement or rule IDs: spec 6.5 (components, colour never the only signal, contrast pairs), 6.6 (spoken labels, 200% text, touch targets, radio-group semantics), ADR 015
- CI run: PR #16 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 8 new in `apps/mobile/src/lib` (alert levels, spoken labels), plus 2 new contrast cases (one new text pair, light and dark), counted from the local run before CI
- Coverage: the Jest threshold enforces 100% on `src/lib` in CI
- What the tests prove: the three alert levels each have a different icon on each platform and a different spoken prefix; each alert's text and background colours are a pair the contrast test checks, and exist in both palettes; a row's spoken label joins its parts and skips empty ones; the new neutral tag pair meets 4.5:1 in light and dark
- Simulator results (author's screenshots, default and largest text size): cards, tags, alerts, list rows, chips and segments all render; at the largest size the long title and the card text wrap, `S$1,250` stays whole, segment labels wrap onto two lines without clipping, and the chip row wraps onto three lines. Two defects were found and fixed in this PR: content scrolled under the clock with no cover over the status bar, and a double rule under the last list row in a card; the gallery page's last control also sat under the home indicator. The dev link in Profile ignored the 200% cap and the colours, and was restyled.
- Still to check: VoiceOver and Android.
- Original manual check list: Open Profile, then "Component gallery (development only)". At the default text size, confirm each component looks right. Then set the largest size (`xcrun simctl ui booted content_size accessibility-extra-extra-extra-large`) and confirm the long label wraps, the amount stays whole, and nothing is cut off. With VoiceOver, confirm the chips read as "10 Singapore dollars, selected, radio button" and an alert starts with its level.
- Not verified, and why: no component was rendered (the sandbox has no React Native types or simulator), so layout, `expo-symbols` icon names and the accessibility behaviour are unconfirmed until your typecheck and device run; ESLint was not run locally
- Spec or docs updated: ADR 015 added

## PR #17: shared UI components, batch 2a (KPI, Meter, Toast, ConfirmButton, charts)

- Requirement or rule IDs: spec 6.5 (components, colour never the only signal), 6.6 (toasts announced and also in context, chart text alternative and "View as list", Reduce Motion), R-BUD-02 and R-BUD-03 (meter levels and colours), ADR 016
- CI run: PR #17 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 22 new in `apps/mobile/src/lib` (meter 11, toast 5, chart 6) and 2 new contrast cases (default toast pair, light and dark), counted from the local run before CI
- Coverage: the Jest threshold enforces 100% on `src/lib` in CI
- What the tests prove: the meter keeps its two segments inside the bar and never past 100% together, shows green for ok and done, amber for near, and splits an over-budget bar into the budget share and the excess; it gives no percentage when there is no budget and survives invalid numbers; each level has its own spoken label and every coloured level has an icon; a toast stays four seconds, longer for longer messages, and never more than ten; every toast colour pair is one the contrast test checks; chart sizes are relative to the largest row, shares are rounded and sum from the total, and empty, all-zero, negative and invalid data draw nothing and divide by nothing
- Manual or device checks: author's check on the simulator. Open Profile, then the component gallery. Check the KPI cards, the five meters (percentage and icon beside each, over-budget bar split green and red), the three toasts (each one announced, dismissed by tapping, gone after a few seconds), the delete confirmation (native dialog, Cancel and Delete both work), the bar chart with its long label, and the column chart with November highlighted. Repeat at the largest text size, and with VoiceOver confirm a bar reads "label, value, share" and "View as list" shows the same figures.
- Simulator results (author's screenshots, default and largest text size): all components render. The three toasts appear below the status bar, wrap onto two lines and fade by themselves; the native delete dialog shows Cancel and Delete; "View as list" swaps each chart for rows and the button becomes "View as chart". At the largest size the meter status wraps beside its icon, a long bar label wraps onto four lines with the amount beside it, and the month letters stay readable. CI was green. Found: the toast trigger buttons had different widths (fixed in PR #18).
- Still to check: VoiceOver and Android.
- Spec or docs updated: ADR 016 added; spec 5.2 names `react-native-svg` for charts, which this batch does not use (see ADR 016)

## PR #18: money input and country picker (UI batch 2b)

- Requirement or rule IDs: spec 6.5 (MoneyInput, searchable country picker), 6.6 (spoken labels, 200% text, touch targets), 6.7 (symbol map), 10.1 (country search, currency filled from the country), R-CTY-01, R-CTY-04, R-MON-2, R-MON-3, ADR 017
- CI run: PR #18 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 19 new in `packages/domain` (countries) and 13 new in `apps/mobile/src/lib` (amount input), plus 4 new contrast cases (two new text pairs, light and dark), counted from the local run before CI
- Coverage: the Jest threshold enforces 100% in CI; locally every branch of the new files is covered
- What the tests prove: there are 248 countries, each once, with a two-letter code and a three-letter currency; every default currency has a spoken name and none is spare; the currency fills from the country for ten sample countries; the Common group is the twelve in the spec, in order; search ignores case, accents and spaces, puts names starting with the text before names containing it, and finds nothing for text that matches nothing; every country name folds to plain letters; the home country is left out of every list (R-CTY-04); an empty search shows Common then the rest; an amount keeps two decimals for SGD, three for KWD and none for JPY and cuts extra decimals without rounding (R-MON-2); letters, signs and symbols are dropped; commas, Arabic decimal marks and Arabic-Indic or Persian digits are turned into plain ones; leading zeros go; at most 11 whole digits are kept; whatever it returns is accepted by the money parser (R-MON-3); the two new text colour pairs meet 4.5:1
- Manual or device checks: author's check on the simulator. Open Profile, then the component gallery, and scroll to "Money input". Switch the currency chips and type `12.345` (SGD stops at two decimals, KWD at three, JPY ignores the point); paste or type letters and a second point; confirm the prefix is `S$`, `JPY`, `KWD`, `SAR`. The second amount box shows "Enter an amount" while empty and clears it once you type. Under "Country picker", open the first field: Common appears first, Singapore is absent, Malaysia is ticked; type `cote`, `turk`, `ma` and `zzz`; pick a country and confirm the sheet closes and the field updates; open it again and close with "Close". Repeat at the largest text size, and with VoiceOver confirm the field reads "Country, Malaysia, button" and each row "Name, currency name".
- Not verified, and why: nothing was rendered or typechecked against React Native (no types or simulator here), so layout, the modal sheet, the `SectionList` generic types and the icon names are unconfirmed until your typecheck and device run; the Android sheet (status bar and safe area inside a modal) is untested; ESLint was not run locally; the default currencies were compiled by hand and not compared with CLDR's data file
- Spec or docs updated: ADR 017 added

## PR #19: Firebase configuration, security rules and rules tests

- Requirement or rule IDs: spec 12.1 (projects and regions), 12.3 (Firestore rules), 12.4 (Storage rules), 17 (rules tests), 19.1 (environments), threats T1 and T2, ADR 018
- CI run: PR #19 checks (copy the numbers from the "Test evidence" summary at merge). The emulator tests run in the separate `rules` job.
- Tests: 20 in `firebase/test/drift.test.ts` (run by `pnpm test`, no emulator) and the data-driven emulator suites in `firestore.rules.test.ts` and `storage.rules.test.ts` (299 tests in all, run by `pnpm test:rules`); the emulator suites could not be run where this PR was written, and the author's first run found two Storage failures (a race between the two suites, and an emulator that checks every upload as a create), fixed before merge
- Coverage: not measured for rules yet (see ADR 018); the data-driven tests exercise every collection, every sync column and every field check
- What the tests prove: every code list in the rules equals the domain's list; the rules are balanced and call only functions they define; no client delete and no blanket write exists, and only `reference`, `officialDates` and `config` are readable without sign-in. With the emulator: for each of the eleven synced paths, the owner can create a valid record and read, list and update it, while another user and a signed-out visitor can do none of those; nobody can delete; an extra field, a wrong id, a missing sync column and a made-up server time are refused; each invalid value (amounts, currency and country codes, dates, enums, text lengths) is refused and each boundary value is accepted; an older or equal clock loses and a newer one wins; a tombstone is accepted as a newer write; unknown paths and `adminAudit` are denied; receipts accept only the listed file types up to exactly 10 MB, only for the owner, never updated (checked through a metadata change, because the Storage emulator cannot refuse an overwrite; see ADR 018), and are deleted only by the owner
- Manual or device checks: author's steps in `docs/firebase-setup.md`: install Java 21, run `pnpm install`, `pnpm test`, `pnpm test:rules`, then create the three projects in Singapore and deploy the rules to dev. Confirm the console shows asia-southeast1 for Firestore and Storage.
- Done by the author after merge (2026-11-29): `muslimgive-dev` and `muslimgive-staging` were created, Firestore and Storage in both are in asia-southeast1 (author-confirmed in the console), and the rules and indexes were deployed to both by hand with the compiler accepting them. `muslimgive-prod` is not set up yet: the database and Storage are created in the console only, and rules reach it from CI alone (spec 12.1).
- Not verified, and why: the rules were never loaded by the Firebase emulator or compiler in the sandbox (no network and no `firebase-tools`); the emulator and compiler accepted them on the author's machine. ESLint was not run in the sandbox, and it found three problems in the test helper across three rounds. Not yet checked: the manual overwrite test on a deployed project (ADR 018), the prod project's region, and the emulator coverage report for rule functions
- Spec or docs updated: ADR 018 and `docs/firebase-setup.md` added; `docs/dependencies.md` has the new dev dependencies; spec 12.3 and 12.4 outlines should be updated to the stricter rules

## PR #22: Crash reporting wiring and EAS development profile

- Requirement or rule IDs: spec 18.1 (logger), 19 (EAS builds), 20.1 (Sentry, allow-list scrubbing), threat T8, ADR 019
- CI run: PR #22 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 11 new in `apps/mobile/src/lib/crash-reporting.test.ts`, counted from the sandbox run before CI
- Coverage: the Jest threshold enforces 100% on `src/lib` in CI
- What the tests prove: a missing, malformed, non-https or multi-line DSN turns reporting off; the options keep personal data, screenshots, the view hierarchy and traces off and cap breadcrumbs at 50; the environment and release are named, with a safe fallback for bad values; every event passes through the allow-list scrubber and a free-text message and a user email do not survive it; each log level maps to a breadcrumb level and errors use the error category; a breadcrumb carries only the event code and the redacted fields, text typed by a person never reaches it even through the logger, and the breadcrumb survives the scrubber; sinks are called in order
- Manual or device checks: author's steps in `docs/eas-sentry-setup.md`: install the two packages, create the Expo project and the Sentry project, run both development builds, and confirm `pnpm verify` is green
- Not verified, and why: `src/observability/sentry.ts` and the Sentry and `expo-dev-client` packages could not be installed in the sandbox (no network), so that file was not typechecked or linted against the real types; no real event has reached Sentry, so the scrubber is untested against a real SDK event; the EAS profile has not been built; transactions are not scrubbed, so traces are off (ADR 019). Lint rules most likely to fire in `sentry.ts`: `no-unsafe-assignment` and `no-unsafe-member-access` on the `Constants.expoConfig?.extra` read, and `no-unnecessary-condition`.
- Spec or docs updated: ADR 019 and `docs/eas-sentry-setup.md` added; `docs/dependencies.md` has the new row; spec 20.1 should say traces start at 0% until a transaction scrubber exists

## PR #23: Link the EAS project

- Requirement or rule IDs: spec 19 (EAS builds), ADR 019
- CI run: PR #23 checks
- Tests: none new; configuration only. The existing typecheck covers `app.config.ts`
- Coverage: unchanged
- What the tests prove: the config still typechecks with `owner` and `extra.eas.projectId`
- Manual or device checks: the author created the Expo project `@naeemsani/muslim-give` with `eas init` (2026-11-29), which cannot write to a dynamic config, so the ID was added by hand. Still to do: the first two builds in `docs/eas-sentry-setup.md` step 4
- Not verified, and why: no EAS build has run yet, so the project link is unproven until the first build
- Spec or docs updated: none

## PR #24: Source-map upload for staging and production builds

- Requirement or rule IDs: spec 19.2 (source maps to Sentry), 20.1, ADR 019
- CI run: PR #24 checks
- Tests: none new; `app.config.ts` is configuration and is not covered by Jest. The existing typecheck and lint cover it
- Coverage: unchanged
- What the tests prove: the config still typechecks and lints
- Manual or device checks: author's steps in `docs/eas-sentry-setup.md` step 3: store `SENTRY_AUTH_TOKEN` and the DSN as EAS variables, then build the `staging` profile and confirm in Sentry that a test error shows a readable stack trace and no personal data
- Not verified, and why: `app.config.ts` was not typechecked against Expo's real types in the sandbox (the package is not installed there); the plugin has never run, so whether the build needs more plugin options is unproven; the token gate means local builds skip the plugin, so local builds do not test it
- Spec or docs updated: ADR 019 consequences and `docs/eas-sentry-setup.md` updated

## PR #25: Test crash report button for staging builds

- Requirement or rule IDs: spec 20.1 (crash reports, scrubbing), threat T8, ADR 019
- CI run: PR #25 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 2 new in `apps/mobile/src/lib/crash-reporting.test.ts` (13 in the file), counted from the sandbox run before CI
- Coverage: the Jest threshold enforces 100% on `src/lib` in CI
- What the tests prove: the button is offered in staging builds only (not development, production, a differently cased name or a wrong type); the report's message is a stable code that the scrubber keeps
- Manual or device checks: author builds the `staging` profile for Android (`npx eas-cli build --profile staging --platform android`), installs it, opens Profile, taps "Send a test crash report (staging only)", and sees the toast "Test report sent". In Sentry (organisation `naeem-th`, project `muslim-give`) the event `diagnostics.test_report` appears with environment `staging`, a readable stack trace with file names and lines (source maps), the app version, OS and device model, and no user, IP address, message text or request data
- Not verified, and why: the Profile screen, `sentry.ts` and the button were not typechecked or linted against the real React Native and Sentry types in the sandbox; no event has reached Sentry yet, so the scrubber has not met a real SDK event; source-map upload has not run
- Result (device check, Android emulator, staging build): the event `diagnostics.test_report` reached Sentry with environment `staging`, version 0.1.0, OS and device model, and the message exactly as the fixed code. Its contexts were User (geography only), Device, Operating System, App and Trace Details: no request, extra data, user ID or email. The stack trace was minified in this first build (see PR #28)
- Still open: the event carried no breadcrumbs, so the logger-to-Sentry breadcrumb path has not been proved end to end (the test-report button writes no log line first). The release tag arrives as `0.1.0` with dist `1`, not the `muslim-give@0.1.0` that `crash-reporting.ts` sets; the cause is not found and nothing depends on it now that debug IDs match the source maps
- Spec or docs updated: none

## PR #26: Declare babel-preset-expo and bundle the release JavaScript in CI

- Requirement or rule IDs: spec 19.2 (pipelines), 18.4 (dependencies), ADR 019
- CI run: PR #26 checks, including the new `bundle` job
- Tests: none new; the new `bundle` CI job runs `expo export` for iOS and Android with `APP_ENV=staging` on a clean install
- Coverage: unchanged
- What the tests prove: the app's JavaScript bundles for release on a clean machine. This was never checked before, and the first EAS `staging` build failed because of it
- Finding: the EAS log shows the real cause above Metro's `transformFile` error: `Failed to construct transformer: Cannot find module 'babel-preset-expo'`. `apps/mobile/babel.config.js` names that preset, but `apps/mobile/package.json` never declared it. pnpm links only declared packages, so the preset resolved on the author's Mac (an older install left a copy in reach) and not on a clean EAS machine. It is not the Sentry plugin and not the two Metro versions. `expo-font`, a peer dependency of `expo-symbols` that `expo-doctor` reported missing, had the same gap and is declared too
- Manual or device checks: author adds the two dependencies at the versions already in the lockfile (commands in the PR), runs `pnpm verify`, then `npx eas-cli build --profile staging --platform android`, installs it and sends the test report from Profile
- Not verified, and why: the fix has not been built on EAS yet. The new `bundle` job passed on `main` before the dependencies were declared, so a clean `expo export` does not reproduce the EAS failure (EAS bundles through Gradle's `export:embed`, which resolves the preset from a different place). The `bundle` job therefore catches some bundling problems but not this one, and only an EAS build proves the fix
- Result: the staging build passed after PR #27 declared the preset in the app's own `package.json`, and the app installed and opened
- Spec or docs updated: `docs/dependencies.md` has the two new rows

## PR #28: Readable stack traces in Sentry

- Requirement or rule IDs: spec 20.1 (stack traces, scrubbing), threat T8, ADR 019
- CI run: PR #28 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 2 new and 1 extended in `packages/observability/src/scrub.test.ts` (the allow-list test now names `debug_meta`, `images`, `code_file` and `debug_id`), counted from the sandbox run before CI
- Coverage: the Jest threshold enforces 100% in CI
- What the tests prove: a source-map debug image passes the scrubber with its bundle name and UUID only, in either letter case; extra fields on the image or on `debug_meta` do not pass; images of another type, with a URL or an email as the bundle or ID, with a missing part, or that are not objects are dropped
- Finding: the first working staging build delivered the test event with minified frames (`app:///index.android.bundle:1:1379830 in sendTestReport`) and Sentry offering "Unminify Code". Two causes: the Sentry Metro serializer was missing, so the bundle had no debug IDs and the release name did not match the upload; and the scrubber would have removed `debug_meta`
- Manual or device checks: author builds `staging` for Android again, taps the test report, and checks that the frames show file names and lines from the source (for example `sentry.ts` and `profile.tsx`), no longer `index.android.bundle`; also checks the event has no user, IP address, request or extra data
- Not verified, and why: `metro.config.js` was not run against the real `@sentry/react-native/metro` in the sandbox; whether the upload and the debug IDs match end to end is proved only by the next EAS build; breadcrumbs and the release-name difference stay open (see PR #25)
- Result (device check, second staging build): the stack trace is readable. The top frames are `apps/mobile/src/observability/sentry.ts:43:36 in sendTestReport` and `apps/mobile/app/(tabs)/profile.tsx:22:33 in Pressable.props.onPress`, with source lines shown, and Sentry groups the event on those in-app frames. The scrubber passes the debug IDs
- Privacy findings: with "Prevent Storing of IP Addresses" on, the User card still shows geography (Singapore). The IP is not stored and the app sends no user data, but Sentry derives a country and city itself, so the privacy policy must name this. Sentry also holds the source lines shown in the trace (from the uploaded source maps); the repository is private
- Spec or docs updated: ADR 019 decision 7; `docs/eas-sentry-setup.md` (IP setting, pre-build checks)

## PR #30: Sync convergence property test

- Requirement or rule IDs: spec 8.8 (first bullet: two devices, random interleaved edits, deletes and offline periods, 10,000 runs, identical databases and no live record lost; third bullet: one device 3 days fast), 8.3 (stale writes rejected), 8.4 (apply rule, 60-second pull window), 17 (10,000 runs in CI, 100 locally)
- CI run: PR #30 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 3 properties in `packages/domain/src/sync/convergence.test.ts`, each generating up to 80 operations per run: edit, delete, sync, go offline or online, advance time. Faults generated: a lost acknowledgement, a failed push, a server timestamp that trails by up to 59 seconds, and a second device whose clock is 3 days fast, 3 days slow or right
- Coverage: unchanged (a test file only); the Jest threshold still applies
- What the tests prove: after both devices sync, they hold identical records, equal to the write with the greatest `_hlc` for every record; a record last edited (not deleted) is present on both with the right amount; every write has its own timestamp and nothing is left queued; a change made after seeing a record always beats it, and a record on a device never moves to an older version, even briefly, whatever the clocks say
- Checked by breaking it: in a local run, five deliberate breaks were each caught within the first 20 runs: a pulled change not advancing the clock, no 60-second overlap on the pull window, the apply rule always overwriting, the clock counter not advancing, the server accepting stale writes. A first version of the test missed the broken apply rule (every sync pushed before it pulled, so a pull never met a newer local change); the failed-push fault and the never-older check were added because of it
- Manual or device checks: none
- Not verified, and why: `fast-check` could not be installed here, so the test was run locally against a small seeded stand-in (no shrinking), 10,000 runs on three seeds and 3,000 per break. The first CI run is the first with the real library; ESLint and the real `fast-check` types were not run. This tests the pure rules inside a model of the outbox, server and devices, not the sync engine, which is not built. The real outbox (SQLite), Firestore security rules, kill-at-every-step fault injection (8.8 second bullet) and monthly giving on two offline devices (8.8 fourth bullet) are not covered here
- Spec or docs updated: `turbo.json` passes `PROPERTY_RUNS`; `ci.yml` sets it to 10,000 for the verify job

## PR #31: Silence the expo-doctor TypeScript mismatch

- Requirement or rule IDs: spec 18.4 (dependencies), ADR 019
- CI run: PR #31 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: none; configuration only
- What it does: `expo.install.exclude` in `apps/mobile/package.json` tells `expo install` and `expo-doctor` to leave `typescript` alone. TypeScript is pinned to 5.9 on purpose (`docs/dependencies.md`: `ts-jest` and `typescript-eslint` do not support 7.x yet), and the SDK's expected version made `expo-doctor` warn every time
- Manual or device checks: author runs `cd apps/mobile && npx expo-doctor` and sees no TypeScript version warning
- Not verified, and why: `expo-doctor` needs the network and the installed packages, so it was not run in the sandbox
- Spec or docs updated: none

## PR #32: Bundled Noto Sans and the currency picker

- Requirement or rule IDs: spec 6.5 (Noto Sans 400/500/600/700, bundled; SearchableCountryPicker), 6.6 (text size), 10.1 (currency filled from the country, changeable, "Common currencies first"), R-CTY-01, ADR 020
- CI run: PR #32 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 12 new in `packages/domain/src/countries/currencies.test.ts` (data, search, sections, folding of every currency name), 3 new in `apps/mobile/src/lib/fonts.test.ts`, counted from the sandbox run before CI
- Coverage: 100% on `currencies.ts`, `countries.ts` and `fonts.ts` in the sandbox run; the Jest threshold enforces it in CI
- What the tests prove: the currency list is exactly the set of currencies countries default to, once each, by code, every one with a known number of decimals; the Common group is the eight codes and all are in the list; search matches codes and names, starts before contains, ignoring case and accents (including "lekë" and "paʻanga"); with nothing typed the sections are Common then the rest with nothing missing or doubled; a search with no match gives no sections; the app waits for the fonts and goes on without them if loading fails
- Manual or device checks: author installs the package (command in the PR), builds, and in the gallery: the four weights of Noto Sans look different from each other and from the system font on iPhone and Android; the Currency picker opens, lists Common first, searches by code ("myr") and by name ("ringgit"), selects and closes; the Country picker still works as before; text size at 200%; no white flash on start
- Result (iPhone staging build, author's report): the four weights look different from each other; the Currency picker works; the author reported the rest of the gallery checklist as fine (country picker, text size, start-up), and the test report sent from Profile reached Sentry. Not recorded: Android results for these checks, and the exact text-size and start-up observations
- Not verified, and why: the new screens and `PickerSheet`, `CurrencyPicker`, the refactored `CountryPicker`, `platform/fonts.ts` and the root layout were not typechecked or linted against the real React Native, Expo and font-package types in the sandbox; the font package's per-weight import paths (`@expo-google-fonts/noto-sans/400Regular` and so on) are from memory and could not be looked up, so a wrong path fails typecheck or bundling; `@expo-google-fonts/noto-sans` is not installed here, so its licence entry in `docs/dependencies.md` ("MIT, OFL") needs checking against the installed package; nothing was rendered, so contrast and layout of the new rows and the font look are unverified
- Spec or docs updated: ADR 020; `docs/dependencies.md` (new row, expo-font row reworded)

## PR #34: Spec follow-ups from Phase 0

- Requirement or rule IDs: spec 6.1, 12.3, 12.4, 18.3, 20.1, 22 (no change to any rule)
- CI run: PR #34 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: none; documentation only
- What changed in the spec: 6.1 now shows the layout the repo has (adds `packages/local-db` and `packages/observability`, `lib/` and `platform/` in the app, the gallery, `scripts/`, and marks what is not built yet); 12.3 and 12.4 say the rules files are the source of truth, list the three ways the real rules are stricter, and name the Storage overwrite limit of the emulator; 20.1 says traces are off until a transaction scrubber exists, that the IP setting is on and Sentry still derives a country and city, and that source lines are stored; the Sentry row in 14 names the US region; the 18.3 checklist asks for an evidence entry; the spec's own file name is `docs/technical-spec.md`
- Manual or device checks: none
- Not verified, and why: the layout block was written from a directory listing, not from the build; the Sentry region (US) is taken from the author's earlier answer and is not recorded anywhere else
- Spec or docs updated: `docs/technical-spec.md`

## PR #35: Decisions D-10 and D-18

- Requirement or rule IDs: spec 10.8 (D-10), 20.1 and 22 (D-18), decision 009
- CI run: PR #35 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: none; documentation only
- What changed: D-10 recorded as yes (one Eid plan per year, "Copy people from last year"), which 10.8 already describes; D-18 recorded as a minimal approved event list through Firebase Analytics with advertising ID collection off, with the four events and the rules for them written into 20.1, a new ADR 021, and the data table naming Google as the processor; a "Decisions recorded" table (22.4) added to the spec
- Manual or device checks: none
- Not verified, and why: the four events are the examples already in the spec, not a fresh product review; the claim that advertising ID collection can be turned off as described on both platforms is from how Firebase documents it and is checked only in the first build that has analytics; nothing is built
- Spec or docs updated: `docs/technical-spec.md`, ADR 021, ADR 011, `docs/evidence/phase-0.md`

## PR #36: Phase 0 sign-off

- Requirement or rule IDs: spec 21 (Phase 0 gate)
- CI run: PR #36 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: none; documentation only
- What changed: the gate checklist is ticked, with the two exceptions written next to the items (the reading of "CI green on both platforms"; the emulator as the Android device); the sign-off and what is carried into Phase 1 are recorded
- Manual or device checks: none in this PR; the device results are in the PR #25 and PR #32 entries
- Not verified, and why: the Phase 1 performance gate cannot be measured without a physical low-end Android; D-01, D-02, D-24 and D-25 were not asked about before sign-off and are carried
- Spec or docs updated: `docs/evidence/phase-0.md`

## PR #37: Decisions D-01, D-02 and D-25

- Requirement or rule IDs: spec 22 (D-01, D-02, D-25), 22.3 (risks), 19.1
- CI run: PR #37 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: none; documentation only
- What changed: D-01 (the author owns the store accounts, using existing individual accounts), D-02 (small budget, as soon as possible, the author maintains) and D-25 (a monthly cloud ceiling of 50, in the billing currency) recorded in section 22.4; a risk added for the Google Play closed-test rule for personal accounts; the Firebase runbook names the ceiling
- Manual or device checks: author sets the three budget alerts on each Google Cloud project's billing account at 25, 45 and 50, and checks when the Play account was created
- Not verified, and why: whether the Play account was created before 13 Nov 2023 (which decides whether the closed-test rule applies) is not known; the budget alerts are a console action and were not checked; D-25 was written as "$50" without saying which currency
- Spec or docs updated: `docs/technical-spec.md`, `docs/firebase-setup.md`

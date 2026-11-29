# ADR 020: bundled fonts and the currency picker

- Status: accepted
- Date: 2026-11-29

## Context

Spec 6.5 asks for Noto Sans (400/500/600/700) bundled with the app. Until now every text used the system font. The Log form (spec 10.1) also needs a currency picker with "Common currencies first", which ADR 017 left for this point.

## Decisions

1. **Fonts come from `@expo-google-fonts/noto-sans`, one file per weight.** `src/platform/fonts.ts` imports only the four weights the app uses, from the package's per-weight paths, not its index (which would bundle every weight and italic). `expo-font`'s `useFonts` registers them under the family names already in `packages/ui-tokens` (`NotoSans-Regular`, `-Medium`, `-SemiBold`, `-Bold`).
2. **Text picks a family, not a weight.** `AppText`, `MoneyInput` and the picker search box set `fontFamily` from the weight and no longer set `fontWeight`. A custom font on Android ignores `fontWeight`, and on iOS a weight on top of a bold file would draw a second, synthetic bold.
3. **The first screen waits for the fonts.** The root layout draws nothing until `useFonts` finishes. A failure does not block the app: it goes on with the system font and logs `fonts.load_failed` (the code only, spec 18.1). The wait is a few milliseconds because the files are in the app, but there is no splash hold (that needs `expo-splash-screen`, which the app does not declare). If a white flash shows on a device, add the package and hold the splash.
4. **The files are the full fonts, not the subset spec 14 describes** (Latin, Latin Extended and punctuation). The subset is a size saving and is left until app size is measured.
5. **The currency list is the currencies that countries default to** (153 of them, the same set as the spoken names in `currency-names.ts`), by code. The Common group is the prototype's: SGD, MYR, IDR, BND, SAR, USD, EUR, GBP. Search matches a code or a name that starts with the text first, then names that contain it, ignoring case and accents. A currency no country defaults to cannot be chosen yet; like the country table (ADR 017, decision 2), the list moves to the generated ISO 4217 table of ADR 006 later.
6. **The accent table gained three letters** (ë, ó and the Tongan okina), because currency names such as "Albanian lekë" and "Tongan paʻanga" use them. A test checks that every currency name folds to plain letters, as it already does for countries.
7. **One sheet for both pickers.** `PickerSheet` (the modal, title, search box and sectioned list) and `PickerField` (the field in a form) are shared. `CountryPicker` was moved onto them and keeps its behaviour and labels; `CurrencyPicker` is the second user.

## Consequences

- The Log form uses `CurrencyPicker` for overseas gifts and fills it from the country.
- Fonts, the two pickers and the move of `CountryPicker` onto the shared sheet are checked on a device through the gallery, as in ADR 015: weights look different from each other and from the system font; both lists open, search, select and close; text size at 200%.
- App size grows by the four font files.

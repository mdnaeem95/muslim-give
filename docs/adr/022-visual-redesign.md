# ADR 022: visual redesign ("calm emerald")

- Status: accepted
- Date: 2026-12-02

## Context

After Phase 1 the app worked but looked like the prototype: flat rectangles, system-style toast, green on grey. The author and Isa asked for a look that fits a charity and giving app. A design canvas ("calm emerald") was made and approved by both.

## Decisions

1. **Palette replaced in `packages/ui-tokens`.** Warm ivory background, white surfaces, emerald as the brand colour, gold only as an accent on the hero panel. New tokens: `fieldBorder`, `meterTrack`, hero tokens (`hero`, `heroNear`, `heroOver`, `onHero`, `onHeroMuted`, `heroAccent`, three meter colours) and `noteBackground`. `toastWarning` is removed. Every text pair, including the new hero pairs, is in `TEXT_PAIRS` and tested against WCAG AA 4.5:1 in light and dark. Dark mode stays tokens only (D-20).
2. **The hero panel changes colour with the budget level** (`heroTone` in `lib/meter.ts`), so over-budget is shown by the panel, its text and the meter icon, never by colour alone.
3. **Fraunces SemiBold is the display face** (`fontFamily.display`, `@expo-google-fonts/fraunces`, one weight, loaded with the Noto Sans files). `AppText` uses it for the `serif` variants only.
4. **Shapes:** `radius = { none, control: 14, card: 20, hero: 24, pill }`. Spec 6.5 "square corners" no longer applies.
5. **New shared components:** `Button` (primary, secondary, quiet) and `HeroStar` (the star motif, built from two rotated bordered Views because the app has no `react-native-svg`). `Card` gained a hero tone; `Toast` uses the badge icon style (default on emerald, near and over on tints). Chips, segmented control, inputs, picker sheet, tag, meter and alert were restyled; behaviour and accessibility labels are unchanged.
6. **Screens restyled:** Dashboard, Budget, Profile, Welcome, donation detail, the Log form and the tab bar. Pressable-based controls that are not buttons (stepper, links in rows) keep their structure.

## Consequences

- One new dependency, `@expo-google-fonts/fraunces`; app size grows by one font file.
- Appearance can only be judged on a device. The checklist is in the PR description.
- Profile and the Eid screen follow the same components; Eid is still a placeholder.

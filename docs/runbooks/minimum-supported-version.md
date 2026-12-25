# Raising the minimum supported version

Spec 7.6, 12.4, 20.4, 20.5.

## Read this first: the gate is not built

The spec describes `config/app.minSupportedVersion` as an emergency brake: a version below it would show a "please update" screen. **No code reads that field.** A search of the app and the functions finds it only in the spec. Setting it in the console today changes nothing. Until a pull request builds the gate (below), do not rely on it.

## What you can do today

1. **Stop it spreading.** In App Store Connect, pause the phased release if one is running. In Play Console, halt the staged rollout. This stops more people getting the bad version.
2. **Ship a fix quickly.** Fix through a pull request, build, and submit. For Apple, request an **expedited review** from the App Review contact page and say what is wrong in plain words. Play usually takes less time; check the status in the console.
3. **Contain the server side if needed.** If the bad version damages data through sync, the server rules and functions are the lever: a rules change (`firebase/firestore.rules`) takes effect for all phones at once without a new app. Make it a small, reviewed pull request, and check it with the rules tests.
4. **Tell people** where it matters: the support address and the store listing's "What's new" text.

## What the gate needs to be built

A follow-up pull request:

- Read `config/app.minSupportedVersion` (the field is already allowed in the rules and the schema) on opening the app, using the same refresh path as the reference lists.
- Compare it with the installed version in a pure function in `apps/mobile/src/lib/`, tested to 100%.
- Show a blocking "please update" screen, with a link to the store, and never block when the field is missing or the phone is offline.
- Add a console step to set it, with the same 15-minute wait or a reviewer-only direct set.

Until that exists, keep the app version in `app.config.ts` meaningful, so the gate has something to compare when it arrives.

## When the gate exists

Set `minSupportedVersion` only after the fixed version is available in both stores, or people will be locked out with nowhere to go. Test on staging first by setting a version above the staging build.

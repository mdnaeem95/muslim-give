# EAS and Sentry setup runbook (Phase 0)

What the author does, once, so the app can be built on the cloud and report crashes. The code is in `apps/mobile` (ADR 019). Local builds with `pnpm ios` keep working without any of this; reporting is simply off.

## 1. Install the two packages

```sh
pnpm --filter @muslim-give/mobile exec expo install @sentry/react-native expo-dev-client -- --save-exact
git diff apps/mobile/package.json   # versions must have no ^ or ~; remove them if they do
```

`expo install` chooses versions that match SDK 58. Commit `apps/mobile/package.json` and `pnpm-lock.yaml`, and tell Claude, who then checks the new code against the installed versions.

## 2. Expo account and project

```sh
cd apps/mobile
npx eas-cli login
npx eas-cli init
```

`eas init` creates the project on Expo. Because `app.config.ts` is code, it will say it cannot write the project ID and show it instead. Send Claude the `projectId` and the account name (the owner); they go into `app.config.ts`.

## 3. Sentry account

1. Create an account and an organisation at sentry.io. Choose the region carefully: Sentry has the US and Germany only, and the choice cannot be changed later. Tell Claude which one. **Chosen: United States** (organisation `naeem-th`, confirmed 19 December 2026); the privacy policy says so.
2. Create one project, platform **React Native**, named `muslim-give`. Copy its DSN (Settings, Client Keys).
3. Keep the DSN out of the repository. Store it per environment in EAS (flags may differ by version; `eas env:create --help` lists them):

```sh
npx eas-cli env:create --name EXPO_PUBLIC_SENTRY_DSN --value "<the DSN>" --environment preview --visibility plaintext
npx eas-cli env:create --name EXPO_PUBLIC_SENTRY_DSN --value "<the DSN>" --environment production --visibility plaintext
```

The `staging` profile loads the `preview` environment and `production` loads `production`, so both builds get the DSN.

Source maps need an auth token. Create one in Sentry (Settings, Developer Settings, Organization Tokens, scopes for releases and project read/write) and store it as a secret, never in the repository:

```sh
npx eas-cli env:create --name SENTRY_AUTH_TOKEN --value "<the token>" --environment preview --visibility secret
npx eas-cli env:create --name SENTRY_AUTH_TOKEN --value "<the token>" --environment production --visibility secret
```

In the Sentry project, open Settings, Security & Privacy and turn on **Prevent Storing of IP Addresses**. Sentry still shows a country and city for each event (derived on its side), so the privacy policy must say so.

Do not run the Sentry setup wizard (`@sentry/wizard`). It edits `_layout.tsx` and adds a second `Sentry.init` that skips our scrubber.

## 4. First builds

```sh
cd apps/mobile
npx eas-cli build --profile development-simulator --platform ios   # installs on the iOS simulator
npx eas-cli build --profile development --platform android         # an APK for the Android emulator or a phone
```

A build on a real iPhone needs the paid Apple Developer Program and a registered device (`npx eas-cli device:create`). Tell Claude if you are enrolled, or when you plan to be.

## 5. Check

- `pnpm verify` passes after step 1, with no change to the lockfile.
- Both builds finish on expo.dev and install and open on the simulator or emulator.
- Reporting stays off in these builds (no DSN is set for the `development` environment), so nothing is sent.

## 6. Before every EAS build

Builds are slow and limited, so check what a clean machine needs first:

- Every package named in a config file (for example `babel-preset-expo` in `babel.config.js`) is declared in `apps/mobile/package.json`. A copy that happens to be in your local `node_modules` hides a missing declaration; the EAS machine will not have it. The first staging build failed for this reason.
- `pnpm verify` passes.
- Read the first error in the EAS log, not the last one (the real cause sat above Metro's `transformFile` error).

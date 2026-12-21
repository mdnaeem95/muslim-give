# Dependencies

Every dependency needs an entry (spec 18.4): need, maintenance, New Architecture support, licence, vulnerabilities, privacy manifest.

| Package                                                                   | Where        | Why                                                                        | Licence    |
| ------------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------- | ---------- |
| typescript                                                                | root dev     | Strict typing                                                              | Apache-2.0 |
| turbo                                                                     | root dev     | Task orchestration and caching                                             | MIT        |
| jest, ts-jest, @types/jest                                                | domain dev   | Test runner (spec 5.2)                                                     | MIT        |
| drizzle-orm                                                               | local-db     | Typed SQLite schema and queries (spec 5.2)                                 | Apache-2.0 |
| drizzle-kit                                                               | local-db dev | Generates SQL migrations (spec 7.7)                                        | Apache-2.0 |
| @types/node                                                               | local-db dev | Types for `node:sqlite` in tests                                           | MIT        |
| expo, expo-router, expo-status-bar, expo-linking, expo-constants          | mobile       | App framework and file-based navigation (spec 5.2, ADR 001)                | MIT        |
| react, react-native, react-native-screens, react-native-safe-area-context | mobile       | UI runtime; New Architecture only                                          | MIT        |
| expo-sqlite                                                               | mobile       | Local database on the device (spec 7.7, ADR 013)                           | MIT        |
| expo-symbols                                                              | mobile       | Platform tab icons: SF Symbols and Material (ADR 014)                      | MIT        |
| @types/react, @types/node                                                 | mobile dev   | Types for components and `app.config.ts`                                   | MIT        |
| fast-check                                                                | domain dev   | Property tests (spec 17)                                                   | MIT        |
| @firebase/rules-unit-testing, firebase                                    | firebase dev | Security rules tests against the emulator (spec 17, 12.3)                  | Apache-2.0 |
| firebase-tools                                                            | firebase dev | Emulator suite and rules deployment (spec 12.1, 19)                        | MIT        |
| @sentry/react-native, expo-dev-client                                     | mobile       | Crash reports (spec 20.1, ADR 019) and device dev builds                   | MIT        |
| babel-preset-expo                                                         | mobile       | Preset named in babel.config.js; pnpm needs it declared                    | MIT        |
| expo-font                                                                 | mobile       | Loads the bundled fonts; peer of expo-symbols                              | MIT        |
| @expo-google-fonts/noto-sans                                              | mobile       | Noto Sans files (400, 500, 600, 700) bundled in the app                    | MIT, OFL   |
| @expo-google-fonts/fraunces                                               | mobile       | Fraunces SemiBold, the display face for figures and headings (ADR 022)     | MIT, OFL   |
| expo-crypto                                                               | mobile       | Secure random bytes for record and install IDs (spec 7.2)                  | MIT        |
| expo-web-browser                                                          | mobile       | Opens Apple's sign-in in a browser tab on Android (spec 9.4)               | MIT        |
| @react-native-firebase/app, auth, firestore                               | mobile       | Native Firebase SDK, anonymous sign-in and cloud copy (spec 5.2, 8.3, 9.1) | Apache-2.0 |
| expo-build-properties                                                     | mobile       | Builds iOS Firebase pods as dynamic frameworks (v27 needs it)              | MIT        |
| expo-network                                                              | mobile       | Tells the sync when the phone is back online (spec 8.5)                    | MIT        |
| expo-notifications                                                        | mobile       | Local reminders: special days, Fridays, yearly dates (spec 11)             | MIT        |
| expo-background-task, expo-task-manager                                   | mobile       | Daily task: plan monthly gifts and notifications again (spec 11.5)         | MIT        |
| expo-screen-capture                                                       | mobile       | Keeps the income calculator out of screenshots and the app switcher        | MIT        |
| prettier                                                                  | root dev     | Formatting                                                                 | MIT        |
| eslint, typescript-eslint                                                 | root dev     | Linting                                                                    | MIT        |
| @commitlint/cli, @commitlint/config-conventional                          | root dev     | Conventional Commits (18.2)                                                | MIT        |

## Pinned decisions

| Decision                                              | Why                                                                                                                                                                      |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| TypeScript pinned to 5.9 (root and `packages/domain`) | 7.x is the native compiler and does not expose the JS compiler API that `ts-jest` needs; `typescript-eslint` also supports only below 6.1. Revisit when both support it. |
| Node 22 (`.nvmrc`, `engines`)                         | Matches CI; developers on newer Node should switch with a version manager.                                                                                               |
| pnpm 10 (`packageManager`)                            | Installed with `npm i -g pnpm@10` where Corepack is absent.                                                                                                              |
